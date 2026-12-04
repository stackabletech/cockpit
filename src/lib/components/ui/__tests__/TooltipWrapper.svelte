<script lang="ts">
  import Tooltip from '$lib/components/ui/Tooltip.svelte';

  interface Props {
    text?: string;
    orientation?: 'right' | 'left' | 'up' | 'down';
    disabled?: boolean;
  }
  let { text, orientation = 'down', disabled = false }: Props = $props();
</script>

<Tooltip {text} {orientation}>
  <button type="button" class="btn" {disabled}>Trigger</button>
</Tooltip>
