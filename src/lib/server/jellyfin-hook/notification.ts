/** Item types that mean a new title or new season to look at; episodes arrive too often. */
const RELEVANT = new Set(['movie', 'series', 'season']);

/** Whether a message from Jellyfin's Webhook plugin says something was added worth a sync. */
export function announcesNewTitle(body: unknown): boolean {
	if (!body || typeof body !== 'object') return false;
	const { NotificationType: type, ItemType: item } = body as Record<string, unknown>;
	return type === 'ItemAdded' && typeof item === 'string' && RELEVANT.has(item.toLowerCase());
}
