/**
 * Seasonal theme — pure rules for the December Christmas offer.
 *
 * The offer is a *loan*, not a setting change: the user's saved theme and
 * overrides are never touched. A seasonal theme is stored beside them with the
 * moment it ends, and the resolver simply prefers it until then. When the time
 * passes (or the user ends it early) the saved appearance is what is left, so
 * "go back to the theme I had" needs no bookkeeping and cannot go wrong.
 *
 * All dates are the server's local time: one instance has one clock, and it is
 * the same one that renders the first paint.
 */

export const CHRISTMAS_THEME_ID = 'christmas';

/** Month (0-based) and the days of it the Christmas season covers, inclusive. */
const SEASON_MONTH = 11;
const SEASON_FIRST_DAY = 1;
const SEASON_LAST_DAY = 30;

export interface Season {
	/** Year the season belongs to; what "already answered" is remembered against. */
	year: number;
	themeId: string;
	/** First instant after the season: 31 December 00:00, before the new year. */
	endsAt: Date;
	/** Last full day of the season, for "until 30 December" in the UI. */
	lastDay: Date;
}

/** The season `now` falls in, or null outside 1–30 December. */
export function currentSeason(now: Date): Season | null {
	if (now.getMonth() !== SEASON_MONTH) return null;
	const day = now.getDate();
	if (day < SEASON_FIRST_DAY || day > SEASON_LAST_DAY) return null;
	const year = now.getFullYear();
	return {
		year,
		themeId: CHRISTMAS_THEME_ID,
		endsAt: new Date(year, SEASON_MONTH, SEASON_LAST_DAY + 1),
		lastDay: new Date(year, SEASON_MONTH, SEASON_LAST_DAY)
	};
}

export interface StoredSeasonal {
	/** Theme on loan, or null. */
	themeId: string | null;
	/** Epoch milliseconds the loan ends at. */
	until: number | null;
	/** Year whose greeting bar was closed. */
	greetingDismissedYear: number | null;
	/** Year whose theme offer was answered, either way. */
	offerAnsweredYear: number | null;
}

/** The theme on loan right now, or null once it has run out. */
export function activeSeasonalTheme(stored: StoredSeasonal, now: Date): string | null {
	if (!stored.themeId || stored.until === null) return null;
	return now.getTime() < stored.until ? stored.themeId : null;
}

/** What the layout needs to draw the greeting, the offer and the settings note. */
export interface SeasonalView {
	/** Show the greeting bar. */
	greeting: boolean;
	/** Open the theme offer when the app starts. */
	offer: boolean;
	/** The seasonal theme is the one on screen. */
	active: boolean;
	themeId: string;
	/** ISO date of the last full day, e.g. `2026-12-30`. */
	lastDay: string;
}

function isoDay(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Decide what to show. `savedThemeId` is the user's own theme: someone who
 * already picked Christmas for themselves is not offered it on loan.
 */
export function seasonalView(
	stored: StoredSeasonal,
	savedThemeId: string,
	now: Date
): SeasonalView | null {
	const season = currentSeason(now);
	const active = activeSeasonalTheme(stored, now) !== null;
	if (!season) {
		// A loan can only end inside the season, so nothing is active out of it.
		return null;
	}
	return {
		greeting: stored.greetingDismissedYear !== season.year,
		offer: !active && savedThemeId !== season.themeId && stored.offerAnsweredYear !== season.year,
		active,
		themeId: season.themeId,
		lastDay: isoDay(season.lastDay)
	};
}
