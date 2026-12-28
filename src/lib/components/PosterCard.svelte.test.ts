import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import PosterCard from './PosterCard.svelte';
import type { LibraryListItem } from '$lib/server/queries';

/**
 * Two editions of one film are separate library items with the same title and
 * year. The edition is the only thing telling their cards apart, so it has to
 * reach both the visible caption and the name a screen reader is given.
 */

function item(overrides: Partial<LibraryListItem> = {}): LibraryListItem {
	return {
		id: 7,
		title: 'Blade Runner',
		year: 1982,
		edition: null,
		type: 'movie',
		rating: null,
		ignored: false,
		hasCandidates: false,
		hasPoster: true,
		hasStagedPoster: false,
		posterVersion: '1',
		...overrides
	};
}

describe('PosterCard edition', () => {
	it('shows the edition in the caption and names the poster with it', () => {
		render(PosterCard, { item: item({ edition: 'Final Cut' }) });

		const edition = document.querySelector<HTMLElement>('[data-poster-card-edition]');
		expect(edition?.textContent?.trim()).toBe('Final Cut');
		expect(document.querySelector('img')?.getAttribute('alt')).toBe('Blade Runner (Final Cut)');
	});

	it('adds nothing for an item without an edition', () => {
		render(PosterCard, { item: item() });

		expect(document.querySelector('[data-poster-card-edition]')).toBeNull();
		expect(document.querySelector('img')?.getAttribute('alt')).toBe('Blade Runner');
	});
});
