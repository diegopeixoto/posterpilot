import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { getFavouriteCreatorNames } from '$lib/server/posters/favourite-creators';
import { loadMatchingGroups } from '$lib/server/posters/matching-groups';
import { getActiveServerInstance } from '$lib/server/server-instances';

export const load: PageServerLoad = async () => {
	const server = await getActiveServerInstance();
	const groups = server
		? await loadMatchingGroups(db, server.id, await getFavouriteCreatorNames(db))
		: [];
	return {
		complete: groups.filter((group) => group.matching === group.slots.length).length,
		/** Not matching, and no creator found so far would do better. */
		waiting: groups.filter(
			(group) => group.matching < group.slots.length && group.options.length === 0
		).length,
		groups: groups
			.filter((group) => group.options.length > 0)
			.map(({ kind, id, name, slots, matching, options }) => ({
				kind,
				id,
				name,
				matching,
				total: slots.length,
				options: options.map((option) => ({
					key: option.key,
					author: option.author,
					setId: option.setId,
					provider: option.provider,
					favourite: option.favourite,
					covers: option.picks.size,
					posters: slots.map((slot) => {
						const pick = option.picks.get(slot.key);
						return {
							key: slot.key,
							title: slot.title,
							season: slot.season,
							url: pick ? (pick.previewUrl ?? pick.url) : null
						};
					})
				}))
			}))
			.sort(
				(a, b) =>
					Number(b.matching > 0) - Number(a.matching > 0) ||
					b.options[0].covers / b.total - a.options[0].covers / a.total ||
					a.name.localeCompare(b.name)
			)
	};
};
