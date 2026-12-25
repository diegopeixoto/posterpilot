<script lang="ts">
	import { m } from '$lib/paraglide/messages';

	let {
		open = $bindable(false),
		themeId,
		until,
		busy = false,
		onaccept,
		ondecline
	}: {
		/** Whether the dialog is visible. Two-way bound so the parent can close it. */
		open?: boolean;
		/** Theme on offer; drives the live preview tile. */
		themeId: string;
		/** Last day of the loan, already formatted for the reader ("30 December"). */
		until: string;
		/** A choice is being saved. */
		busy?: boolean;
		/** Use the theme until `until`. */
		onaccept: () => void;
		/** Keep the current theme. Escape and the backdrop mean this too. */
		ondecline: () => void;
	} = $props();

	let dialog = $state<HTMLElement | null>(null);
	let acceptButton = $state<HTMLButtonElement | null>(null);
	let lastFocused: HTMLElement | null = null;

	function focusable(): HTMLElement[] {
		if (!dialog) return [];
		return [...dialog.querySelectorAll<HTMLElement>('button:not([disabled])')];
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			if (!busy) ondecline();
			return;
		}
		// Trap Tab focus within the dialog so it never lands on background content.
		if (event.key === 'Tab') {
			const items = focusable();
			if (items.length === 0) return;
			const first = items[0];
			const last = items[items.length - 1];
			const active = document.activeElement as HTMLElement | null;
			if (event.shiftKey && active === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && active === last) {
				event.preventDefault();
				first.focus();
			}
		}
	}

	// On open: remember what had focus, then focus the first choice. On close:
	// give focus back so the reader is not dropped at the top of the page.
	$effect(() => {
		if (open) {
			lastFocused = document.activeElement as HTMLElement | null;
			acceptButton?.focus();
		} else if (lastFocused) {
			lastFocused.focus();
			lastFocused = null;
		}
	});
</script>

<svelte:window onkeydown={open ? onKeydown : undefined} />

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			aria-label={m.seasonal_theme_decline()}
			tabindex="-1"
			disabled={busy}
			onclick={ondecline}
			class="absolute inset-0 cursor-default bg-scrim/60 backdrop-blur-sm"
		></button>

		<div
			bind:this={dialog}
			class="surface relative w-full max-w-md overflow-hidden bg-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="seasonal-theme-title"
			aria-describedby="seasonal-theme-body"
			tabindex="-1"
			data-seasonal-offer
		>
			<!-- The preview is the production CSS: a nested `data-theme` element picks up
			     the theme's own tokens and backdrop, so this is what the app will look like. -->
			<div
				data-theme={themeId}
				class="theme-preview flex h-32 items-end gap-3 border-b border-border p-4"
				aria-hidden="true"
			>
				<div class="h-20 w-14 flex-none rounded-control border border-border bg-surface"></div>
				<div class="min-w-0 flex-1 space-y-2 pb-1">
					<div class="h-2.5 w-2/3 rounded-full bg-text/80"></div>
					<div class="h-2 w-1/2 rounded-full bg-text-muted/70"></div>
					<div class="mt-3 h-6 w-24 rounded-control bg-accent-600"></div>
				</div>
			</div>

			<div class="p-5">
				<h2 id="seasonal-theme-title" class="text-lg font-semibold tracking-tight text-text-bright">
					{m.seasonal_theme_title()}
				</h2>
				<p id="seasonal-theme-body" class="mt-2 text-sm text-text-secondary">
					{m.seasonal_theme_body({ date: until })}
				</p>
				<div class="mt-5 flex flex-col gap-2">
					<button
						bind:this={acceptButton}
						type="button"
						class="btn btn-accent min-h-11"
						disabled={busy}
						onclick={onaccept}
					>
						{m.seasonal_theme_use({ date: until })}
					</button>
					<button type="button" class="btn btn-ghost min-h-11" disabled={busy} onclick={ondecline}>
						{m.seasonal_theme_decline()}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
