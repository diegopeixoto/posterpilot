import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hookToken } from '$lib/server/jellyfin-hook/token';
import { getEncryptionKey } from '$lib/server/secrets/key';

/** The address to paste into Jellyfin, for the Settings page. */
export const GET: RequestHandler = ({ setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	return json({ path: `/api/hooks/jellyfin/${hookToken(getEncryptionKey())}` });
};
