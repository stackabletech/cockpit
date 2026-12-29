import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { faker } from '@faker-js/faker';
import BucketGridWrapper from './__tests__/BucketGridWrapper.svelte';
import { StorageState } from '$lib/storage/state.svelte.js';

function createState(): StorageState {
  const state = new StorageState({ connected: true, buckets: [] });
  state.bucket = '';
  state.prefix = '';
  state.connectionHostname = 's3.example.com';
  return state;
}

describe('BucketGrid', () => {
  it('should show empty message when no buckets provided', async () => {
    await render(BucketGridWrapper, { state: createState() });
    await expect.element(page.getByText('No buckets found')).toBeInTheDocument();
  });

  it('should show empty message when buckets array is empty', async () => {
    await render(BucketGridWrapper, { state: createState(), buckets: [] });
    await expect.element(page.getByText('No buckets found')).toBeInTheDocument();
  });

  it('should render bucket links when buckets are provided', async () => {
    const buckets = ['my-bucket', 'other-bucket'];
    await render(BucketGridWrapper, { state: createState(), buckets });

    const links = page.getByRole('link');
    await expect.element(links.nth(0)).toBeInTheDocument();
    await expect.element(links.nth(1)).toBeInTheDocument();
  });

  it('should display bucket name in each link', async () => {
    const buckets = ['data-lake', 'backups'];
    await render(BucketGridWrapper, { state: createState(), buckets });

    await expect.element(page.getByText('data-lake')).toBeInTheDocument();
    await expect.element(page.getByText('backups')).toBeInTheDocument();
  });

  it('should encode bucket names in href', async () => {
    const buckets = ['bucket with spaces'];
    await render(BucketGridWrapper, { state: createState(), buckets });

    const link = page.getByRole('link');
    await expect
      .element(link)
      .toHaveAttribute('href', expect.stringContaining('bucket%20with%20spaces'));
  });

  it('should handle special characters in bucket names', async () => {
    const buckets = ['my-bucket/special', 'name+plus', 'unicode-ñ-ü'];
    await render(BucketGridWrapper, { state: createState(), buckets });

    await expect.element(page.getByText('my-bucket/special')).toBeInTheDocument();
    await expect.element(page.getByText('name+plus')).toBeInTheDocument();
    await expect.element(page.getByText('unicode-ñ-ü')).toBeInTheDocument();
  });

  it('should have tooltip with bucket name', async () => {
    const buckets = ['tooltip-bucket'];
    await render(BucketGridWrapper, { state: createState(), buckets });

    await page.getByRole('link', { name: 'tooltip-bucket' }).hover();

    const tooltip = page.getByRole('tooltip');
    await expect.element(tooltip).toMatchTextContent('tooltip-bucket');
  });

  it('should render a large number of buckets', async () => {
    const buckets = Array.from({ length: 100 }, () => faker.string.alphanumeric(10));
    await render(BucketGridWrapper, { state: createState(), buckets });

    const links = page.getByRole('link');
    await expect.element(links.nth(99)).toBeInTheDocument();
  });

  it('should handle very long bucket names', async () => {
    const longName = faker.string.alphanumeric(200);
    await render(BucketGridWrapper, { state: createState(), buckets: [longName] });

    await expect.element(page.getByText(longName)).toBeInTheDocument();
  });

  it('should handle unicode bucket names', async () => {
    const buckets = ['日本語バケット', '中文桶', 'émojis-🪣'];
    await render(BucketGridWrapper, { state: createState(), buckets });

    await expect.element(page.getByText('日本語バケット')).toBeInTheDocument();
    await expect.element(page.getByText('中文桶')).toBeInTheDocument();
    await expect.element(page.getByText('émojis-🪣')).toBeInTheDocument();
  });
});
