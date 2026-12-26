import type { AppConfig } from '$lib/server/config';
import { downloadRemoteArtwork, type DownloadedRemoteArtwork } from '$lib/server/remote-artwork';
import { BROWSER_USER_AGENT } from '$lib/server/ua';
import { getThePosterDbSession, invalidateThePosterDbSession } from './theposterdb-session';
import { thePosterDbSpacing } from './theposterdb-spacing';

/**
 * Title pages only embed 500x750 previews. The full-size file sits behind the site's
 * download button, which needs an account, so it is fetched with the user's own login
 * and only for a poster they are applying, never while searching.
 */

const SITE_HOSTS = new Set(['theposterdb.com', 'www.theposterdb.com']);
const IMAGE_HOST = 'images.theposterdb.com';

type Original = Pick<DownloadedRemoteArtwork, 'bytes' | 'contentType'>;

export interface OriginalRequest {
	provider: string | null;
	providerAssetId: string | null;
}

/**
 * The full-size file for a ThePosterDB selection, or null when it does not apply: another
 * provider, no poster id, or no account configured. Throws when a download was expected
 * but failed, so the caller can report falling back to the preview.
 */
export async function fetchThePosterDbOriginal(
	selection: OriginalRequest,
	config: Pick<AppConfig, 'thePosterDbUsername' | 'thePosterDbPassword'>,
	fetchImpl: typeof fetch = fetch
): Promise<Original | null> {
	const { provider, providerAssetId } = selection;
	if (provider !== 'theposterdb' || !/^\d+$/.test(providerAssetId ?? '')) return null;

	for (let attempt = 0; ; attempt += 1) {
		// A failed sign-in throws: the caller reports that only the preview was applied.
		const cookie = await getThePosterDbSession(
			config.thePosterDbUsername,
			config.thePosterDbPassword,
			{ throwOnFailure: true }
		);
		if (!cookie) return null;
		try {
			await thePosterDbSpacing();
			const { bytes, contentType } = await downloadRemoteArtwork(
				`https://theposterdb.com/api/assets/${providerAssetId}`,
				{
					maxBytes: 50 * 1024 * 1024,
					timeoutMs: 30_000,
					maxRedirects: 3,
					validateUrl: (target) =>
						target.protocol === 'https:' &&
						!target.port &&
						!target.username &&
						!target.password &&
						(SITE_HOSTS.has(target.hostname) || target.hostname === IMAGE_HOST),
					fetchImpl: (input, init) => {
						const headers = new Headers(init?.headers);
						headers.set('User-Agent', BROWSER_USER_AGENT);
						const { hostname } = new URL(input instanceof Request ? input.url : input);
						// The session belongs to the site itself, not to wherever it redirects.
						if (SITE_HOSTS.has(hostname)) headers.set('Cookie', cookie);
						return fetchImpl(input, { ...init, headers });
					}
				}
			);
			return { bytes, contentType };
		} catch (error) {
			// An expired session answers with the login page instead of an image.
			if (attempt > 0) throw error;
			invalidateThePosterDbSession();
		}
	}
}
