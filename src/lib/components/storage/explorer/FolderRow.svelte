<script lang="ts">
  import Tooltip from '$lib/components/ui/Tooltip.svelte';
  import IconMoreHoriz from 'virtual:icons/material-symbols/more-horiz';
  import IconFolder from 'virtual:icons/material-symbols/folder';
  import { keyToName } from '$lib/storage/utils.js';
  import type { StorageObject } from '$lib/storage/types.js';
  import { getStorageState } from '$lib/storage/context.js';
  import { storageTransferEnabled } from '$lib/client/feature-flags.js';
  import {
    handleRowDragStart,
    parseStorageDrop,
    canStorageDrop
  } from '$lib/storage/drag-handlers.js';
  import * as m from '$lib/paraglide/messages.js';

  interface Props {
    folder: StorageObject;
  }

  let { folder }: Props = $props();

  const storage = getStorageState();

  const selected = $derived(storage.selectedKeys.has(folder.key));
  const isCtx = $derived(storage.contextMenu?.key === folder.key);
  const isCut = $derived(storage.isCutKey(folder.key));

  let dragOver = $state(false);

  function selectsOnClick(e: MouseEvent): boolean {
    return storage.selectionMode || e.ctrlKey || e.metaKey;
  }

  function open() {
    if (storage.archive.isInArchive) {
      void storage.archive.navigateInArchive(folder.key);
    } else {
      storage.navigate(folder.key);
    }
  }

  function handleDragStart(e: DragEvent) {
    handleRowDragStart(e, folder.key, storage);
  }

  function handleDragOver(e: DragEvent) {
    if (!canStorageDrop(storage)) return;
    // Don't allow dropping onto a selected folder (moving into itself)
    if (storage.selectedKeys.has(folder.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    dragOver = true;
  }

  function handleDragLeave() {
    dragOver = false;
  }

  function handleDrop(e: DragEvent) {
    dragOver = false;
    if (!canStorageDrop(storage)) return;
    e.preventDefault();
    e.stopPropagation();
    const drop = parseStorageDrop(e);
    if (!drop) return;
    // Don't drop onto a selected folder
    if (drop.keys.includes(folder.key)) return;
    // Move items into this folder
    void storage.performMove(folder.key, drop.keys, undefined, drop.source);
  }
</script>

<tr
  class="
    group cursor-pointer select-none
    {isCut ? 'opacity-40' : ''}
    {dragOver ? 'bg-primary/20 outline-primary/50 outline -outline-offset-2' : ''}
    {isCtx
    ? 'bg-base-300 outline-base-content/30 outline -outline-offset-2'
    : selected
      ? 'bg-primary/10 hover:bg-primary/15'
      : 'hover:bg-base-200/60'}"
  draggable={storageTransferEnabled && !storage.archive.isInArchive}
  ondragstart={handleDragStart}
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
  onclick={(e) => {
    if (selectsOnClick(e)) {
      storage.toggleSelect(folder.key, true, e.shiftKey);
    } else if (e.detail <= 1) {
      open();
    }
  }}
  ondblclick={(e) => {
    // Without selection, the first click has already opened the folder
    if (selectsOnClick(e)) open();
  }}
  oncontextmenu={(e) => storage.openContextMenu(e, folder.key)}
>
  <td class="pr-0">
    <input
      type="checkbox"
      class="checkbox checkbox-xs {!storage.showCheckboxes ? 'pointer-events-none invisible' : ''}"
      checked={selected}
      onchange={() => storage.toggleSelect(folder.key, true)}
      onclick={(e) => e.stopPropagation()}
      disabled={!storage.showCheckboxes}
      aria-label={m.storage_select_item({ name: keyToName(folder.key) })}
    />
  </td>
  <td>
    <div class="flex items-center gap-2.5">
      <IconFolder class="text-warning pointer-events-none size-5 shrink-0" aria-hidden="true" />
      <span class="font-medium">{keyToName(folder.key)}</span>
    </div>
  </td>
  <td class="text-muted text-right">—</td>
  <td class="text-muted">—</td>
  <td class="w-10 py-0 pr-2 text-right">
    <Tooltip text={m.storage_context_menu_actions()} orientation="left">
      <button
        class="btn btn-ghost btn-xs text-muted"
        aria-label={m.storage_action_actions_for({ name: keyToName(folder.key) })}
        onclick={(e) => storage.openActionsMenu(e, folder.key)}
      >
        <IconMoreHoriz class="size-4" aria-hidden="true" />
      </button>
    </Tooltip>
  </td>
</tr>
