<script lang="ts">
	import { m } from '$lib/paraglide/messages';

	let { id, label, address }: { id: string; label: string; address: string } = $props();
	let field = $state<HTMLInputElement | null>(null);
	let copied = $state(false);

	async function copy(): Promise<void> {
		field?.select();
		try {
			await navigator.clipboard.writeText(address);
			copied = true;
		} catch {
			// Clipboard access needs HTTPS; the address is selected, ready for Ctrl+C.
			copied = false;
		}
	}
</script>

<label for={id} class="mt-3 mb-1 block text-sm font-medium">{label}</label>
<div class="flex gap-2">
	<input
		{id}
		bind:this={field}
		class="input w-full"
		readonly
		value={address}
		onfocus={(event) => event.currentTarget.select()}
	/>
	<button type="button" class="btn btn-subtle flex-none px-3" onclick={copy}>
		{copied ? m.jellyfin_hook_copied() : m.jellyfin_hook_copy()}
	</button>
</div>
