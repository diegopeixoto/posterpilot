<script lang="ts">
	import { m } from '$lib/paraglide/messages';
	import type { ShortlistReason } from '$lib/posters/shortlist';
	import { providerLabel } from '$lib/provider-label';
	import { shortlistReasonText } from '$lib/shortlist-reason';

	interface Entry {
		id: number;
		/** Address of the picture to show, already proxied. */
		src: string;
		author: string | null;
		provider: string;
		reason: ShortlistReason;
		picked: boolean;
	}

	let {
		entries,
		disabled = false,
		onPick
	}: { entries: readonly Entry[]; disabled?: boolean; onPick: (id: number) => void } = $props();
</script>

<ul class="flex gap-3 overflow-x-auto p-1">
	{#each entries as entry (entry.id)}
		{@const reason = shortlistReasonText(entry.reason)}
		{@const author = entry.author ?? providerLabel(entry.provider)}
		<li class="w-28 flex-none sm:w-36">
			<button
				type="button"
				{disabled}
				aria-pressed={entry.picked}
				aria-label={m.shortlist_pick({ author, reason })}
				onclick={() => onPick(entry.id)}
				class="block w-full overflow-hidden rounded-surface border-2 transition-colors disabled:opacity-60 {entry.picked
					? 'border-accent-500'
					: 'border-transparent hover:border-border-hover'}"
			>
				<img src={entry.src} alt="" loading="lazy" class="block aspect-[2/3] w-full object-cover" />
			</button>
			<p class="mt-1 truncate text-xs font-medium text-text-strong" title={author}>
				{#if entry.picked}<span aria-hidden="true">✓</span>{/if}
				{author}
			</p>
			<p class="text-[11px] text-text-muted">{providerLabel(entry.provider)}</p>
			<p class="mt-0.5 text-[11px] text-text-secondary">{reason}</p>
		</li>
	{/each}
</ul>
