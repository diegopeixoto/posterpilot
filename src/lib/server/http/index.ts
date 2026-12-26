import { eq, lt } from 'drizzle-orm';
import pRetry, { AbortError } from 'p-retry';
import { db } from '$lib/server/db';
import { httpCache } from '$lib/server/db/schema';
import { parseRetryAfter } from './retry-after';
import { httpCacheKey, safeHttpTarget } from './cache-key';
import {
	readThroughParsed,
	readThroughRevalidated,
	shareInFlight,
	type ConditionalBody
} from './parsed-cache';
import { HttpStatusError } from './http-status-error';
import {
	HostPausedError,
	hostOf,
	MAX_PAUSE_WAIT_MS,
	pauseHost,
	pauseRemaining
} from './host-pause';

export { HttpStatusError, HostPausedError };

/** A retryable HTTP failure (429/5xx) carrying an optional server-requested delay. */
class RetryableHttpError extends Error {
	constructor(
		message: string,
		readonly retryAfterMs: number | null
	) {
		super(message);
		this.name = 'RetryableHttpError';
	}
}

const DAY_MS = 86_400_000;

export interface FetchOptions {
	headers?: Record<string, string>;
	/** Cache TTL in days; omit or 0 disables caching. */
	cacheTtlDays?: number;
	/** Separate cached representations that intentionally share one request URL. */
	cacheNamespace?: string;
	/** Bypass the cache read (a fresh response is still written back). */
	forceRefresh?: boolean;
	/**
	 * Serve a stale cached value immediately and refresh it in the background,
	 * so the call never blocks on the network past the first fetch and the next
	 * call sees fresh data. Use for non-critical, frequently-polled endpoints
	 * (e.g. the update check) where a slightly stale answer is fine.
	 */
	staleWhileRevalidate?: boolean;
	/** Retry attempts for transient failures (429 / 5xx / network). */
	retries?: number;
	/** Per-attempt timeout in milliseconds. */
	timeoutMs?: number;
	/**
	 * Reject a response body that must never be cached — and ignore one already in the
	 * cache — so a transient body such as a Cloudflare challenge page cannot pin a block
	 * for the whole TTL. Only consulted when caching is enabled; a body the predicate
	 * returns false for is fetched again on the next call.
	 */
	isCacheableBody?: (body: string) => boolean;
}

async function readCacheRow(cacheKey: string): Promise<{ body: string; ageMs: number } | null> {
	const row = (await db.select().from(httpCache).where(eq(httpCache.url, cacheKey)).limit(1))[0];
	if (!row) return null;
	return { body: row.body, ageMs: Date.now() - row.fetchedAt.getTime() };
}

async function writeCache(cacheKey: string, body: string): Promise<void> {
	const now = new Date();
	await db
		.insert(httpCache)
		.values({ url: cacheKey, body, fetchedAt: now })
		.onConflictDoUpdate({ target: httpCache.url, set: { body, fetchedAt: now } });
}

interface ConditionalOptions {
	/** Sent as `If-None-Match`; a `304` then answers `{ notModified: true }`. */
	etag?: string | null;
	/** Pause the host this long after a 429 that carries no `Retry-After`. */
	rateLimitPauseMs?: number;
	/** Awaited before each attempt that reaches the network. */
	beforeRequest?: () => Promise<void>;
}

/**
 * Run the network fetch with retry/backoff. Retries 429/5xx + network; fails fast on other
 * 4xx. A 429/503 pauses every request to that host for as long as it asks (see
 * host-pause.ts); a pause longer than a minute fails requests until it is over.
 */
function fetchConditional(
	url: string,
	headers: Record<string, string> | undefined,
	retries: number,
	timeoutMs: number,
	{ etag = null, rateLimitPauseMs, beforeRequest }: ConditionalOptions = {}
): Promise<ConditionalBody> {
	const host = hostOf(url);
	const requestHeaders = etag ? { ...headers, 'If-None-Match': etag } : headers;
	return pRetry(
		async () => {
			if (host) {
				const remaining = pauseRemaining(host, Date.now());
				if (remaining > MAX_PAUSE_WAIT_MS) {
					throw new AbortError(new HostPausedError(host, remaining));
				}
				if (remaining > 0) await delay(remaining);
			}
			await beforeRequest?.();
			const ac = new AbortController();
			const timer = setTimeout(() => ac.abort(), timeoutMs);
			try {
				const res = await fetch(url, { headers: requestHeaders, signal: ac.signal });
				if (res.status === 304 && etag) return { notModified: true } as const;
				if (!res.ok) {
					if (res.status === 429 || res.status >= 500) {
						// 429/503 may carry a Retry-After telling us how long to wait.
						const retryAfterMs =
							res.status === 429 || res.status === 503
								? parseRetryAfter(res.headers.get('retry-after'), Date.now())
								: null;
						const pauseMs = retryAfterMs ?? (res.status === 429 ? rateLimitPauseMs : undefined);
						if (host && pauseMs) pauseHost(host, pauseMs, Date.now());
						throw new RetryableHttpError(
							`HTTP ${res.status} for ${safeHttpTarget(url)}`,
							retryAfterMs
						);
					}
					// 4xx (other than 429) is a permanent failure — do not retry.
					throw new AbortError(
						new HttpStatusError(`HTTP ${res.status} for ${safeHttpTarget(url)}`, res.status)
					);
				}
				return { notModified: false, body: await res.text(), etag: res.headers.get('etag') };
			} catch (error) {
				if (error instanceof RetryableHttpError || error instanceof AbortError) throw error;
				throw new RetryableHttpError(`Request failed for ${safeHttpTarget(url)}`, null);
			} finally {
				clearTimeout(timer);
			}
		},
		{
			retries,
			minTimeout: 500,
			factor: 2,
			// Honor an upstream Retry-After before the next attempt, on top of backoff.
			onFailedAttempt: async ({ error }) => {
				if (error instanceof RetryableHttpError && error.retryAfterMs != null) {
					await delay(error.retryAfterMs);
				}
			}
		}
	);
}

/** `fetchConditional` without an ETag: always the body. */
async function fetchFresh(
	url: string,
	headers: Record<string, string> | undefined,
	retries: number,
	timeoutMs: number,
	options?: Omit<ConditionalOptions, 'etag'>
): Promise<string> {
	const response = await fetchConditional(url, headers, retries, timeoutMs, options);
	if (response.notModified) throw new Error(`Unexpected 304 for ${safeHttpTarget(url)}`);
	return response.body;
}

// URLs currently being revalidated in the background, to avoid duplicate refreshes.
const revalidating = new Set<string>();

/** Refresh a URL's cached body in the background. Never throws. */
function revalidate(
	cacheKey: string,
	url: string,
	headers: Record<string, string> | undefined,
	retries: number,
	timeoutMs: number,
	isCacheableBody?: (body: string) => boolean
): void {
	if (revalidating.has(cacheKey)) return;
	revalidating.add(cacheKey);
	void fetchFresh(url, headers, retries, timeoutMs)
		.then((body) => {
			if (isCacheableBody?.(body) ?? true) return writeCache(cacheKey, body);
		})
		.catch(() => {})
		.finally(() => revalidating.delete(cacheKey));
}

/**
 * Fetch a URL as text with retry-with-backoff and optional SQLite response caching.
 * Retries on 429/5xx and network errors; fails fast (no retry) on other 4xx.
 * A body rejected by `isCacheableBody` is never served from nor written to the cache.
 */
export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
	const {
		cacheTtlDays = 0,
		forceRefresh = false,
		staleWhileRevalidate = false,
		cacheNamespace,
		headers,
		retries = 3,
		timeoutMs = 20_000,
		isCacheableBody
	} = opts;
	const cacheKey = httpCacheKey(url, headers, cacheNamespace);

	if (cacheTtlDays > 0 && !forceRefresh) {
		const row = await readCacheRow(cacheKey);
		// A cached body the caller rejects (e.g. a persisted challenge page) is treated
		// as a miss so it cannot pin a bad representation for the whole TTL.
		if (row && (isCacheableBody?.(row.body) ?? true)) {
			if (row.ageMs <= cacheTtlDays * DAY_MS) return row.body; // fresh
			if (staleWhileRevalidate) {
				revalidate(cacheKey, url, headers, retries, timeoutMs, isCacheableBody); // refresh for next time
				return row.body; // serve stale now, never blocking
			}
		}
	}

	const body = await fetchFresh(url, headers, retries, timeoutMs);
	if (cacheTtlDays > 0 && (isCacheableBody?.(body) ?? true)) await writeCache(cacheKey, body);
	return body;
}

export interface FetchParsedOptions<T> extends Omit<FetchOptions, 'staleWhileRevalidate'> {
	/**
	 * Identifies the parser — and any inputs it closes over — in the cache key. Bump its
	 * version when the parser's output shape changes, so old cached values are not reused.
	 */
	parseKey: string;
	/** Turns the page into JSON-serializable data; only this result is cached. */
	parse: (body: string) => T;
	/**
	 * For servers that send an `ETag`: keep it with the parsed value and, once the TTL has
	 * passed or on a forced refresh, ask whether the response changed (`If-None-Match`)
	 * instead of downloading and parsing it again.
	 */
	revalidate?: boolean;
	/**
	 * With `revalidate`: the value to cache for a 404/410, so a resource the server does
	 * not have is not asked for again until the TTL passes.
	 */
	notFoundValue?: T;
	/** Pause the host this long after a 429 without `Retry-After`. */
	rateLimitPauseMs?: number;
	/**
	 * Awaited before each attempt that reaches the network, never for a cached answer:
	 * the place to space out requests to a site that publishes no limits.
	 */
	beforeRequest?: () => Promise<void>;
}

/** Requests in flight, by cache key, so identical ones share a single fetch. */
const inFlight = new Map<string, Promise<unknown>>();

function isNotFound(error: unknown): boolean {
	return error instanceof HttpStatusError && (error.status === 404 || error.status === 410);
}

/**
 * Fetch a page and cache its parsed result rather than the raw body (see
 * http/parsed-cache.ts). Same retry, timeout and TTL semantics as fetchText. With
 * `revalidate`, identical requests in flight share one fetch.
 */
export async function fetchParsed<T>(url: string, opts: FetchParsedOptions<T>): Promise<T> {
	const {
		cacheTtlDays = 0,
		forceRefresh = false,
		cacheNamespace,
		headers,
		retries = 3,
		timeoutMs = 20_000,
		parseKey,
		parse,
		revalidate = false,
		rateLimitPauseMs,
		beforeRequest
	} = opts;
	const namespace = `parsed:${parseKey}${cacheNamespace ? `:${cacheNamespace}` : ''}`;
	if (revalidate) {
		// The ETag is stored with the value, so these rows have their own key space.
		const key = httpCacheKey(url, headers, `etag:${namespace}`);
		return shareInFlight(inFlight, `${forceRefresh ? 'force' : 'read'}:${key}`, () =>
			readThroughRevalidated(
				{ read: readCacheRow, write: writeCache },
				{
					key,
					ttlDays: cacheTtlDays,
					forceRefresh,
					fetchBody: (etag) =>
						fetchConditional(url, headers, retries, timeoutMs, {
							etag,
							rateLimitPauseMs,
							beforeRequest
						}),
					parse,
					missing:
						'notFoundValue' in opts
							? { isMissing: isNotFound, value: opts.notFoundValue as T }
							: undefined
				}
			)
		);
	}
	return readThroughParsed(
		{ read: readCacheRow, write: writeCache },
		{
			key: httpCacheKey(url, headers, namespace),
			ttlDays: cacheTtlDays,
			forceRefresh,
			fetchBody: () =>
				fetchFresh(url, headers, retries, timeoutMs, { rateLimitPauseMs, beforeRequest }),
			parse
		}
	);
}

/** Delete cached responses fetched before `cutoff`. Returns how many rows were removed. */
export async function pruneHttpCache(cutoff: Date): Promise<number> {
	const removed = await db
		.delete(httpCache)
		.where(lt(httpCache.fetchedAt, cutoff))
		.returning({ url: httpCache.url });
	return removed.length;
}

/** Fetch and parse JSON, with the same retry/cache behavior as fetchText. */
export async function fetchJson<T = unknown>(url: string, opts: FetchOptions = {}): Promise<T> {
	const text = await fetchText(url, opts);
	return JSON.parse(text) as T;
}

/** Await a fixed delay — used to space out polite scraping requests. */
function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
