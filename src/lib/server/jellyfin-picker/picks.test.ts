import { expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import { jellyfinPickCheck, recordJellyfinPick } from './picks';

it('knows a pick made in Jellyfin until PosterPilot applies something newer', async () => {
	const path = `/tmp/posterpilot-picks-${randomUUID()}.db`;
	const client = createClient({ url: `file:${path}` });
	try {
		const database = drizzle(client, { schema });
		await migrate(database, { migrationsFolder: 'drizzle' });
		const slot = { mediaItemId: 1, kind: 'poster', season: null, episode: null } as const;
		const before = new Date(Date.now() - 60_000);
		await recordJellyfinPick(database, slot, 'https://img.mediux.io/a');
		const picked = await jellyfinPickCheck(database);
		expect(picked(slot, 'https://img.mediux.io/a', before)).toBe(true);
		expect(picked(slot, 'https://img.mediux.io/b', before)).toBe(false);
		expect(picked({ ...slot, season: 1 }, 'https://img.mediux.io/a', before)).toBe(false);
		expect(picked(slot, 'https://img.mediux.io/a', new Date(Date.now() + 60_000))).toBe(false);
	} finally {
		client.close();
		rmSync(path, { force: true });
	}
});
