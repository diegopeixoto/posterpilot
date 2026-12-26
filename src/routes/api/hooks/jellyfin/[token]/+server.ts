import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { announcesNewTitle } from '$lib/server/jellyfin-hook/notification';
import { requestSync } from '$lib/server/jellyfin-hook/runtime';
import { isHookToken } from '$lib/server/jellyfin-hook/token';
import { getEncryptionKey } from '$lib/server/secrets/key';

/**
 * Called by Jellyfin's Webhook plugin. It only ever starts an ordinary sync, so nothing in
 * the message is trusted beyond "something was added". The plugin must send its body as
 * `application/json`; SvelteKit refuses its default `text/plain` as a cross-site form.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	if (!isHookToken(params.token, getEncryptionKey())) {
		return json({ error: { code: 'not_found' } }, { status: 404 });
	}
	const accepted = announcesNewTitle(await request.json().catch(() => null));
	if (accepted) requestSync();
	return json({ accepted });
};
