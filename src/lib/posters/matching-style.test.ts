import { describe, expect, it } from 'vitest';
import {
	chooseStyle,
	rankFranchiseStyles,
	styleOf,
	styleTier,
	type FranchiseCandidate
} from './matching-style';

let nextId = 1;
function art(
	author: string | null,
	setId: string,
	overrides: Partial<FranchiseCandidate> = {}
): FranchiseCandidate {
	return {
		id: nextId++,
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

describe('style identity', () => {
	it('orders same set, then same creator, then everything else', () => {
		const style = styleOf(art('Ana', '10'));
		expect(styleTier(art('ana ', '10'), style)).toBe(0);
		expect(styleTier(art('Ana', '11'), style)).toBe(1);
		expect(styleTier(art('Bo', '12'), style)).toBe(2);
		expect(styleTier(art('Ana', '10', { provider: 'theposterdb' }), style)).toBe(2);
	});

	it('finds no style in uncredited provider artwork', () => {
		expect(styleOf(art(null, 'tmdb', { provider: 'tmdb' }))).toBeNull();
		expect(styleTier(art(null, 'tmdb'), null)).toBe(2);
		expect(chooseStyle([art(null, 'tmdb')])).toBeNull();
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
		expect(chooseStyle(candidates)).toEqual(styleOf(candidates[1]));
	});

	it('does not let many title cards outvote poster and seasons', () => {
		const cards = Array.from({ length: 50 }, (_, index) =>
			art('Cards', '1', { kind: 'title_card', season: 1, episode: index + 1 })
		);
		const poster = art('Posters', '2');
		expect(chooseStyle([...cards, poster])).toEqual(styleOf(poster));
	});

	it('falls back to score when coverage is equal', () => {
		const candidates = [art('A', '1', { score: 1 }), art('B', '2', { score: 2 })];
		expect(chooseStyle(candidates)).toEqual(styleOf(candidates[1]));
	});

	it('follows a pick first, then the franchise when it offers a poster', () => {
		const a = art('A', '1', { score: 3 });
		const b = art('B', '2');
		const onlyBackground = art('C', '3', { kind: 'background' });
		const candidates = [a, b, onlyBackground];
		const franchise = [styleOf(onlyBackground)!, styleOf(b)!];
		expect(chooseStyle(candidates, { franchise })).toEqual(styleOf(b));
		expect(chooseStyle(candidates, { franchise, picked: [null, a.id] })).toEqual(styleOf(a));
	});
});

describe('rankFranchiseStyles', () => {
	const wide = [1, 2, 3].map((mediaItemId) => art('Wide', '1', { mediaItemId }));
	const narrow = [1, 2].map((mediaItemId) => art('Narrow', '2', { mediaItemId, score: 5 }));
	const single = art('Single', '3', { score: 9 });

	it('puts the creator covering most titles first and drops one-offs', () => {
		const styles = rankFranchiseStyles([single, ...narrow, ...wide], new Set());
		expect(styles).toEqual([styleOf(wide[0]), styleOf(narrow[0])]);
	});

	it('lets a pick on any title set the style for the rest', () => {
		const styles = rankFranchiseStyles([single, ...narrow, ...wide], new Set([narrow[1].id]));
		expect(styles[0]).toEqual(styleOf(narrow[0]));
		expect(rankFranchiseStyles([single, ...wide], new Set([single.id]))[0]).toEqual(
			styleOf(single)
		);
	});
});
