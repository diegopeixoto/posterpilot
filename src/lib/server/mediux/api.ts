/**
 * Pure mapping of Mediux Public API responses (https://api.mediux.io) to candidate sets.
 *
 * Mediux moved from mediux.pro to mediux.io, put its web pages behind a Cloudflare
 * challenge and retired the old image host (api.mediux.pro). Discovery now reads the
 * anonymous Public API instead of scraping listing pages:
 *
 * - `/movies/{id}/assets` and `/shows/{id}/assets` list every public Asset made for the
 *   title, grouped by slot, each with its Set and creator.
 * - `/seasons/{id}/assets` adds a Season's posters and each Episode's title cards.
 *
 * Responses give images as `{ id, extension }`; URLs are built on https://img.mediux.io
 * (see https://docs.mediux.io/api/guides/image-urls.md). Kept free of the network so it
 * can be unit-tested; `scraper.ts` does the requests.
 */

import type {
	ArtworkLanguageProvenance,
	CandidateKind,
	MediuxCandidate,
	MediuxSet
} from '$lib/server/types';

export const MEDIUX_API_BASE = 'https://api.mediux.io';
const IMAGE_BASE = 'https://img.mediux.io/assets';

/** One Asset as the Public API returns it. Only the fields discovery reads. */
interface MediuxApiAsset {
	id: string;
	extension: string;
	language: string | null;
	width: number;
	height: number;
	set: { kind: string; id: number } | null;
	creator: { id: string; username: string };
	updatedAt: string;
}

interface AssetGroups {
	posters?: unknown;
	backdrops?: unknown;
	episodes?: unknown;
}

/** The original file, which media servers can read (resized copies are AVIF only). */
function mediuxOriginalUrl(asset: Pick<MediuxApiAsset, 'id' | 'extension'>): string {
	return `${IMAGE_BASE}/original/${asset.id}.${asset.extension}`;
}

/** The smallest grid size; every community-art slot has `w300`. */
function mediuxPreviewUrl(asset: Pick<MediuxApiAsset, 'id'>): string {
	return `${IMAGE_BASE}/w300/${asset.id}.avif`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isAsset(value: unknown): value is MediuxApiAsset {
	if (!value || typeof value !== 'object') return false;
	const v = value as Record<string, unknown>;
	return (
		typeof v.id === 'string' &&
		UUID_RE.test(v.id) &&
		typeof v.extension === 'string' &&
		/^[a-z0-9]+$/i.test(v.extension) &&
		!!v.creator &&
		typeof (v.creator as { username?: unknown }).username === 'string'
	);
}

function assetsOf(group: unknown): MediuxApiAsset[] {
	return Array.isArray(group) ? group.filter(isAsset) : [];
}

/** `xx` is Mediux's textless code; null means the creator left it unset. */
function mediuxLanguage(value: string | null): {
	language: string | null;
	languageProvenance: ArtworkLanguageProvenance;
} {
	if (value === 'xx') return { language: null, languageProvenance: 'untagged' };
	if (typeof value === 'string' && /^[a-z]{2}$/.test(value)) {
		return { language: value, languageProvenance: 'tagged' };
	}
	return { language: null, languageProvenance: 'unknown' };
}

export interface PlacedAsset {
	asset: MediuxApiAsset;
	kind: CandidateKind;
	season: number | null;
	episode: number | null;
}

function setKey(asset: MediuxApiAsset): string {
	return asset.set ? String(asset.set.id) : 'unknown';
}

function toCandidate({ asset, kind, season, episode }: PlacedAsset): MediuxCandidate {
	return {
		setId: setKey(asset),
		setAuthor: asset.creator.username,
		providerAssetId: asset.id,
		url: mediuxOriginalUrl(asset),
		previewUrl: mediuxPreviewUrl(asset),
		kind,
		season,
		episode,
		width: Number.isFinite(asset.width) ? asset.width : null,
		height: Number.isFinite(asset.height) ? asset.height : null,
		...mediuxLanguage(asset.language)
	};
}

/** Posters and backdrops of a Movie or Show (`/movies|shows/{id}/assets`). */
export function placeTitleAssets(data: unknown): PlacedAsset[] {
	const groups = (data ?? {}) as AssetGroups;
	return [
		...assetsOf(groups.posters).map((asset) => ({
			asset,
			kind: 'poster' as const,
			season: null,
			episode: null
		})),
		...assetsOf(groups.backdrops).map((asset) => ({
			asset,
			kind: 'background' as const,
			season: null,
			episode: null
		}))
	];
}

/** A Season's posters and its Episodes' title cards (`/seasons/{id}/assets`). */
export function placeSeasonAssets(data: unknown, seasonNumber: number): PlacedAsset[] {
	const groups = (data ?? {}) as AssetGroups;
	const placed: PlacedAsset[] = assetsOf(groups.posters).map((asset) => ({
		asset,
		kind: 'season',
		season: seasonNumber,
		episode: null
	}));
	const episodes = Array.isArray(groups.episodes) ? groups.episodes : [];
	for (const entry of episodes) {
		if (!entry || typeof entry !== 'object') continue;
		const { episodeNumber, titlecards } = entry as {
			episodeNumber?: unknown;
			titlecards?: unknown;
		};
		if (typeof episodeNumber !== 'number') continue;
		for (const asset of assetsOf(titlecards)) {
			placed.push({ asset, kind: 'title_card', season: seasonNumber, episode: episodeNumber });
		}
	}
	return placed;
}

/**
 * Group placed assets by their Set, newest Set first (by its most recently updated
 * asset). A Set's author is its creator; Mediux Sets have a single creator. Assets that
 * belong to no Set share one "unknown" group, as before.
 */
export function groupIntoSets(placed: PlacedAsset[]): MediuxSet[] {
	const bySet = new Map<string, { newest: string; candidates: MediuxCandidate[] }>();
	for (const entry of placed) {
		const key = setKey(entry.asset);
		const group = bySet.get(key) ?? { newest: '', candidates: [] };
		if (entry.asset.updatedAt > group.newest) group.newest = entry.asset.updatedAt;
		group.candidates.push(toCandidate(entry));
		bySet.set(key, group);
	}
	return [...bySet.entries()]
		.sort(([, a], [, b]) => (a.newest < b.newest ? 1 : a.newest > b.newest ? -1 : 0))
		.map(([setId, group]) => ({
			setId,
			author: setId === 'unknown' ? null : (group.candidates[0]?.setAuthor ?? null),
			candidates: group.candidates
		}));
}

/** Read a JSON envelope's `data`, or throw when the body isn't a Mediux response. */
export function mediuxData(body: string): unknown {
	const parsed = JSON.parse(body) as { data?: unknown };
	if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) {
		throw new Error('Mediux response has no data envelope');
	}
	return parsed.data;
}

/** The Season list of a Show detail (`/shows/{id}`): Mediux Season id + number. */
export function showSeasons(data: unknown): Array<{ id: number; seasonNumber: number }> {
	const seasons = (data as { seasons?: unknown } | null)?.seasons;
	if (!Array.isArray(seasons)) return [];
	return seasons
		.filter(
			(s): s is { id: number; seasonNumber: number } =>
				!!s &&
				typeof (s as { id?: unknown }).id === 'number' &&
				typeof (s as { seasonNumber?: unknown }).seasonNumber === 'number'
		)
		.map(({ id, seasonNumber }) => ({ id, seasonNumber }));
}
