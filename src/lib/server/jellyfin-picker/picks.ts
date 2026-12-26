import { eq } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import { settings } from '$lib/server/db/schema';

type Database = LibSQLDatabase<typeof schema>;

const KEY = 'jellyfinPicks';

export interface PickSlot {
	mediaItemId: number;
	kind: 'poster' | 'background' | 'title_card';
	season: number | null;
	episode: number | null;
}
type Picks = Record<string, { url: string; at: number }>;

const slotKey = (slot: PickSlot) =>
	`${slot.mediaItemId}:${slot.kind}:${slot.season ?? ''}:${slot.episode ?? ''}`;

async function readPicks(database: Database): Promise<Picks> {
	const [row] = await database.select().from(settings).where(eq(settings.key, KEY)).limit(1);
	try {
		return (JSON.parse(row?.value ?? '{}') as Picks | null) ?? {};
	} catch {
		return {};
	}
}

/** Remember artwork chosen in Jellyfin, so it is not mistaken for a replacement. */
export async function recordJellyfinPick(
	database: Database,
	slot: PickSlot,
	url: string
): Promise<void> {
	const picks = { ...(await readPicks(database)), [slotKey(slot)]: { url, at: Date.now() } };
	const value = JSON.stringify(picks);
	await database
		.insert(settings)
		.values({ key: KEY, value })
		.onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** Whether this slot's current pick was made in Jellyfin after PosterPilot last applied it. */
export async function jellyfinPickCheck(
	database: Database
): Promise<(slot: PickSlot, url: string | null | undefined, appliedAt: Date) => boolean> {
	const picks = await readPicks(database);
	return (slot, url, appliedAt) => {
		const pick = picks[slotKey(slot)];
		// Stored times are whole seconds, so compare at that precision.
		return pick !== undefined && pick.url === url && pick.at >= appliedAt.getTime();
	};
}
