<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import StorageConnectionSidebar from '$lib/components/storage/sidebar/StorageConnectionSidebar.svelte';
  import type { ConnectionMetadata } from '$lib/storage/connection-types.js';
  import { setConnectionEditGuard, type ConnectionEditGuard } from '$lib/storage/context.js';

  let { data, children } = $props();

  const connectionId = $derived(page.params.id);

  // The edit page registers its unsaved-changes check here.
  const editGuard: ConnectionEditGuard = { confirmDiscard: null, restoreChanges: null };
  setConnectionEditGuard(editGuard);

  function handleSelect(conn: ConnectionMetadata) {
    void goto(resolve(`/settings/connections/${conn.id}/edit`));
  }

  // A successful delete redirects and reloads the connections, so only a failure needs handling.
  function handleDeleteSettled(_connectionId: string, deleted: boolean) {
    if (!deleted) editGuard.restoreChanges?.();
  }
</script>

<div class="flex flex-col gap-4 md:flex-row md:items-start">
  <StorageConnectionSidebar
    connections={data.connections}
    activeId={connectionId}
    onselect={handleSelect}
    onbeforedelete={() => editGuard.confirmDiscard?.() ?? Promise.resolve(true)}
    ondeletesettled={handleDeleteSettled}
  />
  <div class="min-w-0 flex-1">
    {@render children()}
  </div>
</div>
