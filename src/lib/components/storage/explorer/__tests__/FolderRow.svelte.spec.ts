import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { faker } from '@faker-js/faker';
import { SvelteSet } from 'svelte/reactivity';
import FolderRowWrapper from './FolderRowWrapper.svelte';
import type { StorageObject } from '$lib/storage/types.js';
import { StorageState } from '$lib/storage/state.svelte.js';

function makeFolder(key: string): StorageObject {
  return {
    key,
    size: 0,
    lastModified: faker.date.recent(),
    isDirectory: true,
    contentType: undefined
  };
}

function createState(
  folders: StorageObject[] = [],
  opts: { selectionMode?: boolean; selectedKeys?: string[] } = {}
): StorageState {
  const state = new StorageState({ connected: true, buckets: ['test-bucket'] });
  state.bucket = 'test-bucket';
  state.prefix = '';
  state.objects = {
    objects: folders,
    hasNextPage: false,
    currentPage: 1,
    pageSize: 25
  };
  if (opts.selectionMode) state.selectionMode = true;
  if (opts.selectedKeys) state.selectedKeys = new SvelteSet(opts.selectedKeys);
  return state;
}

describe('FolderRow', () => {
  it('should render the folder name', async () => {
    const folder = makeFolder('documents/');
    const state = createState([folder]);
    await render(FolderRowWrapper, { state, folder });

    await expect.element(page.getByText('documents')).toBeInTheDocument();
  });

  it('should show dash for size and last modified', async () => {
    const folder = makeFolder('data/');
    const state = createState([folder]);
    await render(FolderRowWrapper, { state, folder });

    const dashes = page.getByText('—');
    expect(dashes.elements().length).toBe(2);
  });

  it('should navigate on click when not in selection mode', async () => {
    const folder = makeFolder('photos/');
    const state = createState([folder]);
    const spy = vi.spyOn(state, 'navigate');
    await render(FolderRowWrapper, { state, folder });

    await page.getByRole('row').click();
    expect(spy).toHaveBeenCalledWith('photos/');
  });

  it('should toggle selection on click in selection mode', async () => {
    const folder = makeFolder('photos/');
    const state = createState([folder], { selectionMode: true });
    const spy = vi.spyOn(state, 'toggleSelect');
    await render(FolderRowWrapper, { state, folder });

    await page.getByRole('row').click();
    expect(spy).toHaveBeenCalledWith('photos/', true, false);
  });

  it('should call openContextMenu on right click', async () => {
    const folder = makeFolder('logs/');
    const state = createState([folder]);
    const spy = vi.spyOn(state, 'openContextMenu');
    await render(FolderRowWrapper, { state, folder });

    await page.getByText('logs').click({ button: 'right' });
    expect(spy).toHaveBeenCalled();
  });

  it('should show checkbox when showCheckboxes is true', async () => {
    const folder = makeFolder('backup/');
    const state = createState([folder], { selectionMode: true });
    await render(FolderRowWrapper, { state, folder });

    const checkbox = page.getByRole('checkbox', { name: 'Select backup' });
    await expect.element(checkbox).toBeInTheDocument();
    await expect.element(checkbox).not.toBeDisabled();
  });

  it('should hide and disable the checkbox when showCheckboxes is false', async () => {
    const folder = makeFolder('backup/');
    const state = createState([folder]);
    await render(FolderRowWrapper, { state, folder });

    // Hidden with `invisible` outside selection mode, so it drops out of the accessibility tree.
    const checkbox = page.getByRole('checkbox', { name: 'Select backup', includeHidden: true });
    await expect.element(checkbox).toBeDisabled();
    await expect.element(checkbox).not.toBeVisible();
  });

  it('should highlight row when selected', async () => {
    const folder = makeFolder('selected/');
    const state = createState([folder], { selectedKeys: ['selected/'], selectionMode: true });
    await render(FolderRowWrapper, { state, folder });

    const row = page.getByRole('row');
    await expect.element(row).toHaveClass(/bg-primary/);
  });

  it('should have aria-label on actions button', async () => {
    const folder = makeFolder('my-folder/');
    const state = createState([folder]);
    await render(FolderRowWrapper, { state, folder });

    const btn = page.getByRole('button', { name: 'Actions for my-folder' });
    await expect.element(btn).toBeInTheDocument();
  });

  it('should show the actions button without hover or focus', async () => {
    const folder = makeFolder('my-folder/');
    const state = createState([folder]);
    await render(FolderRowWrapper, { state, folder });

    const btn = page.getByRole('button', { name: 'Actions for my-folder' });
    await expect.element(btn).toBeInTheDocument();
    expect(getComputedStyle(btn.element()).opacity).toBe('1');
  });

  it('should toggle selection on ctrl+click when not in selection mode', async () => {
    const folder = makeFolder('photos/');
    const state = createState([folder]);
    const spy = vi.spyOn(state, 'toggleSelect');
    await render(FolderRowWrapper, { state, folder });

    await page.getByRole('row').click({ modifiers: ['ControlOrMeta'] });
    expect(spy).toHaveBeenCalledWith('photos/', true, false);
  });

  it('should navigate on double-click in selection mode', async () => {
    const folder = makeFolder('photos/');
    const state = createState([folder], { selectionMode: true });
    const spy = vi.spyOn(state, 'navigate');
    await render(FolderRowWrapper, { state, folder });

    const row = page.getByRole('row').element();
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(spy).toHaveBeenCalledWith('photos/');
  });

  it('should navigate only once on double-click without a modifier', async () => {
    const folder = makeFolder('photos/');
    const state = createState([folder]);
    const spy = vi.spyOn(state, 'navigate');
    await render(FolderRowWrapper, { state, folder });

    const row = page.getByRole('row').element();
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('photos/');
  });

  it('should highlight row when context menu is open for this folder', async () => {
    const folder = makeFolder('ctx-folder/');
    const state = createState([folder]);
    state.contextMenu = { key: 'ctx-folder/', x: 0, y: 0 };
    await render(FolderRowWrapper, { state, folder });

    const row = page.getByRole('row');
    await expect.element(row).toHaveClass(/bg-base-300/);
  });

  it('should open context menu when actions button is clicked', async () => {
    const folder = makeFolder('my-folder/');
    const state = createState([folder]);
    const spy = vi.spyOn(state, 'openActionsMenu');
    await render(FolderRowWrapper, { state, folder });

    await page.getByRole('button', { name: 'Actions for my-folder' }).click();
    expect(spy).toHaveBeenCalled();
  });

  it('should toggle selection when checkbox is changed', async () => {
    const folder = makeFolder('check-folder/');
    const state = createState([folder], { selectionMode: true });
    const spy = vi.spyOn(state, 'toggleSelect');
    await render(FolderRowWrapper, { state, folder });

    await page.getByRole('checkbox', { name: 'Select check-folder' }).click();
    expect(spy).toHaveBeenCalledWith('check-folder/', true);
  });

  describe('edge cases', () => {
    it('should handle folder names with special characters', async () => {
      const folder = makeFolder('path/my folder (2)/');
      const state = createState([folder]);
      await render(FolderRowWrapper, { state, folder });
      await expect.element(page.getByText('my folder (2)')).toBeInTheDocument();
    });

    it('should handle deeply nested folders', async () => {
      const folder = makeFolder('a/b/c/d/e/deep-folder/');
      const state = createState([folder]);
      await render(FolderRowWrapper, { state, folder });
      await expect.element(page.getByText('deep-folder')).toBeInTheDocument();
    });

    it('should handle unicode folder names', async () => {
      const folder = makeFolder('données/résumés/');
      const state = createState([folder]);
      await render(FolderRowWrapper, { state, folder });
      await expect.element(page.getByText('résumés')).toBeInTheDocument();
    });
  });
});
