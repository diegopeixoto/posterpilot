import { describe, expect, it } from 'vitest';
import {
	creatorName,
	styleOf,
	type FranchiseCandidate,
	type FranchiseStyle
} from './matching-style';
import {
	chooseStyle,
	shortlistBackgrounds,
	shortlistPosters,
	suggestedStyle,
	titledFirst,
	type ShortlistCandidate
} from './shortlist';

type Art = FranchiseCandidate & ShortlistCandidate;
let nextId = 1;
function art(author: string | null, setId: string, overrides: Partial<Art> = {}): Art {
	return {
		id: nextId++,
		url: `https://images.test/${nextId}.jpg`,
		mediaItemId: 1,
		provider: 'mediux',
		setId,
		setAuthor: author,
		kind: 'poster',
		season: null,
		episode: null,
		score: 1,
		...overrides
	};
}

function franchiseStyle(from: Art, overrides: Partial<FranchiseStyle> = {}): FranchiseStyle {
	return { ...styleOf(from)!, pickedFor: [], titles: 3, of: 4, ...overrides };
}
const tpdb = (author: string, setId: string, overrides: Partial<Art> = {}) =>
	art(author, setId, { provider: 'theposterdb', ...overrides });
const summary = (entries: ReturnType<typeof shortlistPosters<Art>>) =>
	entries.map(({ candidate, reason }) => [candidate.setAuthor, reason.kind]);

describe('shortlistPosters', () => {
	const posters = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map((name) => tpdb(name, name));

	it('offers the most popular posters by different creators when nothing else is known', () => {
		expect(
			summary(shortlistPosters([posters[0], tpdb('P1', 'x'), ...posters.slice(1)], 1))
		).toEqual(['P1', 'P2', 'P3', 'P4', 'P5'].map((name) => [name, 'popular']));
	});

	it('leads with the franchise, then creators used most, and keeps room for something new', () => {
		const habits = new Map([
			['p2', 4],
			['p3', 9],
			['p4', 2],
			['p5', 7],
			['p6', 1]
		]);
		const franchise = [franchiseStyle(posters[5], { pickedFor: [1, 2, 3] })];
		const entries = shortlistPosters(posters, 1, { habits, franchise });
		expect(summary(entries)).toEqual([
			['P6', 'franchise'],
			['P3', 'habit'],
			['P5', 'habit'],
			['P2', 'habit'],
			['P1', 'popular']
		]);
		// The title's own poster is not evidence for itself.
		expect(entries[0].reason).toEqual({ kind: 'franchise', titles: 2 });
	});

	it('does not follow a creator who covers only a corner of the franchise', () => {
		const franchise = [franchiseStyle(posters[5], { titles: 2, of: 8 })];
		expect(summary(shortlistPosters(posters, 1, { franchise }))[0]).toEqual(['P1', 'popular']);
	});

	it('puts forward a set only when it brings more than the poster', () => {
		const set = [
			art('Set', '9'),
			art('Set', '9', { kind: 'background' }),
			art('Set', '9', { kind: 'season', season: 1 }),
			art('Set', '9', { kind: 'season', season: 2 })
		];
		expect(shortlistPosters(set, 1)[0].reason).toEqual({
			kind: 'set',
			background: true,
			seasons: 2
		});
		expect(shortlistPosters([art('Alone', '1')], 1)).toEqual([]);
	});

	it('never offers uncredited artwork or links that can no longer be applied', () => {
		const dead = art('Old', '1', { url: 'https://api.mediux.pro/assets/1' });
		const anonymous = art(null, 'tmdb', { provider: 'tmdb' });
		const habits = new Map([['old', 9]]);
		expect(shortlistPosters([dead, anonymous], 1, { habits })).toEqual([]);
	});
});

describe('suggestedStyle', () => {
	it('stays empty without a reason, while chooseStyle still finds something', () => {
		const candidates = [art('A', '1')];
		expect(suggestedStyle(candidates, [], shortlistPosters(candidates, 1))).toBeNull();
		expect(chooseStyle(candidates, 1)).toEqual(styleOf(candidates[0]));
	});
});

describe('chooseStyle', () => {
	it('prefers the set that dresses the whole show over a better single poster', () => {
		const candidates = [
			art('Solo', '1', { score: 5 }),
			art('Full', '2'),
			art('Full', '2', { kind: 'season', season: 1 }),
			art('Full', '2', { kind: 'season', season: 2 })
		];
		expect(chooseStyle(candidates, 1)).toEqual(styleOf(candidates[1]));
	});

	it('does not let many title cards outvote poster and seasons', () => {
		const cards = Array.from({ length: 50 }, (_, index) =>
			art('Cards', '1', { kind: 'title_card', season: 1, episode: index + 1 })
		);
		const poster = art('Posters', '2');
		expect(chooseStyle([...cards, poster], 1)).toEqual(styleOf(poster));
	});

	it('falls back to score when coverage is equal', () => {
		const candidates = [art('A', '1', { score: 1 }), art('B', '2', { score: 2 })];
		expect(chooseStyle(candidates, 1)).toEqual(styleOf(candidates[1]));
	});

	it('follows a pick first, then the franchise when it offers a poster', () => {
		const a = art('A', '1', { score: 3 });
		const b = art('B', '2');
		const onlyBackground = art('C', '3', { kind: 'background' });
		const candidates = [a, b, onlyBackground];
		const franchise = [franchiseStyle(onlyBackground), franchiseStyle(b)];
		expect(chooseStyle(candidates, 1, { franchise })).toEqual(styleOf(b));
		expect(chooseStyle(candidates, 1, { franchise, picked: [null, a.id] })).toEqual(styleOf(a));
	});
});

describe('favourite creators', () => {
	const favourites = new Set([creatorName(' ANA ')]);

	it('suggests a favourite over a bigger set, but never over an own pick or the franchise', () => {
		const ana = art('Ana', '1', { score: 1 });
		const other = art('Other', '2', { score: 5 });
		const candidates = [ana, other, art('Other', '2', { kind: 'season', season: 1 })];
		expect(chooseStyle(candidates, 1, { favourites })).toEqual(styleOf(ana));
		expect(chooseStyle(candidates, 1, { favourites, picked: [other.id] })).toEqual(styleOf(other));
		expect(chooseStyle(candidates, 1, { favourites, franchise: [franchiseStyle(other)] })).toEqual(
			styleOf(other)
		);
	});

	it('ignores a favourite who offers no poster for the title', () => {
		const background = art('Ana', '1', { kind: 'background' });
		const poster = art('Other', '2');
		expect(chooseStyle([background, poster], 1, { favourites })).toEqual(styleOf(poster));
	});
});

describe('shortlistBackgrounds', () => {
	const backdrop = (provider: string, author: string | null = null, setId = provider) =>
		art(author, setId, { provider, kind: 'background' });

	it('leads with the poster creator, then known creators, sets and what is most liked', () => {
		const poster = art('Ana', 'a');
		const otherPoster = art('Cy', 'c');
		const liked = backdrop('fanarttv');
		const voted = backdrop('tmdb');
		const matching = backdrop('mediux', 'Ana', 'a');
		const starred = backdrop('mediux', 'Bo', 'b');
		const fromSet = backdrop('mediux', 'Cy', 'c');
		const entries = shortlistBackgrounds(
			[poster, otherPoster, voted, liked, fromSet, starred, matching],
			styleOf(poster),
			{ favourites: new Set([creatorName('Bo')]) }
		);
		expect(entries.map(({ candidate, reason }) => [candidate.id, reason.kind])).toEqual([
			[matching.id, 'poster_match'],
			[starred.id, 'favourite'],
			[fromSet.id, 'poster_set'],
			[liked.id, 'popular'],
			[voted.id, 'popular']
		]);
	});

	it('stops at five and leaves out dead links and season artwork', () => {
		const dead = art('Ana', 'a', {
			kind: 'background',
			url: 'https://api.mediux.pro/assets/x'
		});
		const season = art(null, 'fanarttv', { provider: 'fanarttv', kind: 'background', season: 1 });
		const liked = Array.from({ length: 8 }, () => backdrop('fanarttv'));
		const entries = shortlistBackgrounds([dead, season, ...liked], styleOf(dead));
		expect(entries.map(({ candidate }) => candidate.id)).toEqual(
			liked.slice(0, 5).map(({ id }) => id)
		);
	});

	it('leads with titled backdrops when asked, and keeps room for the poster match', () => {
		const poster = art('Ana', 'a');
		const matching = backdrop('mediux', 'Ana', 'a');
		const plain = backdrop('fanarttv');
		const tagged = (language: string) =>
			art(null, 'tmdb', {
				provider: 'tmdb',
				kind: 'background',
				language,
				languageProvenance: 'tagged'
			});
		const french = tagged('fr');
		const titled = Array.from({ length: 6 }, () => tagged('en'));
		const all = [poster, matching, plain, french, ...titled];
		const ids = (language: string | null) =>
			shortlistBackgrounds(all, styleOf(poster), {}, language).map(({ candidate, reason }) => [
				candidate.id,
				reason.kind
			]);
		expect(ids('en')).toEqual([
			...titled.slice(0, 4).map(({ id }) => [id, 'titled']),
			[matching.id, 'poster_match']
		]);
		expect(ids(null)[0]).toEqual([matching.id, 'poster_match']);
		expect(titledFirst([plain, french, titled[0], titled[1]], 'en')).toEqual([
			titled[0],
			titled[1],
			plain,
			french
		]);
	});
});
