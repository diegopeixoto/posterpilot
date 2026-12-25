/**
 * Seasonal theme — client side of the December greeting and theme loan. Posts
 * one choice and repaints from the server's answer, the same way the Appearance
 * settings do, so the theme changes without a reload.
 */

import { applyAppearance } from './apply.client';
import type { ResolvedAppearance } from './resolve';
import { chrome } from '$lib/stores/chrome.svelte';

export type SeasonalAction = 'start' | 'decline' | 'stop' | 'dismiss_greeting';

/** Returns false when the server refused or could not be reached. */
export async function sendSeasonalAction(action: SeasonalAction): Promise<boolean> {
	try {
		const response = await fetch('/api/appearance/seasonal', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action })
		});
		if (!response.ok) return false;
		const state = (await response.json()) as { resolved: ResolvedAppearance };
		if (action === 'start' || action === 'stop') {
			applyAppearance(state.resolved);
			chrome.setNavPlacement(state.resolved.navPlacement);
		}
		return true;
	} catch {
		return false;
	}
}

/** "30 December" in the reader's language, from the ISO day the server sends. */
export function formatSeasonDay(isoDay: string, locale: string): string {
	const [year, month, day] = isoDay.split('-').map(Number);
	return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(
		new Date(year, month - 1, day)
	);
}
