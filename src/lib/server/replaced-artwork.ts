import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import {
	artworkCoverage,
	artworkRevisions,
	childSelections,
	mediaItems,
	posterCandidates,
	settings
} from '$lib/server/db/schema';
import { jellyfinPickCheck } from '$lib/server/jellyfin-picker/picks';
import { isRetiredArtworkUrl } from '$lib/posters/retired-links';
import { findEquivalentStagedArtworkCandidate } from '$lib/posters/selection-match';

type Database = LibSQLDatabase<typeof schema>;

const DISMISSED_KEY = 'dismissedReplacements';
export interface ReplacedArtwork {
	revisionId: string;
	mediaItemId: number;
	title: string;
	year: number | null;
	edition: string | null;
	kind: 'poster' | 'background' | 'title_card';
	season: number | null;
	episode: number | null;
	appliedAt: Date;
	provider: string | null;
	/** The current pick for this slot, or null when it cannot be shown. */
	pickUrl: string | null;
	/** What stands in the way of applying the pick again, if anything. */
	problem: 'ignored' | 'no_pick' | 'retired_link' | null;
}

async function dismissedRevisions(database: Database): Promise<string[]> {
	const [row] = await database
		.select()
		.from(settings)
		.where(eq(settings.key, DISMISSED_KEY))
		.limit(1);
	try {
		const stored: unknown = JSON.parse(row?.value ?? '[]');
		return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [];
	} catch {
		return [];
	}
}

async function changedSlots(database: Database, serverInstanceId: string) {
	return database
		.select({
			revisionId: artworkRevisions.id,
			mediaItemId: mediaItems.id,
			title: mediaItems.title,
			year: mediaItems.year,
			edition: mediaItems.edition,
			ignored: mediaItems.ignored,
			kind: artworkCoverage.kind,
			season: artworkCoverage.season,
			episode: artworkCoverage.episode,
			appliedAt: artworkRevisions.createdAt,
			provider: artworkRevisions.sourceProvider,
			posterUrl: mediaItems.selectedPosterUrl,
			posterCandidateId: mediaItems.selectedPosterCandidateId,
			posterProvider: mediaItems.selectedPosterProvider,
			backgroundUrl: mediaItems.selectedBackgroundUrl,
			backgroundCandidateId: mediaItems.selectedBackgroundCandidateId,
			backgroundProvider: mediaItems.selectedBackgroundProvider
		})
		.from(artworkCoverage)
		.innerJoin(artworkRevisions, eq(artworkRevisions.id, artworkCoverage.evidenceRevisionId))
		.innerJoin(mediaItems, eq(mediaItems.id, artworkCoverage.mediaItemId))
		.where(
			and(
				eq(artworkCoverage.serverInstanceId, serverInstanceId),
				eq(artworkCoverage.destination, 'server'),
				eq(artworkCoverage.status, 'externally_changed'),
				isNull(mediaItems.sourceRemovedAt)
			)
		)
		.orderBy(asc(mediaItems.title), asc(artworkCoverage.kind));
}

/** Titles whose applied artwork was replaced by something else, e.g. an old image file. */
export async function listReplacedArtwork(
	database: Database,
	serverInstanceId: string
): Promise<ReplacedArtwork[]> {
	const [slots, dismissed] = await Promise.all([
		changedSlots(database, serverInstanceId),
		dismissedRevisions(database)
	]);
	const hidden = new Set(dismissed);
	const visible = slots.filter((slot) => !hidden.has(slot.revisionId));
	if (!visible.length) return [];

	const itemIds = [...new Set(visible.map((slot) => slot.mediaItemId))];
	const [candidates, children] = await Promise.all([
		database
			.select({
				id: posterCandidates.id,
				mediaItemId: posterCandidates.mediaItemId,
				url: posterCandidates.url,
				previewUrl: posterCandidates.previewUrl,
				provider: posterCandidates.provider
			})
			.from(posterCandidates)
			.where(
				and(
					eq(posterCandidates.serverInstanceId, serverInstanceId),
					inArray(posterCandidates.mediaItemId, itemIds)
				)
			),
		database.select().from(childSelections).where(inArray(childSelections.mediaItemId, itemIds))
	]);
	const pickedInJellyfin = await jellyfinPickCheck(database);
	const candidatesByItem = Map.groupBy(candidates, (candidate) => candidate.mediaItemId);

	return visible.flatMap((slot) => {
		const child = children.find(
			(row) =>
				row.mediaItemId === slot.mediaItemId &&
				row.kind === slot.kind &&
				row.season === slot.season &&
				row.episode === slot.episode
		);
		const pick =
			slot.season !== null
				? { url: child?.url, candidateId: child?.candidateId, provider: child?.provider }
				: slot.kind === 'background'
					? {
							url: slot.backgroundUrl,
							candidateId: slot.backgroundCandidateId,
							provider: slot.backgroundProvider
						}
					: {
							url: slot.posterUrl,
							candidateId: slot.posterCandidateId,
							provider: slot.posterProvider
						};
		// Changing it from Jellyfin's own picker is a choice, not something to warn about.
		if (pickedInJellyfin(slot, pick.url, slot.appliedAt)) return [];
		const linkProblem = !pick.url
			? 'no_pick'
			: isRetiredArtworkUrl(pick.url)
				? 'retired_link'
				: null;
		// Applying skips ignored titles, so offering them would silently do nothing.
		const problem = linkProblem ?? (slot.ignored ? 'ignored' : null);
		const candidate = findEquivalentStagedArtworkCandidate(
			candidatesByItem.get(slot.mediaItemId) ?? [],
			pick
		);
		return {
			revisionId: slot.revisionId,
			mediaItemId: slot.mediaItemId,
			title: slot.title,
			year: slot.year,
			edition: slot.edition,
			kind: slot.kind,
			season: slot.season,
			episode: slot.episode,
			appliedAt: slot.appliedAt,
			provider: slot.provider,
			pickUrl: linkProblem ? null : (candidate?.previewUrl ?? pick.url ?? null),
			problem
		};
	});
}

/** Accept what the server shows now, until this title's artwork is applied again. */
export async function dismissReplacedArtwork(
	database: Database,
	serverInstanceId: string,
	revisionId: string
): Promise<boolean> {
	const current = new Set(
		(await changedSlots(database, serverInstanceId)).map((slot) => slot.revisionId)
	);
	if (!current.has(revisionId)) return false;
	// Entries that are no longer replaced have served their purpose.
	const kept = (await dismissedRevisions(database)).filter((id) => current.has(id));
	const value = JSON.stringify([...new Set([...kept, revisionId])]);
	await database
		.insert(settings)
		.values({ key: DISMISSED_KEY, value })
		.onConflictDoUpdate({ target: settings.key, set: { value } });
	return true;
}
