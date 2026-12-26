import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import { artworkRevisions, mediaItems } from '$lib/server/db/schema';
import { creatorName } from '$lib/posters/matching-style';
import { getFavouriteCreatorNames } from './favourite-creators';

type Database = LibSQLDatabase<typeof schema>;

/** What the user's own choices say about whose artwork they like. */
export interface Taste {
	/** Starred creators, as `creatorName`. */
	favourites: ReadonlySet<string>;
	/** Creator of the poster each title was last given on purpose. */
	creators: ReadonlyMap<number, string>;
	/** How many titles each creator was picked for. */
	habits: ReadonlyMap<string, number>;
}

/**
 * Learned from posters that were applied, not from the picks stored on a title: those stop
 * matching anything once a provider retires its links. Artwork a bulk apply chose by itself
 * is left out, or suggestions would end up confirming themselves.
 */
export async function loadTaste(database: Database, serverInstanceId: string): Promise<Taste> {
	const [favourites, rows] = await Promise.all([
		getFavouriteCreatorNames(database),
		database
			.select({
				mediaItemId: artworkRevisions.mediaItemId,
				action: artworkRevisions.action,
				author: sql<string | null>`json_extract(${artworkRevisions.provenance}, '$.setAuthor')`,
				source: sql<
					string | null
				>`json_extract(${artworkRevisions.provenance}, '$.selectionSource')`
			})
			.from(artworkRevisions)
			.innerJoin(
				mediaItems,
				and(eq(mediaItems.id, artworkRevisions.mediaItemId), isNull(mediaItems.sourceRemovedAt))
			)
			.where(
				and(
					eq(artworkRevisions.serverInstanceId, serverInstanceId),
					eq(artworkRevisions.kind, 'poster'),
					isNull(artworkRevisions.season),
					eq(artworkRevisions.outcome, 'success'),
					inArray(artworkRevisions.action, ['apply', 'undo'])
				)
			)
			.orderBy(desc(artworkRevisions.createdAt), desc(sql`${artworkRevisions}.rowid`))
	]);
	const creators = new Map<number, string>();
	const seen = new Set<number>();
	for (const { mediaItemId, action, author, source } of rows) {
		if (mediaItemId === null || seen.has(mediaItemId)) continue;
		seen.add(mediaItemId);
		if (action === 'apply' && source === 'stored' && author?.trim()) {
			creators.set(mediaItemId, creatorName(author));
		}
	}
	const habits = new Map<string, number>();
	for (const creator of creators.values()) habits.set(creator, (habits.get(creator) ?? 0) + 1);
	return { favourites, creators, habits };
}
