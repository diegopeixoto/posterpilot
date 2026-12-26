import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import PosterShortlist from './PosterShortlist.svelte';

const src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

it('names the creator and the reason on each choice, and reports the one picked', async () => {
	const onPick = vi.fn();
	const screen = await render(PosterShortlist, {
		entries: [
			{
				id: 7,
				src,
				author: 'Ana',
				provider: 'theposterdb',
				reason: { kind: 'habit', titles: 21 },
				picked: false
			},
			{ id: 8, src, author: 'Bo', provider: 'mediux', reason: { kind: 'favourite' }, picked: true }
		],
		onPick
	});
	await expect
		.element(screen.getByRole('button', { name: /Bo.*favourite/ }))
		.toHaveAttribute('aria-pressed', 'true');
	await screen.getByRole('button', { name: /Ana.*21 titles/ }).click();
	expect(onPick).toHaveBeenCalledExactlyOnceWith(7);
});

it('calls a backdrop a backdrop, and names its source when it has no creator', async () => {
	const screen = await render(PosterShortlist, {
		kind: 'background',
		entries: [
			{
				id: 3,
				src,
				author: null,
				provider: 'fanarttv',
				reason: { kind: 'popular', provider: 'fanarttv' },
				picked: false
			}
		],
		onPick: vi.fn()
	});
	await expect
		.element(screen.getByRole('button', { name: /backdrop by Fanart\.tv/ }))
		.toBeInTheDocument();
});
