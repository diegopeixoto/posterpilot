/**
 * Read-through caching of a page's *parsed* result instead of its raw body.
 *
 * Scraped provider pages are large — a MediUX listing page embeds its whole Next.js
 * payload (~1 MB on average, up to ~12 MB) and a ThePosterDB page ~120 KB — while what
 * discovery keeps from them is a short list of poster sets. Caching the raw HTML grew the
 * SQLite cache to 4.4 GB across ~12,000 pages in three days and kept multi-megabyte
 * strings in memory on every cache hit. Caching the parsed value is the same lookup at a
 * small fraction of the size, and a cache hit no longer re-parses anything.
 *
 * Kept free of the database and network so it can be unit-tested; `http/index.ts` wires
 * it to the SQLite cache table and the retrying fetch.
 */

const DAY_MS = 86_400_000;

export interface ParsedCacheStore {
	read(key: string): Promise<{ body: string; ageMs: number } | null>;
	write(key: string, body: string): Promise<void>;
}

export interface ParsedCacheRequest<T> {
	key: string;
	/** Cache lifetime in days; 0 disables caching (fetch + parse every time). */
	ttlDays: number;
	/** Skip the cache read; the fresh value is still written back. */
	forceRefresh?: boolean;
	fetchBody: () => Promise<string>;
	/** Must return JSON-serializable data (plain objects, arrays, strings, numbers, null). */
	parse: (body: string) => T;
}

export async function readThroughParsed<T>(
	store: ParsedCacheStore,
	request: ParsedCacheRequest<T>
): Promise<T> {
	const { key, ttlDays, forceRefresh = false, fetchBody, parse } = request;
	if (ttlDays > 0 && !forceRefresh) {
		const row = await store.read(key);
		if (row && row.ageMs <= ttlDays * DAY_MS) {
			try {
				return JSON.parse(row.body) as T;
			} catch {
				// A corrupt or foreign row is a miss; it is overwritten below.
			}
		}
	}
	const value = parse(await fetchBody());
	if (ttlDays > 0) await store.write(key, JSON.stringify(value) ?? 'null');
	return value;
}

/** What a conditional request answered: a new body, or "your copy is still current". */
export type ConditionalBody =
	| { notModified: false; body: string; etag: string | null }
	| { notModified: true };

export interface RevalidatedCacheRequest<T> {
	key: string;
	/** Days a cached value is used without asking the server; 0 disables caching. */
	ttlDays: number;
	/** Ask the server even when the cached value is within its TTL. */
	forceRefresh?: boolean;
	/** Fetch the body, sending `etag` as `If-None-Match` when one is given. */
	fetchBody: (etag: string | null) => Promise<ConditionalBody>;
	/** Must return JSON-serializable data (plain objects, arrays, strings, numbers, null). */
	parse: (body: string) => T;
	/**
	 * Value to cache when the server says the resource does not exist, so it is not asked
	 * again until the TTL passes. `isMissing` tells which errors mean that.
	 */
	missing?: { isMissing: (error: unknown) => boolean; value: T };
}

interface Envelope<T> {
	etag: string | null;
	value: T;
}

function readEnvelope<T>(body: string): Envelope<T> | null {
	try {
		const parsed = JSON.parse(body) as Partial<Envelope<T>> | null;
		if (!parsed || typeof parsed !== 'object' || !('value' in parsed)) return null;
		return {
			etag: typeof parsed.etag === 'string' && parsed.etag !== '' ? parsed.etag : null,
			value: parsed.value as T
		};
	} catch {
		return null;
	}
}

/**
 * Like `readThroughParsed`, for servers that answer with an `ETag`. The parsed value is
 * stored with its ETag; once the TTL has passed (or on a forced refresh) the server is
 * asked whether it changed instead of being asked for the whole body again. A
 * `304 Not Modified` renews the cached value for another TTL without re-parsing.
 */
export async function readThroughRevalidated<T>(
	store: ParsedCacheStore,
	request: RevalidatedCacheRequest<T>
): Promise<T> {
	const { key, ttlDays, forceRefresh = false, fetchBody, parse, missing } = request;
	const caching = ttlDays > 0;
	let cached: Envelope<T> | null = null;
	if (caching) {
		const row = await store.read(key);
		if (row) {
			cached = readEnvelope<T>(row.body);
			if (cached && !forceRefresh && row.ageMs <= ttlDays * DAY_MS) return cached.value;
		}
	}

	let envelope: Envelope<T>;
	try {
		const response = await fetchBody(cached?.etag ?? null);
		if (response.notModified) {
			// A 304 only answers a request that sent an ETag, so there is a cached value.
			if (!cached) throw new Error('Not Modified answered a request that sent no ETag');
			envelope = cached;
		} else {
			envelope = { etag: response.etag, value: parse(response.body) };
		}
	} catch (error) {
		if (!missing?.isMissing(error)) throw error;
		envelope = { etag: null, value: missing.value };
	}
	// Written back even when unchanged, which restarts the TTL.
	if (caching) await store.write(key, JSON.stringify(envelope));
	return envelope.value;
}

/**
 * Share one pending promise per key: callers asking for the same thing while it is being
 * fetched all get the first request's result instead of sending their own.
 */
export function shareInFlight<T>(
	pending: Map<string, Promise<unknown>>,
	key: string,
	run: () => Promise<T>
): Promise<T> {
	const existing = pending.get(key) as Promise<T> | undefined;
	if (existing) return existing;
	const promise = run().finally(() => {
		if (pending.get(key) === promise) pending.delete(key);
	});
	pending.set(key, promise);
	return promise;
}

/**
 * Oldest `fetched_at` the HTTP cache keeps. Callers choose their own freshness (7 days by
 * default, 30 for slow-moving data such as release info or collection images), and stale
 * rows are still served by stale-while-revalidate callers, so pruning waits until a row
 * is past every caller's window: the longer of 30 days and the configured TTL.
 */
export function httpCachePruneCutoff(now: Date, configuredTtlDays: number): Date {
	const keepDays = Math.max(30, Number.isFinite(configuredTtlDays) ? configuredTtlDays : 0);
	return new Date(now.getTime() - keepDays * DAY_MS);
}
