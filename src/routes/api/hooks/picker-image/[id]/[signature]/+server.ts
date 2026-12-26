import type { RequestHandler } from './$types';
import {
	safeStagedArtworkContentType,
	safeStagedArtworkUrl
} from '$lib/server/collections/staged-artwork-url';
import { resolveConfig } from '$lib/server/config';
import { isHookToken } from '$lib/server/jellyfin-hook/token';
import {
	downloadPick,
	findPickerCandidate,
	rememberPick
} from '$lib/server/jellyfin-picker/service';
import { getOrFetchThumb } from '$lib/server/posters/thumb-cache';
import { getEncryptionKey } from '$lib/server/secrets/key';

function image(bytes: ArrayBuffer | Uint8Array, contentType: string, cache: string): Response {
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': contentType,
			'cache-control': cache,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; sandbox"
		}
	});
}

/**
 * Jellyfin's picker uses one address both to show an image and to save it. Browsers get
 * the small preview; Jellyfin itself only calls once somebody picked the image, so it gets
 * the full-size file and the pick is remembered here.
 */
export const GET: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (
		!Number.isSafeInteger(id) ||
		!isHookToken(params.signature, getEncryptionKey(), `picker-image:${id}`)
	) {
		return new Response('Not found', { status: 404 });
	}
	const candidate = await findPickerCandidate(id);
	if (!candidate) return new Response('Not found', { status: 404 });
	try {
		if (/^Jellyfin-Server\b/i.test(request.headers.get('user-agent') ?? '')) {
			const { bytes, contentType } = await downloadPick(candidate);
			await rememberPick(candidate);
			return image(bytes, contentType, 'no-store');
		}
		const source = safeStagedArtworkUrl(candidate.previewUrl ?? candidate.url);
		if (!source) return new Response('Not found', { status: 404 });
		const config = await resolveConfig();
		const { bytes, contentType } = await getOrFetchThumb(source, {
			ttlMs: config.thumbCacheTtlDays * 24 * 60 * 60 * 1000,
			maxBytes: config.thumbCacheMaxMb * 1024 * 1024
		});
		const safeType = safeStagedArtworkContentType(contentType);
		if (!safeType) throw new Error('Unsupported preview content type');
		return image(bytes, safeType, 'private, max-age=86400');
	} catch {
		return new Response('Failed to fetch image', { status: 502 });
	}
};
