<script lang="ts">
  import Tooltip from '$lib/components/ui/Tooltip.svelte';
  import IconMoreHoriz from 'virtual:icons/material-symbols/more-horiz';
  import { keyToName, formatFileSize, isArchiveExtension } from '$lib/storage/utils.js';
  import type { StorageObject } from '$lib/storage/types.js';
  import TimestampDisplay from '$lib/components/storage/shared/TimestampDisplay.svelte';
  import FileIconAndName from './file-icon/FileIconAndName.svelte';
  import { getStorageState } from '$lib/storage/context.js';
  import { storageTransferEnabled } from '$lib/client/feature-flags.js';
  import { handleRowDragStart } from '$lib/storage/drag-handlers.js';
  import * as m from '$lib/paraglide/messages.js';

  interface Props {
    file: StorageObject;
  }

  let { file }: Props = $props();

  const storage = getStorageState();

  const selected = $derived(storage.selectedKeys.has(file.key));
  const isCtx = $derived(storage.contextMenu?.key === file.key);
  const isArchive = $derived(isArchiveExtension(file.key));
  const isCut = $derived(storage.isCutKey(file.key));

  function handleDragStart(e: DragEvent) {
    handleRowDragStart(e, file.key, storage);
  }
</script>

<tr
  class="
    group cursor-pointer select-none
    {isCut ? 'opacity-40' : ''}
    {isCtx
    ? 'bg-base-300 outline-base-content/30 outline -outline-offset-2'
    : selected
      ? 'bg-primary/10 hover:bg-primary/15'
      : 'hover:bg-base-200/60'}"
  draggable={storageTransferEnabled && !storage.archive.isInArchive}
  ondragstart={handleDragStart}
  onclick={(e) => storage.toggleSelect(file.key, e.ctrlKey || e.metaKey, e.shiftKey)}
  ondblclick={() => {
    if (isArchive) {
      void storage.archive.enterArchive(file.key);
    } else {
      void storage.executeAction('preview');
    }
  }}
  oncontextmenu={(e) => storage.openContextMenu(e, file.key)}
>
  <td class="pr-0">
    <input
      type="checkbox"
      class="checkbox checkbox-xs {!storage.showCheckboxes ? 'pointer-events-none invisible' : ''}"
      checked={selected}
      onchange={() => storage.toggleSelect(file.key, true)}
      onclick={(e) => e.stopPropagation()}
      disabled={!storage.showCheckboxes}
      aria-label={m.storage_select_item({ name: keyToName(file.key) })}
    />
  </td>
  <td>
    <FileIconAndName {file} />
  </td>
  <td class="text-right font-mono text-sm">{formatFileSize(file.size)}</td>
  <td class="text-muted text-sm"><TimestampDisplay date={file.lastModified} relative /></td>
  <td class="w-10 py-0 pr-2 text-right">
    <Tooltip text={m.storage_context_menu_actions()} orientation="left">
      <button
        class="btn btn-ghost btn-xs text-muted"
        aria-label={m.storage_action_actions_for({ name: keyToName(file.key) })}
        onclick={(e) => storage.openActionsMenu(e, file.key)}
      >
        <IconMoreHoriz class="size-4" aria-hidden="true" />
      </button>
    </Tooltip>
  </td>
</tr>
