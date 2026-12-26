import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '$lib/server/db/schema';
import { posterCandidates, settings } from '$lib/server/db/schema';
import { creatorName } from '$lib/posters/matching-style';

type Database = LibSQLDatabase<typeof schema>;

const KEY = 'favouriteCreators';
const MAX_FAVOURITES = 200;
const MAX_NAME_LENGTH = 100;
const POPULAR_LIMIT = 24;

export interface PopularCreator {
	name: string;
	/** Titles in the library this creator has artwork for. */
	titles: number;
}

/** Favourite creators as the user saw them written, in the order they were added. */
export async function getFavouriteCreators(database: Database): Promise<string[]> {
	const [row] = await database.select().from(settings).where(eq(settings.key, KEY)).limit(1);
	try {
		const stored: unknown = JSON.parse(row?.value ?? '[]');
		return Array.isArray(stored)
			? stored.filter((name): name is string => typeof name === 'string' && name.trim() !== '')
			: [];
	} catch {
		return [];
	}
}

/** Favourite names in the form suggestions compare them. */
export async function getFavouriteCreatorNames(database: Database): Promise<Set<string>> {
	return new Set((await getFavouriteCreators(database)).map(creatorName));
}

export async function setFavouriteCreator(
	database: Database,
	name: string,
	favourite: boolean
): Promise<string[]> {
	const display = name.trim();
	if (!display || display.length > MAX_NAME_LENGTH) throw new TypeError('invalid_creator');
	const others = (await getFavouriteCreators(database)).filter(
		(existing) => creatorName(existing) !== creatorName(display)
	);
	if (favourite && others.length >= MAX_FAVOURITES) throw new TypeError('too_many_creators');
	const next = favourite ? [...others, display] : others;
	const value = JSON.stringify(next);
	await database
		.insert(settings)
		.values({ key: KEY, value })
		.onConflictDoUpdate({ target: settings.key, set: { value } });
	return next;
}

/** Creators with artwork for the most titles, as a starting point for picking favourites. */
export async function listPopularCreators(
	database: Database,
	serverInstanceId: string
): Promise<PopularCreator[]> {
	const rows = await database
		.selectDistinct({
			mediaItemId: posterCandidates.mediaItemId,
			author: sql<string>`${posterCandidates.setAuthor}`
		})
		.from(posterCandidates)
		.where(
			and(
				eq(posterCandidates.serverInstanceId, serverInstanceId),
				eq(posterCandidates.active, true),
				isNotNull(posterCandidates.setAuthor)
			)
		);
	const creators = new Map<string, { name: string; titles: Set<number> }>();
	for (const { mediaItemId, author } of rows) {
		const key = creatorName(author);
		if (!key) continue;
		const creator = creators.get(key) ?? { name: author.trim(), titles: new Set<number>() };
		creator.titles.add(mediaItemId);
		creators.set(key, creator);
	}
	return [...creators.values()]
		.map(({ name, titles }) => ({ name, titles: titles.size }))
		.sort((a, b) => b.titles - a.titles || a.name.localeCompare(b.name))
		.slice(0, POPULAR_LIMIT);
}
