import { test, expect } from '../support/fixtures.js';
import { hasGarageCredentials, requireGarageCredentials } from '../support/garage.js';
import { waitForHydration } from '../support/helpers.js';
import { connectToStorage, waitForObjectsLoaded } from './helpers.js';

test.describe('Storage S3 — Page layout', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }) => {
    test.skip(
      !hasGarageCredentials(),
      'Skipped: no s3-config.json found (requires a running Garage instance)'
    );
    await connectToStorage(page, requireGarageCredentials());
  });

  test('the storage overview fills the page without scrolling it', async ({ page }) => {
    const main = page.locator('main');
    expect(await main.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  });

  test('the saved connections list is as tall as the space left for the page', async ({ page }) => {
    const connections = (await (await page.request.get('/api/storage/connections')).json()) as {
      id: string;
    }[];
    await page.goto(`/settings/connections/${connections[0].id}/edit`);
    await waitForHydration(page);

    const sidebar = page.getByRole('complementary', { name: 'Saved connections' });
    // 800px window minus the 64px header and 24px page gutter above and below.
    await expect.poll(async () => (await sidebar.boundingBox())?.height).toBe(800 - 64 - 2 * 24);
  });

  test('nothing on the page shows above the open navigation drawer', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 800 });
    await page
      .getByRole('navigation', { name: 'Buckets' })
      .getByRole('link', { name: requireGarageCredentials().bucket })
      .click();
    await waitForObjectsLoaded(page);

    // The sticky table header has the same z-index as the drawer's backdrop.
    const header = page.getByRole('columnheader', { name: 'Size' });
    const isCovered = () =>
      header.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        return hit !== null && !hit.closest('main');
      });
    expect(await isCovered()).toBe(false);

    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect.poll(isCovered).toBe(true);
  });
});
