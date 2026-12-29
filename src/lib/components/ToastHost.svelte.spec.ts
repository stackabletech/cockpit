import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, beforeEach } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ToastHost from './ToastHost.svelte';
import { toasts, addToast } from '$lib/stores/toast.svelte.js';

beforeEach(() => {
  toasts.length = 0;
});

describe('ToastHost', () => {
  it('renders nothing when there are no toasts', async () => {
    await render(ToastHost);
    expect(page.getByRole('alert').query()).toBeNull();
  });

  it('renders a toast added before render', async () => {
    addToast('info', 'Pre-existing toast');
    await render(ToastHost);
    expect(page.getByText('Pre-existing toast').query()).not.toBeNull();
  });

  it('labels the dismiss button', async () => {
    addToast('info', 'Hello');
    await render(ToastHost);
    const dismissBtn = page.getByRole('button', { name: 'Dismiss' });
    expect(dismissBtn.query()).not.toBeNull();
  });

  it('renders multiple pre-existing toasts', async () => {
    addToast('info', 'First');
    addToast('success', 'Second');
    await render(ToastHost);
    const alerts = document.querySelectorAll('[role="alert"]');
    expect(alerts.length).toBe(2);
  });

  it('renders action buttons when toast has actions', async () => {
    addToast('warning', 'With action', 5000, [{ label: 'Undo', onClick: () => {} }]);
    await render(ToastHost);
    const undoBtn = page.getByText('Undo');
    expect(undoBtn.query()).not.toBeNull();
  });

  it('has aria-live="polite" for screen reader announcements', async () => {
    await render(ToastHost);
    const container = document.querySelector('[aria-live="polite"]');
    expect(container).not.toBeNull();
  });

  it('stays in the top layer and clickable while a modal is open', async () => {
    addToast('info', 'Over the modal');
    await render(ToastHost);
    const host = document.querySelector<HTMLElement>('[aria-live="polite"]')!;
    expect(host.matches(':popover-open')).toBe(true);

    const dialog = document.createElement('dialog');
    document.body.appendChild(dialog);
    dialog.showModal();
    try {
      await expect.poll(() => dialog.contains(host)).toBe(true);
      expect(host.matches(':popover-open')).toBe(true);
      await userEvent.click(page.getByRole('button', { name: 'Dismiss' }));
      await expect.element(page.getByText('Over the modal')).not.toBeInTheDocument();

      dialog.close();
      await expect.poll(() => host.parentElement).toBe(document.body);
      expect(host.matches(':popover-open')).toBe(true);
    } finally {
      dialog.remove();
    }
  });
});
