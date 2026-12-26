import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginToThePosterDb, ThePosterDbAuthError } from './theposterdb-auth';
import { fetchThePosterDbOriginal } from './theposterdb-original';

vi.mock('./theposterdb-spacing', () => ({ thePosterDbSpacing: async () => undefined }));
vi.mock('./theposterdb-auth', async (importOriginal) => ({
	...(await importOriginal<typeof import('./theposterdb-auth')>()),
	loginToThePosterDb: vi.fn()
}));

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const image = () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } });
const loginPage = () => new Response('<html>', { headers: { 'content-type': 'text/html' } });
const selection = { provider: 'theposterdb', providerAssetId: '12042' };

let account = 0;
const signedIn = () => ({
	thePosterDbUsername: `original-${(account += 1)}`,
	thePosterDbPassword: 'secret'
});
const cookieOf = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get('cookie');

beforeEach(() => {
	vi.mocked(loginToThePosterDb).mockReset().mockResolvedValue('session=1');
});

describe('fetchThePosterDbOriginal', () => {
	it('downloads with the session but never sends it to the image host', async () => {
		const fetchImpl = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(
				new Response(null, {
					status: 302,
					headers: { location: 'https://images.theposterdb.com/full.jpg' }
				})
			)
			.mockResolvedValueOnce(image());
		const result = await fetchThePosterDbOriginal(selection, signedIn(), fetchImpl);
		expect(result?.contentType).toBe('image/jpeg');
		expect(String(fetchImpl.mock.calls[0][0])).toBe('https://theposterdb.com/api/assets/12042');
		expect(fetchImpl.mock.calls.map(cookieOf)).toEqual(['session=1', null]);
	});

	it('signs in again once when the session has expired', async () => {
		const fetchImpl = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(loginPage())
			.mockResolvedValueOnce(image());
		await expect(
			fetchThePosterDbOriginal(selection, signedIn(), fetchImpl)
		).resolves.not.toBeNull();
		expect(loginToThePosterDb).toHaveBeenCalledTimes(2);
	});

	it('does not apply to other providers or without an account', async () => {
		const fetchImpl = vi.fn<typeof fetch>();
		const anonymous = { thePosterDbUsername: null, thePosterDbPassword: null };
		await expect(
			fetchThePosterDbOriginal({ ...selection, provider: 'mediux' }, signedIn(), fetchImpl)
		).resolves.toBeNull();
		await expect(fetchThePosterDbOriginal(selection, anonymous, fetchImpl)).resolves.toBeNull();
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('reports a failed login and an unusable response', async () => {
		vi.mocked(loginToThePosterDb).mockRejectedValueOnce(new ThePosterDbAuthError('rejected'));
		await expect(fetchThePosterDbOriginal(selection, signedIn())).rejects.toThrow('rejected');
		const fetchImpl = vi.fn<typeof fetch>(async () => loginPage());
		await expect(fetchThePosterDbOriginal(selection, signedIn(), fetchImpl)).rejects.toThrow();
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});
});
