import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import AddBookmarkModal from './AddBookmarkModal.svelte';
import type { Bookmark } from '$lib/dashboard/types';
import { getLocale, setLocale } from '$lib/paraglide/runtime.js';

const { addBookmark, updateBookmark, removeBookmark } = vi.hoisted(() => ({
  addBookmark: vi.fn(),
  updateBookmark: vi.fn(),
  removeBookmark: vi.fn()
}));

vi.mock('$lib/dashboard/bookmarks-api.js', () => ({
  addBookmark,
  updateBookmark,
  removeBookmark,
  BookmarkRequestError: class extends Error {
    constructor(readonly status: number) {
      super(`status ${status}`);
    }
  }
}));

const renderModal = async (props: Record<string, unknown> = {}) =>
  await render(AddBookmarkModal, {
    open: true,
    bookmark: null,
    ...props
  });

const savedBookmark: Bookmark = {
  id: 'b1',
  productId: 'superset',
  name: 'Shared Dashboard',
  environment: '',
  url: 'https://superset.example.com',
  pinned: true,
  createdAt: '2026-01-01T00:00:00.000Z'
};

const pinCheckbox = () => page.getByRole('checkbox', { name: 'Pin bookmark' });

describe('AddBookmarkModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addBookmark.mockResolvedValue(undefined);
    updateBookmark.mockResolvedValue(undefined);
    removeBookmark.mockResolvedValue(undefined);
  });

  it('stores pinned: true when the pin checkbox is checked', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('Pinned Dashboard');
    await page.getByLabelText('URL').fill('https://superset.example.com');
    await pinCheckbox().click();
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    expect(addBookmark).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Pinned Dashboard', pinned: true })
    );
  });

  it('stores pinned: false by default', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('Private Dashboard');
    await page.getByLabelText('URL').fill('https://superset.example.com');
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    expect(addBookmark).toHaveBeenCalledWith(expect.objectContaining({ pinned: false }));
  });

  it('saves when Enter is pressed in a field', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('Keyboard Dashboard');
    await page.getByLabelText('URL').fill('https://superset.example.com');
    await userEvent.keyboard('{Enter}');

    expect(addBookmark).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Keyboard Dashboard', url: 'https://superset.example.com' })
    );
  });

  it('shows the URL error instead of saving when Enter is pressed with a malformed URL', async () => {
    await renderModal();

    await page.getByLabelText('URL').fill('not a URL');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByText('Enter a valid HTTP or HTTPS URL without a user name or password.'))
      .toBeVisible();
    expect(addBookmark).not.toHaveBeenCalled();
  });

  it('shows an error instead of saving a malformed URL', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('Private Dashboard');
    await page.getByLabelText('URL').fill('not a URL');
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    await expect
      .element(page.getByText('Enter a valid HTTP or HTTPS URL without a user name or password.'))
      .toBeVisible();
    await expect.element(page.getByLabelText('URL')).toHaveAttribute('aria-invalid', 'true');
    expect(addBookmark).not.toHaveBeenCalled();
  });

  it('rejects non-HTTP URLs', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('Unsafe link');
    await page.getByLabelText('URL').fill('javascript:alert(1)');
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    await expect
      .element(page.getByText('Enter a valid HTTP or HTTPS URL without a user name or password.'))
      .toBeVisible();
    await expect.element(page.getByLabelText('URL')).toHaveAttribute('aria-invalid', 'true');
    expect(addBookmark).not.toHaveBeenCalled();
  });

  it('shows an error and focuses the name field when the name is cleared', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('');
    await page.getByLabelText('URL').fill('https://trino.example.com');
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    await expect.element(page.getByText('Enter a name.')).toBeVisible();
    await expect.element(page.getByLabelText('Name')).toHaveFocus();
    expect(addBookmark).not.toHaveBeenCalled();
  });

  it('shows the product choices, the form fields and the preview', async () => {
    await renderModal();

    await expect.element(page.getByRole('button', { name: 'Trino' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Superset' })).toBeVisible();
    await expect.element(page.getByLabelText('Name')).toBeVisible();
    await expect.element(page.getByLabelText(/Environment/)).toBeVisible();
    await expect.element(page.getByLabelText('URL')).toBeVisible();
    await expect.element(pinCheckbox()).toBeVisible();
    await expect.element(page.getByText('Preview')).toBeVisible();
  });

  it('shows the entered name, environment and hostname in the preview', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('My Dashboard');
    await page.getByLabelText(/Environment/).fill('staging');
    await page.getByLabelText('URL').fill('https://superset.example.com/dashboards');

    await expect.element(page.getByText('My Dashboard')).toBeVisible();
    await expect.element(page.getByText('staging', { exact: true })).toBeVisible();
    await expect.element(page.getByText('superset.example.com', { exact: true })).toBeVisible();
  });

  it('shows the URL error when leaving the field with a malformed URL', async () => {
    await renderModal();

    await page.getByLabelText('URL').fill('superset.corp');
    await page.getByLabelText('Name').click();

    await expect
      .element(page.getByText('Enter a valid HTTP or HTTPS URL without a user name or password.'))
      .toBeVisible();
  });

  it('prefills the default name of the preselected product', async () => {
    await renderModal();

    await expect.element(page.getByLabelText('Name')).toHaveValue('SQL Editor');
  });

  it('replaces the default name when another product is selected', async () => {
    await renderModal();

    await page.getByRole('button', { name: 'Superset' }).click();

    await expect.element(page.getByLabelText('Name')).toHaveValue('Dashboards');
    await expect
      .element(page.getByRole('button', { name: 'Superset' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  it('refills the default name on product switch after the name was cleared', async () => {
    await renderModal();

    await page.getByLabelText('Name').fill('');
    await page.getByRole('button', { name: 'Superset' }).click();

    await expect.element(page.getByLabelText('Name')).toHaveValue('Dashboards');
  });

  describe('in German', () => {
    const initialLocale = getLocale();
    beforeEach(() => setLocale('de', { reload: false }));
    afterEach(() => setLocale(initialLocale, { reload: false }));

    it('prefills the localised default name and labels the custom link in German', async () => {
      await renderModal();

      await expect.element(page.getByLabelText('Name')).toHaveValue('SQL-Editor');
      await expect.element(page.getByRole('button', { name: 'Eigener Link' })).toBeVisible();
    });
  });

  it('names the add dialog after its heading', async () => {
    await renderModal();

    await expect.element(page.getByRole('dialog', { name: 'Add bookmark' })).toBeVisible();
  });

  it('closes without saving when the close button is clicked', async () => {
    await renderModal({ bookmark: savedBookmark });

    await page.getByLabelText('Name').fill('Renamed but not saved');
    await page.getByRole('button', { name: 'Close' }).click();

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(updateBookmark).not.toHaveBeenCalled();
  });

  it('names the edit and delete-confirmation dialogs after their headings', async () => {
    await renderModal({ bookmark: savedBookmark });

    await expect.element(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).click();

    await expect.element(page.getByRole('dialog', { name: 'Delete bookmark?' })).toBeVisible();
  });

  it('keeps unsaved edits when the delete confirmation is cancelled', async () => {
    await renderModal({ bookmark: savedBookmark });
    const editDialog = page.getByRole('dialog', { name: 'Edit bookmark' });

    await editDialog.getByLabelText('Name').fill('Renamed but not saved');
    await editDialog.getByRole('button', { name: 'Delete' }).click();
    const confirmDialog = page.getByRole('dialog', { name: 'Delete bookmark?' });
    await confirmDialog.getByRole('button', { name: 'Cancel' }).click();

    await expect.element(confirmDialog).not.toBeInTheDocument();
    await expect.element(editDialog.getByLabelText('Name')).toHaveValue('Renamed but not saved');
    expect(removeBookmark).not.toHaveBeenCalled();
  });

  it('keeps unsaved edits when the delete confirmation is dismissed with Escape', async () => {
    await renderModal({ bookmark: savedBookmark });
    const editDialog = page.getByRole('dialog', { name: 'Edit bookmark' });

    await editDialog.getByLabelText('Name').fill('Renamed but not saved');
    await editDialog.getByRole('button', { name: 'Delete' }).click();
    const confirmDialog = page.getByRole('dialog', { name: 'Delete bookmark?' });
    await expect.element(confirmDialog).toBeVisible();
    await userEvent.keyboard('{Escape}');

    await expect.element(confirmDialog).not.toBeInTheDocument();
    await expect.element(editDialog.getByLabelText('Name')).toHaveValue('Renamed but not saved');
    expect(removeBookmark).not.toHaveBeenCalled();
  });

  it('removes the bookmark and closes both dialogs when deletion is confirmed', async () => {
    await renderModal({ bookmark: savedBookmark });

    await page.getByRole('button', { name: 'Delete' }).click();
    await page
      .getByRole('dialog', { name: 'Delete bookmark?' })
      .getByRole('button', { name: 'Delete' })
      .click();

    expect(removeBookmark).toHaveBeenCalledWith('b1');
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('preserves the pinned state when editing a bookmark', async () => {
    await renderModal({ bookmark: savedBookmark });

    await expect.element(pinCheckbox()).toBeChecked();
    await page.getByLabelText('Name').fill('Renamed Dashboard');
    await page.getByRole('button', { name: 'Save changes' }).click();

    expect(updateBookmark).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ name: 'Renamed Dashboard', pinned: true })
    );
  });

  it('stays open with the entered values and an error when saving fails', async () => {
    addBookmark.mockRejectedValue(new Error('500'));
    await renderModal();

    await page.getByLabelText('Name').fill('Unsaved Dashboard');
    await page.getByLabelText('URL').fill('https://superset.example.com');
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('The bookmark could not be saved. Please try again.');
    await expect.element(page.getByLabelText('Name')).toHaveValue('Unsaved Dashboard');
  });

  it('names the limit when the server rejects another bookmark', async () => {
    const { BookmarkRequestError } = await import('$lib/dashboard/bookmarks-api.js');
    addBookmark.mockRejectedValue(new BookmarkRequestError(409));
    await renderModal();

    await page.getByLabelText('URL').fill('https://superset.example.com');
    await page.getByRole('button', { name: 'Add bookmark' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('You can have up to 25 bookmarks. Delete one to add another.');
  });

  it('returns to the edit dialog with an error when deleting fails', async () => {
    removeBookmark.mockRejectedValue(new Error('500'));
    await renderModal({ bookmark: savedBookmark });

    await page.getByRole('button', { name: 'Delete' }).click();
    await page
      .getByRole('dialog', { name: 'Delete bookmark?' })
      .getByRole('button', { name: 'Delete' })
      .click();

    await expect.element(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('The bookmark could not be deleted. Please try again.');
  });

  it('ignores further submits and stays open while a save is in progress', async () => {
    addBookmark.mockReturnValue(new Promise(() => {}));
    await renderModal();

    await page.getByLabelText('URL').fill('https://superset.example.com');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('button', { name: 'Add bookmark' }))
      .toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');

    expect(addBookmark).toHaveBeenCalledTimes(1);
    await expect.element(page.getByRole('dialog', { name: 'Add bookmark' })).toBeVisible();
    await expect.element(page.getByRole('status')).toMatchTextContent('Saving…');
  });
});
