<script lang="ts">
  import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
  import IconDeleteForever from 'virtual:icons/material-symbols/delete-forever';
  import IconWarningRounded from 'virtual:icons/material-symbols/warning-rounded';
  import * as m from '$lib/paraglide/messages.js';
  import { keyToName } from '$lib/storage/utils.js';

  interface Props {
    open: boolean;
    keys: string[];
    onConfirm: () => void;
    onCancel: () => void;
  }

  let { open = $bindable(), keys, onConfirm, onCancel }: Props = $props();

  const count = $derived(keys.length);
  const firstName = $derived(keys[0] ? keyToName(keys[0]) : '');
  const hasDirectories = $derived(keys.some((k) => k.endsWith('/')));
</script>

<ConfirmDialog
  bind:open
  variant="danger"
  size={hasDirectories ? 'md' : 'sm'}
  icon={IconDeleteForever}
  title={count === 1
    ? m.storage_delete_confirm_title_one({ name: firstName })
    : m.storage_delete_confirm_title_many({ count })}
  message={hasDirectories ? undefined : m.storage_delete_confirm_message()}
  confirmLabel={m.storage_delete_confirm_button()}
  cancelLabel={m.storage_delete_cancel()}
  onconfirm={onConfirm}
  oncancel={onCancel}
>
  {#if hasDirectories}
    <div class="border-error/40 bg-error/10 rounded-lg border p-4" role="alert">
      <p class="text-error mb-1 flex items-center gap-2 font-semibold">
        <IconWarningRounded class="size-5 shrink-0" aria-hidden="true" />
        {m.storage_delete_dir_warning_heading()}
      </p>
      <p class="text-base-content/80 text-sm">
        {m.storage_delete_dir_warning_body()}
      </p>
    </div>
  {/if}
</ConfirmDialog>
