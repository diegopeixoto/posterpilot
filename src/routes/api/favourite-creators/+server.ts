import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import {
	getFavouriteCreators,
	listPopularCreators,
	setFavouriteCreator
} from '$lib/server/posters/favourite-creators';
import { getActiveServerInstance } from '$lib/server/server-instances';

export const GET: RequestHandler = async () => {
	const active = await getActiveServerInstance();
	const [favourites, popular] = await Promise.all([
		getFavouriteCreators(db),
		active ? listPopularCreators(db, active.id) : []
	]);
	return json({ favourites, popular });
};

export const PUT: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as {
		name?: unknown;
		favourite?: unknown;
	} | null;
	if (typeof body?.name !== 'string' || typeof body.favourite !== 'boolean') {
		return json({ error: { code: 'invalid_request' } }, { status: 400 });
	}
	try {
		return json({ favourites: await setFavouriteCreator(db, body.name, body.favourite) });
	} catch (error) {
		if (!(error instanceof TypeError)) throw error;
		return json({ error: { code: error.message } }, { status: 400 });
	}
};
