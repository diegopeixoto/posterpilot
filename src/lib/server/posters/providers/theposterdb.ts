import { fetchParsed } from '$lib/server/http';
import { BROWSER_USER_AGENT } from '$lib/server/ua';
import type { AppConfig } from '$lib/server/config';
import type { MediaItem } from '$lib/server/db/schema';
import type { PosterProvider } from './types';
import { bestThePosterDbResultId, parseThePosterDbAssets } from './parse';
import { getThePosterDbSession, invalidateThePosterDbSession } from './theposterdb-session';
import { isCloudflareChallenge, ProviderScrapeError } from './scrape-error';

/**
 * ThePosterDB provider (experimental, opt-in, disabled by default).
 *
 * ThePosterDB has no public API and no clean TMDB-id → page mapping, so discovery is
 * a title search, and it takes two steps: the search page lists sets but embeds no
 * poster images at all, so the matching hit has to be opened to scrape its images.
 *
 * The hit is chosen by title rather than by rank — searching "Saving Private Ryan
 * 1998" ranks the documentary "Making 'Saving Private Ryan'" first, whose page holds
 * no posters. A title mismatch still returns [] while explicit scrape failures
 * are isolated and recorded by the discovery service.
 *
 * Credentials are optional: anonymous scraping keeps working as before, but the site
 * serves a placeholder image instead of real artwork to anonymous requests on some
 * pages, so when a ThePosterDB account is configured the scrape signs in first (see
 * theposterdb-session.ts) and retries once with a fresh session on an empty scrape —
 * a stale session still returns HTTP 200 with normal-looking markup, so an empty
 * result is the only "logged out" signal there is. A failed sign-in falls back to
 * anonymous scraping rather than failing the run; the failure is recorded only when
 * that anonymous attempt yields no artwork at all.
 */

const BASE_URL = 'https://theposterdb.com';

export const thePosterDbProvider: PosterProvider = {
	id: 'theposterdb',
	label: 'ThePosterDB',
	requiresKey: false,
	isAvailable: (config) => config.providerThePosterDb,
	async discover(item: MediaItem, config: AppConfig, opts) {
		const attempt = async (cookie: string | null, forceRefresh?: boolean) => {
			// Only the parsed result of each page is cached, not the page itself (see
			// http/parsed-cache.ts). The session cookie stays in the cache identity, as before.
			// The challenge checks run inside `parse`: a page that throws there is never
			// cached, so a block cannot outlive the request that hit it.
			const request = {
				headers: {
					'User-Agent': BROWSER_USER_AGENT,
					Accept: 'text/html',
					...(cookie ? { Cookie: cookie } : {})
				},
				cacheTtlDays: config.httpCacheTtlDays,
				forceRefresh,
				retries: 1
			};

			const term = encodeURIComponent(`${item.title} ${item.year ?? ''}`.trim());
			const section = item.type === 'show' ? 'shows' : 'movies';
			// The search page lists sets but embeds no poster images: the matching hit has
			// to be opened. Chosen by title, not by rank — see bestThePosterDbResultId.
			const want = { title: item.title, year: item.year };
			const setId = await fetchParsed(`${BASE_URL}/search?term=${term}&section=${section}`, {
				...request,
				// The match depends on the wanted title and year, so they key the cached result.
				parseKey: `theposterdb-search-match:v1:${JSON.stringify(want)}`,
				parse: (html) => {
					assertNotBlocked(html);
					return bestThePosterDbResultId(html, want);
				}
			});
			if (!setId) return { sets: [], placeholderOnly: false };
			return fetchParsed(`${BASE_URL}/posters/${setId}`, {
				...request,
				parseKey: 'theposterdb-set-assets:v1',
				parse: parseSetPage
			});
		};

		const credentialsConfigured = Boolean(config.thePosterDbUsername && config.thePosterDbPassword);
		// A configured login that fails must not fail ThePosterDB for the whole run: a
		// wrong password or a brief outage of the login endpoint still leaves anonymous
		// scraping, which returns real posters for many titles. Fall back to anonymous
		// and record the failure only when that fallback produced no artwork at all.
		const resolveSession = async (): Promise<{ cookie: string | null; authFailed: boolean }> => {
			try {
				const cookie = await getThePosterDbSession(
					config.thePosterDbUsername,
					config.thePosterDbPassword,
					{ throwOnFailure: true }
				);
				return { cookie, authFailed: false };
			} catch {
				return { cookie: null, authFailed: true };
			}
		};
		let { cookie, authFailed } = await resolveSession();
		let result = await attempt(cookie, opts?.forceRefresh);
		if (!result.sets.length && cookie) {
			// A stale session can yield placeholders; retain the existing one-retry
			// behavior for all empty responses, including title mismatches.
			invalidateThePosterDbSession();
			const reloaded = result.placeholderOnly
				? await resolveSession()
				: {
						cookie: await getThePosterDbSession(
							config.thePosterDbUsername,
							config.thePosterDbPassword
						),
						authFailed: false
					};
			cookie = reloaded.cookie;
			authFailed = authFailed || reloaded.authFailed;
			if (cookie) {
				const refreshed = await attempt(cookie, true);
				if (refreshed.sets.length || !result.placeholderOnly) result = refreshed;
			}
		}
		if (authFailed && (!result.sets.length || result.placeholderOnly)) {
			throw new ProviderScrapeError(
				'theposterdb_auth_failed',
				'ThePosterDB login failed and the anonymous fallback returned no artwork; check credentials and service availability.'
			);
		}
		if (result.placeholderOnly) {
			// The site serves the placeholder to anonymous requests on some pages; without
			// credentials that is the expected outcome, not a fault. Only a session that
			// should have worked makes placeholder-only output a failure.
			if (credentialsConfigured) {
				throw new ProviderScrapeError(
					'theposterdb_placeholder_only',
					'ThePosterDB returned poster cards without accessible artwork.'
				);
			}
			return [];
		}
		return result.sets;
	}
};

function assertNotBlocked(html: string): void {
	if (isCloudflareChallenge(html)) {
		throw new ProviderScrapeError(
			'theposterdb_blocked',
			'ThePosterDB returned a Cloudflare challenge.'
		);
	}
}

function parseSetPage(html: string): {
	sets: ReturnType<typeof parseThePosterDbAssets>;
	placeholderOnly: boolean;
} {
	assertNotBlocked(html);
	const sets = parseThePosterDbAssets(html);
	// Authenticated cards also carry a fallback img; only a poster card with
	// no usable source anywhere on the page is evidence of placeholder-only output.
	const placeholderOnly =
		!sets.length &&
		/<picture\b[^>]*>[\s\S]{0,2000}?<img\b[^>]*class=["'][^"']*\btpdb-poster\b[^"']*["'][^>]*src=["'][^"']*missing_poster\.jpg["'][^>]*>[\s\S]{0,200}?<\/picture>\s*<div\b[^>]*data-poster-id=["']\d+["']/i.test(
			html
		);
	return { sets, placeholderOnly };
}
