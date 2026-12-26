import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createMediaServer } from '$lib/server/media-server';
import { getActiveServerInstance, getServerInstanceConnection } from '$lib/server/server-instances';

/**
 * Libraries on the active server where applied artwork can be overridden by older
 * image files. Advisory: `checked: false` means it could not be read, never "all fine".
 */
export const GET: RequestHandler = async ({ setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	try {
		const active = await getActiveServerInstance();
		const connection = active ? await getServerInstanceConnection(active.id) : null;
		if (!connection?.baseUrl || !connection.credential) {
			return json({ checked: false, libraries: [] });
		}
		const server = createMediaServer({
			...connection,
			baseUrl: connection.baseUrl,
			credential: connection.credential
		});
		if (!server.librariesNotSavingArtwork) return json({ checked: false, libraries: [] });
		return json({ checked: true, libraries: await server.librariesNotSavingArtwork() });
	} catch {
		return json({ checked: false, libraries: [] });
	}
};
