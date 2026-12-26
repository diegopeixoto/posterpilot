import { describe, expect, it } from 'vitest';
import { createRequestSpacing } from './request-spacing';

describe('createRequestSpacing', () => {
	it('lets the first request through and queues the following ones a gap apart', async () => {
		let clock = 1_000;
		const waits: number[] = [];
		const ready = createRequestSpacing(
			500,
			() => clock,
			async (ms) => {
				waits.push(ms);
			}
		);

		await Promise.all([ready(), ready(), ready()]);

		expect(waits).toEqual([500, 1_000]);
		clock += 5_000;
		await ready();
		expect(waits).toEqual([500, 1_000]);
	});
});
