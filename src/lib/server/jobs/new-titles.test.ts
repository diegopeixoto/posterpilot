import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as schema from '$lib/server/db/schema';
import { rememberKnownTitles, searchNewTitles } from './new-titles';

let client: Client;
let path: string;
const database = () => drizzle(client, { schema });
const add = (id: number, overrides: Partial<typeof schema.mediaItems.$inferInsert> = {}) =>
	database()
		.insert(schema.mediaItems)
		.values({
			id,
			serverInstanceId: 's',
			ratingKey: `r${id}`,
			sectionKey: 'movies',
			type: 'movie',
			title: `Movie ${id}`,
			resolved: true,
			...overrides
		});

beforeEach(async () => {
	path = `/tmp/posterpilot-new-titles-${randomUUID()}.db`;
	client = createClient({ url: `file:${path}` });
	await migrate(database(), { migrationsFolder: 'drizzle' });
	await client.execute('PRAGMA foreign_keys = OFF');
});
afterEach(() => {
	client.close();
	rmSync(path, { force: true });
});

it('leaves the first library alone and searches only what comes after', async () => {
	const enqueue = vi.fn(async () => {});
	await add(1);
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(0);
	await add(2);
	await add(3, { ignored: true });
	await add(4, { resolved: false });
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(1);
	expect(enqueue.mock.calls).toEqual([[[2]]]);
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(0);
});

it('keeps titles as new when the search could not be queued', async () => {
	await add(1);
	await rememberKnownTitles(database());
	await add(2);
	const busy = async () => {
		throw new Error('job_conflict');
	};
	await expect(searchNewTitles(database(), 's', busy)).rejects.toThrow('job_conflict');
	const enqueue = vi.fn(async () => {});
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(1);
});

it('searches a title once it is matched, and one from another server', async () => {
	const enqueue = vi.fn(async () => {});
	await add(1);
	await add(2, { serverInstanceId: 'other' });
	await rememberKnownTitles(database());
	await add(3, { resolved: false });
	await add(4, { serverInstanceId: 'other' });
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(0);
	await database()
		.update(schema.mediaItems)
		.set({ resolved: true })
		.where(eq(schema.mediaItems.id, 3));
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(1);
	expect(await searchNewTitles(database(), 'other', enqueue)).toBe(1);
	expect(enqueue.mock.calls).toEqual([[[3]], [[4]]]);
	expect(await searchNewTitles(database(), 's', enqueue)).toBe(0);
});

it('leaves the first library of a server added later alone as well', async () => {
	const enqueue = vi.fn(async () => {});
	await add(1);
	await rememberKnownTitles(database());
	await add(2, { serverInstanceId: 'added-later' });
	await add(3, { serverInstanceId: 'added-later' });
	expect(await searchNewTitles(database(), 'added-later', enqueue)).toBe(0);
	await add(4, { serverInstanceId: 'added-later' });
	expect(await searchNewTitles(database(), 'added-later', enqueue)).toBe(1);
	expect(enqueue.mock.calls).toEqual([[[4]]]);
});
