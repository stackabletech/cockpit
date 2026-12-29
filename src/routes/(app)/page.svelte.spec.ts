import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { Bookmark, BookmarkLink } from '$lib/dashboard/types';
import * as m from '$lib/paraglide/messages.js';
import Page from './+page.svelte';

const globalBookmark: BookmarkLink = {
  id: 'global-0',
  productId: 'custom',
  name: 'Team Wiki',
  environment: '',
  url: 'https://wiki.example.com',
  pinned: false
};

const renderPage = async (
  bookmarks: Bookmark[] | null = [],
  {
    globalBookmarks = [],
    bookmarksFailed = false
  }: { globalBookmarks?: BookmarkLink[]; bookmarksFailed?: boolean } = {}
) =>
  await render(Page, {
    data: {
      user: null,
      storageBrowserEnabled: false,
      bookmarks,
      bookmarksFailed,
      globalBookmarks,
      title: m.page_title_dashboard
    }
  });

describe('/(app)/+page.svelte', () => {
  it('should render the bookmarks section', async () => {
    await renderPage();
    await expect
      .element(page.getByRole('heading', { level: 2, name: 'Bookmarks' }))
      .toBeInTheDocument();
  });

  it('says so when loading the bookmarks failed', async () => {
    await renderPage(null, { bookmarksFailed: true });

    await expect
      .element(page.getByText('Bookmarks could not be loaded. Please reload the page later.'))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', { name: /add bookmark/i }))
      .not.toBeInTheDocument();
  });

  it('shows the global bookmarks when the user’s are unavailable', async () => {
    await renderPage(null, { globalBookmarks: [globalBookmark] });

    await expect.element(page.getByRole('link', { name: 'Team Wiki' })).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: /add bookmark/i }))
      .not.toBeInTheDocument();
  });

  it('hides everything bookmark-related without a user or global bookmarks', async () => {
    await renderPage(null);

    await expect.element(page.getByRole('heading', { name: 'Bookmarks' })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: /add bookmark/i }))
      .not.toBeInTheDocument();
  });
});
