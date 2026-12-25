import { beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverCandidates } from './scraper';

// Providers cache parsed results through fetchParsed; route it through the fetchText
// mock so each test controls the response body and fetchParsed's parse still runs on it.
vi.mock('$lib/server/http', async () => {
	const { HttpStatusError } = await import('$lib/server/http/http-status-error');
	const fetchText = vi.fn();
	const fetchParsed = vi.fn(async (url: string, opts: { parse: (body: string) => unknown }) =>
		opts.parse(await fetchText(url, opts))
	);
	const { HostPausedError } = await import('$lib/server/http/host-pause');
	return { fetchText, fetchParsed, HttpStatusError, HostPausedError };
});
import { fetchParsed, fetchText, HostPausedError, HttpStatusError } from '$lib/server/http';

const options = { cacheTtlDays: 0 };
const API = 'https://api.mediux.io';

function asset(id: string, setId: number | null, extra: Record<string, unknown> = {}) {
	return {
		id,
		extension: 'jpg',
		language: 'en',
		width: 1000,
		height: 1500,
		fileSize: 1,
		set: setId === null ? null : { kind: 'movieSet', id: setId },
		creator: { id: '9c145ec0-4cf6-4dc0-8973-70337091c321', username: `creator-${setId}` },
		createdAt: '2026-06-01T00:00:00.000Z',
		updatedAt: '2026-06-01T00:00:00.000Z',
		...extra
	};
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const empty = { posters: [], backdrops: [], logos: [], squareArts: [], thumbs: [] };

function routes(map: Record<string, unknown>) {
	vi.mocked(fetchText).mockImplementation(async (url: string) => {
		const path = url.replace(API, '');
		if (!(path in map)) throw new HttpStatusError(`HTTP 404 for ${path}`, 404);
		const body = map[path];
		if (body instanceof Error) throw body;
		return typeof body === 'string' ? body : JSON.stringify({ data: body });
	});
}

beforeEach(() => {
	vi.mocked(fetchText).mockReset();
});

describe('Mediux discovery through the Public API', () => {
	it('groups a movie’s posters and backdrops by Set, newest Set first', async () => {
		routes({
			'/movies/tmdb/603': { id: 603, title: 'The Matrix' },
			'/movies/603/assets': {
				...empty,
				posters: [
					asset(uuid(1), 10),
					asset(uuid(2), 20, { updatedAt: '2026-07-01T00:00:00.000Z', language: 'xx' })
				],
				backdrops: [asset(uuid(3), 10, { extension: 'png', language: null })]
			}
		});
		const sets = await discoverCandidates('603', 'movie', options);
		expect(sets.map((s) => [s.setId, s.author])).toEqual([
			['20', 'creator-20'],
			['10', 'creator-10']
		]);
		expect(sets[0].candidates[0]).toMatchObject({
			kind: 'poster',
			providerAssetId: uuid(2),
			url: `https://img.mediux.io/assets/original/${uuid(2)}.jpg`,
			previewUrl: `https://img.mediux.io/assets/w300/${uuid(2)}.avif`,
			width: 1000,
			height: 1500,
			language: null,
			languageProvenance: 'untagged'
		});
		expect(sets[1].candidates.map((c) => [c.kind, c.language, c.languageProvenance])).toEqual([
			['poster', 'en', 'tagged'],
			['background', null, 'unknown']
		]);
		expect(sets[1].candidates[1].url).toBe(`https://img.mediux.io/assets/original/${uuid(3)}.png`);
	});

	it('adds a show’s season posters and episode title cards from each Season', async () => {
		routes({
			'/shows/tmdb/1399': {
				id: 1399,
				seasons: [
					{ id: 3624, seasonNumber: 1 },
					{ id: 3625, seasonNumber: 2 }
				]
			},
			'/shows/1399/assets': { ...empty, posters: [asset(uuid(1), 7)] },
			'/seasons/3624/assets': {
				posters: [asset(uuid(2), 7)],
				backdrops: [],
				episodes: [{ id: 1, episodeNumber: 3, titlecards: [asset(uuid(3), 7)] }]
			},
			'/seasons/3625/assets': { posters: [], backdrops: [], episodes: [] }
		});
		const sets = await discoverCandidates('1399', 'tv', options);
		expect(sets).toHaveLength(1);
		expect(sets[0].candidates.map((c) => [c.kind, c.season, c.episode])).toEqual([
			['poster', null, null],
			['season', 1, null],
			['title_card', 1, 3]
		]);
	});

	it('returns nothing when Mediux has no such title', async () => {
		routes({});
		await expect(discoverCandidates('999999', 'movie', options)).resolves.toEqual([]);
	});

	it('keeps assets without a Set in one unattributed group', async () => {
		routes({
			'/movies/tmdb/5': { id: 5 },
			'/movies/5/assets': { ...empty, posters: [asset(uuid(1), null)] }
		});
		const sets = await discoverCandidates('5', 'movie', options);
		expect(sets).toEqual([expect.objectContaining({ setId: 'unknown', author: null })]);
	});

	it('fails as blocked on HTTP 403 instead of returning empty', async () => {
		routes({ '/movies/tmdb/5': new HttpStatusError('HTTP 403', 403) });
		await expect(discoverCandidates('5', 'movie', options)).rejects.toMatchObject({
			code: 'mediux_blocked'
		});
	});

	it('fails as rate limited while Mediux has asked for a long pause', async () => {
		routes({ '/movies/tmdb/5': new HostPausedError('api.mediux.io', 540_000) });
		await expect(discoverCandidates('5', 'movie', options)).rejects.toMatchObject({
			code: 'mediux_rate_limited',
			message: expect.stringContaining('9 min')
		});
	});

	it('revalidates by ETag, remembers missing titles and sets the 429 pause', async () => {
		routes({ '/movies/tmdb/5': { id: 5 }, '/movies/5/assets': empty });
		await discoverCandidates('5', 'movie', options);
		for (const [, opts] of vi.mocked(fetchParsed).mock.calls) {
			expect(opts).toMatchObject({
				revalidate: true,
				notFoundValue: { found: false },
				rateLimitPauseMs: 600_000
			});
		}
	});

	it('returns nothing for a title the cache remembers as missing', async () => {
		vi.mocked(fetchParsed).mockResolvedValueOnce({ found: false });
		await expect(discoverCandidates('5', 'movie', options)).resolves.toEqual([]);
	});

	it('fails as unreadable when the body is not API JSON', async () => {
		routes({ '/movies/tmdb/5': '<html>Just a moment...</html>' });
		await expect(discoverCandidates('5', 'movie', options)).rejects.toMatchObject({
			code: 'mediux_payload_unreadable'
		});
	});

	it('drops malformed assets rather than failing the title', async () => {
		routes({
			'/movies/tmdb/5': { id: 5 },
			'/movies/5/assets': {
				...empty,
				posters: [{ id: 'not-a-uuid', extension: 'jpg' }, asset(uuid(1), 1)]
			}
		});
		const sets = await discoverCandidates('5', 'movie', options);
		expect(sets.flatMap((s) => s.candidates.map((c) => c.providerAssetId))).toEqual([uuid(1)]);
	});
});
