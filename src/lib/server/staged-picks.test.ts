import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import { recordJellyfinPick } from '$lib/server/jellyfin-picker/picks';
import { listStagedTitles } from './staged-picks';

let client: Client;
let path: string;
const database = () => drizzle(client, { schema });
const url = (name: string) => `https://images.test/${name}.jpg`;

async function addTitle(id: number, values: Partial<typeof schema.mediaItems.$inferInsert>) {
	await database()
		.insert(schema.mediaItems)
		.values({
			id,
			serverInstanceId: 's',
			ratingKey: `r${id}`,
			sectionKey: 'movies',
			type: 'movie',
			title: `Movie ${id}`,
			...values
		});
}

async function applied(
	mediaItemId: number,
	name: string,
	at: number,
	values: Partial<typeof schema.appliedPosters.$inferInsert> = {}
) {
	await database()
		.insert(schema.appliedPosters)
		.values({
			serverInstanceId: 's',
			mediaItemId,
			url: url(name),
			method: 'server',
			status: 'success',
			kind: 'poster',
			appliedAt: new Date(at * 1000),
			...values
		});
}

const waiting = async () =>
	(await listStagedTitles(database(), 's')).map(({ mediaItemId, picks }) => [
		mediaItemId,
		picks.map(({ kind }) => kind)
	]);

beforeEach(async () => {
	path = `/tmp/posterpilot-staged-${randomUUID()}.db`;
	client = createClient({ url: `file:${path}` });
	await migrate(database(), { migrationsFolder: 'drizzle' });
	await client.execute('PRAGMA foreign_keys = OFF');
});

afterEach(() => {
	client.close();
	rmSync(path, { force: true });
});

it('lists only picks that differ from what was applied last', async () => {
	await addTitle(1, { selectedPosterUrl: url('a'), selectedBackgroundUrl: url('b') });
	await applied(1, 'a', 10);
	await addTitle(2, { selectedPosterUrl: url('a') });
	await applied(2, 'a', 10);
	// Applied once, replaced by another, then picked again.
	await addTitle(3, { selectedPosterUrl: url('a') });
	await applied(3, 'a', 10);
	await applied(3, 'c', 20);
	// A failed attempt leaves it waiting.
	await addTitle(4, { selectedPosterUrl: url('a') });
	await applied(4, 'a', 10, { status: 'failed' });
	await addTitle(5, {});
	expect(await waiting()).toEqual([
		[1, ['background']],
		[3, ['poster']],
		[4, ['poster']]
	]);
});

it('tells season artwork apart from the title and leaves out picks made in Jellyfin', async () => {
	await addTitle(1, { type: 'show', selectedPosterUrl: url('a') });
	await applied(1, 'a', 10);
	await database()
		.insert(schema.childSelections)
		.values({ serverInstanceId: 's', mediaItemId: 1, kind: 'poster', season: 1, url: url('a') });
	expect(await waiting()).toEqual([[1, ['poster']]]);

	await recordJellyfinPick(
		database(),
		{ mediaItemId: 1, kind: 'poster', season: 1, episode: null },
		url('a')
	);
	expect(await waiting()).toEqual([]);
});

it('says why a title cannot be applied', async () => {
	await addTitle(1, { selectedPosterUrl: url('a'), ignored: true });
	await addTitle(2, { selectedPosterUrl: 'https://api.mediux.pro/assets/x' });
	const titles = await listStagedTitles(database(), 's');
	expect(titles.map(({ problem }) => problem)).toEqual(['ignored', 'retired_link']);
	expect(titles[1].picks[0].previewUrl).toBeNull();
});
