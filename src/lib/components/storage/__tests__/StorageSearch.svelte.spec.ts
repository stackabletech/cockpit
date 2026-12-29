import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import StorageSearchWrapper from './StorageSearchWrapper.svelte';
import { StorageState } from '$lib/storage/state.svelte.js';
import type { StorageApi } from '$lib/storage/api.js';
import { StorageError } from '$lib/storage/errors.js';
import type { RecentSearchEntry, StorageSearchResponse } from '$lib/storage/types.js';

const { goto, invalidateAll } = vi.hoisted(() => ({ goto: vi.fn(), invalidateAll: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto, invalidateAll }));
vi.mock('$app/paths', () => ({
  resolve: (_route: string, params: { connection: string; bucket: string; prefix: string }) =>
    `/storage/browse/${params.connection}/${params.bucket}/${params.prefix}`
}));

type SearchApiMock = {
  search: ReturnType<typeof vi.fn>;
  listRecentSearches: ReturnType<typeof vi.fn>;
  recordRecentSearch: ReturnType<typeof vi.fn>;
  clearRecentSearches: ReturnType<typeof vi.fn>;
};

function createState(options?: {
  response?: StorageSearchResponse;
  history?: RecentSearchEntry[];
}): {
  state: StorageState;
  api: SearchApiMock;
} {
  const api = {
    search: vi.fn().mockResolvedValue(options?.response ?? { results: [] }),
    listRecentSearches: vi.fn().mockResolvedValue(options?.history ?? []),
    recordRecentSearch: vi.fn().mockResolvedValue(undefined),
    clearRecentSearches: vi.fn().mockResolvedValue(undefined)
  } satisfies SearchApiMock;
  return {
    state: new StorageState({
      connected: true,
      buckets: ['alpha', 'beta'],
      api: api as unknown as StorageApi
    }),
    api
  };
}

describe('StorageSearch', () => {
  it('opens with the explorer bucket selected', async () => {
    const explorer = createState();
    await render(StorageSearchWrapper, { state: explorer.state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await expect.element(page.getByRole('button', { name: 'alpha', exact: true })).toBeVisible();
  });

  it('loads recent searches when the search modal opens', async () => {
    const { state, api } = createState();
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await expect.poll(() => api.listRecentSearches.mock.calls.length).toBe(1);
  });

  it('cycles query text through recent searches without changing search options', async () => {
    const { state } = createState({
      history: [
        {
          buckets: ['beta'],
          query: 'newest',
          useRegex: true,
          excludePatterns: ['_temp'],
          searchPath: 'archive/',
          maxDepth: 2
        },
        {
          buckets: ['alpha'],
          query: 'older',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        }
      ]
    });
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    const query = page.getByLabelText('Search query');
    await query.fill('draft');
    await userEvent.keyboard('{ArrowUp}');
    await expect.element(query).toHaveValue('newest');
    await userEvent.keyboard('{ArrowUp}');
    await expect.element(query).toHaveValue('older');
    await userEvent.keyboard('{ArrowUp}');
    await expect.element(query).toHaveValue('older');
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(query).toHaveValue('newest');
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(query).toHaveValue('draft');
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(query).toHaveValue('draft');
    await expect.element(page.getByRole('button', { name: 'alpha', exact: true })).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Regular expression search', exact: true }))
      .toHaveAttribute('aria-pressed', 'false');
  });

  it('searches every bucket from the landing page', async () => {
    const { state, api } = createState();
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByLabelText('Search query').fill('report');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect.poll(() => api.search.mock.calls.length).toBe(2);
    expect(api.search).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: 'alpha', query: 'report' })
    );
    expect(api.search).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: 'beta', query: 'report' })
    );
  });

  it('retains results and identifies buckets that fail during a multi-bucket search', async () => {
    const { state, api } = createState();
    api.search.mockImplementation(({ bucket }: { bucket: string }) => {
      if (bucket === 'beta')
        return Promise.reject(new StorageError('access_denied', 'Access denied'));
      return Promise.resolve({
        results: [{ key: 'report.csv', size: 1, lastModified: new Date(), isDirectory: false }]
      });
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByLabelText('Search query').fill('report');
    await page.getByRole('button', { name: 'Search', exact: true }).click();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('Access to one or more selected buckets was denied.');
    await expect.element(page.getByRole('alert')).not.toMatchTextContent('beta');
    await expect.element(page.getByRole('button', { name: 'report.csv' })).toBeVisible();
    await expect.element(page.getByText('Partial', { exact: true })).toBeVisible();
  });

  it('adds a parallel session', async () => {
    const { state } = createState();
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('button', { name: 'Parallel search' }).click();
    await expect.element(page.getByRole('navigation', { name: 'Search sessions' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Search 2', exact: true })).toBeVisible();
  });

  it('rejects a max folder depth of 0 instead of treating it as unlimited', async () => {
    const { state, api } = createState();
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByText('Advanced options').click();
    await page.getByLabelText('Max folder depth').fill('0');
    await expect.element(page.getByText('Enter a whole number from 1 to 20.')).toBeVisible();
    await page.getByLabelText('Search query').fill('report');
    await userEvent.keyboard('{Enter}');
    expect(api.search).not.toHaveBeenCalled();
  });

  it('rejects non-numeric max folder depth input instead of treating it as unlimited', async () => {
    const { state } = createState();
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByText('Advanced options').click();
    // Wait for the collapse to finish opening; typing earlier leaves focus on the summary.
    const depth = page.getByLabelText('Max folder depth');
    await expect.element(depth).toBeVisible();
    await userEvent.type(depth, '1e');
    await expect.element(page.getByText('Enter a whole number from 1 to 20.')).toBeVisible();
  });

  it('uses the regex button and sends date and size filters', async () => {
    const { state, api } = createState();
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    const regex = page.getByRole('button', { name: 'Regular expression search', exact: true });
    await regex.click();
    await expect.element(regex).toHaveAttribute('aria-pressed', 'true');
    await page.getByText('Advanced options').click();
    await page.getByLabelText('Size filter value').fill('10');
    await page.getByLabelText('Date filter value').fill('15.03.2027');
    await page.getByLabelText('Search query').fill('report-[0-9]+');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect.poll(() => api.search.mock.calls.length).toBe(1);
    expect(api.search).toHaveBeenCalledWith(
      expect.objectContaining({
        useRegex: true,
        filters: [
          { field: 'date', operator: '>', value: '15.03.2027' },
          { field: 'size', operator: '>', value: '10' }
        ]
      })
    );
  });

  it('shows an invalid filter value as text tied to the input', async () => {
    const { state } = createState();
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByText('Advanced options').click();
    const size = page.getByLabelText('Size filter value');
    await size.fill('lots');
    const error = page.getByText('Enter a valid filter value');
    await expect.element(error).toBeVisible();
    const errorId = error.element().id;
    await expect.element(size).toHaveAttribute('aria-describedby', errorId);
    await size.fill('10 MB');
    await expect.element(error).not.toBeInTheDocument();
    await expect.element(size).not.toHaveAttribute('aria-describedby');
  });

  it('ties an invalid date filter value to its error text', async () => {
    const { state } = createState();
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByText('Advanced options').click();
    const date = page.getByLabelText('Date filter value');
    await date.fill('soon');
    const error = page.getByText('Enter a valid filter value');
    await expect.element(error).toBeVisible();
    await expect.element(date).toHaveAttribute('aria-describedby', error.element().id);
    await expect.element(date).toHaveAttribute('aria-invalid', 'true');
  });

  it('makes the bucket dropdown divider non-interactive', async () => {
    const { state } = createState();
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('button', { name: 'all buckets', exact: true }).click();
    const divider = page.getByRole('presentation');
    await expect.element(divider).toHaveClass('pointer-events-none');
  });

  it('renders results and opens directories or file previews', async () => {
    const { state, api } = createState({
      response: {
        results: [
          { key: 'reports/', size: 0, lastModified: new Date(), isDirectory: true },
          { key: 'reports/data.csv', size: 1, lastModified: new Date(), isDirectory: false }
        ]
      }
    });
    state.connectionId = 'conn-123';
    state.connectionHostname = 's3.example.com';
    const preview = vi.spyOn(state, 'openModal');
    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByLabelText('Search query').fill('report');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect.element(page.getByText('2 results ·')).toBeVisible();
    await page.getByRole('button', { name: 'reports reports/', exact: true }).click();
    expect(goto).toHaveBeenCalledWith('/storage/browse/s3.example.com/alpha/reports');

    await render(StorageSearchWrapper, { state, currentBucket: 'alpha' });
    await page.getByRole('button', { name: 'Open search' }).last().click();
    await page.getByLabelText('Search query').last().fill('data');
    await page.getByRole('button', { name: 'Search', exact: true }).last().click();
    await page.getByRole('button', { name: 'data.csv' }).click();
    expect(preview).toHaveBeenCalledWith('preview', { key: 'reports/data.csv', bucket: 'alpha' });
    expect(goto).toHaveBeenLastCalledWith('/storage/browse/s3.example.com/alpha/reports');
    expect(api.search).toHaveBeenCalled();
  });

  it('records submitted searches to the history as one grouped entry per search', async () => {
    const { state, api } = createState();
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByLabelText('Search query').fill('report');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect.poll(() => api.recordRecentSearch.mock.calls.length).toBe(1);
    expect(api.recordRecentSearch).toHaveBeenCalledWith(
      expect.objectContaining({ buckets: ['alpha', 'beta'], query: 'report' })
    );
  });

  it('shows an empty state for recent searches', async () => {
    const { state } = createState();
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    await expect
      .element(page.getByText('Your recent searches will appear here.'))
      .toBeInTheDocument();
  });

  it('lists recent searches and fills the active session when used', async () => {
    const { state } = createState({
      history: [
        {
          buckets: ['alpha'],
          query: 'report',
          useRegex: true,
          excludePatterns: ['_temp'],
          searchPath: 'events/',
          maxDepth: 2
        }
      ]
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    await page.getByRole('button', { name: /report/ }).click();
    await expect.element(page.getByLabelText('Search query')).toHaveValue('report');
    await expect.element(page.getByRole('button', { name: 'alpha', exact: true })).toBeVisible();
  });

  it('renders grouped multi-bucket history entries without a keyed-each crash', async () => {
    const { state } = createState({
      history: [
        {
          buckets: ['stackable-ui-test'],
          query: 'md',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        },
        {
          buckets: ['stackable-ui-test', 'archive'],
          query: 'md',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        }
      ]
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    const entries = page.getByRole('button', { name: /md/ }).elements();
    expect(entries).toHaveLength(2);
  });

  it('selects specific buckets from a grouped recent entry', async () => {
    const { state } = createState({
      history: [
        {
          buckets: ['alpha', 'beta'],
          query: 'report',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        }
      ]
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    await page.getByRole('button', { name: 'Choose buckets' }).click();
    await page.getByLabelText('Include beta in this search').click();
    await page.getByRole('button', { name: 'Search selected buckets' }).click();
    await expect.element(page.getByLabelText('Search query')).toHaveValue('report');
    await expect.element(page.getByRole('button', { name: 'beta', exact: true })).toBeVisible();
  });

  it('opens the bucket collapsible instead of searching when a grouped entry row is clicked', async () => {
    const { state, api } = createState({
      history: [
        {
          buckets: ['alpha', 'beta'],
          query: 'report',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        }
      ]
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    await page.getByRole('button', { name: /report/ }).click();
    await expect.element(page.getByLabelText('Include beta in this search')).toBeVisible();
    expect(api.search).not.toHaveBeenCalled();
  });

  it('shows tooltips on the bucket chooser and bucket checkboxes in recent entries', async () => {
    const { state } = createState({
      history: [
        {
          buckets: ['alpha', 'beta'],
          query: 'report',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        }
      ]
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();

    await page.getByRole('button', { name: 'Choose buckets' }).hover();
    await expect.element(page.getByRole('tooltip').last()).toMatchTextContent('Choose buckets');

    await page.getByRole('button', { name: 'Choose buckets' }).click();
    await page.getByLabelText('Include alpha in this search').hover();
    await expect.element(page.getByRole('tooltip').last()).toMatchTextContent('alpha');
  });

  it('clears recent searches', async () => {
    const { state, api } = createState({
      history: [
        {
          buckets: ['alpha'],
          query: 'report',
          useRegex: false,
          excludePatterns: [],
          searchPath: '',
          maxDepth: null
        }
      ]
    });
    await render(StorageSearchWrapper, { state });
    await page.getByRole('button', { name: 'Open search' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    await page.getByRole('button', { name: 'Clear recent searches' }).click();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    expect(api.clearRecentSearches).toHaveBeenCalled();
    await expect
      .element(page.getByText('Your recent searches will appear here.'))
      .toBeInTheDocument();
  });
});
