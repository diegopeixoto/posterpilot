/**
 * Turns bursts of "item added" messages into as few syncs as possible.
 *
 * The first message waits a moment for the rest. A sync already under way may have read
 * the library before the new title arrived, and another job may be in the way entirely;
 * either way the request is kept and tried again until a fresh sync is queued.
 */
export function createSyncRequester(options: {
	/** Resolves true once a new sync is queued, false when it has to wait. */
	queueSync: () => Promise<boolean>;
	settleMs: number;
	retryMs: number;
}): () => void {
	let timer: ReturnType<typeof setTimeout> | null = null;

	function schedule(delayMs: number): void {
		timer = setTimeout(async () => {
			const queued = await options.queueSync().catch(() => false);
			timer = null;
			if (!queued) schedule(options.retryMs);
		}, delayMs);
		timer.unref?.();
	}

	return () => {
		if (!timer) schedule(options.settleMs);
	};
}
