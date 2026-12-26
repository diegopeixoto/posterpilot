<script lang="ts">
	import { onMount } from 'svelte';
	import FavouriteCreatorButton from '$lib/components/FavouriteCreatorButton.svelte';
	import { creatorName } from '$lib/posters/matching-style';
	import { m } from '$lib/paraglide/messages';

	let favourites = $state<string[]>([]);
	let popular = $state<{ name: string; titles: number }[]>([]);
	let loaded = $state(false);
	let failed = $state(false);

	const starred = $derived(new Set(favourites.map(creatorName)));
	const others = $derived(popular.filter(({ name }) => !starred.has(creatorName(name))));

	onMount(async () => {
		try {
			const response = await fetch('/api/favourite-creators');
			if (!response.ok) throw new Error(String(response.status));
			({ favourites, popular } = await response.json());
			loaded = true;
		} catch {
			failed = true;
		}
	});
</script>

{#snippet creator(name: string, favourite: boolean, titles: number | undefined)}
	<li class="flex items-center gap-1 rounded-control border border-border py-0.5 pr-3 pl-1">
		<FavouriteCreatorButton {name} {favourite} onChange={(next) => (favourites = next)} />
		<span class="text-sm">{name}</span>
		{#if titles !== undefined}
			<span class="text-xs tabular-nums text-text-muted">{titles}</span>
		{/if}
	</li>
{/snippet}

<section class="surface mt-6 p-5" aria-labelledby="favourite-creators-title">
	<h2 id="favourite-creators-title" class="font-semibold">{m.favourites_title()}</h2>
	<p class="mt-1 text-sm text-text-muted">{m.favourites_hint()}</p>
	{#if failed}
		<p class="mt-3 text-sm text-red-300" role="alert">{m.favourite_failed()}</p>
	{:else if loaded}
		{#if favourites.length}
			<ul class="mt-3 flex flex-wrap gap-2">
				{#each favourites as name (name)}{@render creator(name, true, undefined)}{/each}
			</ul>
		{:else}
			<p class="mt-3 text-sm text-text-muted">{m.favourites_empty()}</p>
		{/if}
		{#if others.length}
			<h3 class="mt-5 text-sm font-medium">{m.favourites_popular()}</h3>
			<ul class="mt-2 flex flex-wrap gap-2">
				{#each others as { name, titles } (name)}{@render creator(name, false, titles)}{/each}
			</ul>
		{/if}
	{/if}
</section>
