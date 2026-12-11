<script lang="ts">
  import IconDriveFileMove from 'virtual:icons/material-symbols/drive-file-move-outline';
  import IconFolder from 'virtual:icons/material-symbols/folder-outline';
  import IconDescription from 'virtual:icons/material-symbols/description-outline';
  import * as m from '$lib/paraglide/messages.js';
  import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
  import { formatFileSize } from '$lib/storage/utils.js';

  interface MoveItem {
    key: string;
    name: string;
    isDirectory: boolean;
    size?: number;
  }

  interface Props {
    open?: boolean;
    keys: string[];
    destPrefix: string;
    items: MoveItem[];
    onConfirm: () => void;
    onCancel: () => void;
  }

  let { open = $bindable(false), keys, destPrefix, items, onConfirm, onCancel }: Props = $props();

  const destination = $derived(destPrefix || '/');

  const totalSize = $derived(
    items
      .filter((i) => !i.isDirectory && i.size !== undefined)
      .reduce((acc, i) => acc + (i.size ?? 0), 0)
  );

  const hasSizes = $derived(items.some((i) => !i.isDirectory && i.size !== undefined));
</script>

<ConfirmDialog
  bind:open
  size="md"
  icon={IconDriveFileMove}
  title={m.storage_move_confirm_title()}
  message={m.storage_move_confirm_body({ count: keys.length, destination })}
  confirmLabel={m.storage_move_confirm_label()}
  cancelLabel={m.storage_move_confirm_cancel()}
  onconfirm={onConfirm}
  oncancel={onCancel}
>
  <ul
    class="bg-base-200/50 mt-3 max-h-40 overflow-y-auto rounded-lg p-2 text-sm"
    aria-label={m.storage_move_confirm_title()}
  >
    {#each items as item (item.key)}
      <li class="flex items-center gap-2 py-0.5">
        {#if item.isDirectory}
          <IconFolder class="text-warning size-4 shrink-0" aria-hidden="true" />
        {:else}
          <IconDescription class="text-base-content/50 size-4 shrink-0" aria-hidden="true" />
        {/if}
        <span class="min-w-0 flex-1 truncate">{item.name}</span>
        {#if !item.isDirectory && item.size !== undefined}
          <span class="text-muted shrink-0 font-mono text-xs">{formatFileSize(item.size)}</span>
        {/if}
      </li>
    {/each}
  </ul>

  {#if hasSizes && totalSize > 0}
    <p class="text-muted mt-2 text-xs">
      {m.storage_move_confirm_total_size({ size: formatFileSize(totalSize) })}
    </p>
  {/if}
</ConfirmDialog>
