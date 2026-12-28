<script lang="ts" module>
  export type TooltipOrientation = 'right' | 'left' | 'up' | 'down';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    /** No text, no tooltip. */
    text?: string;
    /** Must render an element: it is the anchor the tooltip is placed against. */
    children: Snippet;
    orientation?: TooltipOrientation;
  }
  let { text, children, orientation = 'right' }: Props = $props();

  const uid = $props.id();
  const anchorName = `--tooltip-${uid}`;

  // The tooltip sits beside the trigger on the preferred side and flips to the opposite side
  // where it would leave the viewport.
  const placement: Record<TooltipOrientation, { area: string; flip: string }> = {
    right: { area: 'right', flip: 'flip-inline' },
    left: { area: 'left', flip: 'flip-inline' },
    up: { area: 'top', flip: 'flip-block' },
    down: { area: 'bottom', flip: 'flip-block' }
  };
  const style = $derived(
    `position-anchor:${anchorName};position-area:${placement[orientation].area};` +
      `position-try-fallbacks:${placement[orientation].flip}`
  );

  // The wrapper uses `display: contents` so it never interferes with the layout of the trigger
  // (flex items, table cells, etc.). It only exists to observe hover/focus on the trigger. Having
  // no box, it gets no hover of its own, so a disabled trigger (DaisyUI turns off its pointer
  // events) gets them back.
  let wrapper: HTMLElement | undefined;
  let visible = $state(false);

  /** Names the trigger element as the tooltip's anchor, keeping any anchor name it already has. */
  function anchorTrigger() {
    const el = wrapper?.firstElementChild;
    if (!(el instanceof HTMLElement)) return;
    const current = el.style.getPropertyValue('anchor-name');
    if (current.split(',').some((name) => name.trim() === anchorName)) return;
    el.style.setProperty('anchor-name', current ? `${current}, ${anchorName}` : anchorName);
  }

  function show() {
    if (!text) return;
    anchorTrigger();
    visible = true;
  }

  function hide() {
    visible = false;
  }

  // Escape dismisses the tooltip without moving the pointer or focus (WCAG 1.4.13).
  $effect(() => {
    if (!visible) return;
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('keydown', onKeydown, true);
    return () => document.removeEventListener('keydown', onKeydown, true);
  });
</script>

<span
  class="contents [&>:disabled]:pointer-events-auto"
  role="presentation"
  bind:this={wrapper}
  onmouseenter={show}
  onmouseleave={hide}
  onfocusin={(e) => {
    // Only for keyboard focus: a modal that focuses its first button on opening, or a click,
    // would otherwise leave a tooltip open.
    if (e.target instanceof Element && e.target.matches(':focus-visible')) show();
  }}
  onfocusout={hide}
  onclick={hide}
>
  {@render children()}
  <!-- Only rendered while shown, so its text does not duplicate the trigger's in the DOM.
       A manual popover sits in the browser's top layer: above every z-index and every modal
       opened before it, and outside any clipping or transformed ancestor. Rendered inline, it
       belongs to an open modal around the trigger and is not made inert by it. Removing it from
       the DOM closes it. -->
  {#if text && visible}
    <span
      {@attach (node) => node.showPopover()}
      popover="manual"
      role="tooltip"
      class="
        bg-neutral text-neutral-content pointer-events-none inset-auto m-1.5 w-max
        max-w-[min(20rem,calc(100vw-1rem))] rounded-md border-0 px-2 py-1 text-sm
        break-words whitespace-normal shadow-lg
      "
      {style}
    >
      {text}
    </span>
  {/if}
</span>
