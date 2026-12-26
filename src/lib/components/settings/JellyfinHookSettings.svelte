<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';

	let address = $state('');
	let copied = $state(false);

	onMount(async () => {
		try {
			const response = await fetch('/api/jellyfin-hook');
			if (!response.ok) return;
			address = location.origin + ((await response.json()) as { path: string }).path;
		} catch {
			// The rest of Settings works without it.
		}
	});

	async function copy(input: HTMLInputElement | null): Promise<void> {
		input?.select();
		try {
			await navigator.clipboard.writeText(address);
			copied = true;
		} catch {
			// Clipboard access needs HTTPS; the address is selected, ready for Ctrl+C.
			copied = false;
		}
	}

	let field = $state<HTMLInputElement | null>(null);
</script>

{#if address}
	<section class="surface p-4" aria-labelledby="jellyfin-hook-title">
		<h2 id="jellyfin-hook-title" class="text-sm font-semibold">{m.jellyfin_hook_title()}</h2>
		<p class="mt-1 text-xs text-text-muted">{m.jellyfin_hook_hint()}</p>
		<ol class="mt-3 list-decimal space-y-1 pl-5 text-xs text-text-secondary">
			<li>{m.jellyfin_hook_step_add()}</li>
			<li>{m.jellyfin_hook_step_types()}</li>
			<li>{m.jellyfin_hook_step_body()}</li>
			<li>
				{m.jellyfin_hook_step_header()}
				<code class="text-text-strong">Content-Type</code> =
				<code class="text-text-strong">application/json</code>
			</li>
		</ol>
		<label for="jellyfinHookUrl" class="mt-3 mb-1 block text-sm font-medium">
			{m.jellyfin_hook_url()}
		</label>
		<div class="flex gap-2">
			<input
				id="jellyfinHookUrl"
				bind:this={field}
				class="input w-full"
				readonly
				value={address}
				onfocus={(event) => event.currentTarget.select()}
			/>
			<button type="button" class="btn btn-subtle flex-none px-3" onclick={() => copy(field)}>
				{copied ? m.jellyfin_hook_copied() : m.jellyfin_hook_copy()}
			</button>
		</div>
		<p class="mt-1 text-xs text-text-muted">{m.jellyfin_hook_secret()}</p>
	</section>
{/if}
