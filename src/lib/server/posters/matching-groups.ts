import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import {
	childSelections,
	collectionMemberships,
	mediaCollections,
	mediaItems,
	posterCandidates
} from '$lib/server/db/schema';
import {
	creatorKey,
	matchingOptions,
	matchingSlots,
	type MatchingCandidate,
	type MatchingOption
} from '$lib/posters/matching-report';
import { isRetiredArtworkUrl } from '$lib/posters/retired-links';
import { findEquivalentStagedArtworkCandidate } from '$lib/posters/selection-match';

type Database = LibSQLDatabase<typeof schema>;

export type MatchingGroupKind = 'franchise' | 'show';

export interface MatchingGroupSlot {
	key: string;
	mediaItemId: number;
	title: string;
	season: number | null;
	picked: string | null;
}

export interface MatchingGroup {
	kind: MatchingGroupKind;
	id: string;
	name: string;
	slots: MatchingGroupSlot[];
	matching: number;
	options: MatchingOption[];
}

const slotKey = (mediaItemId: number, season: number | null) => `${mediaItemId}:${season ?? ''}`;

/** Ids per query: SQLite limits bound parameters. */
const CHUNK = 400;
async function inChunks<T>(ids: number[], load: (chunk: number[]) => Promise<T[]>): Promise<T[]> {
	const rows: T[] = [];
	for (let start = 0; start < ids.length; start += CHUNK) {
		rows.push(...(await load(ids.slice(start, start + CHUNK))));
	}
	return rows;
}

/**
 * Franchises and shows with the creators whose posters would dress them alike. Only TMDB
 * franchises count, as for suggestions, and ignored titles are left out: they are never
 * applied to. `only` narrows the work to a single group.
 */
export async function loadMatchingGroups(
	database: Database,
	serverInstanceId: string,
	favourites: ReadonlySet<string>,
	only?: { kind: MatchingGroupKind; id: string }
): Promise<MatchingGroup[]> {
	const items = await database
		.select({
			id: mediaItems.id,
			type: mediaItems.type,
			title: mediaItems.title,
			year: mediaItems.year,
			seasonCount: mediaItems.seasonCount,
			url: mediaItems.selectedPosterUrl,
			candidateId: mediaItems.selectedPosterCandidateId,
			provider: mediaItems.selectedPosterProvider
		})
		.from(mediaItems)
		.where(
			and(
				eq(mediaItems.serverInstanceId, serverInstanceId),
				eq(mediaItems.ignored, false),
				isNull(mediaItems.sourceRemovedAt)
			)
		);
	const byId = new Map(items.map((item) => [item.id, item]));

	type Draft = Pick<MatchingGroup, 'kind' | 'id' | 'name'> & {
		slots: Omit<MatchingGroupSlot, 'picked'>[];
	};
	const drafts: Draft[] = [];
	if (only?.kind !== 'show') {
		const members = await database
			.select({
				id: mediaCollections.id,
				name: mediaCollections.name,
				mediaItemId: collectionMemberships.mediaItemId
			})
			.from(collectionMemberships)
			.innerJoin(mediaCollections, eq(mediaCollections.id, collectionMemberships.collectionId))
			.where(
				and(
					eq(collectionMemberships.serverInstanceId, serverInstanceId),
					eq(collectionMemberships.source, 'tmdb'),
					isNull(collectionMemberships.removedAt),
					isNull(mediaCollections.removedAt),
					only ? eq(mediaCollections.id, only.id) : undefined
				)
			);
		for (const [id, group] of Map.groupBy(members, (member) => member.id)) {
			const films = [...new Set(group.map((member) => member.mediaItemId))]
				.flatMap((itemId) => (itemId === null ? [] : (byId.get(itemId) ?? [])))
				.sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || a.title.localeCompare(b.title));
			drafts.push({
				kind: 'franchise',
				id,
				name: group[0].name,
				slots: films.map((film) => ({
					key: slotKey(film.id, null),
					mediaItemId: film.id,
					title: film.title,
					season: null
				}))
			});
		}
	}
	if (only?.kind !== 'franchise') {
		for (const show of items) {
			if (show.type !== 'show' || (only && String(show.id) !== only.id)) continue;
			const seasons = Array.from({ length: show.seasonCount ?? 0 }, (_, index) => index + 1);
			drafts.push({
				kind: 'show',
				id: String(show.id),
				name: show.title,
				slots: [null, ...seasons].map((season) => ({
					key: slotKey(show.id, season),
					mediaItemId: show.id,
					title: show.title,
					season
				}))
			});
		}
	}
	const wanted = drafts.filter((draft) => draft.slots.length > 1);
	const itemIds = [
		...new Set(wanted.flatMap((draft) => draft.slots.map((slot) => slot.mediaItemId)))
	];

	const candidates = (
		await inChunks(itemIds, (chunk) =>
			database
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
					url: posterCandidates.url,
					previewUrl: posterCandidates.previewUrl
				})
				.from(posterCandidates)
				.where(
					and(
						inArray(posterCandidates.mediaItemId, chunk),
						inArray(posterCandidates.kind, ['poster', 'season']),
						eq(posterCandidates.active, true),
						// TMDB credits nobody, so its posters cannot say what matches.
						ne(posterCandidates.provider, 'tmdb')
					)
				)
		)
	).map((row) => ({ ...row, slot: slotKey(row.mediaItemId, row.season) }));
	const bySlot = Map.groupBy(candidates, (candidate) => candidate.slot);

	const children = await inChunks(itemIds, (chunk) =>
		database
			.select()
			.from(childSelections)
			.where(and(inArray(childSelections.mediaItemId, chunk), eq(childSelections.kind, 'poster')))
	);
	const childBySlot = new Map(
		children.map((child) => [slotKey(child.mediaItemId, child.season), child])
	);

	return wanted.map(({ slots: draftSlots, ...group }) => {
		const slots = draftSlots.map((slot) => {
			const selection =
				slot.season === null ? byId.get(slot.mediaItemId) : childBySlot.get(slot.key);
			const pick = selection
				? findEquivalentStagedArtworkCandidate(bySlot.get(slot.key) ?? [], selection)
				: null;
			return { ...slot, picked: pick && creatorKey(pick) };
		});
		const usable: MatchingCandidate[] = slots.flatMap((slot) =>
			(bySlot.get(slot.key) ?? []).filter((candidate) => !isRetiredArtworkUrl(candidate.url))
		);
		return {
			...group,
			slots,
			matching: matchingSlots(slots),
			options: matchingOptions(slots, usable, favourites)
		};
	});
}
