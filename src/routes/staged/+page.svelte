<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { invalidateAll } from '$app/navigation';
	import { applyStoredPicks, postJson } from '$lib/apply-stored';
	import JobProgress from '$lib/components/JobProgress.svelte';
	import { m } from '$lib/paraglide/messages';

	let { data } = $props();

	type Title = (typeof data.staged)[number];

	/** Enough to recognise a show without drawing every episode. */
	const SHOWN_PICKS = 4;

	// Only an ignored title is skipped whole; a dead link leaves its other picks usable.
	const usable = $derived(
		data.staged.filter(
			(title) => title.problem !== 'ignored' && title.picks.some((pick) => pick.previewUrl !== null)
		)
	);
	const unticked = new SvelteSet<number>();
	const chosen = $derived(usable.filter((title) => !unticked.has(title.mediaItemId)));

	let busy = $state(false);
	let jobId = $state<number | null>(null);
	let error = $state<string | null>(null);

	const nameOf = (title: Title) => (title.year ? `${title.title} (${title.year})` : title.title);

	function toggle(id: number): void {
		if (!unticked.delete(id)) unticked.add(id);
	}

	function toggleAll(): void {
		if (chosen.length === usable.length)
			for (const title of usable) unticked.add(title.mediaItemId);
		else unticked.clear();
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

	const apply = () =>
		run(async () => {
			jobId = await applyStoredPicks(
				chosen.map((title) => title.mediaItemId),
				data.applyMethod
			);
			if (!jobId) error = m.replaced_nothing();
		});

	/** Forget the waiting picks; ones that were applied before stay saved. */
	const remove = (title: Title) =>
		run(async () => {
			const url = `/api/items/${title.mediaItemId}/select`;
			const children = title.picks.filter((pick) => pick.season !== null);
			const root = Object.fromEntries(
				title.picks
					.filter((pick) => pick.season === null)
					.flatMap(({ kind }) => [
						[`${kind}Url`, null],
						[`${kind}CandidateId`, null]
					])
			);
			if (Object.keys(root).length) await postJson(url, root);
			if (children.length) {
				await postJson(url, {
					children: children.map(({ kind, season, episode }) => ({
						kind,
						season,
						episode,
						url: null,
						candidateId: null
					}))
				});
			}
			await invalidateAll();
		});
</script>

<svelte:head><title>{m.staged_title()} · PosterPilot</title></svelte:head>

<h1 class="text-2xl font-semibold">{m.staged_title()}</h1>
<p class="mt-2 max-w-2xl text-sm text-text-muted">{m.staged_intro()}</p>

{#if jobId}
	<div class="mt-6"><JobProgress {jobId} onDone={() => invalidateAll()} /></div>
{/if}
{#if error}<p class="mt-4 text-sm text-red-300" role="alert">{error}</p>{/if}

{#if data.staged.length === 0}
	<p class="surface mt-6 p-6 text-sm text-text-muted">{m.staged_empty()}</p>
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
				onclick={apply}>{m.staged_apply({ count: chosen.length })}</button
			>
		</div>
		<p class="mt-2 text-xs text-text-muted">{m.staged_scope_hint()}</p>
	{/if}

	<ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
		{#each data.staged as title (title.mediaItemId)}
			{@const name = nameOf(title)}
			<li class="surface flex flex-col gap-3 p-4">
				<div class="flex items-start gap-2">
					{#if usable.includes(title)}
						<input
							type="checkbox"
							class="mt-1"
							aria-label={m.replaced_select({ title: name })}
							checked={!unticked.has(title.mediaItemId)}
							onchange={() => toggle(title.mediaItemId)}
						/>
					{/if}
					<a
						href={`/item/${title.mediaItemId}?returnTo=/staged`}
						class="min-w-0 text-sm font-semibold hover:underline">{name}</a
					>
				</div>
				<div class="flex h-36 gap-2 overflow-hidden">
					{#each title.picks.slice(0, SHOWN_PICKS) as pick (`${pick.kind}:${pick.season}:${pick.episode}`)}
						{#if pick.previewUrl}
							<img
								src={`/api/thumb?url=${encodeURIComponent(pick.previewUrl)}`}
								alt=""
								loading="lazy"
								class="h-full min-w-0 rounded-control bg-surface-raised object-cover {pick.kind ===
								'poster'
									? 'aspect-[2/3]'
									: 'aspect-video shrink'}"
							/>
						{/if}
					{/each}
				</div>
				<p class="text-xs text-text-muted">{m.item_compare_total({ count: title.picks.length })}</p>
				{#if title.problem}
					<p class="text-xs text-amber-300">
						{title.problem === 'ignored' ? m.replaced_ignored() : m.replaced_retired()}
					</p>
				{/if}
				<button
					type="button"
					class="btn btn-ghost mt-auto self-start px-3 py-1 text-xs"
					disabled={busy}
					aria-label={m.staged_remove_label({ title: name })}
					onclick={() => remove(title)}>{m.staged_remove()}</button
				>
			</li>
		{/each}
	</ul>
{/if}
