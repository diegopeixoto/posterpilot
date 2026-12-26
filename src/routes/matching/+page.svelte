<script lang="ts">
	import MatchingGroupCard from '$lib/components/MatchingGroupCard.svelte';
	import { m } from '$lib/paraglide/messages';

	let { data } = $props();
	let kind = $state<'franchise' | 'show'>('franchise');
	const shown = $derived(data.groups.filter((group) => group.kind === kind));
	const count = (wanted: string) => data.groups.filter((group) => group.kind === wanted).length;
</script>

<svelte:head><title>{m.matching_title()} · {m.app_name()}</title></svelte:head>

<h1 class="text-2xl font-semibold">{m.matching_title()}</h1>
<p class="mt-2 max-w-2xl text-sm text-text-muted">{m.matching_intro()}</p>
<p class="mt-2 text-sm text-text-secondary">
	{m.matching_complete({ count: data.complete })} · {m.matching_waiting({ count: data.waiting })}
</p>

<div class="mt-6 flex gap-2" role="group" aria-label={m.matching_title()}>
	<button
		type="button"
		class="btn {kind === 'franchise' ? 'btn-accent' : 'btn-ghost'} px-3 py-1.5 text-sm"
		aria-pressed={kind === 'franchise'}
		onclick={() => (kind = 'franchise')}
		>{m.matching_franchises({ count: count('franchise') })}</button
	>
	<button
		type="button"
		class="btn {kind === 'show' ? 'btn-accent' : 'btn-ghost'} px-3 py-1.5 text-sm"
		aria-pressed={kind === 'show'}
		onclick={() => (kind = 'show')}>{m.matching_shows({ count: count('show') })}</button
	>
</div>

{#if shown.length}
	<p class="mt-3 text-xs text-text-muted">{m.matching_scope()}</p>
	<div class="mt-4 space-y-4">
		{#each shown as group (`${group.kind}:${group.id}`)}<MatchingGroupCard {group} />{/each}
	</div>
{:else}
	<p class="surface mt-6 p-6 text-sm text-text-muted">{m.matching_empty()}</p>
{/if}
