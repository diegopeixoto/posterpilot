import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	applySeasonalAction,
	getAppearanceState,
	type SeasonalAction
} from '$lib/server/appearance';

const ACTIONS: readonly SeasonalAction[] = ['start', 'decline', 'stop', 'dismiss_greeting'];

/**
 * The December greeting and theme loan: start or decline the loan, end it early,
 * or close the greeting. Answers with the appearance state as it now resolves,
 * so the client can repaint without a reload.
 */
export const POST: RequestHandler = async ({ request }) => {
	let action: unknown;
	try {
		action = (await request.json())?.action;
	} catch {
		return json({ error: { code: 'invalid_request' } }, { status: 400 });
	}
	if (!ACTIONS.includes(action as SeasonalAction)) {
		return json({ error: { code: 'invalid_action' } }, { status: 400 });
	}
	if (!(await applySeasonalAction(action as SeasonalAction))) {
		return json({ error: { code: 'out_of_season' } }, { status: 409 });
	}
	return json(await getAppearanceState());
};
