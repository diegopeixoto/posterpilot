import { describe, expect, it } from 'vitest';
import {
	httpCachePruneCutoff,
	readThroughParsed,
	readThroughRevalidated,
	shareInFlight,
	type ConditionalBody,
	type ParsedCacheStore
} from './parsed-cache';

const DAY_MS = 86_400_000;

function memoryStore(initial: Record<string, { body: string; ageMs: number }> = {}) {
	const rows = new Map(Object.entries(initial));
	const writes: Array<[string, string]> = [];
	const store: ParsedCacheStore = {
		read: async (key) => rows.get(key) ?? null,
		write: async (key, body) => {
			writes.push([key, body]);
			rows.set(key, { body, ageMs: 0 });
		}
	};
	return { store, writes, rows };
}

describe('readThroughParsed', () => {
	it('fetches, parses and caches only the parsed value on a miss', async () => {
		const { store, writes } = memoryStore();
		let fetches = 0;
		const value = await readThroughParsed(store, {
			key: 'k',
			ttlDays: 7,
			fetchBody: async () => {
				fetches++;
				return `<html>${'x'.repeat(100_000)}<sets>a,b</sets></html>`;
			},
			parse: (html) => html.match(/<sets>(.*)<\/sets>/)![1].split(',')
		});
		expect(value).toEqual(['a', 'b']);
		expect(fetches).toBe(1);
		expect(writes).toEqual([['k', '["a","b"]']]);
	});

	it('serves a fresh cached value without fetching or parsing', async () => {
		const { store } = memoryStore({ k: { body: '{"setId":"1"}', ageMs: DAY_MS } });
		const value = await readThroughParsed(store, {
			key: 'k',
			ttlDays: 7,
			fetchBody: async () => {
				throw new Error('should not fetch');
			},
			parse: () => {
				throw new Error('should not parse');
			}
		});
		expect(value).toEqual({ setId: '1' });
	});

	it('refetches an expired, unreadable or force-refreshed entry and overwrites it', async () => {
		for (const [row, forceRefresh] of [
			[{ body: '["old"]', ageMs: 8 * DAY_MS }, false],
			[{ body: '<!DOCTYPE html> raw page from before', ageMs: 0 }, false],
			[{ body: '["old"]', ageMs: 0 }, true]
		] as const) {
			const { store, writes } = memoryStore({ k: row });
			const value = await readThroughParsed(store, {
				key: 'k',
				ttlDays: 7,
				forceRefresh,
				fetchBody: async () => 'new',
				parse: (body) => [body]
			});
			expect(value).toEqual(['new']);
			expect(writes).toEqual([['k', '["new"]']]);
		}
	});

	it('caches nothing when parse throws, so a challenge page is refetched next time', async () => {
		const { store, writes } = memoryStore();
		const challenge = readThroughParsed(store, {
			key: 'k',
			ttlDays: 7,
			fetchBody: async () => '<html>Just a moment...</html>',
			parse: () => {
				throw new Error('blocked');
			}
		});
		await expect(challenge).rejects.toThrow('blocked');
		expect(writes).toEqual([]);
	});

	it('caches a null result so a known miss is not refetched', async () => {
		const { store, writes } = memoryStore();
		const request = {
			key: 'k',
			ttlDays: 7,
			fetchBody: async () => 'no match here',
			parse: (): string | null => null
		};
		expect(await readThroughParsed(store, request)).toBeNull();
		expect(writes).toEqual([['k', 'null']]);
		expect(
			await readThroughParsed(store, {
				...request,
				fetchBody: async () => {
					throw new Error('should not fetch');
				}
			})
		).toBeNull();
	});

	it('neither reads nor writes the cache when caching is off', async () => {
		const { store, writes } = memoryStore({ k: { body: '["cached"]', ageMs: 0 } });
		const value = await readThroughParsed(store, {
			key: 'k',
			ttlDays: 0,
			fetchBody: async () => 'live',
			parse: (body) => [body]
		});
		expect(value).toEqual(['live']);
		expect(writes).toEqual([]);
	});
});

describe('httpCachePruneCutoff', () => {
	const now = new Date('2026-11-24T12:00:00Z');

	it('keeps at least 30 days so every caller’s freshness window survives', () => {
		expect(httpCachePruneCutoff(now, 7).toISOString()).toBe('2026-10-25T12:00:00.000Z');
	});

	it('keeps longer when the configured TTL is longer', () => {
		expect(now.getTime() - httpCachePruneCutoff(now, 90).getTime()).toBe(90 * DAY_MS);
	});

	it('falls back to 30 days for an unusable TTL', () => {
		expect(now.getTime() - httpCachePruneCutoff(now, Number.NaN).getTime()).toBe(30 * DAY_MS);
	});
});

describe('readThroughRevalidated', () => {
	const fresh = (body: string, etag: string | null = '"v1"'): ConditionalBody => ({
		notModified: false,
		body,
		etag
	});

	it('stores the parsed value with its ETag and serves it within the TTL', async () => {
		const { store, writes } = memoryStore();
		const etags: Array<string | null> = [];
		const request = {
			key: 'k',
			ttlDays: 7,
			fetchBody: async (etag: string | null) => {
				etags.push(etag);
				return fresh('a,b');
			},
			parse: (body: string) => body.split(',')
		};
		expect(await readThroughRevalidated(store, request)).toEqual(['a', 'b']);
		expect(await readThroughRevalidated(store, request)).toEqual(['a', 'b']);
		expect(etags).toEqual([null]);
		expect(writes).toEqual([['k', JSON.stringify({ etag: '"v1"', value: ['a', 'b'] })]]);
	});

	it('asks with the ETag once the TTL has passed and renews an unchanged value', async () => {
		const { store, writes, rows } = memoryStore({
			k: { body: JSON.stringify({ etag: 'W/"v1"', value: ['old'] }), ageMs: 8 * DAY_MS }
		});
		const etags: Array<string | null> = [];
		const value = await readThroughRevalidated<string[]>(store, {
			key: 'k',
			ttlDays: 7,
			fetchBody: async (etag) => {
				etags.push(etag);
				return { notModified: true };
			},
			parse: () => {
				throw new Error('should not parse');
			}
		});
		expect(value).toEqual(['old']);
		expect(etags).toEqual(['W/"v1"']);
		// Written back so the TTL starts again.
		expect(writes).toHaveLength(1);
		expect(rows.get('k')?.ageMs).toBe(0);
	});

	it('revalidates on a forced refresh and replaces a changed value', async () => {
		const { store, rows } = memoryStore({
			k: { body: JSON.stringify({ etag: '"v1"', value: ['old'] }), ageMs: 0 }
		});
		const etags: Array<string | null> = [];
		const value = await readThroughRevalidated(store, {
			key: 'k',
			ttlDays: 7,
			forceRefresh: true,
			fetchBody: async (etag) => {
				etags.push(etag);
				return fresh('new', '"v2"');
			},
			parse: (body) => [body]
		});
		expect(value).toEqual(['new']);
		expect(etags).toEqual(['"v1"']);
		expect(rows.get('k')?.body).toBe(JSON.stringify({ etag: '"v2"', value: ['new'] }));
	});

	it('sends no ETag for a row it cannot read, or one stored without an ETag', async () => {
		for (const body of ['<!DOCTYPE html>', '["plain parsed value"]', '{"etag":null,"value":1}']) {
			const { store } = memoryStore({ k: { body, ageMs: 8 * DAY_MS } });
			const etags: Array<string | null> = [];
			await readThroughRevalidated(store, {
				key: 'k',
				ttlDays: 7,
				fetchBody: async (etag) => {
					etags.push(etag);
					return fresh('x');
				},
				parse: (b) => b
			});
			expect(etags).toEqual([null]);
		}
	});

	it('remembers a missing resource for the TTL, and rethrows any other error', async () => {
		const { store } = memoryStore();
		let fetches = 0;
		const gone = new Error('404');
		const request = {
			key: 'k',
			ttlDays: 7,
			fetchBody: async (): Promise<ConditionalBody> => {
				fetches++;
				throw gone;
			},
			parse: (body: string) => ({ found: true, body }),
			missing: { isMissing: (error: unknown) => error === gone, value: { found: false, body: '' } }
		};
		expect(await readThroughRevalidated(store, request)).toEqual({ found: false, body: '' });
		expect(await readThroughRevalidated(store, request)).toEqual({ found: false, body: '' });
		expect(fetches).toBe(1);

		const other = memoryStore();
		await expect(
			readThroughRevalidated(other.store, {
				...request,
				fetchBody: async () => {
					throw new Error('blocked');
				}
			})
		).rejects.toThrow('blocked');
		expect(other.writes).toEqual([]);
	});

	it('caches nothing when the TTL is 0, and never caches a parse failure', async () => {
		const { store, writes } = memoryStore();
		await readThroughRevalidated(store, {
			key: 'k',
			ttlDays: 0,
			fetchBody: async () => fresh('x'),
			parse: (b) => b
		});
		await expect(
			readThroughRevalidated(store, {
				key: 'k',
				ttlDays: 7,
				fetchBody: async () => fresh('challenge page'),
				parse: () => {
					throw new Error('unreadable');
				}
			})
		).rejects.toThrow('unreadable');
		expect(writes).toEqual([]);
	});
});

describe('shareInFlight', () => {
	it('gives callers of the same key one run, and runs again once it settled', async () => {
		const pending = new Map<string, Promise<unknown>>();
		let runs = 0;
		let release!: (value: string) => void;
		const run = () =>
			new Promise<string>((resolve) => {
				runs++;
				release = resolve;
			});
		const first = shareInFlight(pending, 'k', run);
		const second = shareInFlight(pending, 'k', run);
		const other = shareInFlight(pending, 'other', async () => 'b');
		release('a');
		expect(await Promise.all([first, second, other])).toEqual(['a', 'a', 'b']);
		expect(runs).toBe(1);
		expect(pending.size).toBe(0);

		const third = shareInFlight(pending, 'k', run);
		release('c');
		expect(await third).toBe('c');
		expect(runs).toBe(2);
	});

	it('clears a failed run so the next caller retries', async () => {
		const pending = new Map<string, Promise<unknown>>();
		await expect(
			shareInFlight(pending, 'k', async () => {
				throw new Error('down');
			})
		).rejects.toThrow('down');
		expect(await shareInFlight(pending, 'k', async () => 'up')).toBe('up');
	});
});
