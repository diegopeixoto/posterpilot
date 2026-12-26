import { m } from '$lib/paraglide/messages';
import type { ShortlistReason } from '$lib/posters/shortlist';
import { providerLabel } from '$lib/provider-label';

/** Why a poster is on the shortlist, in the reader's language. */
export function shortlistReasonText(reason: ShortlistReason): string {
	switch (reason.kind) {
		case 'franchise':
			return m.shortlist_reason_franchise({ count: reason.titles });
		case 'favourite':
			return m.shortlist_reason_favourite();
		case 'habit':
			return m.shortlist_reason_habit({ count: reason.titles });
		case 'franchise_cover':
			return m.shortlist_reason_franchise_cover({ count: reason.titles, total: reason.of });
		case 'set':
			if (!reason.seasons) return m.shortlist_reason_background();
			return reason.background
				? m.shortlist_reason_seasons_background({ count: reason.seasons })
				: m.shortlist_reason_seasons({ count: reason.seasons });
		case 'poster_match':
			return m.shortlist_reason_poster_match();
		case 'poster_set':
			return m.shortlist_reason_poster_set();
		case 'titled':
			return m.shortlist_reason_titled({ provider: providerLabel(reason.provider) });
		case 'popular':
			return m.shortlist_reason_popular({ provider: providerLabel(reason.provider) });
	}
}
