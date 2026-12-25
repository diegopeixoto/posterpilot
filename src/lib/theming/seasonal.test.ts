import { describe, expect, it } from 'vitest';
import {
	CHRISTMAS_THEME_ID,
	activeSeasonalTheme,
	currentSeason,
	seasonalView,
	type StoredSeasonal
} from './seasonal';
import { findBuiltinTheme } from './presets';

const none: StoredSeasonal = {
	themeId: null,
	until: null,
	greetingDismissedYear: null,
	offerAnsweredYear: null
};
const at = (month: number, day: number, hour = 12, year = 2026) =>
	new Date(year, month - 1, day, hour);

describe('currentSeason', () => {
	it('covers 1 to 30 December and ends before the new year', () => {
		expect(currentSeason(at(11, 30))).toBeNull();
		expect(currentSeason(at(12, 1, 0))?.year).toBe(2026);
		expect(currentSeason(at(12, 30, 23))).not.toBeNull();
		expect(currentSeason(at(12, 31, 0))).toBeNull();
		expect(currentSeason(at(1, 1, 12, 2027))).toBeNull();
	});

	it('ends at the start of 31 December and names a shipped theme', () => {
		const season = currentSeason(at(12, 25))!;
		expect(season.endsAt).toEqual(new Date(2026, 11, 31));
		expect(season.lastDay).toEqual(new Date(2026, 11, 30));
		expect(season.themeId).toBe(CHRISTMAS_THEME_ID);
		expect(findBuiltinTheme(season.themeId)).toBeDefined();
	});
});

describe('activeSeasonalTheme', () => {
	const loan: StoredSeasonal = {
		...none,
		themeId: CHRISTMAS_THEME_ID,
		until: new Date(2026, 11, 31).getTime()
	};

	it('holds until the loan runs out, then gives the saved theme back', () => {
		expect(activeSeasonalTheme(loan, at(12, 25))).toBe(CHRISTMAS_THEME_ID);
		expect(activeSeasonalTheme(loan, at(12, 30, 23))).toBe(CHRISTMAS_THEME_ID);
		expect(activeSeasonalTheme(loan, at(12, 31, 0))).toBeNull();
		expect(activeSeasonalTheme(loan, at(6, 1, 12, 2027))).toBeNull();
	});

	it('needs both a theme and an end', () => {
		expect(activeSeasonalTheme(none, at(12, 25))).toBeNull();
		expect(activeSeasonalTheme({ ...loan, until: null }, at(12, 25))).toBeNull();
		expect(activeSeasonalTheme({ ...loan, themeId: null }, at(12, 25))).toBeNull();
	});
});

describe('seasonalView', () => {
	it('shows nothing outside the season', () => {
		expect(seasonalView(none, 'posterpilot', at(11, 30))).toBeNull();
		expect(seasonalView(none, 'posterpilot', at(12, 31))).toBeNull();
	});

	it('greets and offers the theme on a first visit in December', () => {
		expect(seasonalView(none, 'posterpilot', at(12, 25))).toEqual({
			greeting: true,
			offer: true,
			active: false,
			themeId: CHRISTMAS_THEME_ID,
			lastDay: '2026-12-30'
		});
	});

	it('remembers a closed greeting and an answered offer for that year only', () => {
		const answered = { ...none, greetingDismissedYear: 2026, offerAnsweredYear: 2026 };
		expect(seasonalView(answered, 'posterpilot', at(12, 26))).toMatchObject({
			greeting: false,
			offer: false
		});
		expect(seasonalView(answered, 'posterpilot', at(12, 5, 12, 2027))).toMatchObject({
			greeting: true,
			offer: true
		});
	});

	it('does not offer a loan of the theme that is already on', () => {
		const loan = {
			...none,
			themeId: CHRISTMAS_THEME_ID,
			until: new Date(2026, 11, 31).getTime(),
			offerAnsweredYear: 2026
		};
		expect(seasonalView(loan, 'monokai', at(12, 25))).toMatchObject({
			active: true,
			offer: false
		});
		expect(seasonalView(none, CHRISTMAS_THEME_ID, at(12, 25))).toMatchObject({
			active: false,
			offer: false
		});
	});
});
