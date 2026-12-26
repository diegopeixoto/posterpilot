import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hookToken, isHookToken } from '$lib/server/jellyfin-hook/token';
import { listPickerImages } from '$lib/server/jellyfin-picker/service';
import { getEncryptionKey } from '$lib/server/secrets/key';

function numberParam(value: string | null): number | null {
	return value !== null && /^\d{1,5}$/.test(value) ? Number(value) : null;
}

/** Images for Jellyfin's own picker, asked for by the PosterPilot plugin. */
export const GET: RequestHandler = async ({ params, url }) => {
	const key = getEncryptionKey();
	if (!isHookToken(params.token, key, 'jellyfin-picker')) {
		return json({ error: { code: 'not_found' } }, { status: 404 });
	}
	const images = await listPickerImages(params.itemId, {
		season: numberParam(url.searchParams.get('season')),
		episode: numberParam(url.searchParams.get('episode'))
	});
	return json({
		images: images.map(({ id, ...image }) => ({
			...image,
			path: `/api/hooks/picker-image/${id}/${hookToken(key, `picker-image:${id}`)}`
		}))
	});
};
