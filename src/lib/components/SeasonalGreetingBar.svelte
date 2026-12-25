<script lang="ts">
	import { m } from '$lib/paraglide/messages';

	let {
		ondismiss
	}: {
		/** Close the bar for this season. */
		ondismiss: () => void;
	} = $props();
</script>

<!-- A greeting, not an alert: it is announced politely once and asks for nothing.
     Colors come from the theme tokens, so it reads the same under any theme. -->
<div
	class="border-b border-accent-900/50 bg-accent-950/40 text-sm text-accent-200"
	role="status"
	data-seasonal-greeting
>
	<div class="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2">
		<svg
			viewBox="0 0 24 24"
			class="size-5 flex-none text-accent-300"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M12 3 7.5 9h2.2L6 14h3l-3 4.5h12L15 14h3l-3.7-5h2.2L12 3Z" />
			<path d="M12 18.5V21" />
		</svg>
		<p class="min-w-0 flex-1">
			<strong class="font-semibold text-accent-100">{m.seasonal_greeting_title()}</strong>
			<span class="text-accent-200">{m.seasonal_greeting_body()}</span>
		</p>
		<button
			type="button"
			onclick={ondismiss}
			aria-label={m.seasonal_greeting_dismiss()}
			title={m.seasonal_greeting_dismiss()}
			class="btn -my-1 min-h-11 min-w-11 flex-none px-2 text-accent-200 hover:bg-accent-900/40 hover:text-accent-100"
		>
			<span aria-hidden="true">✕</span>
		</button>
	</div>
</div>
