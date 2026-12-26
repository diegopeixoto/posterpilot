import { describe, expect, it } from 'vitest';
import {
	creatorName,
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
	});
});

describe('rankFranchiseStyles', () => {
	const wide = [1, 2, 3].map((mediaItemId) => art('Wide', '1', { mediaItemId }));
	const narrow = [1, 2].map((mediaItemId) => art('Narrow', '2', { mediaItemId, score: 5 }));
	const single = art('Single', '3', { score: 9 });

	it('puts the creator covering most titles first and drops one-offs', () => {
		const styles = rankFranchiseStyles([single, ...narrow, ...wide], new Set());
		expect(styles).toMatchObject([
			{ ...styleOf(wide[0]), titles: 3, of: 3 },
			{ ...styleOf(narrow[0]), titles: 2, of: 3 }
		]);
	});

	it('lets a pick on any title set the style for the rest', () => {
		const styles = rankFranchiseStyles([single, ...narrow, ...wide], new Set([narrow[1].id]));
		expect(styles[0]).toMatchObject(styleOf(narrow[0])!);
		expect(rankFranchiseStyles([single, ...wide], new Set([single.id]))[0]).toMatchObject(
			styleOf(single)!
		);
	});
});

describe('favourite creators', () => {
	const favourites = new Set([creatorName(' ANA ')]);

	it('leads a franchise only when it covers at least half of it', () => {
		const wide = [1, 2, 3, 4].map((mediaItemId) => art('Wide', '1', { mediaItemId }));
		const half = [1, 2].map((mediaItemId) => art('Ana', '2', { mediaItemId }));
		expect(rankFranchiseStyles([...wide, ...half], new Set(), favourites)[0]).toMatchObject(
			styleOf(half[0])!
		);
		const longer = [...wide, art('Wide', '1', { mediaItemId: 5 })];
		expect(rankFranchiseStyles([...longer, ...half], new Set(), favourites)[0]).toMatchObject(
			styleOf(wide[0])!
		);
	});
});

describe('franchise taste', () => {
	const wide = [1, 2, 3].map((mediaItemId) => art('Wide', '1', { mediaItemId, score: 9 }));
	const other = [1, 2, 3].map((mediaItemId) =>
		art('Bea', '2', { mediaItemId, provider: 'theposterdb' })
	);

	it('follows the creator last used for another title, whichever provider it came from', () => {
		const [first] = rankFranchiseStyles([...wide, ...other], new Set(), undefined, {
			creators: new Map([[2, 'bea']])
		});
		expect(first).toMatchObject({ ...styleOf(other[0]), pickedFor: [2] });
	});

	it('prefers creators the user picks often', () => {
		const [first] = rankFranchiseStyles([...wide, ...other], new Set(), undefined, {
			habits: new Map([['bea', 3]])
		});
		expect(first).toMatchObject(styleOf(other[0])!);
	});
});
