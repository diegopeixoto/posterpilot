import { describe, expect, it } from 'vitest';
import { stagedApplyMethod } from './staged-apply-method';

describe('stagedApplyMethod', () => {
	const plex = { id: 'plex-1', type: 'plex' };

	it('keeps the configured destination on the Plex server Kometa is bound to', () => {
		for (const configured of ['plex', 'kometa', 'both'] as const) {
			expect(
				stagedApplyMethod(configured, { activeServer: plex, kometaServerInstanceId: 'plex-1' })
			).toBe(configured);
		}
	});

	it('writes to the media server alone when Kometa belongs to another server', () => {
		expect(
			stagedApplyMethod('both', { activeServer: plex, kometaServerInstanceId: 'plex-2' })
		).toBe('server');
	});

	it('writes to the media server alone on Jellyfin and Emby', () => {
		for (const type of ['jellyfin', 'emby']) {
			expect(
				stagedApplyMethod('kometa', {
					activeServer: { id: 'plex-1', type },
					kometaServerInstanceId: 'plex-1'
				})
			).toBe('server');
		}
	});

	it('falls back to the media server when nothing is connected', () => {
		expect(stagedApplyMethod('both', { activeServer: null, kometaServerInstanceId: null })).toBe(
			'server'
		);
	});
});
