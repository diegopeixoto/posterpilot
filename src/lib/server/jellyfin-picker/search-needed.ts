export interface SearchState {
	discoveryStatus: string;
	discoveryStartedAt: Date | null;
}

/** A provider that is down must not make every page of the picker wait for it again. */
const RETRY_AFTER_MS = 10 * 60 * 1000;
/** `running` this long after its start was cut off, e.g. by a restart. */
const UNFINISHED = new Set(['not_started', 'failed', 'running']);

/** Whether opening Jellyfin's picker should search a title first. */
export function searchNeeded(item: SearchState, outdatedLinks: boolean, now = Date.now()): boolean {
	const startedAt = item.discoveryStartedAt?.getTime();
	if (startedAt !== undefined && now - startedAt < RETRY_AFTER_MS) return false;
	return outdatedLinks || UNFINISHED.has(item.discoveryStatus);
}
