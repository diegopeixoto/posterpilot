/**
 * Network orchestration for Mediux discovery through its Public API (api.mediux.io).
 *
 * A Movie costs two requests: the TMDB lookup (a redirect to the Movie) and its Assets.
 * A Show adds one request per Season, because Season posters and title cards are listed
 * per Season. Each response's parsed result is cached (see http/parsed-cache.ts), so a
 * re-run within the cache TTL sends nothing. Mapping lives in `api.ts`.
 */

import { fetchParsed, HttpStatusError } from '$lib/server/http';
import { USER_AGENT } from '$lib/server/ua';
import type { MediuxSet, TmdbMediaType } from '$lib/server/types';
import { ProviderScrapeError } from '$lib/server/posters/providers/scrape-error';
import {
	groupIntoSets,
	MEDIUX_API_BASE,
	mediuxData,
	placeSeasonAssets,
	placeTitleAssets,
	showSeasons,
	type PlacedAsset
} from './api';

/** Options for a discovery run. delayMs is accepted for API stability but unused. */
export interface DiscoverOptions {
	delayMs?: number;
	/** Parallel Season requests for a Show; Mediux asks clients to keep this low. */
	concurrency?: number;
	cacheTtlDays: number;
	forceRefresh?: boolean;
}

/** Mediux asks for a handful of parallel requests at most. */
const MAX_SEASON_CONCURRENCY = 3;

/** Bump when a parser's output shape changes, so cached results are not reused. */
const PARSE_VERSION = 'v1';

class NotFound extends Error {}

/**
 * GET one Public API route and parse its `data`. A 404 resolves to `NotFound` (the title
 * isn't on Mediux), a 403 is a block, and a body that isn't a Mediux envelope is
 * unreadable. Errors thrown while parsing are never cached.
 */
async function request<T>(
	path: string,
	parseKey: string,
	parse: (data: unknown) => T,
	opts: DiscoverOptions
): Promise<T | NotFound> {
	try {
		return await fetchParsed(`${MEDIUX_API_BASE}${path}`, {
			// Mediux asks clients to name themselves so it can reach them before blocking.
			headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
			cacheTtlDays: opts.cacheTtlDays,
			forceRefresh: opts.forceRefresh,
			retries: 2,
			parseKey: `mediux-api:${PARSE_VERSION}:${parseKey}`,
			parse: (body) => {
				let data: unknown;
				try {
					data = mediuxData(body);
				} catch {
					throw new ProviderScrapeError(
						'mediux_payload_unreadable',
						'Mediux returned a response that is not valid API JSON.'
					);
				}
				return parse(data);
			}
		});
	} catch (error) {
		if (error instanceof HttpStatusError) {
			if (error.status === 404 || error.status === 410) return new NotFound();
			if (error.status === 403) {
				throw new ProviderScrapeError('mediux_blocked', `Mediux refused the request (HTTP 403).`);
			}
		}
		throw error;
	}
}

function titleId(data: unknown): number {
	const id = (data as { id?: unknown } | null)?.id;
	if (typeof id !== 'number') {
		throw new ProviderScrapeError('mediux_payload_unreadable', 'Mediux title has no id.');
	}
	return id;
}

async function mapLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
		while (next < items.length) {
			const index = next++;
			results[index] = await fn(items[index]);
		}
	});
	await Promise.all(workers);
	return results;
}

/**
 * Discover Mediux artwork candidates for a TMDB id. Returns one `MediuxSet` per Set that
 * holds artwork for the title, newest first. Empty when Mediux has no such title or no
 * artwork for it; a block (HTTP 403) or an unreadable response fails the discovery.
 */
export async function discoverCandidates(
	tmdbId: string,
	mediaType: TmdbMediaType,
	opts: DiscoverOptions
): Promise<MediuxSet[]> {
	if (!/^\d+$/.test(tmdbId)) return [];
	const family = mediaType === 'movie' ? 'movies' : 'shows';

	// The lookup redirects to the title itself, whose detail also lists a Show's Seasons.
	const title = await request(
		`/${family}/tmdb/${tmdbId}`,
		`${family}-title`,
		(data) => ({ id: titleId(data), seasons: mediaType === 'tv' ? showSeasons(data) : [] }),
		opts
	);
	if (title instanceof NotFound) return [];

	const placed: PlacedAsset[] = [];
	const titleAssets = await request(
		`/${family}/${title.id}/assets`,
		'title-assets',
		placeTitleAssets,
		opts
	);
	if (!(titleAssets instanceof NotFound)) placed.push(...titleAssets);

	const limit = Math.min(opts.concurrency ?? MAX_SEASON_CONCURRENCY, MAX_SEASON_CONCURRENCY);
	const seasons = await mapLimit(title.seasons, limit, (season) =>
		request(
			`/seasons/${season.id}/assets`,
			`season-assets:${season.seasonNumber}`,
			(data) => placeSeasonAssets(data, season.seasonNumber),
			opts
		)
	);
	for (const season of seasons) if (!(season instanceof NotFound)) placed.push(...season);

	return groupIntoSets(placed);
}
