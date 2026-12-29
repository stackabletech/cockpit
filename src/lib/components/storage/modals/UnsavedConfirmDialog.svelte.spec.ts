import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import UnsavedConfirmDialog from './UnsavedConfirmDialog.svelte';

describe('UnsavedConfirmDialog', () => {
  it('saves, discards or cancels with the matching button', async () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    await render(UnsavedConfirmDialog, { open: true, onSave, onDiscard });

    await page.getByRole('button', { name: 'Save and close' }).click();
    expect(onSave).toHaveBeenCalledOnce();
    await page.getByRole('button', { name: 'Discard' }).click();
    expect(onDiscard).toHaveBeenCalledOnce();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(onSave).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });
});
