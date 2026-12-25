import { beforeEach, describe, expect, it } from 'vitest';
import {
	clearHostPauses,
	HostPausedError,
	hostOf,
	MAX_PAUSE_WAIT_MS,
	pauseHost,
	pauseRemaining
} from './host-pause';

const NOW = 1_700_000_000_000;

beforeEach(() => clearHostPauses());

describe('http/host-pause', () => {
	it('pauses one host and leaves the others alone', () => {
		pauseHost('api.mediux.io', 10_000, NOW);
		expect(pauseRemaining('api.mediux.io', NOW)).toBe(10_000);
		expect(pauseRemaining('api.mediux.io', NOW + 4_000)).toBe(6_000);
		expect(pauseRemaining('img.mediux.io', NOW)).toBe(0);
	});

	it('ends when the time has passed', () => {
		pauseHost('api.mediux.io', 10_000, NOW);
		expect(pauseRemaining('api.mediux.io', NOW + 10_000)).toBe(0);
		expect(pauseRemaining('api.mediux.io', NOW)).toBe(0);
	});

	it('is only ever extended, never shortened', () => {
		pauseHost('api.mediux.io', 600_000, NOW);
		pauseHost('api.mediux.io', 10_000, NOW + 1_000);
		expect(pauseRemaining('api.mediux.io', NOW + 1_000)).toBe(599_000);
		pauseHost('api.mediux.io', 900_000, NOW + 1_000);
		expect(pauseRemaining('api.mediux.io', NOW + 1_000)).toBe(900_000);
	});

	it('ignores an empty or invalid pause', () => {
		pauseHost('api.mediux.io', 0, NOW);
		pauseHost('api.mediux.io', -5, NOW);
		pauseHost('api.mediux.io', Number.NaN, NOW);
		expect(pauseRemaining('api.mediux.io', NOW)).toBe(0);
	});

	it('reads the host of a URL, with its port', () => {
		expect(hostOf('https://api.mediux.io/movies/603/assets')).toBe('api.mediux.io');
		expect(hostOf('http://192.168.1.10:32400/library')).toBe('192.168.1.10:32400');
		expect(hostOf('not a url')).toBeNull();
	});

	it('describes a pause too long to wait out', () => {
		const error = new HostPausedError('api.mediux.io', MAX_PAUSE_WAIT_MS + 1);
		expect(error.message).toContain('api.mediux.io');
		expect(error.remainingMs).toBeGreaterThan(MAX_PAUSE_WAIT_MS);
	});
});
