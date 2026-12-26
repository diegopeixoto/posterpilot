import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import { styleOf } from '$lib/posters/matching-style';
import { loadFranchiseStyles } from './franchise-styles';

let client: Client;
let path: string;
const database = () => drizzle(client, { schema });
const ana = { provider: 'mediux', setId: '10', setAuthor: 'Ana' };
const noTaste = { favourites: new Set<string>(), creators: new Map(), habits: new Map() };
const bo = { provider: 'mediux', setId: '20', setAuthor: 'Bo' };

beforeEach(async () => {
	path = `/tmp/posterpilot-franchise-styles-${randomUUID()}.db`;
	client = createClient({ url: `file:${path}` });
	await migrate(database(), { migrationsFolder: 'drizzle' });
	await client.execute('PRAGMA foreign_keys = OFF');
	const now = new Date();
	await database()
		.insert(schema.mediaItems)
		.values(
			[1, 2, 3].map((id) => ({
				id,
				serverInstanceId: 's',
				ratingKey: `r${id}`,
				sectionKey: 'movies',
				type: 'movie' as const,
				title: `Movie ${id}`
			}))
		);
	await database()
		.insert(schema.mediaCollections)
		.values([
			{ id: 'saga', serverInstanceId: 's', source: 'tmdb', sourceId: '9', name: 'Saga' },
			{ id: 'list', serverInstanceId: 's', source: 'native', sourceId: 'l', name: 'Later' }
		]);
	await database()
		.insert(schema.collectionMemberships)
		.values(
			(
				[
					['saga', 'tmdb', 1],
					['saga', 'tmdb', 2],
					['list', 'native', 1],
					['list', 'native', 3]
				] as const
			).map(([collectionId, source, mediaItemId]) => ({
				serverInstanceId: 's',
				collectionId,
				source,
				sourceMemberId: String(mediaItemId),
				mediaItemId,
				availableLocally: true
			}))
		);
	await database()
		.insert(schema.posterCandidates)
		.values(
			[1, 2, 3].flatMap((mediaItemId) =>
				[ana, bo].map((set, index) => ({
					...set,
					serverInstanceId: 's',
					mediaItemId,
					url: `https://example.test/${set.setAuthor}/${mediaItemId}.jpg`,
					kind: 'poster' as const,
					score: 2 - index,
					active: true,
					discoveredAt: now
				}))
			)
		);
});

afterEach(() => {
	client.close();
	rmSync(path, { force: true });
});

it('shares one order across a franchise and ignores hand-made lists', async () => {
	const styles = await loadFranchiseStyles(database(), 's', [1, 2, 3], noTaste);
	expect(styles.get(1)).toMatchObject([styleOf(ana)!, styleOf(bo)!]);
	expect(styles.get(2)).toEqual(styles.get(1));
	expect(styles.has(3)).toBe(false);
});

it('follows what was picked for another title, even after a new search', async () => {
	await client.execute(
		"UPDATE media_items SET selected_poster_url = 'https://example.test/Bo/2.jpg', selected_poster_provider = 'mediux' WHERE id = 2"
	);
	const styles = await loadFranchiseStyles(database(), 's', [1], noTaste);
	expect(styles.get(1)?.[0]).toMatchObject(styleOf(bo)!);
});
