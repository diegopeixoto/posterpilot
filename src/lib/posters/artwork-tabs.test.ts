import { describe, expect, it } from 'vitest';
import {
	ALL_PROVIDERS,
	artworkTabCounts,
	buildSetCards,
	defaultArtworkTab,
	filterCardsByProvider,
	kindTabPanes,
	mosaicRows,
	mosaicTiles,
	providerCounts,
	resolveArtworkTab,
	setDetailPanes,
	tabSeasons,
	type TabSourceGroup
} from './artwork-tabs';
import { groupSetArtwork, type ArtworkLike } from './season-groups';

interface Art extends ArtworkLike {
	id: string;
}

const poster = (id: string): Art => ({ id, kind: 'poster', season: null, episode: null });
const backdrop = (id: string): Art => ({ id, kind: 'background', season: null, episode: null });
const seasonPoster = (id: string, season: number): Art => ({
	id,
	kind: 'season',
	season,
	episode: null
});
const titleCard = (id: string, season: number, episode: number): Art => ({
	id,
	kind: 'title_card',
	season,
	episode
});

const ids = (items: Art[]) => items.map((item) => item.id);

const fullSet = [
	poster('p1'),
	backdrop('b1'),
	seasonPoster('s1', 1),
	seasonPoster('s2', 2),
	titleCard('t11', 1, 1),
	titleCard('t12', 1, 2),
	titleCard('t21', 2, 1)
];

const groups: TabSourceGroup<Art>[] = [
	{
		provider: 'mediux',
		sets: [
			{ setId: '10', author: 'ana', candidates: fullSet },
			{ setId: '20', author: 'bo', candidates: [poster('p2'), seasonPoster('s3', 1)] }
		]
	},
	{
		provider: 'tmdb',
		sets: [{ setId: '10', author: null, candidates: [poster('p3'), poster('p4'), backdrop('b2')] }]
	}
];

describe('mosaicTiles', () => {
	it('takes one of each kind before a second of any', () => {
		expect(ids(mosaicTiles(groupSetArtwork(fullSet)))).toEqual(['p1', 'b1', 's1', 't11']);
	});

	it('fills the remaining places from whatever the set has', () => {
		const set = [poster('p1'), poster('p2'), poster('p3'), backdrop('b1'), backdrop('b2')];
		expect(ids(mosaicTiles(groupSetArtwork(set)))).toEqual(['p1', 'b1', 'p2', 'b2']);
		expect(ids(mosaicTiles(groupSetArtwork([poster('p1')])))).toEqual(['p1']);
		expect(mosaicTiles(groupSetArtwork<Art>([]))).toEqual([]);
	});
});

describe('mosaicRows', () => {
	it('keeps portrait-only and short mosaics on one row', () => {
		const posters = [poster('p1'), poster('p2'), seasonPoster('s1', 1), poster('p3')];
		expect(mosaicRows(posters)).toEqual([posters]);
		expect(mosaicRows([poster('p1'), backdrop('b1')])).toHaveLength(1);
		expect(mosaicRows<Art>([])).toEqual([]);
	});

	it('splits a mixed mosaic into two rows', () => {
		const rows = mosaicRows(mosaicTiles(groupSetArtwork(fullSet)));
		expect(rows.map(ids)).toEqual([
			['p1', 'b1'],
			['s1', 't11']
		]);
		expect(mosaicRows([poster('p1'), backdrop('b1'), backdrop('b2')]).map(ids)).toEqual([
			['p1', 'b1'],
			['b2']
		]);
	});
});

describe('buildSetCards', () => {
	it('flattens providers into cards with counts, keeping order', () => {
		const cards = buildSetCards(groups, true);
		expect(cards.map((card) => card.key)).toEqual(['mediux:10', 'mediux:20', 'tmdb:10']);
		expect(cards[0]).toMatchObject({
			provider: 'mediux',
			author: 'ana',
			total: 7,
			counts: { posters: 1, backgrounds: 1, seasons: 2, titleCards: 3 }
		});
		expect(cards[2]).toMatchObject({ author: null, total: 3 });
	});

	it('ignores season artwork for a movie and drops sets left empty', () => {
		const cards = buildSetCards(
			[
				...groups,
				{
					provider: 'fanarttv',
					sets: [{ setId: 'x', author: null, candidates: [seasonPoster('s9', 1)] }]
				}
			],
			false
		);
		expect(cards.map((card) => card.key)).toEqual(['mediux:10', 'mediux:20', 'tmdb:10']);
		expect(cards[0]).toMatchObject({
			total: 2,
			counts: { posters: 1, backgrounds: 1, seasons: 0, titleCards: 0 }
		});
		expect(ids(cards[0].mosaic)).toEqual(['p1', 'b1']);
	});
});

describe('provider filter', () => {
	const cards = buildSetCards(groups, true);

	it('counts sets per provider in first-seen order', () => {
		expect(providerCounts(cards)).toEqual([
			{ provider: 'mediux', sets: 2 },
			{ provider: 'tmdb', sets: 1 }
		]);
	});

	it('keeps one provider, or all of them', () => {
		expect(filterCardsByProvider(cards, ALL_PROVIDERS)).toHaveLength(3);
		expect(filterCardsByProvider(cards, 'tmdb').map((card) => card.key)).toEqual(['tmdb:10']);
		expect(filterCardsByProvider(cards, 'fanarttv')).toEqual([]);
	});
});

describe('tabs', () => {
	const cards = buildSetCards(groups, true);

	it('counts what each tab shows', () => {
		expect(artworkTabCounts(cards)).toEqual({
			sets: 3,
			posters: 4,
			backgrounds: 2,
			seasons: 3,
			title_cards: 3
		});
	});

	it('opens on sets when a set bundles several pieces, else on the first kind with artwork', () => {
		expect(defaultArtworkTab(cards)).toBe('sets');
		const singles = buildSetCards(
			[
				{
					provider: 'tmdb',
					sets: [
						{ setId: 'a', author: null, candidates: [backdrop('b1')] },
						{ setId: 'b', author: null, candidates: [backdrop('b2')] }
					]
				}
			],
			false
		);
		expect(defaultArtworkTab(singles)).toBe('backgrounds');
		expect(defaultArtworkTab([])).toBe('sets');
	});

	it('keeps the chosen tab only while it has something to show', () => {
		expect(resolveArtworkTab('title_cards', cards)).toBe('title_cards');
		expect(resolveArtworkTab(null, cards)).toBe('sets');
		expect(resolveArtworkTab('title_cards', buildSetCards(groups, false))).toBe('sets');
	});

	it('lists the seasons that have artwork of the tab’s kind', () => {
		expect(tabSeasons(cards, 'seasons')).toEqual([1, 2]);
		expect(tabSeasons(cards, 'title_cards')).toEqual([1, 2]);
		expect(tabSeasons(filterCardsByProvider(cards, 'tmdb'), 'seasons')).toEqual([]);
	});
});

describe('kindTabPanes', () => {
	const cards = buildSetCards(groups, true);

	it('shows posters and backdrops as one grid across every set', () => {
		const [posters] = kindTabPanes(cards, 'posters');
		expect(posters).toMatchObject({ key: 'tab:posters', kind: 'poster', card: null });
		expect(ids(posters.items)).toEqual(['p1', 'p2', 'p3', 'p4']);
		expect(ids(kindTabPanes(cards, 'backgrounds')[0].items)).toEqual(['b1', 'b2']);
		expect(kindTabPanes(filterCardsByProvider(cards, 'fanarttv'), 'posters')).toEqual([]);
	});

	it('shows season posters as one grid per season, or only the chosen season', () => {
		const panes = kindTabPanes(cards, 'seasons');
		expect(panes.map((pane) => [pane.key, pane.season, ids(pane.items)])).toEqual([
			['tab:seasons:1', 1, ['s1', 's3']],
			['tab:seasons:2', 2, ['s2']]
		]);
		expect(kindTabPanes(cards, 'seasons', 2).map((pane) => pane.season)).toEqual([2]);
	});

	it('shows title cards per set within a season', () => {
		const panes = kindTabPanes(cards, 'title_cards', 1);
		expect(panes).toHaveLength(1);
		expect(panes[0]).toMatchObject({
			key: 'tab:title_cards:mediux:10:1',
			kind: 'title_card',
			season: 1
		});
		expect(panes[0].card?.author).toBe('ana');
		expect(ids(panes[0].items)).toEqual(['t11', 't12']);
		expect(kindTabPanes(cards, 'title_cards').map((pane) => pane.season)).toEqual([1, 2]);
	});
});

describe('setDetailPanes', () => {
	it('walks a set as poster, backdrop, then each season’s poster and title cards', () => {
		const [card] = buildSetCards(groups, true);
		expect(setDetailPanes(card).map((pane) => [pane.key, ids(pane.items)])).toEqual([
			['set:mediux:10:poster', ['p1']],
			['set:mediux:10:background', ['b1']],
			['set:mediux:10:season:1', ['s1']],
			['set:mediux:10:title_card:1', ['t11', 't12']],
			['set:mediux:10:season:2', ['s2']],
			['set:mediux:10:title_card:2', ['t21']]
		]);
	});

	it('skips kinds the set does not have', () => {
		const card = buildSetCards(groups, true)[1];
		expect(setDetailPanes(card).map((pane) => pane.kind)).toEqual(['poster', 'season']);
	});
});
