import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
// The real stylesheet, so the preview tile resolves the theme's own tokens.
import '../../app.css';
import SeasonalThemeDialog from './SeasonalThemeDialog.svelte';
import SeasonalGreetingBar from './SeasonalGreetingBar.svelte';

/**
 * Component tests for the December theme offer and greeting bar, in a real browser.
 *
 * What is under test is focus and dismissal — where the keyboard lands when the
 * offer opens, that Tab cannot leave it, and that every way of closing it means
 * "keep my theme" rather than silently accepting — plus the one visual claim the
 * dialog makes: its preview is drawn by the offered theme's real CSS.
 */

function setup(open = true) {
	const onaccept = vi.fn();
	const ondecline = vi.fn();
	const opener = document.createElement('button');
	opener.textContent = 'opener';
	document.body.append(opener);
	opener.focus();
	render(SeasonalThemeDialog, {
		open,
		themeId: 'christmas',
		until: '30 December',
		onaccept,
		ondecline
	});
	return { onaccept, ondecline, opener };
}

const dialog = () => document.querySelector<HTMLElement>('[data-seasonal-offer]');
const buttons = () => [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])];

afterEach(() => {
	for (const stray of document.querySelectorAll('body > button')) stray.remove();
});

describe('seasonal theme offer', () => {
	it('renders nothing while closed', () => {
		setup(false);
		expect(dialog()).toBeNull();
	});

	it('opens as a labelled modal with focus on the offer and the end date in view', async () => {
		setup();
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		expect(dialog()?.getAttribute('aria-modal')).toBe('true');
		const [accept, decline] = buttons();
		await vi.waitFor(() => expect(document.activeElement).toBe(accept));
		expect(accept.textContent).toContain('30 December');
		expect(dialog()?.textContent).toContain('30 December');
		expect(decline.textContent?.trim()).not.toBe('');
	});

	it('keeps Tab inside the dialog', async () => {
		setup();
		const [accept, decline] = await vi.waitFor(() => {
			const found = buttons();
			expect(found).toHaveLength(2);
			return found;
		});
		await vi.waitFor(() => expect(document.activeElement).toBe(accept));
		await userEvent.keyboard('{Tab}');
		expect(document.activeElement).toBe(decline);
		await userEvent.keyboard('{Tab}');
		expect(document.activeElement).toBe(accept);
		await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
		expect(document.activeElement).toBe(decline);
	});

	it('treats Escape as keeping the current theme, never as accepting', async () => {
		const { onaccept, ondecline } = setup();
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		await userEvent.keyboard('{Escape}');
		expect(ondecline).toHaveBeenCalledTimes(1);
		expect(onaccept).not.toHaveBeenCalled();
	});

	it('reports each choice through its own callback', async () => {
		const { onaccept, ondecline } = setup();
		const [accept, decline] = await vi.waitFor(() => {
			const found = buttons();
			expect(found).toHaveLength(2);
			return found;
		});
		await userEvent.click(accept);
		expect(onaccept).toHaveBeenCalledTimes(1);
		await userEvent.click(decline);
		expect(ondecline).toHaveBeenCalledTimes(1);
	});

	it('draws the preview with the offered theme, not the theme on the page', async () => {
		setup();
		const preview = await vi.waitFor(() => {
			const found = dialog()?.querySelector<HTMLElement>('[data-theme="christmas"]');
			expect(found).toBeTruthy();
			return found!;
		});
		expect(getComputedStyle(preview).backgroundColor).toBe('rgb(11, 20, 16)');
		expect(getComputedStyle(document.body).backgroundColor).not.toBe('rgb(11, 20, 16)');
	});
});

describe('seasonal greeting bar', () => {
	it('is a polite status with a labelled, touch-sized way to close it', async () => {
		const ondismiss = vi.fn();
		render(SeasonalGreetingBar, { ondismiss });
		const bar = document.querySelector<HTMLElement>('[data-seasonal-greeting]')!;
		expect(bar.getAttribute('role')).toBe('status');
		expect(bar.textContent).toContain('Diego');
		const close = bar.querySelector<HTMLButtonElement>('button')!;
		expect(close.getAttribute('aria-label')).toBeTruthy();
		const box = close.getBoundingClientRect();
		expect(box.width).toBeGreaterThanOrEqual(44);
		expect(box.height).toBeGreaterThanOrEqual(44);
		await userEvent.click(close);
		expect(ondismiss).toHaveBeenCalledTimes(1);
	});
});
