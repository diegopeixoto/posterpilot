/**
 * Keeps a minimum gap between requests to one site. Each caller is handed the next free
 * slot, so parallel titles queue up instead of arriving together. Kept free of the real
 * clock so it can be unit-tested.
 */
export function createRequestSpacing(
	spacingMs: number,
	now: () => number = Date.now,
	sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): () => Promise<void> {
	let nextSlot = 0;
	return async () => {
		const start = Math.max(now(), nextSlot);
		nextSlot = start + spacingMs;
		const wait = start - now();
		if (wait > 0) await sleep(wait);
	};
}
