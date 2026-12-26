/** MediUX's old image host. It is shut down, so its links can never be applied again. */
const RETIRED_HOST = 'api.mediux.pro';

export function isRetiredArtworkUrl(url: string): boolean {
	try {
		return new URL(url).hostname === RETIRED_HOST;
	} catch {
		return false;
	}
}
