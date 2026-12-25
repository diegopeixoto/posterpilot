/**
 * A per-host pause shared by every request, so one "slow down" answer holds back the
 * whole app instead of only the request that received it.
 *
 * Without it each request retries on its own: twenty parallel discovery requests that
 * are all told to wait ten seconds come back together, and each of them is one more
 * request counted against the limit. Kept free of the network and the clock so it can be
 * unit-tested; `http/index.ts` consults it before every attempt.
 */

/** Longest pause a request waits out; during a longer one requests fail right away. */
export const MAX_PAUSE_WAIT_MS = 60_000;

/** A request refused locally because its host asked for a pause longer than we wait. */
export class HostPausedError extends Error {
	constructor(
		readonly host: string,
		readonly remainingMs: number
	) {
		super(`${host} asked to slow down; requests resume in ${Math.ceil(remainingMs / 1000)}s`);
		this.name = 'HostPausedError';
	}
}

const pausedUntil = new Map<string, number>();

/** Host of a URL, or null when it cannot be parsed. */
export function hostOf(url: string): string | null {
	try {
		return new URL(url).host;
	} catch {
		return null;
	}
}

/** Pause a host until `now + ms`. A pause already in place is only ever extended. */
export function pauseHost(host: string, ms: number, now: number): void {
	if (!(ms > 0)) return;
	const until = now + ms;
	if (until > (pausedUntil.get(host) ?? 0)) pausedUntil.set(host, until);
}

/** Milliseconds left of a host's pause; 0 when it isn't paused. */
export function pauseRemaining(host: string, now: number): number {
	const until = pausedUntil.get(host);
	if (until === undefined) return 0;
	if (until <= now) {
		pausedUntil.delete(host);
		return 0;
	}
	return until - now;
}

/** Forget every pause. For tests. */
export function clearHostPauses(): void {
	pausedUntil.clear();
}
