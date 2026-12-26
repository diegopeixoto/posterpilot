import { db } from '$lib/server/db';
import { refreshCoverageAfter } from '$lib/server/coverage/refresh';
import { getActiveServerInstance } from '$lib/server/server-instances';
import { listReplacedArtwork, type ReplacedArtwork } from './replaced-artwork';

/** Replaced artwork on the active server, judged by what the last sync or apply saw. */
export async function loadReplacedArtwork(): Promise<ReplacedArtwork[]> {
	const active = await getActiveServerInstance();
	if (!active) return [];
	// Database-only: re-judges stored evidence, without asking the media server.
	await refreshCoverageAfter('stale_read', { serverInstanceId: active.id });
	return listReplacedArtwork(db, active.id);
}
