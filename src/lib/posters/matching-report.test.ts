import { expect, it } from 'vitest';
import {
	creatorKey,
	matchingOptions,
	matchingSlots,
	type MatchingCandidate
} from './matching-report';

let nextId = 1;
const art = (
	setAuthor: string | null,
	slot: string,
	overrides: Partial<MatchingCandidate> = {}
): MatchingCandidate => ({
	id: nextId++,
	provider: 'mediux',
	setId: '1',
	setAuthor,
	kind: 'poster',
	season: null,
	episode: null,
	score: 1,
	slot,
	url: `https://example.test/${nextId}`,
	previewUrl: null,
	...overrides
});
const slots = (...picked: (string | null)[]) =>
	picked.map((value, index) => ({ key: String(index), picked: value }));

it('counts one creator as matching across both sites', () => {
	const here = creatorKey(art('Ana', '0'));
	const there = creatorKey(art(' ana', '1', { provider: 'theposterdb', setId: '9' }));
	expect(here).toBe(there);
	expect(matchingSlots(slots(here, there, 'by:bo', null))).toBe(2);
	expect(creatorKey(art(null, '0', { provider: 'tmdb', setId: 'tmdb' }))).toBeNull();
});

it('offers only creators who improve on what is there', () => {
	const wide = ['0', '1', '2'].map((slot) => art('Wide', slot));
	const narrow = ['0', '1'].map((slot) => art('Narrow', slot));
	const names = (picked: (string | null)[]) =>
		matchingOptions(slots(...picked), [...narrow, ...wide], new Set()).map(({ author }) => author);
	expect(names([null, null, null])).toEqual(['Wide', 'Narrow']);
	expect(names(['by:narrow', 'by:narrow', null])).toEqual(['Wide']);
	expect(names(['by:wide', 'by:wide', 'by:wide'])).toEqual([]);
});

it('puts a favourite first when they cover at least half', () => {
	const wide = ['0', '1', '2', '3'].map((slot) => art('Wide', slot));
	const ana = ['0', '1'].map((slot) => art('Ana', slot));
	const options = (count: number) =>
		matchingOptions(
			slots(...Array.from({ length: count }, () => null)),
			[...wide, art('Wide', '4'), ...ana],
			new Set(['ana'])
		);
	expect(options(4)[0]).toMatchObject({ author: 'Ana', favourite: true });
	expect(options(5)[0].author).toBe('Wide');
});

it("stays within the creator's biggest set, even over a better score", () => {
	const main = ['0', '1'].map((slot) => art('Ana', slot, { setId: 'main' }));
	const other = art('Ana', '0', { setId: 'other', score: 9 });
	const [option] = matchingOptions(slots(null, null), [other, ...main], new Set());
	expect([...option.picks.values()].map(({ setId }) => setId)).toEqual(['main', 'main']);
});
