import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import {
	getFavouriteCreators,
	listPopularCreators,
	setFavouriteCreator
} from './favourite-creators';

let client: Client;
let path: string;
const database = () => drizzle(client, { schema });

beforeEach(async () => {
	path = `/tmp/posterpilot-favourites-${randomUUID()}.db`;
	client = createClient({ url: `file:${path}` });
	await migrate(database(), { migrationsFolder: 'drizzle' });
	await client.execute('PRAGMA foreign_keys = OFF');
	await database()
		.insert(schema.mediaItems)
		.values(
			[1, 2].map((id) => ({
				id,
				serverInstanceId: 's',
				ratingKey: `r${id}`,
				sectionKey: 'movies',
				type: 'movie' as const,
				title: `Movie ${id}`
			}))
		);
});

afterEach(() => {
	client.close();
	rmSync(path, { force: true });
});

it('adds and removes a creator regardless of how the name is cased', async () => {
	expect(await getFavouriteCreators(database())).toEqual([]);
	await setFavouriteCreator(database(), ' Ana ', true);
	await setFavouriteCreator(database(), 'Bo', true);
	expect(await setFavouriteCreator(database(), 'ANA', true)).toEqual(['Bo', 'ANA']);
	await setFavouriteCreator(database(), 'ana', false);
	expect(await getFavouriteCreators(database())).toEqual(['Bo']);
	await expect(setFavouriteCreator(database(), '  ', true)).rejects.toThrow('invalid_creator');
});

it('ranks creators by titles covered, across providers', async () => {
	const art = (mediaItemId: number, provider: string, setAuthor: string | null, n: number) => ({
		serverInstanceId: 's',
		mediaItemId,
		provider,
		setId: 'x',
		setAuthor,
		url: `https://example.test/${n}.jpg`,
		kind: 'poster' as const,
		score: 1,
		active: true,
		discoveredAt: new Date()
	});
	await database()
		.insert(schema.posterCandidates)
		.values([
			art(1, 'mediux', 'Ana', 1),
			art(1, 'theposterdb', 'ana', 2),
			art(2, 'theposterdb', 'ana', 3),
			art(1, 'mediux', 'Bo', 4),
			art(1, 'tmdb', null, 5)
		]);
	const popular = await listPopularCreators(database(), 's');
	expect(popular.map(({ name, titles }) => [name.toLowerCase(), titles])).toEqual([
		['ana', 2],
		['bo', 1]
	]);
});
