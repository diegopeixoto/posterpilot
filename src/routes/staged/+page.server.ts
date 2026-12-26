import type { PageServerLoad } from './$types';
import { resolveConfig } from '$lib/server/config';
import { db } from '$lib/server/db';
import { getActiveServerInstance } from '$lib/server/server-instances';
import { listStagedTitles } from '$lib/server/staged-picks';
import { stagedApplyMethod } from '$lib/staged-apply-method';

export const load: PageServerLoad = async () => {
	const [active, config] = await Promise.all([getActiveServerInstance(), resolveConfig()]);
	return {
		staged: active ? await listStagedTitles(db, active.id) : [],
		applyMethod: stagedApplyMethod(config.defaultApplyMethod, {
			activeServer: active ? { id: active.id, type: active.type } : null,
			kometaServerInstanceId: config.kometaServerInstanceId
		})
	};
};
