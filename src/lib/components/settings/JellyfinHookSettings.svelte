<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import PrivateAddress from './PrivateAddress.svelte';

	const PLUGIN_REPOSITORY =
		'https://raw.githubusercontent.com/SaxxyToo/jellyfin-plugin-posterpilot/main/manifest.json';

	let addresses = $state<{ webhook: string; picker: string } | null>(null);

	onMount(async () => {
		try {
			const response = await fetch('/api/jellyfin-hook');
			if (!response.ok) return;
			const paths = (await response.json()) as { path: string; pickerPath: string };
			addresses = {
				webhook: location.origin + paths.path,
				picker: location.origin + paths.pickerPath
			};
		} catch {
			// The rest of Settings works without it.
		}
	});
</script>

{#if addresses}
	<section class="surface p-4" aria-labelledby="jellyfin-picker-title">
		<h2 id="jellyfin-picker-title" class="text-sm font-semibold">{m.jellyfin_picker_title()}</h2>
		<p class="mt-1 text-xs text-text-muted">{m.jellyfin_picker_hint()}</p>
		<ol class="mt-3 list-decimal space-y-1 pl-5 text-xs text-text-secondary">
			<li>
				{m.jellyfin_picker_step_repository()}
				<code class="break-all text-text-strong">{PLUGIN_REPOSITORY}</code>
			</li>
			<li>{m.jellyfin_picker_step_install()}</li>
			<li>{m.jellyfin_picker_step_address()}</li>
		</ol>
		<PrivateAddress
			id="jellyfinPickerUrl"
			label={m.jellyfin_picker_url()}
			address={addresses.picker}
		/>
	</section>
	<section class="surface mt-4 p-4" aria-labelledby="jellyfin-hook-title">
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
		<PrivateAddress
			id="jellyfinHookUrl"
			label={m.jellyfin_hook_url()}
			address={addresses.webhook}
		/>
	</section>
	<p class="mt-2 text-xs text-text-muted">{m.jellyfin_hook_secret()}</p>
{/if}
