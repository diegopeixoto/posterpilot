import { and, asc, eq, gt, inArray, isNull, max, or } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import { mediaItems, settings } from '$lib/server/db/schema';

type Database = LibSQLDatabase<typeof schema>;

/** Highest title id already looked at; ids only ever grow, so anything above it is new. */
const MARK_KEY = 'newTitlesAfterId';
/** New titles that could not be searched yet: not matched to TMDB, or on another server. */
const WAITING_KEY = 'newTitlesWaiting';
/** Servers whose first sync is behind them: only what a later sync adds counts as new. */
const KNOWN_SERVERS_KEY = 'newTitlesKnownServers';
/** Keeps the lookup within SQLite's parameter limit. */
const MAX_WAITING = 500;

async function readSetting(database: Database, key: string): Promise<unknown> {
	const [row] = await database.select().from(settings).where(eq(settings.key, key)).limit(1);
	try {
		return row ? JSON.parse(row.value ?? 'null') : null;
	} catch {
		return null;
	}
}

async function writeSetting(database: Database, key: string, content: unknown): Promise<void> {
	const value = JSON.stringify(content);
	await database
		.insert(settings)
		.values({ key, value })
		.onConflictDoUpdate({ target: settings.key, set: { value } });
}

async function readMark(database: Database): Promise<number | null> {
	const mark = await readSetting(database, MARK_KEY);
	return Number.isSafeInteger(mark) ? (mark as number) : null;
}

async function readWaiting(database: Database): Promise<number[]> {
	const ids = await readSetting(database, WAITING_KEY);
	return Array.isArray(ids) ? ids.filter((id) => Number.isSafeInteger(id)) : [];
}

async function readKnownServers(database: Database): Promise<string[] | null> {
	const ids = await readSetting(database, KNOWN_SERVERS_KEY);
	return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : null;
}

async function highestId(database: Database): Promise<number | null> {
	const [row] = await database.select({ id: max(mediaItems.id) }).from(mediaItems);
	return row?.id ?? null;
}

/** Mark the current library as known. Does nothing on an empty library or a second run. */
export async function rememberKnownTitles(database: Database): Promise<void> {
	if ((await readMark(database)) !== null) return;
	const highest = await highestId(database);
	if (highest === null) return;
	const servers = await database
		.selectDistinct({ id: mediaItems.serverInstanceId })
		.from(mediaItems);
	await writeSetting(
		database,
		KNOWN_SERVERS_KEY,
		servers.map((server) => server.id)
	);
	await writeSetting(database, MARK_KEY, highest);
}

/**
 * Queue a cover search for titles added since the last one. Never picks or applies
 * anything. Nothing is recorded until the search is queued, so a conflict with another
 * job, or a restart, just means the next call picks the same titles up.
 */
export async function searchNewTitles(
	database: Database,
	serverInstanceId: string,
	enqueue: (itemIds: number[]) => Promise<unknown>
): Promise<number> {
	const mark = await readMark(database);
	// The very first sync fills the library; searching all of it is the user's call.
	if (mark === null) {
		await rememberKnownTitles(database);
		return 0;
	}
	// A server added later fills its library with its first sync too, and that one is
	// left alone the same way. Without a list, every server seen so far is known.
	const known = await readKnownServers(database);
	const firstSync = known !== null && !known.includes(serverInstanceId);
	const waiting = await readWaiting(database);
	const highest = (await highestId(database)) ?? mark;
	if (highest <= mark && waiting.length === 0) return 0;
	const rows = await database
		.select({
			id: mediaItems.id,
			serverInstanceId: mediaItems.serverInstanceId,
			resolved: mediaItems.resolved
		})
		.from(mediaItems)
		.where(
			and(
				or(gt(mediaItems.id, mark), inArray(mediaItems.id, waiting)),
				eq(mediaItems.ignored, false),
				eq(mediaItems.discoveryStatus, 'not_started'),
				isNull(mediaItems.sourceRemovedAt)
			)
		)
		.orderBy(asc(mediaItems.id));
	const own = rows.filter((row) => row.serverInstanceId === serverInstanceId);
	const ready = firstSync ? [] : own.filter((row) => row.resolved);
	if (ready.length) await enqueue(ready.map((row) => row.id));
	if (firstSync) await writeSetting(database, KNOWN_SERVERS_KEY, [...known, serverInstanceId]);
	const stillWaiting = rows
		.filter((row) => !ready.includes(row) && !(firstSync && own.includes(row)))
		.map((row) => row.id)
		.slice(-MAX_WAITING);
	if (stillWaiting.join() !== waiting.join()) {
		await writeSetting(database, WAITING_KEY, stillWaiting);
	}
	if (highest > mark) await writeSetting(database, MARK_KEY, highest);
	return ready.length;
}
