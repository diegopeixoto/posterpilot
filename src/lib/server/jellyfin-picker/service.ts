import { and, eq, isNull } from 'drizzle-orm';
import { shortlistPosters, suggestedStyle } from '$lib/posters/shortlist';
import { isRetiredArtworkUrl } from '$lib/posters/retired-links';
import { findEquivalentStagedArtworkCandidate } from '$lib/posters/selection-match';
import { preflightServerArtwork } from '$lib/server/artwork-revisions/apply-coordinator';
import { resolveConfig } from '$lib/server/config';
import { db } from '$lib/server/db';
import { mediaItems, posterCandidates, type MediaItem } from '$lib/server/db/schema';
import { logEvent } from '$lib/server/events';
import { loadTaste } from '$lib/server/posters/taste';
import { loadFranchiseStyles } from '$lib/server/posters/franchise-styles';
import { fetchThePosterDbOriginal } from '$lib/server/posters/providers/theposterdb-original';
import { discoverForItem, selectCandidate, selectChild } from '$lib/server/posters/service';
import { getActiveServerInstance } from '$lib/server/server-instances';
import { pickerImages, type PickerImage } from './picker-images';
import { recordJellyfinPick } from './picks';
import { searchNeeded } from './search-needed';

/** Jellyfin's page waits for this; whatever was found by then is shown. */
const SEARCH_WAIT_MS = 25_000;
const searches = new Map<number, Promise<unknown>>();

const activeCandidates = (mediaItemId: number) =>
	db
		.select()
		.from(posterCandidates)
		.where(and(eq(posterCandidates.mediaItemId, mediaItemId), eq(posterCandidates.active, true)));

/** Search a title Jellyfin asks about if that never happened, or only on MediUX's old site. */
async function ensureSearched(item: MediaItem): Promise<void> {
	let search = searches.get(item.id);
	if (!search) {
		const outdated = (await activeCandidates(item.id)).some(({ url }) => isRetiredArtworkUrl(url));
		if (!searchNeeded(item, outdated)) return;
		search = searches.get(item.id);
	}
	if (!search) {
		search = resolveConfig()
			.then((config) => discoverForItem(item, config))
			.catch((error) =>
				logEvent('warn', 'discover', `Search for Jellyfin's picker failed for item ${item.id}`, {
					mediaItemId: item.id,
					error: error instanceof Error ? error.message : String(error)
				})
			)
			.finally(() => searches.delete(item.id));
		searches.set(item.id, search);
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		search,
		new Promise((resolve) => (timer = setTimeout(resolve, SEARCH_WAIT_MS)))
	]);
	clearTimeout(timer);
}

/** Images for a movie, show, season or episode, by Jellyfin's id of the movie or show. */
export async function listPickerImages(
	jellyfinId: string,
	slot: { season: number | null; episode: number | null }
): Promise<PickerImage[]> {
	const server = await getActiveServerInstance();
	// The ids in these requests are Jellyfin's, so they mean nothing on another server.
	if (!server || server.type !== 'jellyfin') return [];
	const [item] = await db
		.select()
		.from(mediaItems)
		.where(
			and(
				eq(mediaItems.serverInstanceId, server.id),
				eq(mediaItems.ratingKey, jellyfinId),
				isNull(mediaItems.sourceRemovedAt)
			)
		)
		.limit(1);
	if (!item?.resolved) return [];
	await ensureSearched(item);
	const [candidates, taste] = await Promise.all([
		activeCandidates(item.id),
		loadTaste(db, server.id)
	]);
	const franchises = await loadFranchiseStyles(db, server.id, [item.id], taste);
	// Every search gives candidates new ids, so the saved id alone may point nowhere.
	const picked = findEquivalentStagedArtworkCandidate(
		candidates.filter(({ kind }) => kind === 'poster'),
		{
			url: item.selectedPosterUrl,
			candidateId: item.selectedPosterCandidateId,
			provider: item.selectedPosterProvider
		}
	);
	const shortlist = shortlistPosters(candidates, item.id, {
		...taste,
		franchise: franchises.get(item.id)
	});
	return pickerImages(
		candidates,
		slot,
		suggestedStyle(candidates, [picked?.id], shortlist),
		taste.favourites,
		shortlist.map(({ candidate }) => candidate.id)
	);
}

export async function findPickerCandidate(id: number) {
	const [candidate] = await db
		.select()
		.from(posterCandidates)
		.where(eq(posterCandidates.id, id))
		.limit(1);
	return candidate ?? null;
}
type Candidate = NonNullable<Awaited<ReturnType<typeof findPickerCandidate>>>;

/** The full-size file for a candidate Jellyfin is about to save. */
export async function downloadPick(candidate: Candidate) {
	const original = await fetchThePosterDbOriginal(candidate, await resolveConfig()).catch(
		async (error) => {
			await logEvent(
				'warn',
				'apply',
				'ThePosterDB full-size download failed; Jellyfin got the smaller preview instead',
				{ error: error instanceof Error ? error.message : String(error) }
			);
			return null;
		}
	);
	return original ?? preflightServerArtwork(candidate.url, candidate.provider);
}

/**
 * Make PosterPilot's own pick follow the one made in Jellyfin. Best effort: Jellyfin is
 * waiting for its image, and a search finishing just now can have replaced the candidate.
 */
export async function rememberPick(candidate: Candidate): Promise<void> {
	try {
		await storePick(candidate);
	} catch (error) {
		await logEvent('warn', 'apply', 'A pick made in Jellyfin could not be remembered', {
			mediaItemId: candidate.mediaItemId,
			error: error instanceof Error ? error.message : String(error)
		});
	}
}

async function storePick(candidate: Candidate): Promise<void> {
	const { serverInstanceId, mediaItemId, id: candidateId, url, season, episode } = candidate;
	const selection = { url, candidateId };
	if (candidate.kind === 'poster' || candidate.kind === 'background') {
		await selectCandidate(serverInstanceId, mediaItemId, { [candidate.kind]: selection });
		await recordJellyfinPick(
			db,
			{ mediaItemId, kind: candidate.kind, season: null, episode: null },
			url
		);
		return;
	}
	if (season === null) return;
	const kind = candidate.kind === 'season' ? 'poster' : 'title_card';
	await selectChild(serverInstanceId, mediaItemId, { kind, season, episode, ...selection });
	await recordJellyfinPick(db, { mediaItemId, kind, season, episode }, url);
}
