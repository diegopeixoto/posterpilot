import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import JobDetails from './JobDetails.svelte';
import type { PublicJobProgress } from '$lib/job-progress';

/**
 * A failed job must show *why* it failed. The stored, sanitized error text is the
 * only place the real cause lives (a server's HTTP 401, a bad path, …); the code
 * alone (`job_failed`) told the user nothing.
 */
function failedJob(error: PublicJobProgress['error']): PublicJobProgress {
	return {
		id: 20,
		jobId: 20,
		serverInstanceId: 'legacy-default',
		librarySectionKey: null,
		type: 'sync',
		status: 'failed',
		phase: 'server_read',
		processed: 0,
		total: 0,
		currentItem: null,
		attempt: 1,
		maxAttempts: 3,
		resultSummary: { succeeded: 0, failed: 0, skipped: 0, interrupted: 0 },
		error,
		failureCount: 0,
		retryableFailedCount: 0,
		previewOnlyCount: 0,
		failures: [],
		hiddenFailureCount: 0,
		createdAt: '2026-12-25T18:32:28.000Z',
		startedAt: '2026-12-25T18:32:28.000Z',
		finishedAt: '2026-12-25T18:32:31.000Z',
		updatedAt: '2026-12-25T18:32:31.000Z'
	};
}

describe('job details error', () => {
	it('shows the stored error text under the label', async () => {
		const message = 'HTTP 401 for http://192.0.2.10:32400/library/sections';
		const screen = await render(JobDetails, {
			job: failedJob({ code: 'credentials_rejected', message })
		});
		const section = screen.container.querySelector('section')!;
		expect(section.textContent).toContain(message);
		expect(section.textContent).toContain('credentials_rejected');
	});

	it('does not repeat the code when the text is just the code', async () => {
		const screen = await render(JobDetails, {
			job: failedJob({ code: 'job_failed', message: 'job_failed' })
		});
		const codes = [...screen.container.querySelectorAll('code')].map((c) => c.textContent);
		expect(codes).toEqual(['job_failed']);
	});
});
