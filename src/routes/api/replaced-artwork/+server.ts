import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadReplacedArtwork } from '$lib/server/replaced-artwork-runtime';

/** How many applied images the media server no longer shows, for the dashboard notice. */
export const GET: RequestHandler = async ({ setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	return json({ count: (await loadReplacedArtwork()).length });
};
