/**
 * Pure model behind the item page's artwork browser: one tab per kind of artwork
 * (sets, posters, backdrops, season posters, title cards) instead of a tree of
 * provider → set → season sections that each had to be opened by hand.
 *
 * Everything here is derived from the provider groups the page already has, after
 * the language filter. No framework or `$env` imports, so it is unit-tested directly;
 * the `.svelte` view owns state (active tab, open set, disclosure limits) and markup.
 */

import { groupSetArtwork, type ArtworkLike, type SetGroups } from './season-groups';

export const ARTWORK_TABS = ['sets', 'posters', 'backgrounds', 'seasons', 'title_cards'] as const;
export type ArtworkTab = (typeof ARTWORK_TABS)[number];

/** Filter value meaning "every provider". */
export const ALL_PROVIDERS = 'all';

export interface TabSourceSet<T> {
	setId: string;
	author: string | null;
	candidates: T[];
}

export interface TabSourceGroup<T> {
	provider: string;
	sets: TabSourceSet<T>[];
}

export interface SetCardCounts {
	posters: number;
	backgrounds: number;
	/** Seasons this set has a poster for. */
	seasons: number;
	titleCards: number;
}

/** One set, ready to draw as a card: its artwork regrouped, counted, and sampled. */
export interface SetCard<T> {
	/** Unique across providers; two providers may reuse a set id. */
	key: string;
	provider: string;
	setId: string;
	author: string | null;
	groups: SetGroups<T>;
	counts: SetCardCounts;
	/** Every artwork in the set that maps to a slot. */
	total: number;
	/** Up to four pieces that show what the set looks like, most telling first. */
	mosaic: T[];
}

export function setCardKey(provider: string, setId: string): string {
	return `${provider}:${setId}`;
}

/**
 * Pick up to `limit` pieces that summarize a set: its poster, its backdrop, then
 * season posters, then title cards — one of each before a second of any, so a set
 * that covers everything shows that it does.
 */
export function mosaicTiles<T>(groups: SetGroups<T>, limit = 4): T[] {
	const lanes: T[][] = [
		groups.posters,
		groups.backgrounds,
		groups.seasons.flatMap((season) => season.posters),
		groups.seasons.flatMap((season) => season.titleCards)
	];
	const picked: T[] = [];
	for (let round = 0; picked.length < limit; round += 1) {
		let took = false;
		for (const lane of lanes) {
			if (picked.length >= limit) break;
			if (lane[round] !== undefined) {
				picked.push(lane[round]);
				took = true;
			}
		}
		if (!took) break;
	}
	return picked;
}

/** Posters and season posters are portrait; backdrops and title cards are wide. */
export function isPortraitArtwork(kind: ArtworkLike['kind']): boolean {
	return kind === 'poster' || kind === 'season';
}

/**
 * Lay a mosaic out in rows. Portrait-only mosaics stay on one row, since stacking
 * posters makes a card far taller than its neighbours; anything with a wide image
 * splits into two rows so each piece keeps a readable size.
 */
export function mosaicRows<T extends ArtworkLike>(tiles: T[]): T[][] {
	if (tiles.length === 0) return [];
	if (tiles.length <= 2 || tiles.every((tile) => isPortraitArtwork(tile.kind))) return [tiles];
	return [tiles.slice(0, 2), tiles.slice(2)];
}

/**
 * Flatten provider groups into set cards, keeping provider order and each provider's
 * set order (newest first). A movie has no seasons, so season artwork a provider
 * returned for it is left out of the counts and the mosaic.
 */
export function buildSetCards<T extends ArtworkLike>(
	groups: TabSourceGroup<T>[],
	isShow: boolean
): SetCard<T>[] {
	const cards: SetCard<T>[] = [];
	for (const group of groups) {
		for (const set of group.sets) {
			const grouped = groupSetArtwork(set.candidates);
			const artwork: SetGroups<T> = isShow ? grouped : { ...grouped, seasons: [] };
			const counts: SetCardCounts = {
				posters: artwork.posters.length,
				backgrounds: artwork.backgrounds.length,
				seasons: artwork.seasons.filter((season) => season.posters.length > 0).length,
				titleCards: artwork.seasons.reduce((sum, season) => sum + season.titleCards.length, 0)
			};
			const total =
				counts.posters +
				counts.backgrounds +
				artwork.seasons.reduce((sum, season) => sum + season.posters.length, 0) +
				counts.titleCards;
			if (total === 0) continue;
			cards.push({
				key: setCardKey(group.provider, set.setId),
				provider: group.provider,
				setId: set.setId,
				author: set.author,
				groups: artwork,
				counts,
				total,
				mosaic: mosaicTiles(artwork)
			});
		}
	}
	return cards;
}

/** Cards of one provider, or all of them. */
export function filterCardsByProvider<T>(cards: SetCard<T>[], provider: string): SetCard<T>[] {
	return provider === ALL_PROVIDERS ? cards : cards.filter((card) => card.provider === provider);
}

/** How many cards each provider has, in first-seen order. */
export function providerCounts<T>(cards: SetCard<T>[]): Array<{ provider: string; sets: number }> {
	const counts = new Map<string, number>();
	for (const card of cards) counts.set(card.provider, (counts.get(card.provider) ?? 0) + 1);
	return [...counts].map(([provider, sets]) => ({ provider, sets }));
}

/** What each tab would show: sets, or pieces of artwork of that kind. */
export function artworkTabCounts<T>(cards: SetCard<T>[]): Record<ArtworkTab, number> {
	const counts: Record<ArtworkTab, number> = {
		sets: cards.length,
		posters: 0,
		backgrounds: 0,
		seasons: 0,
		title_cards: 0
	};
	for (const card of cards) {
		counts.posters += card.counts.posters;
		counts.backgrounds += card.counts.backgrounds;
		counts.seasons += card.groups.seasons.reduce((sum, season) => sum + season.posters.length, 0);
		counts.title_cards += card.counts.titleCards;
	}
	return counts;
}

/**
 * The tab to open on. Sets come first when at least one set bundles several pieces —
 * that is when choosing by set saves work. A title whose providers only returned
 * single images opens straight on its posters.
 */
export function defaultArtworkTab<T>(cards: SetCard<T>[]): ArtworkTab {
	if (cards.some((card) => card.total > 1)) return 'sets';
	const counts = artworkTabCounts(cards);
	return ARTWORK_TABS.find((tab) => tab !== 'sets' && counts[tab] > 0) ?? 'sets';
}

/** Keep `tab` while it has something to show; otherwise fall back to the default. */
export function resolveArtworkTab<T>(tab: ArtworkTab | null, cards: SetCard<T>[]): ArtworkTab {
	if (tab && artworkTabCounts(cards)[tab] > 0) return tab;
	return defaultArtworkTab(cards);
}

/** Season numbers that have artwork of the tab's kind, ascending. */
export function tabSeasons<T>(cards: SetCard<T>[], tab: 'seasons' | 'title_cards'): number[] {
	const seasons = new Set<number>();
	for (const card of cards) {
		for (const season of card.groups.seasons) {
			const pieces = tab === 'seasons' ? season.posters : season.titleCards;
			if (pieces.length > 0) seasons.add(season.season);
		}
	}
	return [...seasons].sort((a, b) => a - b);
}

export type PaneKind = 'poster' | 'background' | 'season' | 'title_card';

/** One grid of tiles on screen. `key` is stable, so it also keys disclosure limits. */
export interface ArtworkPane<T> {
	key: string;
	kind: PaneKind;
	season: number | null;
	/** Set whose artwork this is, when the pane belongs to a single set. */
	card: SetCard<T> | null;
	items: T[];
}

/**
 * The grids a kind tab shows. Posters and backdrops are one grid each across every
 * set. Season posters are one grid per season. Title cards are one grid per set for
 * the chosen season, because an episode's card only makes sense next to its set's
 * other episodes. `season` null means every season.
 */
export function kindTabPanes<T>(
	cards: SetCard<T>[],
	tab: Exclude<ArtworkTab, 'sets'>,
	season: number | null = null
): ArtworkPane<T>[] {
	if (tab === 'posters' || tab === 'backgrounds') {
		const kind: PaneKind = tab === 'posters' ? 'poster' : 'background';
		const items = cards.flatMap((card) =>
			tab === 'posters' ? card.groups.posters : card.groups.backgrounds
		);
		return items.length ? [{ key: `tab:${tab}`, kind, season: null, card: null, items }] : [];
	}
	const seasons = tabSeasons(cards, tab).filter((n) => season === null || n === season);
	const panes: ArtworkPane<T>[] = [];
	for (const number of seasons) {
		if (tab === 'seasons') {
			const items = cards.flatMap(
				(card) => card.groups.seasons.find((s) => s.season === number)?.posters ?? []
			);
			panes.push({
				key: `tab:seasons:${number}`,
				kind: 'season',
				season: number,
				card: null,
				items
			});
			continue;
		}
		for (const card of cards) {
			const items = card.groups.seasons.find((s) => s.season === number)?.titleCards ?? [];
			if (items.length === 0) continue;
			panes.push({
				key: `tab:title_cards:${card.key}:${number}`,
				kind: 'title_card',
				season: number,
				card,
				items
			});
		}
	}
	return panes;
}

/** The grids of one open set: poster, backdrop, then each season's poster and title cards. */
export function setDetailPanes<T>(card: SetCard<T>): ArtworkPane<T>[] {
	const panes: ArtworkPane<T>[] = [];
	const push = (kind: PaneKind, season: number | null, items: T[]) => {
		if (items.length === 0) return;
		panes.push({
			key: `set:${card.key}:${kind}${season === null ? '' : `:${season}`}`,
			kind,
			season,
			card,
			items
		});
	};
	push('poster', null, card.groups.posters);
	push('background', null, card.groups.backgrounds);
	for (const season of card.groups.seasons) {
		push('season', season.season, season.posters);
		push('title_card', season.season, season.titleCards);
	}
	return panes;
}
