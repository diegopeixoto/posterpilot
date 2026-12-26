import { expect, it } from 'vitest';
import { searchNeeded } from './search-needed';

const NOW = Date.UTC(2026, 11, 25);
const state = (discoveryStatus: string, minutesAgo: number | null) => ({
	discoveryStatus,
	discoveryStartedAt: minutesAgo === null ? null : new Date(NOW - minutesAgo * 60_000)
});

it('searches titles never searched, failed, or cut off by a restart', () => {
	expect(searchNeeded(state('not_started', null), false, NOW)).toBe(true);
	expect(searchNeeded(state('failed', 60), false, NOW)).toBe(true);
	expect(searchNeeded(state('running', 60), false, NOW)).toBe(true);
	expect(searchNeeded(state('succeeded', 60), false, NOW)).toBe(false);
	expect(searchNeeded(state('empty', 60), false, NOW)).toBe(false);
});

it('does not search again right after an attempt, even with outdated links left', () => {
	expect(searchNeeded(state('partial', 60), true, NOW)).toBe(true);
	expect(searchNeeded(state('partial', 1), true, NOW)).toBe(false);
	expect(searchNeeded(state('failed', 1), false, NOW)).toBe(false);
});
