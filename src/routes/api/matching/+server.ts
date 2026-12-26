import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { maintenanceResponse } from '$lib/server/maintenance-http';
import { getFavouriteCreatorNames } from '$lib/server/posters/favourite-creators';
import { loadMatchingGroups } from '$lib/server/posters/matching-groups';
import { selectCandidate, selectChildrenBulk } from '$lib/server/posters/service';
import { getActiveServerInstance } from '$lib/server/server-instances';

/** Pick one creator's posters for a whole franchise or show. Applying is a separate step. */
export const POST: RequestHandler = async ({ request }) => {
	const blocked = maintenanceResponse();
	if (blocked) return blocked;
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const kind = body?.kind;
	if (
		(kind !== 'franchise' && kind !== 'show') ||
		typeof body?.id !== 'string' ||
		typeof body.creator !== 'string'
	) {
		return json({ error: { code: 'invalid_request' } }, { status: 400 });
	}
	const server = await getActiveServerInstance();
	const [group] = server
		? await loadMatchingGroups(db, server.id, await getFavouriteCreatorNames(db), {
				kind,
				id: body.id
			})
		: [];
	const option = group?.options.find(({ key }) => key === body.creator);
	// The page can be older than the latest search.
	if (!server || !group || !option) {
		return json({ error: { code: 'matching_changed' } }, { status: 409 });
	}
	const itemIds = new Set<number>();
	const seasons = [];
	for (const slot of group.slots) {
		const pick = option.picks.get(slot.key);
		if (!pick) continue;
		itemIds.add(slot.mediaItemId);
		const selection = { url: pick.url, candidateId: pick.id };
		if (slot.season === null)
			await selectCandidate(server.id, slot.mediaItemId, { poster: selection });
		else
			seasons.push({ kind: 'poster' as const, season: slot.season, episode: null, ...selection });
	}
	// Only a show has seasons, and it is a single item.
	if (seasons.length) await selectChildrenBulk(server.id, group.slots[0].mediaItemId, seasons);
	return json({ itemIds: [...itemIds] });
};
