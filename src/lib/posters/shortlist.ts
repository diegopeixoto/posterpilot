/**
 * The few posters worth looking at first for a title, each with the reason it is there.
 * Artwork taste cannot be scored, so this only uses evidence: what was picked for related
 * titles, whose artwork gets picked in general, whole sets, and popularity. Pure and
 * client-safe: the title page, Review, Jellyfin's picker and bulk apply share these rules.
 */
import {
	creatorName,
	styleOf,
	styleTier,
	titleStyle,
	type ArtworkStyle,
	type FranchiseStyle,
	type StyleCandidate
} from './matching-style';
import { isRetiredArtworkUrl } from './retired-links';

export interface ShortlistCandidate extends StyleCandidate {
	url: string;
}

export type ShortlistReason =
	/** This creator's posters are on other titles of the same franchise. */
	| { kind: 'franchise'; titles: number }
	| { kind: 'favourite' }
	/** The user has put this creator's posters on this many titles. */
	| { kind: 'habit'; titles: number }
	/** This creator can dress this many of the franchise's titles alike. */
	| { kind: 'franchise_cover'; titles: number; of: number }
	/** The poster comes with matching artwork for the rest of the title. */
	| { kind: 'set'; background: boolean; seasons: number }
	| { kind: 'popular'; provider: string };

export interface ShortlistEntry<T> {
	candidate: T;
	reason: ShortlistReason;
}

export interface TasteInputs {
	franchise?: readonly FranchiseStyle[];
	/** Names from `creatorName`. */
	favourites?: ReadonlySet<string>;
	/** Titles each creator's posters were picked for, by `creatorName`. */
	habits?: ReadonlyMap<string, number>;
}

const SHORTLIST_SIZE = 5;
/** Leaves room for something new next to creators already used a lot. */
const MAX_PERSONAL = 4;
/** A creator used once says little about taste. */
const MIN_HABIT_TITLES = 2;
/** How far down a provider's own most-downloaded list still counts as popular. */
const POPULAR_DEPTH = 10;
/** The provider whose artwork is stored in the order it is downloaded most. */
const POPULARITY_PROVIDER = 'theposterdb';

const isRootPoster = (candidate: StyleCandidate) =>
	candidate.kind === 'poster' && candidate.season === null && candidate.episode === null;

const setIdOf = (candidate: StyleCandidate) =>
	JSON.stringify([candidate.provider, candidate.setId]);

export function shortlistPosters<T extends ShortlistCandidate>(
	candidates: readonly T[],
	mediaItemId: number,
	taste: TasteInputs = {}
): ShortlistEntry<T>[] {
	const usable = candidates.filter((candidate) => !isRetiredArtworkUrl(candidate.url));
	const posters = usable.filter(isRootPoster).sort((a, b) => a.id - b.id);
	const byCreator = Map.groupBy(
		posters.filter((candidate) => candidate.setAuthor?.trim()),
		(candidate) => creatorName(candidate.setAuthor as string)
	);
	const setSizes = new Map<string, number>();
	for (const candidate of usable) {
		const key = setIdOf(candidate);
		setSizes.set(key, (setSizes.get(key) ?? 0) + 1);
	}
	/** One poster per creator: the wanted style, then their fullest set, then most popular. */
	const bestOf = (creator: string, style: ArtworkStyle | null = null) =>
		(byCreator.get(creator) ?? []).toSorted(
			(a, b) =>
				styleTier(a, style) - styleTier(b, style) ||
				(setSizes.get(setIdOf(b)) ?? 0) - (setSizes.get(setIdOf(a)) ?? 0) ||
				a.id - b.id
		)[0];

	const entries = new Map<string, ShortlistEntry<T>>();
	const add = (creator: string, candidate: T | undefined, reason: ShortlistReason) => {
		if (candidate && !entries.has(creator)) entries.set(creator, { candidate, reason });
	};
	const personalReason = (creator: string): ShortlistReason | null => {
		if (taste.favourites?.has(creator)) return { kind: 'favourite' };
		const titles = taste.habits?.get(creator) ?? 0;
		return titles >= MIN_HABIT_TITLES ? { kind: 'habit', titles } : null;
	};

	// The franchise leads: every one of its titles gets the same first choice, so taking
	// them one at a time still ends up with matching posters.
	for (const style of taste.franchise ?? []) {
		const offered = posters.find((candidate) => styleTier(candidate, style) < 2);
		if (!offered?.setAuthor?.trim()) continue;
		const others = style.pickedFor.filter((id) => id !== mediaItemId).length;
		if (!others && style.titles * 2 < style.of) continue;
		const creator = creatorName(offered.setAuthor);
		add(
			creator,
			bestOf(creator, style),
			others
				? { kind: 'franchise', titles: others }
				: (personalReason(creator) ?? {
						kind: 'franchise_cover',
						titles: style.titles,
						of: style.of
					})
		);
		break;
	}

	const personal = [...byCreator.keys()]
		.flatMap((creator) => {
			const reason = personalReason(creator);
			return reason ? [{ creator, reason }] : [];
		})
		.sort(
			(a, b) =>
				Number(b.reason.kind === 'favourite') - Number(a.reason.kind === 'favourite') ||
				(taste.habits?.get(b.creator) ?? 0) - (taste.habits?.get(a.creator) ?? 0) ||
				a.creator.localeCompare(b.creator)
		);
	for (const { creator, reason } of personal) {
		if (entries.size >= MAX_PERSONAL) break;
		add(creator, bestOf(creator), reason);
	}

	// The fullest set, when it really brings more than the poster.
	const fullest = titleStyle(
		usable.filter(({ setAuthor }) => setAuthor && byCreator.has(creatorName(setAuthor)))
	);
	const lead = fullest && posters.find((candidate) => styleTier(candidate, fullest) === 0);
	if (fullest && lead?.setAuthor?.trim()) {
		const set = usable.filter((candidate) => styleTier(candidate, fullest) === 0);
		const background = set.some(({ kind }) => kind === 'background');
		const seasons = new Set(
			set.filter(({ kind }) => kind === 'season').map((candidate) => candidate.season)
		).size;
		if (background || seasons) {
			add(creatorName(lead.setAuthor), lead, { kind: 'set', background, seasons });
		}
	}

	const popular = posters
		.filter((candidate) => candidate.provider === POPULARITY_PROVIDER)
		.slice(0, POPULAR_DEPTH);
	for (const candidate of popular) {
		if (entries.size >= SHORTLIST_SIZE) break;
		if (!candidate.setAuthor?.trim()) continue;
		add(creatorName(candidate.setAuthor), candidate, {
			kind: 'popular',
			provider: candidate.provider
		});
	}
	return [...entries.values()].slice(0, SHORTLIST_SIZE);
}

/**
 * The style the rest of a title's artwork should follow: its own picks (most important
 * first), else the first shortlisted poster. Null when nothing gives a real reason.
 */
export function suggestedStyle(
	candidates: readonly StyleCandidate[],
	picked: readonly (number | null | undefined)[],
	shortlist: readonly ShortlistEntry<StyleCandidate>[]
): ArtworkStyle | null {
	for (const id of picked) {
		const pick = id == null ? undefined : candidates.find((candidate) => candidate.id === id);
		const style = pick && styleOf(pick);
		if (style) return style;
	}
	return shortlist[0] ? styleOf(shortlist[0].candidate) : null;
}

/** As `suggestedStyle`, for callers that must choose something: falls back to the best set. */
export function chooseStyle(
	candidates: readonly ShortlistCandidate[],
	mediaItemId: number,
	options: TasteInputs & { picked?: readonly (number | null | undefined)[] } = {}
): ArtworkStyle | null {
	return (
		suggestedStyle(
			candidates,
			options.picked ?? [],
			shortlistPosters(candidates, mediaItemId, options)
		) ?? titleStyle(candidates.filter((candidate) => !isRetiredArtworkUrl(candidate.url)))
	);
}
