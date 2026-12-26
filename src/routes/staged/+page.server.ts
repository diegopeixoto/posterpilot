import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { getActiveServerInstance } from '$lib/server/server-instances';
import { listStagedTitles } from '$lib/server/staged-picks';

export const load: PageServerLoad = async () => {
	const active = await getActiveServerInstance();
	return { staged: active ? await listStagedTitles(db, active.id) : [] };
};
