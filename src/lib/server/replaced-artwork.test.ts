import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import { dismissReplacedArtwork, listReplacedArtwork } from './replaced-artwork';

const PICKS = [
	'https://images.theposterdb.com/a.webp',
	'https://api.mediux.pro/assets/b',
	'https://images.theposterdb.com/c.webp'
];

let client: Client;
let path: string;
const database = () => drizzle(client, { schema });

beforeEach(async () => {
	path = `/tmp/posterpilot-replaced-${randomUUID()}.db`;
	client = createClient({ url: `file:${path}` });
	await migrate(database(), { migrationsFolder: 'drizzle' });
	await client.execute('PRAGMA foreign_keys = OFF');
	await database()
		.insert(schema.mediaItems)
		.values(
			[1, 2, 3].map((id) => ({
				id,
				serverInstanceId: 's',
				ratingKey: `r${id}`,
				sectionKey: 'movies',
				type: 'movie' as const,
				title: `Movie ${id}`,
				selectedPosterUrl: PICKS[id - 1]
			}))
		);
	await database()
		.insert(schema.artworkRevisions)
		.values(
			[1, 2, 3].map((id) => ({
				id: `rev-${id}`,
				groupId: 'g',
				serverInstanceId: 's',
				mediaItemId: id,
				action: 'apply' as const,
				destination: 'server' as const,
				kind: 'poster' as const
			}))
		);
	await database()
		.insert(schema.artworkCoverage)
		.values(
			[1, 2, 3].map((id) => ({
				serverInstanceId: 's',
				mediaItemId: id,
				librarySectionKey: 'movies',
				destination: 'server' as const,
				kind: 'poster' as const,
				status: id === 3 ? ('applied_on_server' as const) : ('externally_changed' as const),
				evidenceSource: 'revision',
				evidenceRevisionId: `rev-${id}`,
				observedAt: new Date()
			}))
		);
});

afterEach(() => {
	client.close();
	rmSync(path, { force: true });
});

it('lists only replaced artwork and flags picks whose link is dead', async () => {
	const entries = await listReplacedArtwork(database(), 's');
	expect(entries).toMatchObject([
		{ revisionId: 'rev-1', title: 'Movie 1', pickUrl: PICKS[0], problem: null },
		{ revisionId: 'rev-2', title: 'Movie 2', pickUrl: null, problem: 'retired_link' }
	]);
	expect(await listReplacedArtwork(database(), 'other')).toEqual([]);
});

it('hides an entry once the current artwork is kept', async () => {
	expect(await dismissReplacedArtwork(database(), 's', 'rev-3')).toBe(false);
	expect(await dismissReplacedArtwork(database(), 's', 'rev-1')).toBe(true);
	const entries = await listReplacedArtwork(database(), 's');
	expect(entries.map((entry) => entry.revisionId)).toEqual(['rev-2']);
});

it('flags ignored titles, which applying would skip', async () => {
	await database().update(schema.mediaItems).set({ ignored: true });
	const [entry] = await listReplacedArtwork(database(), 's');
	expect(entry).toMatchObject({ pickUrl: PICKS[0], problem: 'ignored' });
});
