import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import { loadTaste } from './taste';

let client: Client;
let path: string;
let clock = 0;
const database = () => drizzle(client, { schema });

async function record(
	mediaItemId: number,
	author: string | null,
	overrides: Partial<typeof schema.artworkRevisions.$inferInsert> = {}
) {
	await database()
		.insert(schema.artworkRevisions)
		.values({
			id: randomUUID(),
			groupId: 'g',
			serverInstanceId: 's',
			mediaItemId,
			action: 'apply',
			destination: 'server',
			kind: 'poster',
			outcome: 'success',
			provenance: { setAuthor: author, selectionSource: 'stored' },
			createdAt: new Date(++clock * 1000),
			...overrides
		});
}

beforeEach(async () => {
	path = `/tmp/posterpilot-taste-${randomUUID()}.db`;
	client = createClient({ url: `file:${path}` });
	await migrate(database(), { migrationsFolder: 'drizzle' });
	await client.execute('PRAGMA foreign_keys = OFF');
	await database()
		.insert(schema.mediaItems)
		.values(
			[1, 2, 3, 4, 5, 6].map((id) => ({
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

it('counts the last poster deliberately given to each title', async () => {
	await record(1, 'Bo');
	await record(1, ' ANA ');
	await record(2, 'Ana');
	// None of these say anything about taste.
	await record(3, 'Ana');
	await record(3, null, { action: 'undo', provenance: null });
	await record(4, 'Ana', { provenance: { setAuthor: 'Ana', selectionSource: 'auto' } });
	await record(5, 'Ana', { outcome: 'failed' });
	await record(6, 'Ana', { season: 1 });
	const taste = await loadTaste(database(), 's');
	expect(taste.creators).toEqual(
		new Map([
			[2, 'ana'],
			[1, 'ana']
		])
	);
	expect(taste.habits).toEqual(new Map([['ana', 2]]));
});
