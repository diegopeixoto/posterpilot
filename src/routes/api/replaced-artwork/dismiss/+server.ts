import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { dismissReplacedArtwork } from '$lib/server/replaced-artwork';
import { getActiveServerInstance } from '$lib/server/server-instances';

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as { revisionId?: unknown } | null;
	if (typeof body?.revisionId !== 'string') {
		return json({ error: { code: 'invalid_request' } }, { status: 400 });
	}
	const active = await getActiveServerInstance();
	const dismissed = active && (await dismissReplacedArtwork(db, active.id, body.revisionId));
	return dismissed ? json({ ok: true }) : json({ error: { code: 'not_found' } }, { status: 404 });
};
