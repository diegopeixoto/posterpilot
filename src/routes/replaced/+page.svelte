<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import JobProgress from '$lib/components/JobProgress.svelte';
	import { m } from '$lib/paraglide/messages';

	let { data } = $props();

	const usable = $derived(data.replaced.filter((entry) => !entry.problem));
	// Everything that can be fixed starts ticked: re-applying all of it is the usual wish.
	const unticked = new SvelteSet<string>();
	const chosen = $derived(usable.filter((entry) => !unticked.has(entry.revisionId)));

	let busy = $state(false);
	let jobId = $state<number | null>(null);
	let error = $state<string | null>(null);

	function slotLabel(entry: (typeof data.replaced)[number]): string {
		const kind =
			entry.kind === 'background'
				? m.item_backdrop()
				: entry.kind === 'title_card'
					? m.item_title_card()
					: m.item_poster();
		if (entry.season === null) return kind;
		const season = String(entry.season).padStart(2, '0');
		const episode = entry.episode === null ? '' : `E${String(entry.episode).padStart(2, '0')}`;
		return `${kind} · S${season}${episode}`;
	}

	function toggle(id: string): void {
		if (!unticked.delete(id)) unticked.add(id);
	}

	function toggleAll(): void {
		if (chosen.length === usable.length)
			for (const { revisionId } of usable) unticked.add(revisionId);
		else unticked.clear();
	}

	async function post(url: string, body: unknown) {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (!response.ok) throw new Error(String(response.status));
		return response.json();
	}

	async function run(action: () => Promise<void>): Promise<void> {
		if (busy) return;
		busy = true;
		error = null;
		try {
			await action();
		} catch {
			error = m.replaced_failed();
		} finally {
			busy = false;
		}
	}

	const reapply = () =>
		run(async () => {
			const itemIds = [...new Set(chosen.map((entry) => entry.mediaItemId))];
			const plan = await post('/api/apply/preview', {
				itemIds,
				method: 'server',
				selection: 'stored'
			});
			if (!plan.planId) {
				error = m.replaced_nothing();
				return;
			}
			jobId = (await post('/api/apply', { planId: plan.planId, digest: plan.digest })).jobId;
		});

	const keepCurrent = (revisionId: string) =>
		run(async () => {
			await post('/api/replaced-artwork/dismiss', { revisionId });
			await invalidateAll();
		});
</script>

<svelte:head><title>{m.replaced_title()} · PosterPilot</title></svelte:head>

<h1 class="text-2xl font-semibold">{m.replaced_title()}</h1>
<p class="mt-2 max-w-2xl text-sm text-text-muted">{m.replaced_intro()}</p>

{#if jobId}
	<div class="mt-6"><JobProgress {jobId} onDone={() => invalidateAll()} /></div>
{/if}
{#if error}<p class="mt-4 text-sm text-red-300" role="alert">{error}</p>{/if}

{#if data.replaced.length === 0}
	<p class="surface mt-6 p-6 text-sm text-text-muted">{m.replaced_empty()}</p>
{:else}
	{#if usable.length}
		<div class="mt-6 flex flex-wrap items-center gap-4">
			<label class="flex items-center gap-2 text-sm">
				<input
					type="checkbox"
					checked={chosen.length === usable.length}
					indeterminate={chosen.length > 0 && chosen.length < usable.length}
					onchange={toggleAll}
				/>
				{m.replaced_select_all()}
			</label>
			<button
				type="button"
				class="btn btn-accent px-4 py-2 text-sm"
				disabled={busy || chosen.length === 0}
				onclick={reapply}>{m.replaced_reapply({ count: chosen.length })}</button
			>
		</div>
		<p class="mt-2 text-xs text-text-muted">{m.replaced_scope_hint()}</p>
	{/if}

	<ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
		{#each data.replaced as entry (entry.revisionId)}
			{@const name = entry.year ? `${entry.title} (${entry.year})` : entry.title}
			{@const shape = entry.kind === 'poster' ? 'aspect-[2/3]' : 'aspect-video'}
			<li class="surface flex flex-col gap-3 p-4">
				<div class="flex items-start gap-2">
					{#if !entry.problem}
						<input
							type="checkbox"
							class="mt-1"
							aria-label={m.replaced_select({ title: `${name}, ${slotLabel(entry)}` })}
							checked={!unticked.has(entry.revisionId)}
							onchange={() => toggle(entry.revisionId)}
						/>
					{/if}
					<div class="min-w-0">
						<a
							href={`/item/${entry.mediaItemId}?returnTo=/replaced`}
							class="text-sm font-semibold hover:underline">{name}</a
						>
						<p class="text-xs text-text-muted">{slotLabel(entry)}</p>
					</div>
				</div>
				<div class="grid grid-cols-2 gap-3">
					<figure>
						<div class="{shape} overflow-hidden rounded-control bg-surface-raised">
							{#if entry.pickUrl}
								<img
									src={`/api/thumb?url=${encodeURIComponent(entry.pickUrl)}`}
									alt=""
									loading="lazy"
									class="h-full w-full object-cover"
								/>
							{/if}
						</div>
						<figcaption class="mt-1 text-xs text-text-muted">{m.replaced_your_pick()}</figcaption>
					</figure>
					{#if entry.season === null}
						<figure>
							<div class="{shape} overflow-hidden rounded-control bg-surface-raised">
								<img
									src={`/api/artwork/${entry.mediaItemId}/${entry.kind}`}
									alt=""
									loading="lazy"
									class="h-full w-full object-cover"
								/>
							</div>
							<figcaption class="mt-1 text-xs text-text-muted">{m.replaced_current()}</figcaption>
						</figure>
					{/if}
				</div>
				{#if entry.problem}
					<p class="text-xs text-amber-300">
						{entry.problem === 'ignored'
							? m.replaced_ignored()
							: entry.problem === 'retired_link'
								? m.replaced_retired()
								: m.replaced_no_pick()}
					</p>
				{/if}
				<button
					type="button"
					class="btn btn-ghost mt-auto self-start px-3 py-1 text-xs"
					disabled={busy}
					aria-label={m.replaced_keep_label({ title: `${name}, ${slotLabel(entry)}` })}
					onclick={() => keepCurrent(entry.revisionId)}>{m.replaced_keep()}</button
				>
			</li>
		{/each}
	</ul>
{/if}
