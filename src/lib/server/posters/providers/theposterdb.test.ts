import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '$lib/server/config';
import type { MediaItem } from '$lib/server/db/schema';
import { thePosterDbProvider } from './theposterdb';
import { ThePosterDbAuthError } from './theposterdb-auth';
import { invalidateThePosterDbSession } from './theposterdb-session';
import { providerDiscovery } from './types';

// Providers cache parsed results through fetchParsed; route it through the fetchText
// mock so each test controls the page body and fetchParsed's parse still runs on it.
vi.mock('$lib/server/http', () => {
	const fetchText = vi.fn();
	const fetchParsed = vi.fn(async (url: string, opts: { parse: (body: string) => unknown }) =>
		opts.parse(await fetchText(url, opts))
	);
	return { fetchText, fetchParsed };
});
vi.mock('./theposterdb-auth', async (importOriginal) => ({
	...(await importOriginal<typeof import('./theposterdb-auth')>()),
	loginToThePosterDb: vi.fn()
}));
import { fetchText } from '$lib/server/http';
import { loginToThePosterDb } from './theposterdb-auth';

const item = { title: 'Test Movie', year: 2001, type: 'movie' } as MediaItem;
const config = {
	providerThePosterDb: true,
	httpCacheTtlDays: 0,
	thePosterDbUsername: 'user',
	thePosterDbPassword: 'secret'
} as AppConfig;
const search =
	'<a href="https://theposterdb.com/posters/123"><strong>Test Movie</strong> (2001)</a>';
const placeholder =
	'<div class="hovereffect"><picture><img class="tpdb-poster" src="/images/defaults/missing_poster.jpg"></picture><div class="overlay" data-poster-id="123"></div></div>';
const artwork =
	'<img src="https://images.theposterdb.com/prod/public/images/posters/optimized/movies/123/poster.webp">';

const NOTHING = { sets: [], truncatedKinds: [] };

beforeEach(() => {
	vi.mocked(fetchText).mockReset();
	vi.mocked(loginToThePosterDb).mockReset();
	invalidateThePosterDbSession();
});

describe('ThePosterDB discovery failure signals', () => {
	it('falls back to anonymous scraping when a configured login fails, keeping artwork', async () => {
		vi.mocked(loginToThePosterDb).mockRejectedValue(
			new ThePosterDbAuthError('ThePosterDB rejected the username or password.')
		);
		vi.mocked(fetchText).mockResolvedValueOnce(search).mockResolvedValueOnce(artwork);
		const result = providerDiscovery(await thePosterDbProvider.discover(item, config));
		expect(result.sets.flatMap((s) => s.candidates).map((c) => c.url)).toEqual([
			'https://images.theposterdb.com/prod/public/images/posters/optimized/movies/123/poster.webp'
		]);
		// The fallback request is anonymous, with no session cookie attached.
		const firstCall = vi.mocked(fetchText).mock.calls[0][1] as {
			headers: Record<string, string>;
		};
		expect(firstCall.headers.Cookie).toBeUndefined();
	});

	it('records a configured login failure when the anonymous fallback yields no artwork', async () => {
		vi.mocked(loginToThePosterDb).mockRejectedValue(
			new ThePosterDbAuthError('ThePosterDB rejected the username or password.')
		);
		vi.mocked(fetchText).mockResolvedValue('<html>no matching titles</html>');
		await expect(thePosterDbProvider.discover(item, config)).rejects.toMatchObject({
			code: 'theposterdb_auth_failed'
		});
	});

	it('records a configured login failure when the anonymous fallback is placeholder-only', async () => {
		vi.mocked(loginToThePosterDb).mockRejectedValue(
			new ThePosterDbAuthError('ThePosterDB rejected the username or password.')
		);
		vi.mocked(fetchText).mockResolvedValueOnce(search).mockResolvedValueOnce(placeholder);
		await expect(thePosterDbProvider.discover(item, config)).rejects.toMatchObject({
			code: 'theposterdb_auth_failed'
		});
	});

	it('retries once then reports placeholder-only poster cards after a session refresh', async () => {
		vi.mocked(loginToThePosterDb)
			.mockResolvedValueOnce('session=first')
			.mockResolvedValueOnce('session=second');
		vi.mocked(fetchText)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(placeholder)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(placeholder);
		await expect(thePosterDbProvider.discover(item, config)).rejects.toMatchObject({
			code: 'theposterdb_placeholder_only'
		});
		expect(fetchText).toHaveBeenCalledTimes(4);
		expect(vi.mocked(fetchText).mock.calls[2][1]).toMatchObject({
			forceRefresh: true,
			headers: { Cookie: 'session=second' }
		});
	});

	it('retains the first placeholder failure if refresh returns no matching title', async () => {
		vi.mocked(loginToThePosterDb)
			.mockResolvedValueOnce('session=first')
			.mockResolvedValueOnce('session=second');
		vi.mocked(fetchText)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(placeholder)
			.mockResolvedValueOnce('<html>no matching titles</html>');
		await expect(thePosterDbProvider.discover(item, config)).rejects.toMatchObject({
			code: 'theposterdb_placeholder_only'
		});
	});

	it('recovers if refreshed session yields actual images despite placeholder fallback tags', async () => {
		vi.mocked(loginToThePosterDb)
			.mockResolvedValueOnce('session=first')
			.mockResolvedValueOnce('session=second');
		vi.mocked(fetchText)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(placeholder)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(placeholder + artwork);
		const result = providerDiscovery(await thePosterDbProvider.discover(item, config));
		expect(result.sets.flatMap((s) => s.candidates).map((c) => c.url)).toEqual([
			'https://images.theposterdb.com/prod/public/images/posters/optimized/movies/123/poster.webp'
		]);
	});

	it('treats an anonymous placeholder-only page as empty, and preserves no-match and empty title pages', async () => {
		const anonymous = { ...config, thePosterDbUsername: null, thePosterDbPassword: null };
		vi.mocked(fetchText)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(placeholder)
			.mockResolvedValueOnce('<html>no matching titles</html>')
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce('<html>no posters</html>');
		await expect(thePosterDbProvider.discover(item, anonymous)).resolves.toEqual(NOTHING);
		await expect(thePosterDbProvider.discover(item, anonymous)).resolves.toEqual(NOTHING);
		await expect(thePosterDbProvider.discover(item, anonymous)).resolves.toEqual(NOTHING);
	});

	it('keeps a no-match empty even when the retry login fails', async () => {
		vi.mocked(loginToThePosterDb)
			.mockResolvedValueOnce('session=first')
			.mockRejectedValueOnce(new ThePosterDbAuthError('rejected'));
		vi.mocked(fetchText).mockResolvedValue('<html>no matching titles</html>');
		await expect(thePosterDbProvider.discover(item, config)).resolves.toEqual(NOTHING);
	});

	it('does not combine an unrelated fallback image and poster id into a failure', async () => {
		const anonymous = { ...config, thePosterDbUsername: null, thePosterDbPassword: null };
		vi.mocked(fetchText)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce(
				'<img src="/images/defaults/missing_poster.jpg"><div>unrelated content</div><div data-poster-id="123"></div>'
			);
		await expect(thePosterDbProvider.discover(item, anonymous)).resolves.toEqual(NOTHING);
	});

	it('does not treat an image fallback on a poster-less non-card page as failure', async () => {
		vi.mocked(loginToThePosterDb).mockResolvedValue('session=first');
		vi.mocked(fetchText)
			.mockResolvedValue(search)
			.mockResolvedValueOnce(search)
			.mockResolvedValueOnce('<img src="/images/defaults/missing_poster.jpg">');
		await expect(thePosterDbProvider.discover(item, config)).resolves.toEqual(NOTHING);
	});

	it('fails explicitly on a Cloudflare challenge without changing mismatch handling', async () => {
		vi.mocked(loginToThePosterDb).mockResolvedValue('session=first');
		vi.mocked(fetchText).mockResolvedValue(
			'<form id="challenge-form" action="/cdn-cgi/challenge-platform/x"></form>'
		);
		await expect(thePosterDbProvider.discover(item, config)).rejects.toMatchObject({
			code: 'theposterdb_blocked'
		});
	});
});

describe('ThePosterDB pages and seasons', () => {
	const anonymous = { ...config, thePosterDbUsername: null, thePosterDbPassword: null };
	const NEXT = '<a href="?page=x" rel="next">Next</a>';
	const poster = (name: string) =>
		`<img src="https://images.theposterdb.com/prod/public/images/posters/optimized/movies/123/${name}.webp">`;

	/** Serve a title page per entry, each linking to the next. */
	function serve(pages: string[]) {
		vi.mocked(fetchText).mockImplementation(async (url) => {
			if (url.includes('/search')) return search;
			const page = Number(new URL(url).searchParams.get('page') ?? 1);
			return pages[page - 1] + (page < pages.length ? NEXT : '');
		});
	}

	async function discover(target = item, bulk = false) {
		const result = providerDiscovery(
			await thePosterDbProvider.discover(target, anonymous, { bulk })
		);
		return { ...result, found: result.sets.flatMap((set) => set.candidates) };
	}

	it('reads every page and drops posters repeated across them', async () => {
		serve([poster('a'), poster('a') + poster('b'), poster('c')]);
		const result = await discover();
		expect(result.found.map(({ url }) => url.at(-6))).toEqual(['a', 'b', 'c']);
		expect(result.truncatedKinds).toEqual([]);
	});

	it('stops at the page limit and reports the list as incomplete', async () => {
		serve(Array.from({ length: 12 }, (_, n) => poster(`p${n}`)));
		const result = await discover();
		expect(result.found).toHaveLength(8);
		expect(result.truncatedKinds).toEqual(['poster']);
	});

	it('keeps earlier pages when a later one fails, and says the list is incomplete', async () => {
		serve([poster('a'), poster('b')]);
		const working = vi.mocked(fetchText).getMockImplementation()!;
		vi.mocked(fetchText).mockImplementation(async (url, opts) => {
			if (url.includes('page=2')) throw new Error('HTTP 503');
			return working(url, opts);
		});
		const result = await discover();
		expect(result.found).toHaveLength(1);
		expect(result.truncatedKinds).toEqual(['poster']);
	});

	it('reads only the first page during a library-wide search', async () => {
		serve([poster('a'), poster('b')]);
		const result = await discover(item, true);
		expect(result.found).toHaveLength(1);
		expect(result.truncatedKinds).toEqual(['poster']);
		expect(fetchText).toHaveBeenCalledTimes(2);
	});

	describe('seasons', () => {
		const show = { title: 'Test Movie', year: 2001, type: 'show' } as MediaItem;
		const FILTER =
			'<select name="season" id="season-filter"><option value="n" selected>Show Cover</option><option value="0">Specials</option><option value="1">Season 1</option></select>';
		const card = (season: number, name: string) =>
			`<source class="w-100 rounded-poster" type="image/webp" srcset="https://images.theposterdb.com/prod/public/images/posters/optimized/shows/123/season_${season}/${name}.webp"><div data-poster-id='${name}'></div><p class="uploaded-by">by <a href="https://theposterdb.com/user/ana">ana</a></p><a href="https://theposterdb.com/set/77">`;

		function serveShow(season: (n: number, page: number) => string) {
			vi.mocked(fetchText).mockImplementation(async (url) => {
				if (url.includes('/search')) return search;
				const query = new URL(url).searchParams;
				if (!query.has('season')) return FILTER + poster('cover');
				return season(Number(query.get('season')), Number(query.get('page') ?? 1));
			});
		}

		it('adds season posters, Specials included, under their creator and set', async () => {
			serveShow((n) => card(n, `10${n}`));
			const { found } = await discover(show);
			expect(found.slice(1)).toMatchObject([
				{ kind: 'season', season: 0, setId: 'theposterdb-77', setAuthor: 'ana' },
				{ kind: 'season', season: 1, setId: 'theposterdb-77', setAuthor: 'ana' }
			]);
		});

		it('does not ask for seasons of a movie', async () => {
			serveShow((n) => card(n, `10${n}`));
			expect((await discover(item)).found).toHaveLength(1);
		});

		it('does not label show covers as season posters when the filter is ignored', async () => {
			serveShow(() => poster('cover2'));
			expect((await discover(show)).found).toHaveLength(1);
		});

		it('reads one page per season in a library-wide search and two otherwise', async () => {
			serveShow((n, page) => card(n, `${n}${page}`) + NEXT);
			const bulk = await discover(show, true);
			expect(bulk.found).toHaveLength(3);
			expect(bulk.truncatedKinds).toEqual(['season']);
			expect((await discover(show)).found).toHaveLength(5);
		});

		it('keeps covers when a season request fails', async () => {
			serveShow(() => {
				throw new Error('HTTP 503');
			});
			const result = await discover(show);
			expect(result.found).toHaveLength(1);
			expect(result.truncatedKinds).toEqual(['season']);
		});
	});
});
