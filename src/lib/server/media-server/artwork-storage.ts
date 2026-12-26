/**
 * Which Jellyfin libraries keep uploaded artwork away from the media.
 *
 * With "Save artwork into media folders" off, Jellyfin stores an uploaded image in
 * its own data directory while its local-image scan still prefers any image file
 * sitting next to the media. An applied poster then looks right until the next
 * refresh, when the older file wins again. `LockData` does not prevent it.
 */

export interface RawVirtualFolder {
	Name?: string | null;
	CollectionType?: string | null;
	LibraryOptions?: { SaveLocalMetadata?: boolean | null } | null;
}

/** Absent and `mixed` both describe a library that can hold movies and shows. */
const VIDEO_COLLECTIONS = new Set(['movies', 'tvshows', 'mixed']);

/**
 * Names of the movie/show libraries with the option explicitly off. A library whose
 * options were not returned is skipped: an unknown setting is not a problem to report.
 */
export function librariesNotSavingArtwork(folders: readonly RawVirtualFolder[]): string[] {
	return folders
		.filter((folder) => VIDEO_COLLECTIONS.has((folder.CollectionType || 'mixed').toLowerCase()))
		.filter((folder) => folder.LibraryOptions?.SaveLocalMetadata === false)
		.map((folder) => folder.Name?.trim() ?? '')
		.filter(Boolean);
}
