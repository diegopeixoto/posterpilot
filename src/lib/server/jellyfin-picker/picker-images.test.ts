import { expect, it } from 'vitest';
import { styleOf } from '$lib/posters/matching-style';
import { pickerImages, type PickerCandidate } from './picker-images';

const art = (id: number, setAuthor: string | null, more: Partial<PickerCandidate> = {}) =>
	({
		id,
		provider: 'mediux',
		setId: String(id),
		setAuthor,
		kind: 'poster',
		season: null,
		episode: null,
		score: id,
		url: `https://img.mediux.io/${id}`,
		language: 'en',
		width: null,
		height: null,
		...more
	}) as PickerCandidate;
const title = { season: null, episode: null };

it('leads with the matching style, then favourites, then score', () => {
	const matching = art(1, 'Match');
	const images = pickerImages(
		[art(9, 'Other'), art(2, 'Ana'), matching],
		title,
		styleOf(matching),
		new Set(['ana'])
	);
	expect(images.map(({ label }) => label)).toEqual([
		'Match · MediUX',
		'★ Ana · MediUX',
		'Other · MediUX'
	]);
});

it('keeps to the requested season and drops links that no longer work', () => {
	const season = art(1, 'Ana', { kind: 'season', season: 1 });
	const all = [
		season,
		art(2, 'Ana'),
		art(3, 'Ana', { kind: 'season', season: 2 }),
		art(4, 'Ana', { kind: 'season', season: 1, url: 'https://api.mediux.pro/assets/x' }),
		art(5, null, { kind: 'season', season: 1, provider: 'tmdb' })
	];
	const images = pickerImages(all, { season: 1, episode: null }, null, new Set());
	expect(images.map(({ id }) => id)).toEqual([1]);
});

it("removes markup from creators' names", () => {
	const [image] = pickerImages([art(1, '<img src=x onerror="x">Bo')], title, null, new Set());
	expect(image.label).toBe('img src=x onerror=xBo · MediUX');
});
