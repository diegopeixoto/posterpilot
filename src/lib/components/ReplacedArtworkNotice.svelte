<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';

	let count = $state(0);

	onMount(async () => {
		try {
			const res = await fetch('/api/replaced-artwork');
			if (res.ok) count = ((await res.json()) as { count: number }).count;
		} catch {
			// Advisory only.
		}
	});
</script>

{#if count > 0}
	<div class="surface mb-6 flex items-start gap-2.5 p-4" role="status">
		<span class="text-amber-400" aria-hidden="true">⚠</span>
		<div>
			<p class="text-sm font-semibold">{m.replaced_notice({ count })}</p>
			<a href="/replaced" class="mt-1 inline-block text-sm underline">{m.replaced_notice_link()}</a>
		</div>
	</div>
{/if}
