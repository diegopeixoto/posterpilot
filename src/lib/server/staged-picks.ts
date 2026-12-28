import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import {
	appliedPosters,
	childSelections,
	mediaItems,
	posterCandidates
} from '$lib/server/db/schema';
import { jellyfinPickCheck, type PickSlot } from '$lib/server/jellyfin-picker/picks';
import { isRetiredArtworkUrl } from '$lib/posters/retired-links';

type Database = LibSQLDatabase<typeof schema>;

export interface StagedPick {
	kind: PickSlot['kind'];
	season: number | null;
	episode: number | null;
	/** Address to show, or null when the link no longer works. */
	previewUrl: string | null;
}

export interface StagedTitle {
	mediaItemId: number;
	title: string;
	year: number | null;
	edition: string | null;
	picks: StagedPick[];
	/** Why applying would do nothing for some of it. */
	problem: 'ignored' | 'retired_link' | null;
}

const slotKey = (slot: Omit<PickSlot, 'mediaItemId'>) =>
	`${slot.kind}:${slot.season ?? ''}:${slot.episode ?? ''}`;

/**
 * Titles with a saved pick that is not what was last applied. A pick stays saved after it is
 * applied, so having one says nothing by itself.
 */
export async function listStagedTitles(
	database: Database,
	serverInstanceId: string
): Promise<StagedTitle[]> {
	const [items, children] = await Promise.all([
		database
			.select({
				id: mediaItems.id,
				title: mediaItems.title,
				year: mediaItems.year,
				edition: mediaItems.edition,
				ignored: mediaItems.ignored,
				poster: mediaItems.selectedPosterUrl,
				background: mediaItems.selectedBackgroundUrl
			})
			.from(mediaItems)
			.where(
				and(
					eq(mediaItems.serverInstanceId, serverInstanceId),
					isNull(mediaItems.sourceRemovedAt),
					or(
						isNotNull(mediaItems.selectedPosterUrl),
						isNotNull(mediaItems.selectedBackgroundUrl),
						inArray(
							mediaItems.id,
							database.select({ id: childSelections.mediaItemId }).from(childSelections)
						)
					)
				)
			)
			.orderBy(asc(mediaItems.title), asc(mediaItems.id)),
		database
			.select()
			.from(childSelections)
			.where(eq(childSelections.serverInstanceId, serverInstanceId))
			.orderBy(asc(childSelections.season), asc(childSelections.episode))
	]);
	if (!items.length) return [];

	const [applied, chosenInJellyfin] = await Promise.all([
		database
			.select({
				mediaItemId: appliedPosters.mediaItemId,
				kind: appliedPosters.kind,
				season: appliedPosters.season,
				episode: appliedPosters.episode,
				url: appliedPosters.url
			})
			.from(appliedPosters)
			.where(
				and(
					eq(appliedPosters.serverInstanceId, serverInstanceId),
					eq(appliedPosters.status, 'success')
				)
			)
			.orderBy(asc(appliedPosters.appliedAt), asc(appliedPosters.id)),
		jellyfinPickCheck(database)
	]);
	// Oldest first, so the last write per slot is what was applied most recently.
	const lastApplied = new Map<string, string>();
	for (const { mediaItemId, kind, season, episode, url } of applied) {
		lastApplied.set(`${mediaItemId}:${slotKey({ kind: kind ?? 'poster', season, episode })}`, url);
	}
	const childrenByItem = Map.groupBy(children, (row) => row.mediaItemId);

	const waiting = items.flatMap((item) => {
		const saved = [
			{ kind: 'poster' as const, season: null, episode: null, url: item.poster },
			{ kind: 'background' as const, season: null, episode: null, url: item.background },
			...(childrenByItem.get(item.id) ?? [])
		];
		const picks = saved.flatMap(({ kind, season, episode, url }) => {
			if (!url || lastApplied.get(`${item.id}:${slotKey({ kind, season, episode })}`) === url) {
				return [];
			}
			// Jellyfin already saved the ones chosen in its own picker.
			const slot = { mediaItemId: item.id, kind, season, episode };
			return chosenInJellyfin(slot, url, new Date(0)) ? [] : [{ kind, season, episode, url }];
		});
		return picks.length ? [{ item, picks }] : [];
	});
	if (!waiting.length) return [];

	const previews = new Map(
		(
			await database
				.select({ url: posterCandidates.url, previewUrl: posterCandidates.previewUrl })
				.from(posterCandidates)
				.where(
					and(
						eq(posterCandidates.serverInstanceId, serverInstanceId),
						inArray(
							posterCandidates.mediaItemId,
							waiting.map(({ item }) => item.id)
						),
						isNotNull(posterCandidates.previewUrl)
					)
				)
		).map(({ url, previewUrl }) => [url, previewUrl])
	);
	return waiting.map(({ item, picks }) => ({
		mediaItemId: item.id,
		title: item.title,
		year: item.year,
		edition: item.edition,
		picks: picks.map(({ url, ...slot }) => ({
			...slot,
			previewUrl: isRetiredArtworkUrl(url) ? null : (previews.get(url) ?? url)
		})),
		problem: item.ignored
			? 'ignored'
			: picks.some(({ url }) => isRetiredArtworkUrl(url))
				? 'retired_link'
				: null
	}));
}
