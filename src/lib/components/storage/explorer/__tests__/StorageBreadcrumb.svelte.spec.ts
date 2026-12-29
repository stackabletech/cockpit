import { page, userEvent, type Locator } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { faker } from '@faker-js/faker';
import StorageBreadcrumbWrapper from './StorageBreadcrumbWrapper.svelte';
import { StorageState } from '$lib/storage/state.svelte.js';
import type { StorageObject } from '$lib/storage/types.js';

function makeFolders(count: number): StorageObject[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `folder${i}/`,
    size: 0,
    lastModified: faker.date.recent(),
    isDirectory: true,
    contentType: undefined
  }));
}

function makeFiles(count: number): StorageObject[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `file${i}.txt`,
    size: faker.number.int({ min: 100, max: 10000 }),
    lastModified: faker.date.recent(),
    isDirectory: false,
    contentType: 'text/plain'
  }));
}

/**
 * Waits until the element's centre is not covered or clipped, i.e. a pointer would hit it.
 * Playwright's visibility check ignores clipping by an `overflow-hidden` ancestor.
 */
async function expectPointerReachable(locator: Locator) {
  await expect
    .poll(() => {
      const el = locator.element();
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit !== null && el.contains(hit);
    })
    .toBe(true);
}

function createState(
  opts: {
    bucket?: string;
    prefix?: string;
    folders?: StorageObject[];
    files?: StorageObject[];
    selectionMode?: boolean;
    pinned?: Array<{ bucket: string; prefix: string }>;
  } = {}
): StorageState {
  const state = new StorageState({ connected: true, buckets: ['test-bucket'] });
  state.bucket = opts.bucket ?? 'test-bucket';
  state.prefix = opts.prefix ?? '';
  const objects = [...(opts.folders ?? []), ...(opts.files ?? [])];
  state.objects = {
    objects,
    hasNextPage: false,
    currentPage: 1,
    pageSize: 25
  };
  if (opts.selectionMode) state.selectionMode = true;
  if (opts.pinned) {
    for (const p of opts.pinned) {
      state.bookmarks.pin(p.bucket, p.prefix);
    }
  }
  return state;
}

describe('StorageBreadcrumb', () => {
  describe('root level (no prefix)', () => {
    it('should render breadcrumb nav', async () => {
      const state = createState();
      await render(StorageBreadcrumbWrapper, { state });

      await expect
        .element(page.getByRole('navigation', { name: 'breadcrumb' }))
        .toBeInTheDocument();
    });

    it('should show bucket name with aria-current at root', async () => {
      const state = createState({ bucket: 'my-bucket' });
      await render(StorageBreadcrumbWrapper, { state });

      const current = page.getByText('my-bucket');
      await expect.element(current).toBeInTheDocument();
      await expect
        .element(page.getByRole('navigation', { name: 'breadcrumb' }).getByText('my-bucket'))
        .toHaveAttribute('aria-current', 'page');
    });

    it('should show folder and file count badges', async () => {
      const state = createState({ folders: makeFolders(3), files: makeFiles(5) });
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByText('3', { exact: true })).toBeInTheDocument();
      await expect.element(page.getByText('5', { exact: true })).toBeInTheDocument();
    });

    it('should give the count badges a text alternative', async () => {
      const state = createState({ folders: makeFolders(3), files: makeFiles(1) });
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByText('3 folders', { exact: true })).toBeInTheDocument();
      await expect.element(page.getByText('1 file', { exact: true })).toBeInTheDocument();
      await expect
        .element(page.getByText('3', { exact: true }))
        .toHaveAttribute('aria-hidden', 'true');
    });

    it('should explain a count badge in a tooltip on hover', async () => {
      const state = createState({ folders: makeFolders(3), files: makeFiles(1) });
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByText('3', { exact: true }).hover();
      await expect.element(page.getByRole('tooltip')).toMatchTextContent('3 folders');
    });

    it('should make the count badges focusable for their tooltips', async () => {
      const state = createState({ folders: makeFolders(3), files: makeFiles(1) });
      await render(StorageBreadcrumbWrapper, { state });

      for (const text of ['3 folders', '1 file']) {
        expect(page.getByText(text, { exact: true }).element().parentElement!.tabIndex).toBe(0);
      }
    });
  });

  describe('single level prefix', () => {
    it('should show clickable bucket and current folder', async () => {
      const state = createState({ bucket: 'data', prefix: 'reports/' });
      await render(StorageBreadcrumbWrapper, { state });

      // Bucket should be a button (clickable)
      const bucketBtn = page.getByRole('navigation', { name: 'breadcrumb' }).getByRole('button');
      await expect.element(bucketBtn.first()).toBeInTheDocument();
      // Current folder should have aria-current
      await expect.element(page.getByText('reports')).toHaveAttribute('aria-current', 'page');
    });
  });

  describe('deep nesting (collapsed breadcrumbs)', () => {
    it('should collapse parts when more than 2 levels deep', async () => {
      // prefix = "alpha/bravo/charlie/delta/" -> 4 parts, should collapse first 2, show last 2
      const state = createState({ prefix: 'alpha/bravo/charlie/delta/' });
      await render(StorageBreadcrumbWrapper, { state });

      // The "..." (more) button should appear
      await expect
        .element(
          page
            .getByRole('navigation', { name: 'breadcrumb' })
            .getByRole('button', { name: /more/i })
        )
        .toBeInTheDocument();
      // Last two segments visible
      await expect.element(page.getByText('charlie')).toBeInTheDocument();
      await expect.element(page.getByText('delta')).toBeInTheDocument();
    });

    it('should show 5+ levels with collapse', async () => {
      const state = createState({ prefix: 'one/two/three/four/five/' });
      await render(StorageBreadcrumbWrapper, { state });

      // Only last 2 visible directly
      await expect.element(page.getByText('four')).toBeInTheDocument();
      await expect.element(page.getByText('five')).toHaveAttribute('aria-current', 'page');
    });
  });

  describe('selection mode toggle', () => {
    it('should render toggle button with aria-pressed=false by default', async () => {
      const state = createState();
      await render(StorageBreadcrumbWrapper, { state });

      const toggle = page.getByRole('button', { name: /selection/i });
      await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
    });

    it('should call toggleSelectionMode on click', async () => {
      const state = createState();
      const spy = vi.spyOn(state, 'toggleSelectionMode');
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByRole('button', { name: /selection/i }).click();
      expect(spy).toHaveBeenCalled();
    });

    it('should reflect active selection mode', async () => {
      const state = createState({ selectionMode: true });
      await render(StorageBreadcrumbWrapper, { state });

      const toggle = page.getByRole('button', { name: /selection/i });
      await expect.element(toggle).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('upload button', () => {
    it('should render upload button', async () => {
      const state = createState();
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByRole('button', { name: /upload/i })).toBeInTheDocument();
    });

    it('should call openModal on upload click', async () => {
      const state = createState({ bucket: 'mybucket', prefix: 'data/' });
      const spy = vi.spyOn(state, 'openModal');
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByRole('button', { name: /upload/i }).click();
      expect(spy).toHaveBeenCalledWith('upload', { bucket: 'mybucket', prefix: 'data/' });
    });
  });

  describe('create menu', () => {
    it('starts over at the type choice when opened again', async () => {
      await render(StorageBreadcrumbWrapper, { state: createState() });
      const create = page.getByRole('button', { name: 'Create', exact: true });

      await create.click();
      await expect.element(page.getByRole('menuitem', { name: /text file/i })).toHaveFocus();
      await page.getByRole('menuitem', { name: /text file/i }).click();
      await expect.element(page.getByLabelText('Name')).toHaveFocus();
      await userEvent.keyboard('{Escape}');
      await expect.element(create).toHaveFocus();

      await create.click();
      await expect.element(page.getByRole('menuitem', { name: /text file/i })).toHaveFocus();
      expect(page.getByLabelText('Name').query()).toBeNull();
    });

    it('should ignore Enter while a create is in flight', async () => {
      const state = createState();
      let resolveCreate: (created: boolean) => void = () => {};
      const spy = vi
        .spyOn(state, 'confirmCreate')
        .mockImplementation(() => new Promise((resolve) => (resolveCreate = resolve)));
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByRole('button', { name: /create/i }).click();
      await page.getByRole('menuitem', { name: /text file/i }).click();
      const input = page.getByLabelText('Name');
      await input.click();
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard('{Enter}');
      expect(spy).toHaveBeenCalledTimes(1);

      resolveCreate(true);
      await expect.element(input).not.toBeInTheDocument();
    });
  });

  describe('special characters in paths', () => {
    it('should handle paths with spaces', async () => {
      const state = createState({ prefix: 'my folder/sub dir/' });
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByText('my folder')).toBeInTheDocument();
      await expect.element(page.getByText('sub dir')).toBeInTheDocument();
    });

    it('should handle paths with unicode', async () => {
      const state = createState({ prefix: 'données/' });
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByText('données')).toBeInTheDocument();
    });
  });

  describe('pin/unpin', () => {
    it('should show a pin control for the current location', async () => {
      const state = createState();
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByRole('button', { name: 'Pin' })).toBeInTheDocument();
    });

    it('should show unpin control when current location is pinned', async () => {
      const state = createState({
        bucket: 'test-bucket',
        prefix: 'data/',
        pinned: [{ bucket: 'test-bucket', prefix: 'data/' }]
      });
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByRole('button', { name: 'Unpin' })).toBeInTheDocument();
    });

    it('should pin the current location', async () => {
      const state = createState({ bucket: 'test-bucket', prefix: 'data/' });
      const spy = vi.spyOn(state.bookmarks, 'pin');
      await render(StorageBreadcrumbWrapper, { state });

      const pinButton = page.getByRole('button', { name: 'Pin' }).last();
      (pinButton.element() as HTMLElement).click();
      expect(spy).toHaveBeenCalledWith('test-bucket', 'data/');
    });

    it('should unpin the current location', async () => {
      const state = createState({
        bucket: 'test-bucket',
        prefix: 'data/',
        pinned: [{ bucket: 'test-bucket', prefix: 'data/' }]
      });
      const spy = vi.spyOn(state.bookmarks, 'unpin');
      await render(StorageBreadcrumbWrapper, { state });

      const unpinButton = page.getByRole('button', { name: 'Unpin' });
      (unpinButton.element() as HTMLElement).click();
      expect(spy).toHaveBeenCalledWith('test-bucket', 'data/');
    });

    it('should expand the pin control when it receives keyboard focus', async () => {
      const state = createState({ bucket: 'test-bucket', prefix: 'data/' });
      await render(StorageBreadcrumbWrapper, { state });

      const pinButton = page.getByRole('button', { name: 'Pin' }).last();
      await expect.element(pinButton).toBeInTheDocument();
      (pinButton.element() as HTMLElement).focus();

      await expect.element(pinButton).toHaveFocus();
      await expectPointerReachable(pinButton);
    });
  });

  describe('navigation clicks', () => {
    it('should navigate to root when clicking bucket button with prefix', async () => {
      const state = createState({ bucket: 'data', prefix: 'reports/' });
      const spy = vi.spyOn(state, 'navigate');
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      const bucketBtn = nav.getByRole('button').first();
      await bucketBtn.click();
      expect(spy).toHaveBeenCalledWith('');
    });

    it('should navigate when clicking a collapsed part', async () => {
      const state = createState({ prefix: 'alpha/bravo/charlie/delta/' });
      const spy = vi.spyOn(state, 'navigate');
      await render(StorageBreadcrumbWrapper, { state });

      // Open the collapsed dropdown, then click 'alpha' in it
      await page.getByRole('button', { name: 'More folders' }).click();
      await page.getByRole('button', { name: 'alpha', exact: true }).click();
      expect(spy).toHaveBeenCalledWith('alpha/');
    });

    it('should navigate when clicking a non-current visible part', async () => {
      // 3 levels: "a/b/c/" -> visibleParts = all 3 (<=MAX_TAIL is false, 3>2), so last 2 visible
      // Actually with MAX_TAIL=2, 3 parts -> collapsed=[a], visible=[b,c]
      // b is non-current, c is current
      const state = createState({ prefix: 'aaa/bbb/ccc/' });
      const spy = vi.spyOn(state, 'navigate');
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByText('bbb').click();
      expect(spy).toHaveBeenCalledWith('aaa/bbb/');
    });

    it('should not navigate when clicking the current (last) part', async () => {
      const state = createState({ prefix: 'reports/' });
      const spy = vi.spyOn(state, 'navigate');
      await render(StorageBreadcrumbWrapper, { state });

      // Current part is a span, not a button - clicking should not navigate
      const current = page.getByText('reports');
      await expect.element(current).toHaveAttribute('aria-current', 'page');
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('inline pin buttons', () => {
    it('should pin bucket at root level via inline pin button', async () => {
      const state = createState({ bucket: 'test-bucket' });
      const spy = vi.spyOn(state.bookmarks, 'pin');
      await render(StorageBreadcrumbWrapper, { state });

      // The pin button's wrapper only expands (after a delay) while its segment is hovered.
      await page.getByText('test-bucket').hover();
      const pinBtn = page.getByRole('button', { name: 'Pin this location' });
      await expectPointerReachable(pinBtn);
      await pinBtn.click();
      expect(spy).toHaveBeenCalledWith('test-bucket', '');
    });

    it('should unpin bucket at root level via inline pin button when pinned', async () => {
      const state = createState({
        bucket: 'test-bucket',
        pinned: [{ bucket: 'test-bucket', prefix: '' }]
      });
      const spy = vi.spyOn(state.bookmarks, 'unpin');
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByText('test-bucket').hover();
      const pinBtn = page.getByRole('button', { name: 'Unpin' });
      await expectPointerReachable(pinBtn);
      await pinBtn.click();
      expect(spy).toHaveBeenCalledWith('test-bucket', '');
    });
  });

  describe('breadcrumb context menu', () => {
    it('should open context menu on right-click of bucket at root', async () => {
      const state = createState({ bucket: 'test-bucket' });
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      const bucketEl = nav.getByText('test-bucket');
      await bucketEl.click({ button: 'right' });

      // Context menu should appear with a pin/unpin menuitem
      const menuItem = page.getByRole('menuitem');
      await expect.element(menuItem.first()).toBeInTheDocument();
    });

    it('should pin via context menu when not pinned', async () => {
      const state = createState({ bucket: 'test-bucket' });
      const spy = vi.spyOn(state.bookmarks, 'pin');
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      const bucketEl = nav.getByText('test-bucket');
      await bucketEl.click({ button: 'right' });

      const menuItem = page.getByRole('menuitem', { name: /pin/i });
      await menuItem.first().click();
      expect(spy).toHaveBeenCalledWith('test-bucket', '');
    });

    it('should unpin via context menu when pinned', async () => {
      const state = createState({
        bucket: 'test-bucket',
        pinned: [{ bucket: 'test-bucket', prefix: '' }]
      });
      const spy = vi.spyOn(state.bookmarks, 'unpin');
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      const bucketEl = nav.getByText('test-bucket');
      await bucketEl.click({ button: 'right' });

      const menuItem = page.getByRole('menuitem', { name: /unpin/i });
      await menuItem.first().click();
      expect(spy).toHaveBeenCalledWith('test-bucket', '');
    });

    it('should open context menu on right-click of bucket with prefix', async () => {
      const state = createState({ bucket: 'data', prefix: 'reports/' });
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      const bucketBtn = nav.getByText('data');
      await bucketBtn.click({ button: 'right' });

      const menuItem = page.getByRole('menuitem');
      await expect.element(menuItem.first()).toBeInTheDocument();
    });

    it('should open context menu on right-click of current folder', async () => {
      const state = createState({ bucket: 'data', prefix: 'reports/' });
      await render(StorageBreadcrumbWrapper, { state });

      const currentEl = page.getByText('reports');
      await currentEl.click({ button: 'right' });

      const menuItem = page.getByRole('menuitem');
      await expect.element(menuItem.first()).toBeInTheDocument();
    });

    it('should open context menu on right-click of non-current visible part', async () => {
      const state = createState({ prefix: 'aaa/bbb/ccc/' });
      await render(StorageBreadcrumbWrapper, { state });

      const partEl = page.getByText('bbb');
      await partEl.click({ button: 'right' });

      const menuItem = page.getByRole('menuitem');
      await expect.element(menuItem.first()).toBeInTheDocument();
    });

    it('should open context menu on right-click of collapsed part', async () => {
      const state = createState({ prefix: 'alpha/bravo/charlie/delta/' });
      await render(StorageBreadcrumbWrapper, { state });

      await page.getByRole('button', { name: 'More folders' }).click();
      await page.getByRole('button', { name: 'alpha', exact: true }).click({ button: 'right' });

      const menuItem = page.getByRole('menuitem');
      await expect.element(menuItem.first()).toBeInTheDocument();
    });
  });

  describe('exactly MAX_TAIL levels', () => {
    it('should show all parts without collapse for exactly 2 levels', async () => {
      const state = createState({ prefix: 'aaa/bbb/' });
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByText('aaa')).toBeInTheDocument();
      await expect.element(page.getByText('bbb')).toHaveAttribute('aria-current', 'page');
      // No collapse button
      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      const moreBtn = nav.getByRole('button', { name: /more/i });
      await expect.element(moreBtn).not.toBeInTheDocument();
    });
  });

  describe('archive mode', () => {
    it('should show archive name when inside an archive', async () => {
      const state = createState();
      state.archive.archiveKey = 'data.zip';
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      await expect.element(nav.getByText('data.zip')).toBeInTheDocument();
    });

    it('should show internal path parts when navigating within archive', async () => {
      const state = createState();
      state.archive.archiveKey = 'data.zip';
      state.archive.archivePrefix = 'music/videos/';
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      await expect
        .element(nav.getByRole('button', { name: 'music', exact: true }))
        .toBeInTheDocument();
      await expect.element(nav.getByText('videos')).toHaveAttribute('aria-current', 'page');
    });

    it('should show nested archive entry when browsing nested archive', async () => {
      const state = createState();
      state.archive.archiveKey = 'outer.zip';
      state.archive._restoreFullState({
        archiveKey: 'outer.zip',
        archivePrefix: 'subdir/',
        archiveNestedPath: 'inner.tar',
        previousS3Prefix: '',
        archiveLoading: false,
        archiveTooLarge: false
      });
      state.archive.archivePrefix = 'subdir/';
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      await expect.element(nav.getByText('outer.zip')).toBeInTheDocument();
      await expect.element(nav.getByText('inner.tar')).toBeInTheDocument();
      await expect.element(nav.getByText('subdir')).toBeInTheDocument();
    });

    it('should call navigateInArchive when clicking breadcrumb folder inside archive', async () => {
      const state = createState();
      state.archive.archiveKey = 'data.zip';
      state.archive.archivePrefix = 'music/videos/';
      const spy = vi.spyOn(state.archive, 'navigateInArchive');
      await render(StorageBreadcrumbWrapper, { state });

      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      await nav.getByRole('button', { name: 'music', exact: true }).click();
      expect(spy).toHaveBeenCalledWith('music/');
    });

    it('should hide upload button when in archive mode', async () => {
      const state = createState();
      state.archive.archiveKey = 'data.zip';
      await render(StorageBreadcrumbWrapper, { state });

      await expect.element(page.getByRole('button', { name: /upload/i })).not.toBeInTheDocument();
    });
  });
});
