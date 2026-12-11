<script lang="ts">
  import type { Component, Snippet } from 'svelte';
  import Modal from './Modal.svelte';

  interface Props {
    open: boolean;
    title: string;
    /** Plain-text body. Use `children` for anything richer. */
    message?: string;
    /** Shown before the title. */
    icon?: Component;
    /** `danger` for destructive or irreversible actions. */
    variant?: 'danger' | 'primary';
    /** Width of the dialog box. */
    size?: 'sm' | 'md' | 'lg';
    confirmLabel: string;
    cancelLabel: string;
    onconfirm: () => void;
    /** Called by the Cancel button. Defaults to closing the dialog. */
    oncancel?: () => void;
    /** Body content, rendered below `message`. */
    children?: Snippet;
    /** Further buttons, rendered before Cancel. */
    extraActions?: Snippet;
  }

  let {
    open = $bindable(false),
    title,
    message,
    icon: Icon,
    variant = 'primary',
    size = 'sm',
    confirmLabel,
    cancelLabel,
    onconfirm,
    oncancel,
    children,
    extraActions
  }: Props = $props();

  const uid = $props.id();

  const sizeClass = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg' } as const;
  const confirmClass = { danger: 'btn-error', primary: 'btn-primary' } as const;

  function cancel() {
    if (oncancel) oncancel();
    else open = false;
  }
</script>

<Modal bind:open aria-labelledby="{uid}-title">
  <div class="modal-box {sizeClass[size]}">
    <!-- items-start keeps the icon next to the first line when the title wraps. -->
    <h2 id="{uid}-title" class="mb-3 flex items-start gap-2 text-lg font-bold">
      {#if Icon}
        <Icon
          class="mt-1 size-5 shrink-0 {variant === 'danger' ? 'text-error' : ''}"
          aria-hidden="true"
        />
      {/if}
      {title}
    </h2>

    {#if message}
      <p class="text-base-content/80 text-sm">{message}</p>
    {/if}

    {@render children?.()}

    <!-- Wraps on narrow screens and with long (e.g. German) labels instead of overflowing. -->
    <div class="modal-action mt-6 flex-wrap">
      {@render extraActions?.()}
      <!-- Cancel is the safe choice: focus it first, even when extra actions come before it. -->
      <!-- svelte-ignore a11y_autofocus -->
      <button type="button" class="btn btn-ghost" autofocus onclick={cancel}>
        {cancelLabel}
      </button>
      <button type="button" class="btn {confirmClass[variant]}" onclick={onconfirm}>
        {confirmLabel}
      </button>
    </div>
  </div>
</Modal>
