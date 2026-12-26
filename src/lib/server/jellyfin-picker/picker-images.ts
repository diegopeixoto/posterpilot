import {
	creatorName,
	styleTier,
	type ArtworkStyle,
	type StyleCandidate
} from '$lib/posters/matching-style';
import { isRetiredArtworkUrl } from '$lib/posters/retired-links';
import { providerLabel } from '$lib/provider-label';

export interface PickerCandidate extends StyleCandidate {
	url: string;
	language: string | null;
	width: number | null;
	height: number | null;
}

export interface PickerImage {
	id: number;
	type: 'Primary' | 'Backdrop';
	label: string;
	language: string | null;
	width: number | null;
	height: number | null;
}

/** Jellyfin has its own TMDB and Fanart.tv sources; these are the ones it lacks. */
const PROVIDERS = new Set(['mediux', 'theposterdb']);

/** Jellyfin puts this text into its page as HTML, and creators choose their own names. */
function plainText(value: string): string {
	return value.replace(/[<>&"'`]/g, '').trim();
}

/**
 * What Jellyfin's image picker offers for one title, season or episode, best first: the
 * style its franchise or own picks follow, then the shortlist, then favourite creators.
 */
export function pickerImages(
	candidates: readonly PickerCandidate[],
	slot: { season: number | null; episode: number | null },
	style: ArtworkStyle | null,
	favourites: ReadonlySet<string>,
	/** Shortlisted posters, best first. */
	shortlist: readonly number[] = []
): PickerImage[] {
	const place = new Map(shortlist.map((id, index) => [id, index]));
	const placeOf = ({ id }: PickerCandidate) => place.get(id) ?? shortlist.length;
	const kinds =
		slot.season === null
			? ['poster', 'background']
			: [slot.episode === null ? 'season' : 'title_card'];
	const isFavourite = (candidate: PickerCandidate) =>
		Boolean(candidate.setAuthor && favourites.has(creatorName(candidate.setAuthor)));
	return candidates
		.filter(
			(candidate) =>
				PROVIDERS.has(candidate.provider) &&
				kinds.includes(candidate.kind) &&
				candidate.season === slot.season &&
				candidate.episode === slot.episode &&
				!isRetiredArtworkUrl(candidate.url)
		)
		.sort(
			(a, b) =>
				styleTier(a, style) - styleTier(b, style) ||
				placeOf(a) - placeOf(b) ||
				Number(isFavourite(b)) - Number(isFavourite(a)) ||
				(b.score ?? 0) - (a.score ?? 0) ||
				a.id - b.id
		)
		.map((candidate) => ({
			id: candidate.id,
			type: candidate.kind === 'background' ? 'Backdrop' : 'Primary',
			label: [
				(isFavourite(candidate) ? '★ ' : '') + plainText(candidate.setAuthor ?? ''),
				providerLabel(candidate.provider)
			]
				.filter(Boolean)
				.join(' · '),
			// Jellyfin sorts English first, which would undo the order above.
			language: candidate.language === 'en' ? null : candidate.language,
			width: candidate.width,
			height: candidate.height
		}));
}
