import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import {
	collectionMemberships,
	mediaCollections,
	mediaItems,
	posterCandidates
} from '$lib/server/db/schema';
import {
	rankFranchiseStyles,
	type ArtworkStyle,
	type FranchiseCandidate
} from '$lib/posters/matching-style';
import { findEquivalentStagedArtworkCandidate } from '$lib/posters/selection-match';

type Database = LibSQLDatabase<typeof schema>;

/**
 * Artwork styles shared across each title's franchise, best first. Only TMDB franchises
 * count: a hand-made list such as "Watch later" has no reason to look alike.
 */
export async function loadFranchiseStyles(
	database: Database,
	serverInstanceId: string,
	itemIds: readonly number[],
	favourites: ReadonlySet<string>
): Promise<Map<number, ArtworkStyle[]>> {
	const styles = new Map<number, ArtworkStyle[]>();
	if (itemIds.length === 0) return styles;

	const franchiseMembers = and(
		eq(collectionMemberships.serverInstanceId, serverInstanceId),
		eq(collectionMemberships.source, 'tmdb'),
		isNull(collectionMemberships.removedAt)
	);
	const own = await database
		.selectDistinct({ id: collectionMemberships.collectionId })
		.from(collectionMemberships)
		.innerJoin(
			mediaCollections,
			and(
				eq(mediaCollections.id, collectionMemberships.collectionId),
				isNull(mediaCollections.removedAt)
			)
		)
		.where(and(franchiseMembers, inArray(collectionMemberships.mediaItemId, [...itemIds])));
	if (own.length === 0) return styles;

	const members = await database
		.select({
			collectionId: collectionMemberships.collectionId,
			mediaItemId: mediaItems.id,
			posterUrl: mediaItems.selectedPosterUrl,
			posterCandidateId: mediaItems.selectedPosterCandidateId,
			posterProvider: mediaItems.selectedPosterProvider
		})
		.from(collectionMemberships)
		.innerJoin(
			mediaItems,
			and(eq(mediaItems.id, collectionMemberships.mediaItemId), isNull(mediaItems.sourceRemovedAt))
		)
		.where(
			and(
				franchiseMembers,
				inArray(
					collectionMemberships.collectionId,
					own.map((collection) => collection.id)
				)
			)
		);
	const memberIds = [...new Set(members.map((member) => member.mediaItemId))];
	if (memberIds.length < 2) return styles;

	const candidates: (FranchiseCandidate & { url: string })[] = await database
		.select({
			id: posterCandidates.id,
			mediaItemId: posterCandidates.mediaItemId,
			provider: posterCandidates.provider,
			setId: posterCandidates.setId,
			setAuthor: posterCandidates.setAuthor,
			kind: posterCandidates.kind,
			season: posterCandidates.season,
			episode: posterCandidates.episode,
			score: posterCandidates.score,
			url: posterCandidates.url
		})
		.from(posterCandidates)
		.where(
			and(
				eq(posterCandidates.serverInstanceId, serverInstanceId),
				inArray(posterCandidates.mediaItemId, memberIds),
				eq(posterCandidates.kind, 'poster'),
				isNull(posterCandidates.season),
				eq(posterCandidates.active, true)
			)
		);
	const byItem = Map.groupBy(candidates, (candidate) => candidate.mediaItemId);

	const wanted = new Set(itemIds);
	for (const group of Map.groupBy(members, (member) => member.collectionId).values()) {
		const picked = new Set<number>();
		for (const member of group) {
			const pick = findEquivalentStagedArtworkCandidate(byItem.get(member.mediaItemId) ?? [], {
				url: member.posterUrl,
				candidateId: member.posterCandidateId,
				provider: member.posterProvider
			});
			if (pick) picked.add(pick.id);
		}
		const ranked = rankFranchiseStyles(
			group.flatMap((member) => byItem.get(member.mediaItemId) ?? []),
			picked,
			favourites
		);
		for (const { mediaItemId } of group) {
			if (wanted.has(mediaItemId)) styles.set(mediaItemId, ranked);
		}
	}
	return styles;
}
