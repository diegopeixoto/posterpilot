import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('$lib/paraglide/messages', () => ({
	m: new Proxy(
		{},
		{
			get: (_target, key) => () => `${h.locale}:${String(key)}`
		}
	)
}));

import {
	jobErrorDetail,
	jobErrorLabel,
	jobPhaseLabel,
	jobStatusLabel,
	jobTypeLabel
} from './job-labels';

describe('localized durable job codes', () => {
	beforeEach(() => {
		h.locale = 'en';
	});

	it('renders the same persisted status and type in the current locale', () => {
		expect(jobStatusLabel('completed')).toBe('en:jobs_status_completed');
		expect(jobTypeLabel('apply')).toBe('en:jobs_type_apply');

		h.locale = 'pt-BR';
		expect(jobStatusLabel('completed')).toBe('pt-BR:jobs_status_completed');
		expect(jobTypeLabel('apply')).toBe('pt-BR:jobs_type_apply');
	});

	it('uses localized unknown labels without exposing future machine codes', () => {
		expect(jobStatusLabel('future_status')).toBe('en:jobs_status_unknown');
		expect(jobTypeLabel('future_job')).toBe('en:jobs_type_unknown');
	});

	it('labels the selective TMDB repair execution and its scan phase', () => {
		expect(jobTypeLabel('tmdb_repair')).toBe('en:jobs_type_tmdb_repair');
		expect(jobPhaseLabel('tmdb_repair_scan')).toBe('en:jobs_phase_tmdb_repair_scan');
	});

	it('labels rejected credentials and the generic failure without echoing the code', () => {
		expect(jobErrorLabel('credentials_rejected')).toBe('en:jobs_error_credentials_rejected');
		expect(jobErrorLabel('job_failed')).toBe('en:jobs_error_generic');
		expect(jobErrorLabel(null)).toBe('en:jobs_error_generic');
		expect(jobErrorLabel('something_new')).toBe('en:jobs_error_unknown');
	});

	it('surfaces the stored error text unless it only repeats the code', () => {
		expect(
			jobErrorDetail('job_failed', 'HTTP 401 for http://192.0.2.10:32400/library/sections')
		).toBe('HTTP 401 for http://192.0.2.10:32400/library/sections');
		expect(jobErrorDetail('job_failed', 'job_failed')).toBeNull();
		expect(jobErrorDetail('job_failed', '  ')).toBeNull();
		expect(jobErrorDetail('job_failed', null)).toBeNull();
	});
});
