/**
 * Picks one artwork style (a creator's set) to follow across every slot of a title,
 * and across the titles of a franchise, so suggestions look like they belong together.
 * Pure and client-safe: the item page, Review and bulk apply all use the same rules.
 */

export interface StyleCandidate {
	id: number;
	provider: string;
	setId: string;
	setAuthor: string | null;
	kind: 'poster' | 'background' | 'season' | 'title_card';
	season: number | null;
	episode: number | null;
	score: number | null;
}

export interface FranchiseCandidate extends StyleCandidate {
	mediaItemId: number;
}

export interface ArtworkStyle {
	/** Identifies the creator, or the set when no creator is credited. */
	creator: string;
	/** The creator's set to prefer; their other sets are the next best match. */
	set: string;
}

export interface FranchiseStyle extends ArtworkStyle {
	/** Titles that already use this creator's posters. */
	pickedFor: number[];
	/** Titles of the franchise this creator has a poster for, out of `of`. */
	titles: number;
	of: number;
}

/** Set ids that only name the provider and say nothing about how artwork looks. */
const GENERIC_SET_IDS = new Set(['tmdb', 'fanarttv', 'theposterdb', 'unknown', 'default']);
/** Styles worth remembering per franchise; later ones cover hardly any titles. */
const MAX_FRANCHISE_STYLES = 20;

/** A creator's name in the form used to compare it. */
export function creatorName(author: string): string {
	return author.trim().normalize('NFKC').toLowerCase();
}

function isFavourite(
	candidate: Pick<StyleCandidate, 'setAuthor'>,
	favourites: ReadonlySet<string> | undefined
): boolean {
	return Boolean(candidate.setAuthor && favourites?.has(creatorName(candidate.setAuthor)));
}

/** Picking a creator for this many titles puts them on a par with a favourite. */
const REGULAR_CREATOR_TITLES = 3;

/** The style of one candidate, or null when nothing ties it to other artwork. */
export function styleOf(
	candidate: Pick<StyleCandidate, 'provider' | 'setId' | 'setAuthor'>
): ArtworkStyle | null {
	const author = candidate.setAuthor ? creatorName(candidate.setAuthor) : '';
	const setId = candidate.setId.trim();
	const generic = !setId || GENERIC_SET_IDS.has(setId.toLowerCase());
	if (!author && generic) return null;
	const set = JSON.stringify([candidate.provider, 'set', generic ? author : setId]);
	return { creator: author ? JSON.stringify([candidate.provider, 'by', author]) : set, set };
}

/** 0 for the same set, 1 for another set by the same creator, 2 for anything else. */
export function styleTier(
	candidate: Pick<StyleCandidate, 'provider' | 'setId' | 'setAuthor'>,
	style: ArtworkStyle | null
): 0 | 1 | 2 {
	const own = style && styleOf(candidate);
	if (!own) return 2;
	return own.set === style.set ? 0 : own.creator === style.creator ? 1 : 2;
}

function slotOf(candidate: StyleCandidate): string {
	return `${candidate.kind}:${candidate.season ?? ''}:${candidate.episode ?? ''}`;
}

/** Best score per slot, which is what following a group of candidates would yield. */
function bestPerSlot(candidates: readonly StyleCandidate[]) {
	const slots = new Map<string, { kind: StyleCandidate['kind']; score: number }>();
	for (const candidate of candidates) {
		const key = slotOf(candidate);
		const score = candidate.score ?? 0;
		const best = slots.get(key);
		if (!best || score > best.score) slots.set(key, { kind: candidate.kind, score });
	}
	return [...slots.values()];
}

function average(values: number[]): number {
	return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

/** Relative importance of each kind when judging how much of a title a set covers. */
const KIND_WEIGHT: Record<StyleCandidate['kind'], number> = {
	poster: 1,
	season: 1,
	background: 0.5,
	title_card: 0.5
};

interface Rank {
	coverage: number;
	score: number;
}

function better(a: Rank, b: Rank | null): boolean {
	if (!b) return true;
	const difference = a.coverage - b.coverage;
	return Math.abs(difference) > 1e-9 ? difference > 0 : a.score > b.score;
}

function groupByStyle<T extends StyleCandidate>(
	candidates: readonly T[],
	key: 'creator' | 'set'
): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const candidate of candidates) {
		const style = styleOf(candidate);
		if (!style) continue;
		const group = groups.get(style[key]);
		if (group) group.push(candidate);
		else groups.set(style[key], [candidate]);
	}
	return groups;
}

/** The creator, and their set, that dresses the largest share of a single title. */
export function titleStyle(candidates: readonly StyleCandidate[]): ArtworkStyle | null {
	const available = new Map<StyleCandidate['kind'], number>();
	for (const { kind } of bestPerSlot(candidates)) {
		available.set(kind, (available.get(kind) ?? 0) + 1);
	}
	const rank = (group: readonly StyleCandidate[]): Rank => {
		const slots = bestPerSlot(group);
		return {
			// A share per kind, so a hundred title cards cannot outvote the poster.
			coverage: slots.reduce(
				(total, { kind }) => total + KIND_WEIGHT[kind] / (available.get(kind) ?? 1),
				0
			),
			score: average(slots.map((slot) => slot.score))
		};
	};
	const pick = (groups: Map<string, StyleCandidate[]>) => {
		let winner: { key: string; group: StyleCandidate[]; rank: Rank } | null = null;
		for (const [key, group] of groups) {
			const candidateRank = rank(group);
			if (better(candidateRank, winner?.rank ?? null)) winner = { key, group, rank: candidateRank };
		}
		return winner;
	};
	const creator = pick(groupByStyle(candidates, 'creator'));
	const set = creator && pick(groupByStyle(creator.group, 'set'));
	return creator && set ? { creator: creator.key, set: set.key } : null;
}

/**
 * Styles that span a franchise, best first: those already picked for one of its titles,
 * then favourite creators covering at least half of it, then those covering the most
 * titles. A creator picked often counts as a favourite. One with only a film or two must not break up a matching series. Every
 * title in the franchise gets the same order, so picking each one separately still ends up
 * with matching posters.
 */
export function rankFranchiseStyles(
	candidates: readonly FranchiseCandidate[],
	pickedIds: ReadonlySet<number>,
	favourites?: ReadonlySet<string>,
	taste: {
		/** Titles each creator's posters were picked for, by `creatorName`. */
		habits?: ReadonlyMap<string, number>;
		/** Who made the poster last picked for a title, whichever provider it came from. */
		creators?: ReadonlyMap<number, string>;
	} = {}
): FranchiseStyle[] {
	const franchiseSize = new Set(
		candidates.filter(({ kind }) => kind === 'poster').map(({ mediaItemId }) => mediaItemId)
	).size;
	const describe = (group: readonly FranchiseCandidate[]) => {
		const posters = group.filter((candidate) => candidate.kind === 'poster');
		const titles = new Map<number, number>();
		for (const { mediaItemId, score } of posters) {
			titles.set(mediaItemId, Math.max(titles.get(mediaItemId) ?? 0, score ?? 0));
		}
		const name = group[0].setAuthor ? creatorName(group[0].setAuthor) : null;
		const habit = (name && taste.habits?.get(name)) || 0;
		const pickedFor = new Set(
			posters.filter(({ id }) => pickedIds.has(id)).map((candidate) => candidate.mediaItemId)
		);
		if (name)
			for (const [id, creator] of taste.creators ?? []) if (creator === name) pickedFor.add(id);
		return {
			pickedFor: [...pickedFor],
			picked: pickedFor.size,
			favourite:
				(isFavourite(group[0], favourites) || habit >= REGULAR_CREATOR_TITLES) &&
				titles.size * 2 >= franchiseSize,
			habit,
			titles: titles.size,
			score: average([...titles.values()])
		};
	};
	type Description = ReturnType<typeof describe>;
	const compare = (a: Description, b: Description) =>
		b.picked - a.picked ||
		Number(b.favourite) - Number(a.favourite) ||
		b.titles - a.titles ||
		b.habit - a.habit ||
		b.score - a.score;

	return [...groupByStyle(candidates, 'creator')]
		.map(([creator, group]) => ({ creator, group, ...describe(group) }))
		.filter(({ picked, titles }) => picked > 0 || titles > 1)
		.sort((a, b) => compare(a, b) || a.creator.localeCompare(b.creator))
		.slice(0, MAX_FRANCHISE_STYLES)
		.map(({ creator, group, pickedFor, titles }) => {
			const [set] = [...groupByStyle(group, 'set')]
				.map(([key, members]) => ({ key, ...describe(members) }))
				.sort((a, b) => compare(a, b) || a.key.localeCompare(b.key));
			return { creator, set: set.key, pickedFor, titles, of: franchiseSize };
		});
}
