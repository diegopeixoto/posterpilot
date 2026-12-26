import { and, asc, eq, gt, isNull, max } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import { mediaItems, settings } from '$lib/server/db/schema';

type Database = LibSQLDatabase<typeof schema>;

/**
 * Highest title id already handled, kept per server: ids only ever grow, so anything
 * above it is new, and one server's sync must not hide another server's new titles.
 */
const markKey = (serverInstanceId: string) => `newTitlesAfterId:${serverInstanceId}`;

async function readMark(database: Database, serverInstanceId: string): Promise<number | null> {
	const [row] = await database
		.select()
		.from(settings)
		.where(eq(settings.key, markKey(serverInstanceId)))
		.limit(1);
	const value = Number(row?.value);
	return row && Number.isSafeInteger(value) ? value : null;
}

async function writeMark(database: Database, serverInstanceId: string, id: number): Promise<void> {
	const key = markKey(serverInstanceId);
	const value = String(id);
	await database
		.insert(settings)
		.values({ key, value })
		.onConflictDoUpdate({ target: settings.key, set: { value } });
}

async function highestId(database: Database, serverInstanceId: string): Promise<number | null> {
	const [row] = await database
		.select({ id: max(mediaItems.id) })
		.from(mediaItems)
		.where(eq(mediaItems.serverInstanceId, serverInstanceId));
	return row?.id ?? null;
}

/**
 * Mark every server's current library as known. Does nothing for an empty library or a
 * server that already has a mark.
 */
export async function rememberKnownTitles(database: Database): Promise<void> {
	const servers = await database
		.selectDistinct({ id: mediaItems.serverInstanceId })
		.from(mediaItems);
	for (const { id } of servers) await rememberServerTitles(database, id);
}

async function rememberServerTitles(database: Database, serverInstanceId: string): Promise<void> {
	if ((await readMark(database, serverInstanceId)) !== null) return;
	const highest = await highestId(database, serverInstanceId);
	if (highest !== null) await writeMark(database, serverInstanceId, highest);
}

/**
 * Queue a cover search for titles added since the last one. Never picks or applies
 * anything. The mark only moves once the search is queued, so a conflict with another
 * job, or a restart, just means the next call picks the same titles up.
 */
export async function searchNewTitles(
	database: Database,
	serverInstanceId: string,
	enqueue: (itemIds: number[]) => Promise<unknown>
): Promise<number> {
	const mark = await readMark(database, serverInstanceId);
	// The very first sync fills the library; searching all of it is the user's call.
	if (mark === null) {
		await rememberServerTitles(database, serverInstanceId);
		return 0;
	}
	const highest = await highestId(database, serverInstanceId);
	if (highest === null || highest <= mark) return 0;
	const rows = await database
		.select({ id: mediaItems.id })
		.from(mediaItems)
		.where(
			and(
				gt(mediaItems.id, mark),
				eq(mediaItems.serverInstanceId, serverInstanceId),
				eq(mediaItems.resolved, true),
				eq(mediaItems.ignored, false),
				eq(mediaItems.discoveryStatus, 'not_started'),
				isNull(mediaItems.sourceRemovedAt)
			)
		)
		.orderBy(asc(mediaItems.id));
	if (rows.length) await enqueue(rows.map((row) => row.id));
	await writeMark(database, serverInstanceId, highest);
	return rows.length;
}
