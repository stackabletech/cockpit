import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'vitest-browser-svelte';
import ConfirmDialog from './ConfirmDialog.svelte';

const props = {
  open: true,
  title: 'Delete it?',
  message: 'This cannot be undone.',
  confirmLabel: 'Delete',
  cancelLabel: 'Cancel',
  onconfirm: () => {}
};

const extraButton = createRawSnippet(() => ({
  render: () => '<button type="button">Copy all</button>'
}));

describe('ConfirmDialog', () => {
  it('names the dialog after its title and shows the message', async () => {
    await render(ConfirmDialog, props);

    await expect.element(page.getByRole('dialog', { name: 'Delete it?' })).toBeVisible();
    await expect.element(page.getByText('This cannot be undone.')).toBeVisible();
  });

  it('calls onconfirm from the confirm button', async () => {
    const onconfirm = vi.fn();
    await render(ConfirmDialog, { ...props, onconfirm });

    await page.getByRole('button', { name: 'Delete' }).click();

    expect(onconfirm).toHaveBeenCalledOnce();
  });

  it('closes on Cancel when no oncancel is given', async () => {
    await render(ConfirmDialog, props);

    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('leaves closing to oncancel when given', async () => {
    const oncancel = vi.fn();
    await render(ConfirmDialog, { ...props, oncancel });

    await page.getByRole('button', { name: 'Cancel' }).click();

    expect(oncancel).toHaveBeenCalledOnce();
    await expect.element(page.getByRole('dialog')).toBeVisible();
  });

  it.each([
    ['danger', 'btn-error'],
    ['primary', 'btn-primary']
  ] as const)('styles the %s confirm button with %s', async (variant, cls) => {
    await render(ConfirmDialog, { ...props, variant });

    await expect.element(page.getByRole('button', { name: 'Delete' })).toHaveClass(cls);
  });

  it('wraps long labels at 320px instead of overflowing', async () => {
    await page.viewport(320, 640);
    try {
      await render(ConfirmDialog, {
        ...props,
        cancelLabel: 'Abbrechen',
        confirmLabel: 'Speichern und schließen',
        extraActions: createRawSnippet(() => ({
          render: () => '<button type="button" class="btn btn-outline">Verwerfen</button>'
        }))
      });

      await expect.element(page.getByRole('button', { name: 'Verwerfen' })).toBeVisible();
      // Overflow of the right-aligned row goes to the left, where it can't be scrolled to.
      const box = document.querySelector('.modal-box')!.getBoundingClientRect();
      for (const button of document.querySelectorAll('.modal-action button')) {
        const rect = button.getBoundingClientRect();
        expect(rect.left).toBeGreaterThanOrEqual(box.left);
        expect(rect.right).toBeLessThanOrEqual(box.right);
      }
    } finally {
      await page.viewport(1280, 800); // default from vite.config.ts
    }
  });

  it('focuses Cancel first, even after extra actions', async () => {
    await render(ConfirmDialog, { ...props, extraActions: extraButton });

    await expect.element(page.getByRole('button', { name: 'Copy all' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });
});
