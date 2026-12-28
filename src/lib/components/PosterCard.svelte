<script lang="ts">
	import { m } from '$lib/paraglide/messages';
	import { itemDisplayName } from '$lib/item-name';
	import type { LibraryListItem } from '$lib/server/queries';

	let {
		item,
		selectable = false,
		selected = false,
		onToggle,
		href = `/item/${item.id}`
	}: {
		item: LibraryListItem;
		selectable?: boolean;
		selected?: boolean;
		onToggle?: () => void;
		href?: string;
	} = $props();

	// Two editions of one film share a title, so the edition is part of the name.
	const name = $derived(itemDisplayName({ title: item.title, edition: item.edition }));
</script>

<div
	class="group relative overflow-hidden rounded-surface border border-border bg-surface transition hover:border-border-hover"
>
	<a {href} class="block" data-poster-card-link>
		<div class="aspect-[2/3] w-full overflow-hidden bg-background">
			{#if item.hasPoster}
				<!-- Served through the cached, grid-sized thumbnail proxy (by item id) so
				     the browser doesn't hit the media server directly for every tile. -->
				<img
					src={`/api/poster-thumb/${item.id}?v=${encodeURIComponent(item.posterVersion)}`}
					alt={name}
					loading="lazy"
					decoding="async"
					width="200"
					height="300"
					class="h-full w-full object-cover transition group-hover:scale-[1.03]"
				/>
			{:else}
				<div class="flex h-full items-center justify-center text-xs text-text-muted">
					{m.poster_no_poster()}
				</div>
			{/if}
		</div>

		<!-- Hover title/year overlay -->
		<div
			class="pointer-events-none absolute inset-x-0 bottom-0 translate-y-2 bg-gradient-to-t from-black/90 to-transparent p-2 opacity-0 transition group-hover:translate-y-0 group-hover:opacity-100"
		>
			<p class="truncate text-sm font-medium text-white" title={item.title}>{item.title}</p>
			{#if item.edition}
				<p
					class="truncate text-xs font-medium text-white"
					title={m.item_edition_label({ edition: item.edition })}
					data-poster-card-edition
				>
					{item.edition}
				</p>
			{/if}
			<p class="text-xs text-text-secondary">
				{item.year ?? '—'} · {item.type === 'movie'
					? m.manual_match_type_movie()
					: m.manual_match_type_show()}
			</p>
		</div>
	</a>

	<!-- Status badge: applied takes priority over "covers available" (mutually exclusive). -->
	<div class="pointer-events-none absolute top-2 left-2 flex gap-1">
		{#if item.hasStagedPoster}
			<span class="badge badge-changed">✓ {m.poster_badge_changed()}</span>
		{:else if item.hasCandidates}
			<span class="badge badge-mediux">{m.poster_badge_covers()}</span>
		{/if}
	</div>

	<!-- Edition and rating. A near-opaque scrim keeps them legible over bright posters
	     (AA). Touch has no hover caption, so the edition is always shown there; with a
	     mouse the corner steps aside on hover, where the caption's last line sits. -->
	{#if item.rating || item.edition}
		<div
			class="pointer-events-none absolute right-12 bottom-2 left-2 flex flex-col items-start gap-1 transition pointer-fine:group-hover:opacity-0"
		>
			{#if item.edition}
				<span
					class="badge hidden max-w-full truncate bg-scrim/70 text-white pointer-coarse:inline-block"
					data-poster-card-edition-badge>{item.edition}</span
				>
			{/if}
			{#if item.rating}
				<span class="badge bg-scrim/70 text-amber-300">★ {item.rating.toFixed(1)}</span>
			{/if}
		</div>
	{/if}

	{#if selectable}
		<!-- The checkbox reveals on hover (fine pointers) but stays visible on touch
		     devices and when focused, so bulk selection is reachable without hover. -->
		<button
			type="button"
			onclick={onToggle}
			aria-label={selected ? m.poster_deselect() : m.poster_select()}
			aria-pressed={selected}
			class="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-control border text-sm font-bold transition {selected
				? 'border-accent-400 bg-accent-500 text-white'
				: 'border-border-hover bg-surface/80 text-transparent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:border-border-hover pointer-coarse:opacity-100'}"
		>
			✓
		</button>
	{/if}
</div>
