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
function titleStyle(candidates: readonly StyleCandidate[]): ArtworkStyle | null {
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
 * titles. A favourite with only a film or two must not break up a matching series. Every
 * title in the franchise gets the same order, so picking each one separately still ends up
 * with matching posters.
 */
export function rankFranchiseStyles(
	candidates: readonly FranchiseCandidate[],
	pickedIds: ReadonlySet<number>,
	favourites?: ReadonlySet<string>
): ArtworkStyle[] {
	const franchiseSize = new Set(
		candidates.filter(({ kind }) => kind === 'poster').map(({ mediaItemId }) => mediaItemId)
	).size;
	const describe = (group: readonly FranchiseCandidate[]) => {
		const posters = group.filter((candidate) => candidate.kind === 'poster');
		const titles = new Map<number, number>();
		for (const { mediaItemId, score } of posters) {
			titles.set(mediaItemId, Math.max(titles.get(mediaItemId) ?? 0, score ?? 0));
		}
		return {
			picked: new Set(posters.filter(({ id }) => pickedIds.has(id)).map((c) => c.mediaItemId)).size,
			favourite: isFavourite(group[0], favourites) && titles.size * 2 >= franchiseSize,
			titles: titles.size,
			score: average([...titles.values()])
		};
	};
	type Description = ReturnType<typeof describe>;
	const compare = (a: Description, b: Description) =>
		b.picked - a.picked ||
		Number(b.favourite) - Number(a.favourite) ||
		b.titles - a.titles ||
		b.score - a.score;

	return [...groupByStyle(candidates, 'creator')]
		.map(([creator, group]) => ({ creator, group, ...describe(group) }))
		.filter(({ picked, titles }) => picked > 0 || titles > 1)
		.sort((a, b) => compare(a, b) || a.creator.localeCompare(b.creator))
		.slice(0, MAX_FRANCHISE_STYLES)
		.map(({ creator, group }) => {
			const [set] = [...groupByStyle(group, 'set')]
				.map(([key, members]) => ({ key, ...describe(members) }))
				.sort((a, b) => compare(a, b) || a.key.localeCompare(b.key));
			return { creator, set: set.key };
		});
}

/**
 * The style suggestions for one title should follow: what is already picked for it,
 * then its franchise's best style that offers it a poster, then a favourite creator's
 * best set, then its own best set.
 */
export function chooseStyle(
	candidates: readonly StyleCandidate[],
	options: {
		/** Already picked candidates of this title, most important first. */
		picked?: readonly (number | null | undefined)[];
		franchise?: readonly ArtworkStyle[];
		/** Names from `creatorName`. */
		favourites?: ReadonlySet<string>;
	} = {}
): ArtworkStyle | null {
	for (const id of options.picked ?? []) {
		const pick = id == null ? undefined : candidates.find((candidate) => candidate.id === id);
		const style = pick && styleOf(pick);
		if (style) return style;
	}
	const posters = candidates.filter((candidate) => candidate.kind === 'poster');
	for (const style of options.franchise ?? []) {
		if (posters.some((candidate) => styleTier(candidate, style) < 2)) return style;
	}
	// Without a poster of theirs the title would only match in part, so they do not lead.
	const withPoster = new Set(
		posters
			.filter((candidate) => isFavourite(candidate, options.favourites))
			.map((candidate) => styleOf(candidate)?.creator)
	);
	const favourite = titleStyle(
		candidates.filter((candidate) => withPoster.has(styleOf(candidate)?.creator))
	);
	return favourite ?? titleStyle(candidates);
}
