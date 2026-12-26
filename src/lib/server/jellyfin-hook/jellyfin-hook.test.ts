import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announcesNewTitle } from './notification';
import { createSyncRequester } from './sync-requester';
import { hookToken, isHookToken } from './token';

it('accepts only the token derived from this installation', () => {
	const key = Buffer.alloc(32, 1);
	const token = hookToken(key);
	expect(isHookToken(token, key)).toBe(true);
	expect(isHookToken(token, Buffer.alloc(32, 2))).toBe(false);
	expect(isHookToken('', key)).toBe(false);
});

it('reacts to added titles and seasons, not to playback or single episodes', () => {
	const message = (NotificationType: string, ItemType: string) => ({ NotificationType, ItemType });
	expect(announcesNewTitle(message('ItemAdded', 'Movie'))).toBe(true);
	expect(announcesNewTitle(message('ItemAdded', 'Season'))).toBe(true);
	expect(announcesNewTitle(message('ItemAdded', 'Episode'))).toBe(false);
	expect(announcesNewTitle(message('PlaybackStart', 'Movie'))).toBe(false);
	expect(announcesNewTitle('ItemAdded')).toBe(false);
});

describe('sync requests', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('turns a burst into one sync', async () => {
		const queueSync = vi.fn(async () => true);
		const request = createSyncRequester({ queueSync, settleMs: 30, retryMs: 60 });
		for (let index = 0; index < 10; index += 1) request();
		await vi.advanceTimersByTimeAsync(500);
		expect(queueSync).toHaveBeenCalledTimes(1);
		request();
		await vi.advanceTimersByTimeAsync(500);
		expect(queueSync).toHaveBeenCalledTimes(2);
	});

	it('keeps trying while another job is in the way', async () => {
		const queueSync = vi
			.fn<() => Promise<boolean>>()
			.mockRejectedValueOnce(new Error('job_conflict'))
			.mockResolvedValueOnce(false)
			.mockResolvedValue(true);
		createSyncRequester({ queueSync, settleMs: 30, retryMs: 60 })();
		await vi.advanceTimersByTimeAsync(1000);
		expect(queueSync).toHaveBeenCalledTimes(3);
	});
});
