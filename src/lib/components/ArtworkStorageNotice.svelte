<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';

	let libraries = $state<string[]>([]);

	async function check() {
		try {
			const res = await fetch('/api/artwork-storage');
			const body = (await res.json()) as { checked?: boolean; libraries?: string[] };
			// An unreadable server says nothing either way, so keep the last known answer.
			if (res.ok && body.checked) libraries = body.libraries ?? [];
		} catch {
			// Advisory only.
		}
	}

	onMount(() => {
		void check();
		// Coming back from Jellyfin's settings in another tab clears the notice.
		const onVisible = () => {
			if (document.visibilityState === 'visible') void check();
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});
</script>

{#if libraries.length}
	<div class="surface mb-6 flex items-start gap-2.5 p-4" role="status">
		<span class="text-amber-400" aria-hidden="true">⚠</span>
		<div>
			<p class="text-sm font-semibold">
				{m.artwork_storage_title({ libraries: libraries.join(', ') })}
			</p>
			<p class="mt-1 text-sm text-text-muted">{m.artwork_storage_hint()}</p>
		</div>
	</div>
{/if}
