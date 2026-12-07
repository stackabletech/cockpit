<script lang="ts">
  import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
  import IconWarningRounded from 'virtual:icons/material-symbols/warning-rounded';
  import * as m from '$lib/paraglide/messages.js';

  interface Props {
    open: boolean;
    onSave: () => void;
    onDiscard: () => void;
  }

  let { open = $bindable(false), onSave, onDiscard }: Props = $props();
</script>

<ConfirmDialog
  bind:open
  icon={IconWarningRounded}
  title={m.storage_editor_unsaved_title()}
  message={m.storage_editor_unsaved_desc()}
  confirmLabel={m.storage_editor_save_and_close()}
  cancelLabel={m.storage_editor_cancel()}
  onconfirm={onSave}
>
  {#snippet extraActions()}
    <button type="button" class="btn btn-outline btn-error" onclick={onDiscard}>
      {m.storage_editor_discard()}
    </button>
  {/snippet}
</ConfirmDialog>
