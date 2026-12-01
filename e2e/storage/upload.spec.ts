import { createHash, randomBytes } from 'node:crypto';
import { GetObjectCommand, ListMultipartUploadsCommand } from '@aws-sdk/client-s3';
import { test, expect, type Route } from '../support/fixtures.js';
import {
  createS3Client,
  hasGarageCredentials,
  requireGarageCredentials
} from '../support/garage.js';
import {
  createCsvUploadFixture,
  createImageUploadFixture,
  createTextUploadFixture
} from '../support/storage-upload-fixtures.js';
import {
  connectAndOpenPrefix,
  deleteKnownKeys,
  getObjectText,
  headObject,
  modalBox,
  putDirectoryMarker,
  putTextObject,
  rowByName,
  uniquePrefix,
  waitForObjectsLoaded
} from './helpers.js';

test.describe('Storage S3 — Upload', () => {
  test.use({ locale: 'en-US' });

  test.beforeEach(() => {
    test.skip(
      !hasGarageCredentials(),
      'Skipped: no s3-config.json found (requires a running Garage instance)'
    );
  });

  for (const target of ['empty listing', 'folder row', 'browser toolbar']) {
    test(`uploads files dropped on the ${target} to the current prefix`, async ({
      page
    }, testInfo) => {
      const credentials = requireGarageCredentials();
      const client = createS3Client(credentials);
      const prefix = uniquePrefix(testInfo, 'drop-upload');
      const fixture = createTextUploadFixture(testInfo.title);
      const key = `${prefix}${fixture.name}`;
      const nestedKey = `${prefix}child/existing.txt`;

      try {
        if (target === 'folder row') {
          await putTextObject(client, credentials.bucket, nestedKey, 'existing child');
        }
        await connectAndOpenPrefix(page, credentials, prefix);

        const browser = page.getByTestId('storage-file-browser');
        const dropTarget =
          target === 'folder row'
            ? rowByName(page, 'child')
            : target === 'empty listing'
              ? page.getByTestId('storage-object-list').locator('tbody tr').last()
              : browser.getByRole('button', { name: 'Upload', exact: true });
        const transfer = await page.evaluateHandle(
          ({ name, text }) => {
            const dt = new DataTransfer();
            dt.items.add(new File([text], name, { type: 'text/plain' }));
            dt.items.add(new File(['second file'], 'second.txt', { type: 'text/plain' }));
            return dt;
          },
          { name: fixture.name, text: fixture.fullText }
        );
        try {
          await dropTarget.dispatchEvent('dragenter', { dataTransfer: transfer });
          await dropTarget.dispatchEvent('dragover', { dataTransfer: transfer });
          await expect(page.getByTestId('storage-upload-drop-overlay')).toBeVisible();
          await dropTarget.dispatchEvent('dragleave', { dataTransfer: transfer });
          await expect(page.getByTestId('storage-upload-drop-overlay')).not.toBeVisible();
          await dropTarget.dispatchEvent('dragenter', { dataTransfer: transfer });
          await dropTarget.dispatchEvent('drop', { dataTransfer: transfer });
          await expect(page.getByTestId('storage-upload-drop-overlay')).not.toBeVisible();

          const uploadModal = modalBox(page);
          await expect(uploadModal.getByText(fixture.name, { exact: true })).toBeVisible();
          await expect(uploadModal.getByText('second.txt', { exact: true })).toBeVisible();
          await expect(uploadModal.getByText(`Uploading to: ${prefix}`)).toBeVisible();
          // A drop selects files for review; it must not start an upload yet.
          await expect(
            uploadModal.getByRole('button', { name: 'Upload', exact: true })
          ).toBeVisible();
          await uploadModal.getByRole('button', { name: 'Cancel', exact: true }).click();
          await expect(page.getByRole('dialog')).not.toBeVisible();

          await dropTarget.dispatchEvent('drop', { dataTransfer: transfer });
          await expect(uploadModal.getByText(fixture.name, { exact: true })).toBeVisible();
          await expect(uploadModal.getByText('second.txt', { exact: true })).toBeVisible();
          await uploadModal.getByRole('button', { name: 'Upload', exact: true }).click();
          await expect(uploadModal.getByText('2 uploaded · 0 skipped · 0 failed')).toBeVisible();
          await uploadModal.getByRole('button', { name: 'Done' }).click();
          await expect(rowByName(page, fixture.name)).toBeVisible();
          expect(await getObjectText(client, credentials.bucket, key)).toBe(fixture.fullText);
        } finally {
          await transfer.dispose();
        }
      } finally {
        await deleteKnownKeys(client, credentials.bucket, [key, `${prefix}second.txt`, nestedKey]);
      }
    });
  }

  test('uploads realistic faker-generated text, csv, and image files', async ({
    page
  }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'faker-upload');
    const textFixture = createTextUploadFixture(`${testInfo.title}-text`);
    const csvFixture = createCsvUploadFixture(`${testInfo.title}-csv`);
    const imageFixture = createImageUploadFixture(`${testInfo.title}-image`);
    const cleanupKeys = [
      `${prefix}${textFixture.name}`,
      `${prefix}${csvFixture.name}`,
      `${prefix}${imageFixture.name}`
    ];

    try {
      await connectAndOpenPrefix(page, credentials, prefix);

      await page.getByRole('button', { name: 'Upload' }).click();
      const uploadModal = modalBox(page);
      await uploadModal
        .locator('input[aria-label="Select files"]')
        .setInputFiles([textFixture, csvFixture, imageFixture]);
      await uploadModal.getByRole('button', { name: 'Upload' }).click();
      await expect(uploadModal.getByText('Upload complete')).toBeVisible();
      await expect(uploadModal.getByText('3 uploaded · 0 skipped · 0 failed')).toBeVisible();
      await uploadModal.getByRole('button', { name: 'Done' }).click();

      await expect(rowByName(page, textFixture.name)).toBeVisible();
      await expect(rowByName(page, csvFixture.name)).toBeVisible();
      await expect(rowByName(page, imageFixture.name)).toBeVisible();

      expect(
        await getObjectText(client, credentials.bucket, `${prefix}${textFixture.name}`)
      ).toContain(textFixture.expectedSnippet);
      expect(
        await getObjectText(client, credentials.bucket, `${prefix}${csvFixture.name}`)
      ).toContain(csvFixture.expectedCell);

      expect(
        (await headObject(client, credentials.bucket, `${prefix}${textFixture.name}`)).ContentType
      ).toBe('text/plain');
      expect(
        (await headObject(client, credentials.bucket, `${prefix}${csvFixture.name}`)).ContentType
      ).toBe('text/csv');
      expect(
        (await headObject(client, credentials.bucket, `${prefix}${imageFixture.name}`)).ContentType
      ).toBe('image/svg+xml');

      await rowByName(page, textFixture.name).dblclick();
      await expect(page.getByRole('heading', { name: textFixture.name })).toBeVisible();
      await expect(page.getByText(textFixture.expectedSnippet)).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.getByRole('heading', { name: textFixture.name })).not.toBeVisible();

      await rowByName(page, csvFixture.name).dblclick();
      await expect(page.getByRole('heading', { name: csvFixture.name })).toBeVisible();
      await expect(page.getByText(csvFixture.expectedCell)).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.getByRole('heading', { name: csvFixture.name })).not.toBeVisible();

      await rowByName(page, imageFixture.name).dblclick();
      await expect(page.getByRole('heading', { name: imageFixture.name })).toBeVisible();
      await expect(page.getByAltText(`Preview of ${imageFixture.name}`)).toBeVisible();
      await page.keyboard.press('Escape');
    } finally {
      await deleteKnownKeys(client, credentials.bucket, cleanupKeys);
    }
  });

  test('uploads files and resolves replace, skip, and rename conflicts', async ({
    page
  }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'upload');
    const cleanupKeys = [
      `${prefix}replace.txt`,
      `${prefix}skip.txt`,
      `${prefix}taken.txt`,
      `${prefix}already-here.txt`,
      `${prefix}renamed.txt`,
      `${prefix}fresh.txt`
    ];

    try {
      await putTextObject(client, credentials.bucket, `${prefix}replace.txt`, 'old replace');
      await putTextObject(client, credentials.bucket, `${prefix}skip.txt`, 'old skip');
      await putTextObject(client, credentials.bucket, `${prefix}taken.txt`, 'old taken');
      await putTextObject(client, credentials.bucket, `${prefix}already-here.txt`, 'taken target');

      await connectAndOpenPrefix(page, credentials, prefix);

      await page.getByRole('button', { name: 'Upload' }).click();
      const uploadModal = modalBox(page);
      await uploadModal.locator('input[aria-label="Select files"]').setInputFiles([
        {
          name: 'replace.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('new replace')
        },
        {
          name: 'skip.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('new skip')
        },
        {
          name: 'taken.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('new taken')
        },
        {
          name: 'fresh.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('brand new')
        }
      ]);

      await uploadModal.getByRole('button', { name: 'Upload' }).click();
      await expect(uploadModal.getByText('Files already exist')).toBeVisible();

      await uploadModal
        .locator('li', { hasText: 'replace.txt' })
        .getByRole('button', { name: 'Replace' })
        .click();
      await uploadModal
        .locator('li', { hasText: 'skip.txt' })
        .getByRole('button', { name: 'Skip' })
        .click();

      const renameItem = uploadModal.locator('li', { hasText: 'taken.txt' });
      await renameItem.getByRole('button', { name: 'Rename' }).click();
      await renameItem.getByLabel('New file name').fill('already-here.txt');
      await renameItem.getByRole('button', { name: 'Confirm name' }).click();
      await expect(
        renameItem.getByText('This name already exists here. Please choose a different name.')
      ).toBeVisible();

      await renameItem.getByLabel('New file name').fill('renamed.txt');
      await renameItem.getByRole('button', { name: 'Confirm name' }).click();

      await uploadModal.getByRole('button', { name: 'Upload' }).click();
      await expect(uploadModal.getByText('Upload complete')).toBeVisible();
      await expect(uploadModal.getByText('3 uploaded · 1 skipped · 0 failed')).toBeVisible();
      await uploadModal.getByRole('button', { name: 'Done' }).click();

      await expect(rowByName(page, 'fresh.txt')).toBeVisible();
      await expect(rowByName(page, 'renamed.txt')).toBeVisible();

      expect(await getObjectText(client, credentials.bucket, `${prefix}replace.txt`)).toBe(
        'new replace'
      );
      expect(await getObjectText(client, credentials.bucket, `${prefix}skip.txt`)).toBe('old skip');
      expect(await getObjectText(client, credentials.bucket, `${prefix}taken.txt`)).toBe(
        'old taken'
      );
      expect(await getObjectText(client, credentials.bucket, `${prefix}renamed.txt`)).toBe(
        'new taken'
      );
      expect(await getObjectText(client, credentials.bucket, `${prefix}fresh.txt`)).toBe(
        'brand new'
      );
    } finally {
      await deleteKnownKeys(client, credentials.bucket, cleanupKeys);
    }
  });

  test('uploads nothing when the conflict check fails', async ({ page }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'upload-check-fails');
    const key = `${prefix}existing.txt`;
    const failHead = (route: Route) =>
      route.request().method() === 'HEAD' ? route.fulfill({ status: 500 }) : route.fallback();

    try {
      await putTextObject(client, credentials.bucket, key, 'old content');
      await connectAndOpenPrefix(page, credentials, prefix);

      await page.route('**/api/storage/download?*', failHead);
      await page.getByRole('button', { name: 'Upload' }).click();
      const uploadModal = modalBox(page);
      await uploadModal.locator('input[aria-label="Select files"]').setInputFiles({
        name: 'existing.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('new content')
      });
      await uploadModal.getByRole('button', { name: 'Upload', exact: true }).click();

      await expect(uploadModal.getByRole('alert')).toContainText('Nothing was uploaded');
      expect(await getObjectText(client, credentials.bucket, key)).toBe('old content');

      // Once the check works again, the retry finds the conflict instead of overwriting.
      await page.unroute('**/api/storage/download?*', failHead);
      await uploadModal.getByRole('button', { name: 'Upload', exact: true }).click();
      await expect(uploadModal.getByText('Files already exist')).toBeVisible();
      await expect(uploadModal.getByRole('alert')).not.toBeVisible();
    } finally {
      await deleteKnownKeys(client, credentials.bucket, [key]);
    }
  });

  test('asks before leaving during an upload, and leaving stops it', async ({ page }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'upload-leave');
    const keys = [`${prefix}inner/kept.txt`, `${prefix}inner/stopped.txt`, `${prefix}inner/`];
    const uploads: Route[] = [];

    try {
      await putDirectoryMarker(client, credentials.bucket, `${prefix}inner/`);
      await connectAndOpenPrefix(page, credentials, prefix);
      const parentUrl = page.url();
      // Open the folder in the app, so that Back is an in-app navigation.
      await rowByName(page, 'inner').click();
      await expect(page).not.toHaveURL(parentUrl);
      await waitForObjectsLoaded(page);
      const browseUrl = page.url();
      // Hold the upload request open so that it is still running when leaving.
      await page.route('**/api/storage/upload*', (route) => {
        uploads.push(route);
      });

      const startUpload = async (name: string) => {
        await page.getByRole('button', { name: 'Upload', exact: true }).click();
        const uploadModal = modalBox(page);
        await uploadModal.locator('input[aria-label="Select files"]').setInputFiles({
          name,
          mimeType: 'text/plain',
          buffer: Buffer.from('slow upload')
        });
        const count = uploads.length;
        await uploadModal.getByRole('button', { name: 'Upload' }).click();
        await expect.poll(() => uploads.length).toBe(count + 1);
      };
      await startUpload('kept.txt');

      // Back is held up by a warning; staying keeps the upload.
      const warning = page.getByRole('dialog', { name: 'Upload in progress' });
      await page.goBack();
      await expect(warning).toBeVisible();
      // SvelteKit restores the URL of a cancelled Back asynchronously.
      await expect(page).toHaveURL(browseUrl);
      await warning.getByRole('button', { name: 'Stay' }).click();
      await expect(warning).toBeHidden();
      await expect(page.getByRole('heading', { name: 'Upload', exact: true })).toBeVisible();

      // Closing the tab gets the browser's own confirmation.
      const unload = page.waitForEvent('dialog');
      await page.close({ runBeforeUnload: true });
      const prompt = await unload;
      expect(prompt.type()).toBe('beforeunload');
      await prompt.dismiss();

      // After staying, the finished upload shows up in the folder.
      await uploads[0].continue();
      await expect(modalBox(page).getByRole('status')).toContainText('Upload complete');
      await modalBox(page).getByRole('button', { name: 'Done' }).click();
      await expect(rowByName(page, 'kept.txt')).toBeVisible();

      // Leaving stops the upload and goes where Back pointed.
      await startUpload('stopped.txt');
      await page.goBack();
      const aborted = page.waitForEvent('requestfailed', (request) =>
        request.url().includes('/api/storage/upload')
      );
      await warning.getByRole('button', { name: 'Stop upload and leave' }).click();
      await aborted;
      await expect(page).toHaveURL(parentUrl);
      await expect(page.getByRole('heading', { name: 'Upload', exact: true })).toBeHidden();
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await deleteKnownKeys(client, credentials.bucket, keys);
    }
  });

  test('asks before closing during an upload, and stopping lists the finished files', async ({
    page
  }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'upload-close');
    const names = ['a.txt', 'b.txt', 'c.txt', 'held.txt'];
    let held = false;

    try {
      await connectAndOpenPrefix(page, credentials, prefix);
      // The first batch (concurrency 3 in .env.test) uploads; the fourth file hangs.
      await page.route('**/api/storage/upload*', async (route) => {
        if (new URL(route.request().url()).searchParams.get('key')?.endsWith('held.txt')) {
          held = true;
          return;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      const uploadModal = modalBox(page);
      await uploadModal
        .locator('input[aria-label="Select files"]')
        .setInputFiles(
          names.map((name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) }))
        );
      await uploadModal.getByRole('button', { name: 'Upload' }).click();
      await expect.poll(() => held).toBe(true);

      const warning = page.getByRole('dialog', { name: 'Upload in progress' });
      const heading = page.getByRole('heading', { name: 'Upload', exact: true });

      // A backdrop click asks first; continuing keeps the upload.
      await page.mouse.click(5, 5);
      await expect(warning).toBeVisible();
      await warning.getByRole('button', { name: 'Continue upload' }).click();
      await expect(warning).toBeHidden();
      await expect(heading).toBeVisible();

      // The close button asks too; stopping aborts the held upload and
      // refreshes the listing with the files that did finish.
      await uploadModal.getByRole('button', { name: 'Close' }).click();
      await expect(warning).toBeVisible();
      const aborted = page.waitForEvent('requestfailed', (request) =>
        request.url().includes('/api/storage/upload')
      );
      await warning.getByRole('button', { name: 'Stop upload' }).click();
      await aborted;
      await expect(heading).toBeHidden();
      for (const name of names.slice(0, 3)) {
        await expect(rowByName(page, name)).toBeVisible();
      }
      await expect(rowByName(page, 'held.txt')).toBeHidden();
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await deleteKnownKeys(
        client,
        credentials.bucket,
        names.map((name) => `${prefix}${name}`)
      );
    }
  });

  test('uploads a file larger than one part as a multipart upload', async ({ page }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'upload-multipart');
    const key = `${prefix}large.bin`;
    // Two parts of 5 MiB and a shorter last one. Random bytes, so a reordered
    // or dropped part changes the hash.
    const buffer = randomBytes(12 * 1024 * 1024);
    const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
    const requests: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/storage/upload')) {
        requests.push(`${request.method()} ${pathname}`);
      }
    });

    try {
      await connectAndOpenPrefix(page, credentials, prefix);

      await page.getByRole('button', { name: 'Upload' }).click();
      const uploadModal = modalBox(page);
      await uploadModal.locator('input[aria-label="Select files"]').setInputFiles({
        name: 'large.bin',
        mimeType: 'application/octet-stream',
        buffer
      });
      await uploadModal.getByRole('button', { name: 'Upload' }).click();
      await expect(uploadModal.getByText('1 uploaded · 0 skipped · 0 failed')).toBeVisible();
      await uploadModal.getByRole('button', { name: 'Done' }).click();
      await expect(rowByName(page, 'large.bin')).toBeVisible();

      expect(requests.toSorted()).toEqual([
        'POST /api/storage/upload/multipart',
        'POST /api/storage/upload/multipart/complete',
        'PUT /api/storage/upload/multipart/part',
        'PUT /api/storage/upload/multipart/part',
        'PUT /api/storage/upload/multipart/part'
      ]);
      const output = await client.send(
        new GetObjectCommand({ Bucket: credentials.bucket, Key: key })
      );
      expect(output.ContentLength).toBe(buffer.length);
      const stored = await output.Body!.transformToByteArray();
      expect(sha256(stored)).toBe(sha256(buffer));
    } finally {
      await deleteKnownKeys(client, credentials.bucket, [key]);
    }
  });

  test('stopping a multipart upload discards its parts', async ({ page }, testInfo) => {
    const credentials = requireGarageCredentials();
    const client = createS3Client(credentials);
    const prefix = uniquePrefix(testInfo, 'upload-multipart-stop');
    const key = `${prefix}large.bin`;
    const pendingUploads = async () =>
      (
        await client.send(
          new ListMultipartUploadsCommand({ Bucket: credentials.bucket, Prefix: prefix })
        )
      ).Uploads ?? [];
    let held = false;

    try {
      await connectAndOpenPrefix(page, credentials, prefix);
      // The second part hangs, so the upload is still running when it is stopped.
      await page.route('**/api/storage/upload/multipart/part?*', async (route) => {
        if (new URL(route.request().url()).searchParams.get('partNumber') === '2') {
          held = true;
          return;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      const uploadModal = modalBox(page);
      await uploadModal.locator('input[aria-label="Select files"]').setInputFiles({
        name: 'large.bin',
        mimeType: 'application/octet-stream',
        buffer: randomBytes(12 * 1024 * 1024)
      });
      // Stop only once a part is stored, so that aborting has parts to discard.
      const storedPart = page.waitForResponse(
        (response) =>
          new URL(response.url()).searchParams.get('partNumber') === '1' && response.ok()
      );
      await uploadModal.getByRole('button', { name: 'Upload' }).click();
      await storedPart;
      await expect.poll(() => held).toBe(true);
      await expect.poll(async () => (await pendingUploads()).length).toBe(1);

      await uploadModal.getByRole('button', { name: 'Close' }).click();
      const aborted = page.waitForResponse(
        (response) =>
          response.request().method() === 'DELETE' &&
          new URL(response.url()).pathname === '/api/storage/upload/multipart'
      );
      await page
        .getByRole('dialog', { name: 'Upload in progress' })
        .getByRole('button', { name: 'Stop upload' })
        .click();
      expect((await aborted).status()).toBe(204);

      await expect(page.getByRole('heading', { name: 'Upload', exact: true })).toBeHidden();
      expect(await pendingUploads()).toEqual([]);
      await expect(rowByName(page, 'large.bin')).toBeHidden();
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await deleteKnownKeys(client, credentials.bucket, [key]);
    }
  });
});
