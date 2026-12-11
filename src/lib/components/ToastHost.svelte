<script lang="ts">
  import type { Component } from 'svelte';
  import IconInfo from 'virtual:icons/material-symbols/info';
  import IconCheckCircle from 'virtual:icons/material-symbols/check-circle';
  import IconWarning from 'virtual:icons/material-symbols/warning';
  import IconError from 'virtual:icons/material-symbols/error';
  import IconClose from 'virtual:icons/material-symbols/close';
  import { toasts, removeToast, type ToastType } from '$lib/stores/toast.svelte.js';
  import * as m from '$lib/paraglide/messages.js';

  const iconMap: Record<ToastType, Component> = {
    info: IconInfo,
    success: IconCheckCircle,
    warning: IconWarning,
    error: IconError
  };

  const alertClassMap: Record<ToastType, string> = {
    info: 'alert-info',
    success: 'alert-success',
    warning: 'alert-warning',
    error: 'alert-error'
  };

  // The toasts are a manual popover, so they sit in the browser's top layer above every z-index.
  // An open modal makes everything outside it inert, top layer included, so they move into the
  // topmost open dialog to keep their buttons clickable. Moving a popover closes it, and showing
  // it again also stacks it above the dialog that just opened.
  function portalToActiveDialog(node: HTMLElement) {
    if (typeof document === 'undefined') return {};

    let target: HTMLElement | null = null;
    const move = () => {
      const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
      const nextTarget = dialogs[dialogs.length - 1] ?? document.body;
      if (nextTarget !== target) {
        nextTarget.appendChild(node);
        target = nextTarget;
      }
      if (node.isConnected && !node.matches(':popover-open')) node.showPopover();
    };

    move();
    const observer = new MutationObserver(move);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open']
    });

    return {
      destroy() {
        observer.disconnect();
      }
    };
  }
</script>

<div
  use:portalToActiveDialog
  popover="manual"
  class="toast toast-end toast-bottom m-0 gap-2 overflow-visible border-0 p-0"
  aria-live="polite"
  aria-atomic="false"
>
  {#each toasts as toast (toast.id)}
    {@const ToastIcon = iconMap[toast.type]}
    <div
      role="alert"
      class="alert {alertClassMap[toast.type]} flex max-w-sm flex-col items-start gap-2 shadow-lg"
    >
      <div class="flex w-full items-start gap-2">
        <ToastIcon class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <span class="flex-1 text-sm">{toast.message}</span>
        <button
          class="btn btn-ghost btn-xs ml-1 shrink-0"
          aria-label={m.action_dismiss()}
          onclick={() => removeToast(toast.id)}
        >
          <IconClose class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {#if toast.actions && toast.actions.length > 0}
        <div class="flex w-full justify-end gap-2">
          {#each toast.actions as action, i (i)}
            <button
              class="btn btn-sm btn-neutral"
              onclick={() => {
                action.onClick();
                removeToast(toast.id);
              }}
            >
              {action.label}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>
