<script lang="ts">
	import { m } from '$lib/paraglide/messages';

	let {
		name,
		favourite,
		onChange
	}: {
		name: string;
		favourite: boolean;
		/** Receives every favourite after the change was saved. */
		onChange: (favourites: string[]) => void;
	} = $props();

	let saving = $state(false);
	let failed = $state(false);

	async function toggle(): Promise<void> {
		if (saving) return;
		saving = true;
		failed = false;
		try {
			const response = await fetch('/api/favourite-creators', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name, favourite: !favourite })
			});
			if (!response.ok) throw new Error(String(response.status));
			onChange(((await response.json()) as { favourites: string[] }).favourites);
		} catch {
			failed = true;
		} finally {
			saving = false;
		}
	}
</script>

<button
	type="button"
	class="btn btn-ghost flex-none px-2 py-1 text-sm {favourite
		? 'text-accent-300'
		: 'text-text-muted'}"
	aria-pressed={favourite}
	aria-label={m.favourite_creator({ name })}
	title={m.favourite_creator({ name })}
	aria-disabled={saving}
	onclick={toggle}
>
	<span aria-hidden="true">{favourite ? '★' : '☆'}</span>
</button>
{#if failed}
	<span class="text-xs text-red-300" role="alert">{m.favourite_failed()}</span>
{/if}
