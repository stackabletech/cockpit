<script lang="ts">
  import * as m from '$lib/paraglide/messages.js';
  import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
  import StorageSearchHistoryEntry from '$lib/components/storage/StorageSearchHistoryEntry.svelte';
  import type { RecentSearchEntry } from '$lib/storage/types.js';
  import IconDelete from 'virtual:icons/material-symbols/delete';

  interface Props {
    entries: RecentSearchEntry[];
    onUse: (entry: RecentSearchEntry, buckets: string[]) => void;
    onClear: () => void;
  }

  let { entries, onUse, onClear }: Props = $props();

  let confirmOpen = $state(false);

  function confirmClear(): void {
    confirmOpen = false;
    onClear();
  }
</script>

<section class="flex h-full flex-col" aria-label={m.storage_search_recent_heading()}>
  <div class="mb-2 flex items-center justify-between gap-3">
    <h3 class="text-sm font-semibold">{m.storage_search_recent_heading()}</h3>
    {#if entries.length > 0}
      <button
        type="button"
        class="btn btn-ghost btn-xs hover:bg-error/10 hover:text-error gap-1"
        onclick={() => (confirmOpen = true)}
      >
        <IconDelete class="size-3.5" aria-hidden="true" />
        {m.storage_search_recent_clear()}
      </button>
    {/if}
  </div>

  {#if entries.length === 0}
    <p class="text-muted py-8 text-center text-sm">{m.storage_search_recent_empty()}</p>
  {:else}
    <ul class="flex w-full flex-col gap-1 p-0">
      {#each entries as entry (JSON.stringify( [entry.buckets, entry.query, entry.useRegex, entry.excludePatterns, entry.searchPath, entry.maxDepth] ))}
        <li class="w-full">
          <StorageSearchHistoryEntry {entry} onUse={(e, buckets) => onUse(e, buckets)} />
        </li>
      {/each}
    </ul>
  {/if}
</section>

<ConfirmDialog
  bind:open={confirmOpen}
  variant="danger"
  icon={IconDelete}
  title={m.storage_search_recent_clear_confirm_title()}
  message={m.storage_search_recent_clear_confirm_message()}
  confirmLabel={m.storage_search_recent_clear_confirm()}
  cancelLabel={m.storage_search_recent_clear_cancel()}
  onconfirm={confirmClear}
/>
