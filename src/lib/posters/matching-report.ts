import { creatorName, styleOf, type StyleCandidate } from './matching-style';

/** One poster position in a group: a film of a franchise, or a show's cover or season. */
export interface MatchingSlot {
	key: string;
	/** Key from `creatorKey` of what is picked now; null when it was not picked here. */
	picked: string | null;
}

export interface MatchingCandidate extends StyleCandidate {
	slot: string;
	url: string;
	previewUrl: string | null;
}

export interface MatchingOption {
	key: string;
	/** Null for a set nobody is credited for. */
	author: string | null;
	setId: string;
	provider: string;
	favourite: boolean;
	/** Best candidate id per slot this creator has a poster for. */
	picks: Map<string, MatchingCandidate>;
}

const MAX_OPTIONS = 4;

/** One creator, on whichever site they publish; an uncredited set stands for itself. */
export function creatorKey(
	candidate: Pick<StyleCandidate, 'provider' | 'setId' | 'setAuthor'>
): string | null {
	const author = candidate.setAuthor ? creatorName(candidate.setAuthor) : '';
	return author ? `by:${author}` : (styleOf(candidate)?.set ?? null);
}

/** How many slots already share one creator. */
export function matchingSlots(slots: readonly MatchingSlot[]): number {
	const counts = new Map<string, number>();
	for (const { picked } of slots) if (picked) counts.set(picked, (counts.get(picked) ?? 0) + 1);
	return Math.max(0, ...counts.values());
}

/** Per slot, the creator's biggest set first, so a franchise uses one of their designs. */
function picksOf(candidates: readonly MatchingCandidate[]): Map<string, MatchingCandidate> {
	const setSlots = new Map<string, Set<string>>();
	const setKey = (candidate: MatchingCandidate) => `${candidate.provider}:${candidate.setId}`;
	for (const candidate of candidates) {
		const slots = setSlots.get(setKey(candidate)) ?? new Set();
		setSlots.set(setKey(candidate), slots.add(candidate.slot));
	}
	const picks = new Map<string, MatchingCandidate>();
	for (const candidate of candidates) {
		const best = picks.get(candidate.slot);
		const lead = best
			? setSlots.get(setKey(candidate))!.size - setSlots.get(setKey(best))!.size
			: 1;
		if (lead > 0 || (lead === 0 && (candidate.score ?? 0) > (best!.score ?? 0))) {
			picks.set(candidate.slot, candidate);
		}
	}
	return picks;
}

/**
 * Creators who would make a group match better than it does now, best first: a favourite
 * covering at least half of it, then the widest cover, then whoever is already used most.
 */
export function matchingOptions(
	slots: readonly MatchingSlot[],
	candidates: readonly MatchingCandidate[],
	favourites: ReadonlySet<string>
): MatchingOption[] {
	const matching = matchingSlots(slots);
	const known = new Set(slots.map((slot) => slot.key));
	const groups = Map.groupBy(
		candidates.filter((candidate) => known.has(candidate.slot)),
		creatorKey
	);
	const options: (MatchingOption & { leads: boolean; used: number })[] = [];
	for (const [key, group] of groups) {
		if (key === null) continue;
		const picks = picksOf(group);
		if (picks.size < 2 || picks.size <= matching) continue;
		const author = group[0].setAuthor?.trim() ?? '';
		const favourite = author !== '' && favourites.has(creatorName(author));
		options.push({
			key,
			author: author || null,
			setId: group[0].setId,
			provider: group[0].provider,
			favourite,
			picks,
			leads: favourite && picks.size * 2 >= slots.length,
			used: slots.filter((slot) => slot.picked === key).length
		});
	}
	return options
		.sort(
			(a, b) =>
				Number(b.leads) - Number(a.leads) ||
				b.picks.size - a.picks.size ||
				b.used - a.used ||
				a.key.localeCompare(b.key)
		)
		.slice(0, MAX_OPTIONS)
		.map(({ key, author, setId, provider, favourite, picks }) => ({
			key,
			author,
			setId,
			provider,
			favourite,
			picks
		}));
}
