/**
 * Jellyfin / Emby provider.
 *
 * Jellyfin forked from Emby, so their relevant HTTP endpoints match: identity via
 * `GET /System/Info`, library + item listing via `/Items`, external ids in
 * `ProviderIds`, current art via `/Items/{id}/Images/{type}`, and apply via
 * `POST /Items/{id}/Images/{type}`. The few real differences (auth header name)
 * are isolated behind the `flavor` flag.
 *
 * All pure mapping (ProviderIds → guids, `/Items` JSON → `ServerItem[]`) lives in
 * `emby-parse.ts` and is unit-tested; this module only does the network calls.
 */

import {
	buildEmbyLibraryMembershipIndex,
	buildEmbyImageUrl,
	mapChildren,
	mapItems,
	mapLibraries,
	mapNativeCollection,
	parseAuthResult,
	scopeEmbyCollectionMembers,
	type AuthResult,
	type RawEmbyItemsResponse
} from './emby-parse';
import { librariesNotSavingArtwork, type RawVirtualFolder } from './artwork-storage';
import { defaultMediaServerCapabilities, mediaServerIdentity } from './capabilities';
import type {
	ConnectionResult,
	LockField,
	MediaServer,
	ServerChild,
	ServerItem,
	ServerLibrary,
	ServerNativeCollection
} from './types';
import { downloadRemoteArtwork, safeArtworkRedirectPolicy } from '$lib/server/remote-artwork';
import { version } from '$lib/version';

export type EmbyFlavor = 'jellyfin' | 'emby';

/**
 * A login failure that carries the HTTP status the API route should return, so
 * invalid credentials (401) are distinguishable from upstream/network errors (502).
 */
export class MediaServerLoginError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'MediaServerLoginError';
	}
}

/**
 * Exchange a username + password for an access token via `/Users/AuthenticateByName`,
 * so users don't have to hunt for an API key. The pre-token request still needs a
 * client-identification header: Jellyfin reads `Authorization: MediaBrowser ...`,
 * Emby reads `X-Emby-Authorization` — we send both for resilience. The returned
 * access token is then stored (encrypted) as the server's API key.
 */
export async function loginByName(
	baseUrl: string,
	username: string,
	password: string,
	flavor: EmbyFlavor
): Promise<AuthResult> {
	const base = normalizeBase(baseUrl);
	const label = flavor === 'jellyfin' ? 'Jellyfin' : 'Emby';
	const authValue = `MediaBrowser Client="PosterPilot", Device="PosterPilot", DeviceId="posterpilot", Version="${version}"`;
	let res: Response;
	try {
		res = await fetch(`${base}/Users/AuthenticateByName`, {
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				Authorization: authValue,
				'X-Emby-Authorization': authValue
			},
			body: JSON.stringify({ Username: username, Pw: password }),
			// A login endpoint should never redirect; refuse to follow one (SSRF hardening).
			redirect: 'error',
			signal: AbortSignal.timeout(8000)
		});
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		throw new MediaServerLoginError(`Unreachable: could not connect to ${label} (${reason}).`, 502);
	}
	if (res.status === 401 || res.status === 403) {
		throw new MediaServerLoginError(
			`Unauthorized: ${label} rejected the username or password.`,
			401
		);
	}
	if (!res.ok) {
		throw new MediaServerLoginError(
			`${label} returned HTTP ${res.status} ${res.statusText} during login.`,
			502
		);
	}
	const result = parseAuthResult((await res.json()) as Parameters<typeof parseAuthResult>[0]);
	if (!result) {
		throw new MediaServerLoginError(`${label} login did not return an access token.`, 502);
	}
	return result;
}

/** Strip a single trailing slash so paths concatenate cleanly. */
function normalizeBase(baseUrl: string): string {
	return baseUrl.replace(/\/+$/, '');
}

/**
 * Auth + accept headers for the chosen flavor. Jellyfin authenticates via
 * `Authorization: MediaBrowser Token="<key>"`; Emby via `X-Emby-Token: <key>`.
 * Both also commonly accept `X-MediaBrowser-Token`, which we send for resilience.
 */
function authHeaders(apiKey: string, flavor: EmbyFlavor): Record<string, string> {
	const common: Record<string, string> = {
		Accept: 'application/json',
		'X-MediaBrowser-Token': apiKey
	};
	if (flavor === 'jellyfin') {
		return {
			...common,
			Authorization: `MediaBrowser Token="${apiKey}"`
		};
	}
	return {
		...common,
		'X-Emby-Token': apiKey
	};
}

interface SystemInfo {
	ServerName?: string;
	Version?: string;
}

interface RawEmbyUser {
	Id?: string;
	Policy?: { IsAdministrator?: boolean } | null;
}

/** Convert image bytes to a base64 string (the documented image POST body). */
function toBase64(data: ArrayBuffer): string {
	return Buffer.from(data).toString('base64');
}

/**
 * Construct a Jellyfin/Emby `MediaServer` bound to a base URL + API key.
 *
 * @param baseUrl The server base URL.
 * @param apiKey The API key used for authentication.
 * @param flavor `jellyfin` or `emby` — selects the auth header dialect.
 */
export function embyLikeProvider(
	baseUrl: string,
	apiKey: string,
	flavor: EmbyFlavor,
	context: Pick<MediaServer, 'identity' | 'capabilities'> = {
		identity: mediaServerIdentity(flavor),
		capabilities: defaultMediaServerCapabilities(flavor)
	}
): MediaServer {
	const base = normalizeBase(baseUrl);
	const headers = authHeaders(apiKey, flavor);
	const label = flavor === 'jellyfin' ? 'Jellyfin' : 'Emby';

	// Resolved once per instance: `undefined` = not looked up yet, `null` = no user
	// available (fall back to the userless list). See resolveLibraryUserId.
	let cachedLibraryUserId: string | null | undefined;

	// Every request aborts instead of hanging a worker when the server stalls
	// mid-connection: metadata reads fail fast, image transfers get a budget
	// sized for big files on slow links, and whole-library scans a generous one
	// because listing a section of a few thousand items legitimately takes 30s+
	// (#91) — a timeout below the server's real response time makes sync
	// permanently unable to succeed, not merely slow. The scan budget is only
	// for background-job listings, never interactive single-item reads.
	const JSON_TIMEOUT_MS = 15_000;
	const LIBRARY_READ_TIMEOUT_MS = 120_000;
	const IMAGE_TIMEOUT_MS = 30_000;
	const MAX_REMOTE_ARTWORK_BYTES = 50 * 1024 * 1024;

	async function getJson<T>(path: string, timeoutMs = JSON_TIMEOUT_MS): Promise<T> {
		const res = await fetch(`${base}${path}`, {
			headers,
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) {
			throw new Error(`${label} returned HTTP ${res.status} ${res.statusText} for ${path}`);
		}
		return (await res.json()) as T;
	}

	/**
	 * Resolve a user id to read the library the way the Jellyfin UI does. A bare API key
	 * is userless, so `/Items` returns every merged version (MergeVersions) as its own
	 * item plus library extras; `/Users/{id}/Items` collapses the merges, hides extras,
	 * and is the only form that carries UserData (watched). Only an administrator is
	 * eligible: an admin sees every library, while a restricted user's smaller view
	 * would silently prune items from the sync, so with no admin the userless list is
	 * the safer read. Returns null when no admin resolves so listItems can fall back
	 * to the userless list rather than fail the whole sync.
	 *
	 * Only a completed `/Users` lookup is cached. A transient failure (server
	 * restarting, timeout) must not pin the userless view for the lifetime of this
	 * instance — flipping between the scoped and userless views across syncs would
	 * churn merged-version items in and out of the database.
	 */
	async function resolveLibraryUserId(): Promise<string | null> {
		if (cachedLibraryUserId !== undefined) return cachedLibraryUserId;
		try {
			const users = await getJson<RawEmbyUser[]>('/Users');
			cachedLibraryUserId = users.find((user) => user.Policy?.IsAdministrator)?.Id ?? null;
		} catch {
			return null;
		}
		return cachedLibraryUserId;
	}

	/**
	 * Path for an `/Items`-style list read under an already-resolved user scope.
	 * Pure so multi-read flows (listNativeCollections) can pin one scope for
	 * every read of an invocation instead of re-resolving per call.
	 */
	function itemsListPathFor(userId: string | null, query: string): string {
		return userId ? `/Users/${encodeURIComponent(userId)}/Items?${query}` : `/Items?${query}`;
	}

	/**
	 * Path for an `/Items`-style list read. Reads go through the user-scoped
	 * endpoint so the server collapses merged versions into one item, hides
	 * library extras, and attaches UserData (watched) — matching exactly what
	 * the user sees in the UI. Only a bare API key with no resolvable user
	 * falls back to the userless `/Items`.
	 */
	async function itemsListPath(query: string): Promise<string> {
		return itemsListPathFor(await resolveLibraryUserId(), query);
	}

	/** POST raw image bytes (base64 body + image content-type) to an Images endpoint. */
	async function postImage(
		itemId: string,
		imageType: 'Primary' | 'Backdrop',
		data: ArrayBuffer,
		contentType: string
	): Promise<void> {
		const url = `${base}/Items/${encodeURIComponent(itemId)}/Images/${imageType}`;
		const res = await fetch(url, {
			method: 'POST',
			headers: { ...headers, 'Content-Type': contentType },
			body: toBase64(data),
			signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
		});
		if (!res.ok) {
			throw new Error(`${label} rejected the image upload: HTTP ${res.status} ${res.statusText}`);
		}
	}

	/** Fetch an image URL into bytes + its content type for byte-based apply. */
	async function fetchImage(url: string): Promise<{ data: ArrayBuffer; contentType: string }> {
		const downloaded = await downloadRemoteArtwork(url, {
			maxBytes: MAX_REMOTE_ARTWORK_BYTES,
			timeoutMs: IMAGE_TIMEOUT_MS,
			maxRedirects: 3,
			validateUrl: safeArtworkRedirectPolicy
		});
		return { data: downloaded.bytes, contentType: downloaded.contentType };
	}

	async function readCurrentArtwork(itemId: string, kind: 'poster' | 'background') {
		// Read the item through the userless list form `/Items?ids=…` rather than the
		// single-item `/Items/{id}`: Jellyfin 10.11.x dropped the latter and answers it
		// with HTTP 400, which would kill every apply that has a staged selection while
		// planning. The list form still works with just an API key. `.Items[0]` is the
		// requested item (empty array => item is gone => no artwork to compare against).
		const listed = await getJson<RawEmbyItemsResponse>(`/Items?ids=${encodeURIComponent(itemId)}`);
		const item = listed.Items?.[0];
		if (!item) return null;
		const imageType = kind === 'poster' ? ('Primary' as const) : ('Backdrop' as const);
		const identity = kind === 'poster' ? item.ImageTags?.Primary : item.BackdropImageTags?.[0];
		if (!identity) return null;
		const url = buildEmbyImageUrl(base, itemId, imageType, identity, apiKey)!;
		const response = await fetch(
			`${base}/Items/${encodeURIComponent(itemId)}/Images/${imageType}`,
			{ headers, signal: AbortSignal.timeout(15_000) }
		);
		if (response.status === 404) return null;
		if (!response.ok) {
			throw new Error(`${label} artwork read failed (${response.status}).`);
		}
		return {
			kind,
			url,
			identity,
			data: await response.arrayBuffer(),
			contentType: response.headers.get('content-type')
		};
	}

	/**
	 * Apply a backdrop so the new image actually becomes the visible one. Jellyfin's
	 * `POST /Items/{id}/Images/Backdrop` APPENDS, so the new backdrop lands behind the
	 * existing one(s); Jellyfin/Infuse keep showing `BackdropImageTags[0]`, and the
	 * post-write verification reads that same [0], sees it unchanged, and fails the
	 * operation (`artwork_unchanged_after_write`).
	 *
	 * We capture the existing count, append the new image, then remove exactly that many
	 * backdrops by repeatedly deleting index 0. Posting first keeps the operation
	 * non-destructive when upload fails. Deleting by count rather than response-derived
	 * indices is also important because Jellyfin returns `BackdropImageTags` ordered by
	 * resolution, NOT by the internal index that `DELETE /Images/Backdrop/{i}` uses.
	 * After N index-0 removals, the appended image is the sole remaining backdrop.
	 */
	async function postBackdropReplacing(
		itemId: string,
		data: ArrayBuffer,
		contentType: string
	): Promise<void> {
		// The count read is as best-effort as the deletes below: a stale extra
		// backdrop is cosmetic, failing the whole apply over a transient read is worse.
		let remaining = 0;
		try {
			const before = await getJson<RawEmbyItemsResponse>(
				`/Items?ids=${encodeURIComponent(itemId)}`
			);
			remaining = before.Items?.[0]?.BackdropImageTags?.length ?? 0;
		} catch {
			// remaining stays 0: skip pruning, still write the new backdrop.
		}
		// Never destroy the current artwork until the replacement upload has succeeded.
		await postImage(itemId, 'Backdrop', data, contentType);
		while (remaining > 0) {
			try {
				const res = await fetch(`${base}/Items/${encodeURIComponent(itemId)}/Images/Backdrop/0`, {
					method: 'DELETE',
					headers,
					signal: AbortSignal.timeout(JSON_TIMEOUT_MS)
				});
				// 404 => already gone; a hard error => stop pruning. The new backdrop is
				// already present, and retaining stale extras is safer than failing the apply.
				if (!res.ok && res.status !== 404) break;
			} catch {
				break;
			}
			remaining -= 1;
		}
	}

	async function deleteCurrentArtwork(itemId: string, kind: 'poster' | 'background') {
		const imagePath = kind === 'poster' ? 'Primary' : 'Backdrop/0';
		const response = await fetch(
			`${base}/Items/${encodeURIComponent(itemId)}/Images/${imagePath}`,
			{ method: 'DELETE', headers, signal: AbortSignal.timeout(JSON_TIMEOUT_MS) }
		);
		if (response.status === 404) return;
		if (!response.ok) throw new Error(`${label} artwork delete failed (${response.status}).`);
	}

	/**
	 * Set the item-level `LockData` flag via the metadata-edit update endpoint.
	 *
	 * `POST /Items/{itemId}` assigns request fields onto the stored item
	 * unconditionally, so a partial DTO would wipe Name, Overview, Genres,
	 * ProviderIds, and more. The lock therefore round-trips the complete item DTO
	 * read from the user-scoped single-item endpoint — the same read-modify-write
	 * the Jellyfin web metadata editor performs. The userless list form
	 * (`/Items?ids=…`) returns an incomplete DTO and must never feed this write.
	 */
	async function readFullItem(itemId: string): Promise<Record<string, unknown>> {
		const userId = await resolveLibraryUserId();
		if (!userId) {
			throw new Error(
				`${label} artwork locking requires an administrator user to read the full item; none was resolvable.`
			);
		}
		const readPath = `/Users/${encodeURIComponent(userId)}/Items/${encodeURIComponent(itemId)}`;
		return getJson<Record<string, unknown>>(readPath);
	}

	async function setItemLockData(itemId: string, locked: boolean): Promise<void> {
		const item = await readFullItem(itemId);
		// Nothing to write: skipping the round-trip also avoids re-sending a DTO
		// whose other fields someone may be editing right now.
		if ((item.LockData === true) === locked) return;
		// `Trickplay` (server-generated scrub data) cannot round-trip through this
		// endpoint: Jellyfin answers HTTP 500 failing to deserialize
		// `TrickplayInfoDto` (System.Text.Json constructor binding; observed on
		// 12.1.0). Omitting it does not clear the stored trickplay data (verified
		// against a live server).
		delete item.Trickplay;
		const response = await fetch(`${base}/Items/${encodeURIComponent(itemId)}`, {
			method: 'POST',
			headers: { ...headers, 'Content-Type': 'application/json' },
			body: JSON.stringify({ ...item, LockData: locked }),
			signal: AbortSignal.timeout(JSON_TIMEOUT_MS)
		});
		if (!response.ok) {
			throw new Error(
				`${label} rejected the artwork lock update: HTTP ${response.status} ${response.statusText}`
			);
		}
	}

	return {
		type: flavor,
		identity: context.identity,
		capabilities: context.capabilities,

		async testConnection(): Promise<ConnectionResult> {
			try {
				// Abort after 8s so an unreachable/wrong URL fails fast instead of hanging.
				const res = await fetch(`${base}/System/Info`, {
					headers,
					signal: AbortSignal.timeout(8000)
				});
				if (res.status === 401 || res.status === 403) {
					return {
						ok: false,
						unauthorized: true,
						error: `Unauthorized: the ${label} API key was rejected (${res.status}).`
					};
				}
				if (!res.ok) {
					return { ok: false, error: `${label} returned HTTP ${res.status} ${res.statusText}.` };
				}
				const info = (await res.json()) as SystemInfo;
				return { ok: true, serverName: info.ServerName, version: info.Version };
			} catch (err) {
				const reason = err instanceof Error ? err.message : String(err);
				return { ok: false, error: `Unreachable: could not connect to ${label} (${reason}).` };
			}
		},

		async listLibraries(): Promise<ServerLibrary[]> {
			// MediaFolders enumerates the top-level libraries with their CollectionType.
			const res = await getJson<RawEmbyItemsResponse>('/Library/MediaFolders');
			return mapLibraries(res);
		},

		// Only Jellyfin's local-image precedence was verified, so Emby stays silent.
		...(flavor === 'jellyfin' && {
			async librariesNotSavingArtwork(): Promise<string[]> {
				return librariesNotSavingArtwork(
					await getJson<RawVirtualFolder[]>('/Library/VirtualFolders')
				);
			}
		}),

		async listItems(libraryKey: string): Promise<ServerItem[]> {
			const params = new URLSearchParams({
				ParentId: libraryKey,
				Recursive: 'true',
				IncludeItemTypes: 'Movie,Series',
				Fields: 'ProviderIds,ProductionYear,DateLastModified,DateCreated',
				EnableUserData: 'true',
				EnableImageTypes: 'Primary,Backdrop'
			});
			const res = await getJson<RawEmbyItemsResponse>(
				await itemsListPath(params.toString()),
				LIBRARY_READ_TIMEOUT_MS
			);
			return mapItems(res, base, apiKey);
		},

		async listNativeCollections(libraryKeys: string[]): Promise<ServerNativeCollection[]> {
			const selectedLibraryKeys = [...new Set(libraryKeys.filter((key) => key.length > 0))];
			if (selectedLibraryKeys.length === 0) return [];

			// Every read here is user-scoped like listItems: the snapshots feed a
			// member-id intersection against the library sync, so both sides must see
			// the same collapsed ids or merged-version members silently drop out.
			// Resolved ONCE for the whole invocation — failed lookups are deliberately
			// not cached (retry on the next call), so per-read resolution could mix
			// userless and user-scoped reads mid-snapshot and the intersection would
			// compare ids from two different views.
			const libraryUserId = await resolveLibraryUserId();
			const librarySnapshots = await Promise.all(
				selectedLibraryKeys.map(async (libraryKey) => {
					const libraryParams = new URLSearchParams({
						ParentId: libraryKey,
						Recursive: 'true',
						IncludeItemTypes: 'Movie,Series',
						Fields: 'ProductionYear',
						GroupItemsIntoCollections: 'false'
					});
					return {
						libraryKey,
						response: await getJson<RawEmbyItemsResponse>(
							itemsListPathFor(libraryUserId, libraryParams.toString()),
							LIBRARY_READ_TIMEOUT_MS
						)
					};
				})
			);
			const libraryMembership = buildEmbyLibraryMembershipIndex(librarySnapshots);

			const params = new URLSearchParams({
				Recursive: 'true',
				IncludeItemTypes: 'BoxSet',
				Fields: 'ProductionYear',
				EnableImageTypes: 'Primary,Backdrop'
			});
			const boxSets = await getJson<RawEmbyItemsResponse>(
				itemsListPathFor(libraryUserId, params.toString()),
				LIBRARY_READ_TIMEOUT_MS
			);
			const collections: ServerNativeCollection[] = [];
			for (const boxSet of boxSets.Items ?? []) {
				if (!boxSet.Id) continue;
				const memberParams = new URLSearchParams({
					ParentId: boxSet.Id,
					Recursive: 'true',
					IncludeItemTypes: 'Movie,Series',
					Fields: 'ProductionYear',
					GroupItemsIntoCollections: 'false'
				});
				const members = await getJson<RawEmbyItemsResponse>(
					itemsListPathFor(libraryUserId, memberParams.toString()),
					LIBRARY_READ_TIMEOUT_MS
				);
				const scopedMembers = scopeEmbyCollectionMembers(members, libraryMembership);
				if (scopedMembers.libraryKeys.length === 0) continue;
				const collection = mapNativeCollection(
					boxSet,
					scopedMembers.membersResponse,
					base,
					apiKey,
					scopedMembers.libraryKeys
				);
				if (collection) {
					collections.push({
						...collection,
						capabilities: {
							posterWrite: context.capabilities.collectionArtwork ?? 'supported',
							backgroundWrite: context.capabilities.collectionArtwork ?? 'supported'
						}
					});
				}
			}
			return collections;
		},

		async applyCollectionPosterUrl(collectionId: string, url: string): Promise<void> {
			const { data, contentType } = await fetchImage(url);
			await postImage(collectionId, 'Primary', data, contentType);
		},

		async applyCollectionPosterBytes(
			collectionId,
			data,
			contentType = 'image/jpeg'
		): Promise<void> {
			await postImage(collectionId, 'Primary', data, contentType);
		},

		async applyCollectionBackgroundUrl(collectionId: string, url: string): Promise<void> {
			const { data, contentType } = await fetchImage(url);
			await postBackdropReplacing(collectionId, data, contentType);
		},

		async applyCollectionBackgroundBytes(
			collectionId,
			data,
			contentType = 'image/jpeg'
		): Promise<void> {
			await postBackdropReplacing(collectionId, data, contentType);
		},

		readCollectionArtwork: readCurrentArtwork,

		deleteCollectionArtwork: deleteCurrentArtwork,

		async listSeasons(showId: string): Promise<ServerChild[]> {
			const params = new URLSearchParams({
				ParentId: showId,
				IncludeItemTypes: 'Season',
				Fields: 'DateLastModified',
				EnableImageTypes: 'Primary,Backdrop'
			});
			// User-scoped like listItems so merged episode versions collapse and the
			// children match what the UI shows for the show.
			return mapChildren(
				await getJson<RawEmbyItemsResponse>(await itemsListPath(params.toString())),
				base,
				apiKey
			);
		},

		async listEpisodes(seasonId: string): Promise<ServerChild[]> {
			const params = new URLSearchParams({
				ParentId: seasonId,
				IncludeItemTypes: 'Episode',
				Fields: 'DateLastModified',
				EnableImageTypes: 'Primary,Backdrop'
			});
			return mapChildren(
				await getJson<RawEmbyItemsResponse>(await itemsListPath(params.toString())),
				base,
				apiKey
			);
		},

		async applyPosterUrl(itemId: string, url: string): Promise<void> {
			const { data, contentType } = await fetchImage(url);
			await postImage(itemId, 'Primary', data, contentType);
		},

		async applyPosterBytes(itemId, data, contentType = 'image/jpeg'): Promise<void> {
			await postImage(itemId, 'Primary', data, contentType);
		},

		async applyBackgroundUrl(itemId: string, url: string): Promise<void> {
			const { data, contentType } = await fetchImage(url);
			await postBackdropReplacing(itemId, data, contentType);
		},

		async applyBackgroundBytes(itemId, data, contentType = 'image/jpeg'): Promise<void> {
			await postBackdropReplacing(itemId, data, contentType);
		},

		readArtwork: readCurrentArtwork,

		deleteArtwork: deleteCurrentArtwork,

		// Jellyfin/Emby expose no per-image lock; `LockData` is item-level and blocks
		// both metadata and image providers for the item on ordinary refreshes. Both
		// artwork fields therefore map to the same item-level flag, mirroring the
		// Plex field locks' protective intent.
		async lockField(itemId: string, _field: LockField, locked: boolean): Promise<void> {
			await setItemLockData(itemId, locked);
		},

		async readFieldLock(itemId: string, _field: LockField): Promise<boolean> {
			return (await readFullItem(itemId)).LockData === true;
		}
	};
}
