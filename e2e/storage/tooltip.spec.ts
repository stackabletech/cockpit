import { test, expect } from '../support/fixtures.js';
import {
  createS3Client,
  hasGarageCredentials,
  requireGarageCredentials
} from '../support/garage.js';
import {
  connectAndOpenPrefix,
  deleteKnownKeys,
  putTextObject,
  rowByName,
  uniquePrefix
} from './helpers.js';

test.describe('Storage S3 — Tooltips', () => {
  test.use({ locale: 'en-US' });

  test.beforeEach(() => {
    test.skip(
      !hasGarageCredentials(),
      'Skipped: no s3-config.json found (requires a running Garage instance)'
    );
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  test('hovering over a sidebar bucket name shows a tooltip', async ({ page }, _testInfo) => {
    const credentials = requireGarageCredentials();
    createS3Client(credentials);

    await connectAndOpenPrefix(page, credentials, '');

    // Find the sidebar bucket link for the configured bucket
    const bucketLink = page.locator('nav a').filter({ hasText: credentials.bucket }).first();
    await expect(bucketLink).toBeVisible();

    // Hover over the bucket link to trigger onmouseenter → showTooltip
    await bucketLink.hover();

    // Verify a tooltip element appears with the bucket name
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(credentials.bucket);
  });

  test('shows tooltips in the breadcrumb and in a modal', async ({ page }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = `${uniquePrefix(testInfo, 'tooltip-layer')}a/b/`;
    const key = `${prefix}file.txt`;

    try {
      await putTextObject(client, credentials.bucket, key, 'content');
      await connectAndOpenPrefix(page, credentials, prefix);

      // #483: the collapsed breadcrumb's tooltip was clipped by the toolbar below it.
      await page.getByRole('button', { name: 'More folders' }).hover();
      await expect(page.getByRole('tooltip')).toHaveText('More folders');

      // The modal focuses its first button on opening; that must not leave its tooltip open.
      await rowByName(page, 'file.txt').click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Details' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: 'File Details' })).toBeVisible();
      await dialog.getByLabel('Close', { exact: true }).hover();
      await expect(dialog.getByRole('tooltip')).toHaveText('Close');
    } finally {
      await deleteKnownKeys(client, credentials.bucket, [key]);
    }
  });

  test('a toast stays clickable above an open modal', async ({ page }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const key = `${uniquePrefix(testInfo, 'tooltip-toast')}note.txt`;

    try {
      await putTextObject(client, credentials.bucket, key, 'content');
      await connectAndOpenPrefix(page, credentials, key.slice(0, key.lastIndexOf('/') + 1));

      await rowByName(page, 'note.txt').dblclick();
      const editor = page.getByRole('application', { name: 'Text editor' });
      await expect(editor).toHaveAttribute('data-ready', 'true');
      await expect(editor.locator(':focus')).toHaveCount(1);
      await page.keyboard.type('x');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      const toast = page.getByRole('alert').filter({ hasText: 'Saved' });
      await expect(toast).toBeVisible();
      await toast.getByRole('button', { name: 'Dismiss' }).click();
      await expect(toast).toHaveCount(0);
      await expect(editor).toBeVisible();
    } finally {
      await deleteKnownKeys(client, credentials.bucket, [key]);
    }
  });
});
