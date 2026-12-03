<script lang="ts">
  import TooltipTrigger from '$lib/components/ui/TooltipTrigger.svelte';

  interface Props {
    text?: string;
    orientation?: 'right' | 'left' | 'up' | 'down';
    disabled?: boolean;
  }
  let { text, orientation = 'down', disabled = false }: Props = $props();
</script>

<TooltipTrigger {text} {orientation}>
  <button type="button" class="btn" {disabled}>Trigger</button>
</TooltipTrigger>
