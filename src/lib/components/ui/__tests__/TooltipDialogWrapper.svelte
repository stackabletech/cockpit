<script lang="ts">
  import Modal from '$lib/components/ui/Modal.svelte';
  import Tooltip from '$lib/components/ui/Tooltip.svelte';

  interface Props {
    text?: string;
    orientation?: 'right' | 'left' | 'up' | 'down';
  }
  let { text, orientation = 'down' }: Props = $props();

  let open = $state(true);
</script>

<Modal bind:open>
  <Tooltip {text} {orientation}>
    <button type="button">Trigger</button>
  </Tooltip>
</Modal>
