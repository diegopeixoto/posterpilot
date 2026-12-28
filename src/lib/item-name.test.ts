import { describe, expect, it } from 'vitest';
import { itemDisplayName } from './item-name';

describe('itemDisplayName', () => {
	it('adds the year and the edition', () => {
		expect(itemDisplayName({ title: 'Blade Runner', year: 1982, edition: 'Final Cut' })).toBe(
			'Blade Runner (1982, Final Cut)'
		);
	});

	it('adds whichever of the two is known', () => {
		expect(itemDisplayName({ title: 'Blade Runner', year: 1982, edition: null })).toBe(
			'Blade Runner (1982)'
		);
		expect(itemDisplayName({ title: 'Blade Runner', year: null, edition: 'Final Cut' })).toBe(
			'Blade Runner (Final Cut)'
		);
	});

	it('leaves a bare title alone', () => {
		expect(itemDisplayName({ title: 'Blade Runner', year: null })).toBe('Blade Runner');
	});
});
