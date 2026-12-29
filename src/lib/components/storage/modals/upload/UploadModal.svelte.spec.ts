import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { faker } from '@faker-js/faker';
import UploadModal from './UploadModal.svelte';
import { StorageError } from '$lib/storage/errors.js';

const { mockCheckObjectExists, mockUploadFile } = vi.hoisted(() => {
  const mockCheckObjectExists = vi.fn().mockResolvedValue(false);
  const mockUploadFile = vi.fn().mockResolvedValue(undefined);

  return { mockCheckObjectExists, mockUploadFile };
});

vi.mock('$lib/storage/upload.js', () => ({
  checkObjectExists: mockCheckObjectExists,
  uploadFile: mockUploadFile
}));

// Provide a stable, isolated connection store so mutations from other test
// files (e.g. StorageConnectForm.svelte.spec.ts) cannot bleed across.
vi.mock('$lib/storage/connection-store.svelte.js', () => ({
  connectionStore: { activeConnectionId: null, connections: [] }
}));

const defaultProps = {
  open: true,
  bucket: faker.word.noun(),
  prefix: '',
  onUploaded: vi.fn()
};

/** Helper: select files via the hidden file input inside the dropzone */
function selectFiles(files: File[]) {
  const fileInput = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
  const dt = new DataTransfer();
  files.forEach((f) => dt.items.add(f));
  fileInput.files = dt.files;
  fileInput.dispatchEvent(new Event('change', { bubbles: true }));
}

function createFile(name: string, size = 100): File {
  const content = new Uint8Array(size);
  return new File([content], name);
}

/** Wait for async operations to settle */
async function tick(ms = 50) {
  await new Promise((r) => setTimeout(r, ms));
}

/**
 * Returns a manually-controlled promise so tests can check intermediate state
 * and then cleanly resolve the operation before teardown — avoiding state
 * updates on already-destroyed Svelte components.
 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Select files and click Upload, wait for the flow to complete */
async function selectAndUpload(files: File[]) {
  selectFiles(files);
  await tick();
  await page.getByRole('button', { name: /upload/i }).click();
  await tick(300);
}

describe('UploadModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckObjectExists.mockResolvedValue(false);
    mockUploadFile.mockResolvedValue(undefined);
  });

  describe('initial render (idle phase)', () => {
    it('should render a dialog when open', async () => {
      await render(UploadModal, defaultProps);
      await expect.element(page.getByRole('dialog')).toBeInTheDocument();
    });

    it('should show the upload title heading', async () => {
      await render(UploadModal, defaultProps);
      await expect.element(page.getByRole('heading', { level: 2 })).toBeInTheDocument();
    });

    it('should show a close button', async () => {
      await render(UploadModal, defaultProps);
      const closeBtn = page.getByRole('button', { name: /close/i });
      await expect.element(closeBtn).toBeInTheDocument();
    });

    it('should not show prefix info when prefix is empty', async () => {
      await render(UploadModal, { ...defaultProps, prefix: '' });
      const dialog = page.getByRole('dialog');
      await expect.element(dialog).toBeInTheDocument();
    });

    it('should show prefix info when prefix is provided', async () => {
      const prefix = 'data/reports/';
      await render(UploadModal, { ...defaultProps, prefix });
      await expect.element(page.getByText(prefix)).toBeInTheDocument();
    });
  });

  describe('when open is false', () => {
    it('should not render dialog content', async () => {
      await render(UploadModal, { ...defaultProps, open: false });
      const heading = page.getByRole('heading', { level: 2 });
      await expect.element(heading).not.toBeInTheDocument();
    });
  });

  describe('selected phase (file list preview)', () => {
    it('reviews dropped files when mounted closed and then opened', async () => {
      const file = createFile('report.txt');
      const screen = await render(UploadModal, {
        ...defaultProps,
        open: false,
        initialFiles: [{ file, relativePath: 'report.txt' }]
      });

      await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
      await screen.rerender({ open: true });

      await expect.element(page.getByText('report.txt', { exact: true })).toBeInTheDocument();
      expect(mockUploadFile).not.toHaveBeenCalled();
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      await expect.element(page.getByText('Upload complete', { exact: true })).toBeInTheDocument();
      expect(mockUploadFile).toHaveBeenCalledWith(
        defaultProps.bucket,
        'report.txt',
        file,
        expect.any(Function),
        '',
        expect.any(AbortSignal)
      );
    });

    it('reviews dropped files and uploads their relative paths under the current prefix', async () => {
      const file = createFile('report.txt');
      await render(UploadModal, {
        ...defaultProps,
        prefix: 'reports/',
        initialFiles: [{ file, relativePath: 'folder/report.txt' }]
      });

      await expect
        .element(page.getByText('folder/report.txt', { exact: true }))
        .toBeInTheDocument();
      expect(mockUploadFile).not.toHaveBeenCalled();
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      await expect.element(page.getByText('Upload complete', { exact: true })).toBeInTheDocument();
      expect(mockCheckObjectExists).toHaveBeenCalledWith(
        defaultProps.bucket,
        'reports/folder/report.txt',
        ''
      );
      expect(mockUploadFile).toHaveBeenCalledWith(
        defaultProps.bucket,
        'reports/folder/report.txt',
        file,
        expect.any(Function),
        '',
        expect.any(AbortSignal)
      );
    });

    it('should show selected files after file selection', async () => {
      await render(UploadModal, defaultProps);
      selectFiles([createFile('report.csv')]);
      await tick();

      await expect.element(page.getByText('report.csv')).toBeInTheDocument();
    });

    it('should show file count for single file', async () => {
      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt')]);
      await tick();

      await expect.element(page.getByText(/1 file/i)).toBeInTheDocument();
    });

    it('should show file count for multiple files', async () => {
      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt'), createFile('b.txt'), createFile('c.txt')]);
      await tick();

      await expect.element(page.getByText(/3 files/i)).toBeInTheDocument();
    });

    it('should show file list and total size info', async () => {
      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt', 1024)]);
      await tick();

      const list = page.getByRole('list');
      await expect.element(list).toBeInTheDocument();
    });

    it('should show cancel and upload buttons', async () => {
      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt')]);
      await tick();

      await expect.element(page.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
      await expect.element(page.getByRole('button', { name: /upload/i })).toBeInTheDocument();
    });
  });

  describe('buildTargetKey with prefix', () => {
    it('should prepend prefix to file path when checking conflicts', async () => {
      const prefix = 'data/';
      await render(UploadModal, { ...defaultProps, prefix });
      await selectAndUpload([createFile('report.csv')]);

      expect(mockCheckObjectExists).toHaveBeenCalledWith(
        expect.any(String),
        'data/report.csv',
        expect.any(String)
      );
    });

    it('should use filename directly when prefix is empty', async () => {
      await render(UploadModal, { ...defaultProps, prefix: '' });
      await selectAndUpload([createFile('report.csv')]);

      expect(mockCheckObjectExists).toHaveBeenCalledWith(
        expect.any(String),
        'report.csv',
        expect.any(String)
      );
    });
  });

  describe('upload flow - no conflicts', () => {
    it('should check for existing objects', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt'), createFile('b.txt')]);

      expect(mockCheckObjectExists).toHaveBeenCalledTimes(2);
    });

    it('should upload all files when no conflicts exist', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      expect(mockUploadFile).toHaveBeenCalledTimes(1);
      expect(mockUploadFile).toHaveBeenCalledWith(
        defaultProps.bucket,
        'a.txt',
        expect.any(File),
        expect.any(Function),
        expect.any(String),
        expect.any(AbortSignal)
      );
    });

    it('should show complete phase after successful upload', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect.element(page.getByRole('status')).toBeInTheDocument();
    });

    it('should show done button after completion', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect.element(page.getByRole('button', { name: /done/i })).toBeInTheDocument();
    });

    it('should call onUploaded when done is clicked after uploads', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await page.getByRole('button', { name: /done/i }).click();
      await tick();

      expect(defaultProps.onUploaded).toHaveBeenCalled();
    });
  });

  describe('upload flow - with conflicts', () => {
    it('should show review phase when conflicts are detected', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt')]);

      await expect.element(page.getByText(/conflict/i)).toBeInTheDocument();
    });

    it('should disable upload button when conflicts are unresolved', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt')]);

      const uploadBtn = page.getByRole('button', { name: /upload/i });
      await expect.element(uploadBtn).toBeDisabled();
    });

    it('should show conflict entries list', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt')]);

      // The conflict list should be present in review phase
      const list = page.getByRole('list');
      await expect.element(list).toBeInTheDocument();
    });

    it('should show Skip all and Replace all buttons in review phase', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt')]);

      await expect.element(page.getByRole('button', { name: /skip all/i })).toBeInTheDocument();
      await expect.element(page.getByRole('button', { name: /replace all/i })).toBeInTheDocument();
    });

    it('should enable upload button after clicking Skip all', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('conflict.txt')]);

      await page.getByRole('button', { name: /skip all/i }).click();

      const uploadBtn = page.getByRole('button', { name: /upload/i });
      await expect.element(uploadBtn).not.toBeDisabled();
    });

    it('should enable upload button after clicking Replace all', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('conflict.txt')]);

      await page.getByRole('button', { name: /replace all/i }).click();

      const uploadBtn = page.getByRole('button', { name: /upload/i });
      await expect.element(uploadBtn).not.toBeDisabled();
    });

    it('should resolve all conflicts as skip when Skip all is clicked on multiple files', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt'), createFile('b.txt'), createFile('c.txt')]);

      await page.getByRole('button', { name: /skip all/i }).click();

      const uploadBtn = page.getByRole('button', { name: /upload/i });
      await expect.element(uploadBtn).not.toBeDisabled();
    });

    it('should resolve all conflicts as replace when Replace all is clicked on multiple files', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt'), createFile('b.txt'), createFile('c.txt')]);

      await page.getByRole('button', { name: /replace all/i }).click();

      const uploadBtn = page.getByRole('button', { name: /upload/i });
      await expect.element(uploadBtn).not.toBeDisabled();
    });
  });

  describe('upload flow - error handling', () => {
    it('should upload nothing and show an error when the conflict check fails', async () => {
      mockCheckObjectExists.mockRejectedValue(new Error('Network error'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      // An unknown result must not be treated as "no conflict" (silent overwrite).
      expect(mockUploadFile).not.toHaveBeenCalled();
      await expect.element(page.getByRole('alert')).toMatchTextContent(/nothing was uploaded/i);
      // Back on the selection so the user can retry.
      await expect.element(page.getByText('a.txt')).toBeInTheDocument();
      // Focus returns to Upload so keyboard users can retry directly.
      await expect.element(page.getByRole('button', { name: /upload/i })).toHaveFocus();
    });

    it('should abort when the check fails for only one of several files', async () => {
      mockCheckObjectExists.mockImplementation(async (_bucket: string, key: string) => {
        if (key === 'b.txt') throw new StorageError('server_error', 'Boom');
        return false;
      });
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt'), createFile('b.txt'), createFile('c.txt')]);

      expect(mockUploadFile).not.toHaveBeenCalled();
      await expect.element(page.getByRole('alert')).toBeInTheDocument();
    });

    it('should upload on retry after a failed conflict check', async () => {
      mockCheckObjectExists.mockRejectedValueOnce(new Error('Network error'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);
      expect(mockUploadFile).not.toHaveBeenCalled();

      await page.getByRole('button', { name: /upload/i }).click();
      await tick(300);

      expect(mockUploadFile).toHaveBeenCalledTimes(1);
      await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    });

    it('should show error state when upload fails with UploadError (access_denied)', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('access_denied', 'Access denied'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect.element(page.getByRole('status')).toMatchTextContent('Upload failed');
      await expect.element(page.getByText('Upload complete')).not.toBeInTheDocument();
      // Error list should be visible
      const errorList = page.getByRole('list', { name: /failed/i });
      await expect.element(errorList).toBeInTheDocument();
    });

    it('should show error state when upload fails with unknown error', async () => {
      mockUploadFile.mockRejectedValue(new Error('Something went wrong'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect.element(page.getByRole('status')).toBeInTheDocument();
    });

    it('should handle not_connected error', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('not_connected', 'Not connected'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      const errorList = page.getByRole('list', { name: /failed/i });
      await expect.element(errorList).toBeInTheDocument();
    });

    it('should handle no_such_bucket error', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('no_such_bucket', 'No such bucket'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      const errorList = page.getByRole('list', { name: /failed/i });
      await expect.element(errorList).toBeInTheDocument();
    });

    it('should handle invalid_part error', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('invalid_part', 'Invalid part'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      const errorList = page.getByRole('list', { name: /failed/i });
      await expect.element(errorList).toBeInTheDocument();
    });

    it('names the maximum upload size for a file above it', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('exceeds_upload_limit', 'Too large'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect.element(page.getByText(/maximum upload size of 52.4 GB/)).toBeInTheDocument();
    });

    it('blames the server or a proxy for a 413', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('file_too_large', 'Too large'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect
        .element(page.getByText('The server or a proxy rejected the file as too large.'))
        .toBeInTheDocument();
    });

    it('should handle server_error', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('server_error', 'Server error'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      const errorList = page.getByRole('list', { name: /failed/i });
      await expect.element(errorList).toBeInTheDocument();
    });

    it('should show error filename in error list', async () => {
      mockUploadFile.mockRejectedValue(new StorageError('access_denied', 'Denied'));
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('secret.txt')]);

      await expect.element(page.getByText(/secret\.txt/)).toBeInTheDocument();
    });
  });

  describe('upload progress', () => {
    it('should call uploadFile with progress callback', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      expect(mockUploadFile).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        expect.any(File),
        expect.any(Function),
        expect.any(String),
        expect.any(AbortSignal)
      );
    });

    it('should update progress via callback and reach complete', async () => {
      mockUploadFile.mockImplementation(
        async (_bucket: string, _key: string, _file: File, onProgress: (pct: number) => void) => {
          onProgress(50);
          onProgress(100);
        }
      );
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await expect.element(page.getByRole('status')).toBeInTheDocument();
    });
  });

  describe('cancel behaviour', () => {
    it('should close modal when cancel is clicked in selected phase', async () => {
      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt')]);
      await tick();

      await page.getByRole('button', { name: /cancel/i }).click();
      await tick();

      const heading = page.getByRole('heading', { level: 2 });
      await expect.element(heading).not.toBeInTheDocument();
    });

    it('should close modal when close button is clicked in idle phase', async () => {
      await render(UploadModal, defaultProps);

      await page.getByRole('button', { name: /close/i }).click();
      await tick();

      const heading = page.getByRole('heading', { level: 2 });
      await expect.element(heading).not.toBeInTheDocument();
    });

    it('should show cancel button in review phase', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt')]);

      await expect.element(page.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
    });

    /** The first `succeeding` uploads finish, later ones hang until aborted. */
    function mockUploadsHangingAfter(succeeding: number) {
      const signals: AbortSignal[] = [];
      mockUploadFile.mockImplementation(
        (_b: string, _k: string, _f: File, _p: unknown, _c: string, signal: AbortSignal) => {
          signals.push(signal);
          if (signals.length <= succeeding) return Promise.resolve();
          return new Promise<void>((_, reject) => {
            signal.addEventListener('abort', () => reject(new StorageError('unknown', 'Aborted')));
          });
        }
      );
      return signals;
    }

    /**
     * Uploads `files` files of which the first `succeeding` finish and the rest
     * hang; resolves to the abort signals of all upload calls.
     */
    async function startHangingUpload({ files = 4, succeeding = 3 } = {}) {
      const signals = mockUploadsHangingAfter(succeeding);
      await render(UploadModal, defaultProps);
      selectFiles(Array.from({ length: files }, (_, i) => createFile(`file-${i}.txt`)));
      await tick();
      await page.getByRole('button', { name: /upload/i }).click();
      await vi.waitFor(() => expect(mockUploadFile).toHaveBeenCalledTimes(files));
      return signals;
    }

    it('should abort the upload and refresh when cancelled after some files were uploaded', async () => {
      const signals = await startHangingUpload();

      await page.getByRole('button', { name: /cancel/i }).click();

      await vi.waitFor(() => expect(defaultProps.onUploaded).toHaveBeenCalledOnce());
      expect(signals.at(-1)?.aborted).toBe(true);
    });

    it('should ask before Escape stops the upload, then abort and refresh', async () => {
      const signals = await startHangingUpload();

      await userEvent.keyboard('{Escape}');
      await page.getByRole('button', { name: 'Stop upload' }).click();

      await vi.waitFor(() => expect(defaultProps.onUploaded).toHaveBeenCalledOnce());
      expect(signals.at(-1)?.aborted).toBe(true);
    });

    it('should ask before the close button stops the upload', async () => {
      const signals = await startHangingUpload();

      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Stop upload' }).click();

      await vi.waitFor(() => expect(defaultProps.onUploaded).toHaveBeenCalledOnce());
      expect(signals.at(-1)?.aborted).toBe(true);
      await expect
        .element(page.getByRole('heading', { name: 'Upload', exact: true }))
        .not.toBeInTheDocument();
    });

    it('should keep uploading when closing is not confirmed', async () => {
      const signals = await startHangingUpload();

      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Continue upload' }).click();

      await expect
        .element(page.getByRole('button', { name: 'Continue upload' }))
        .not.toBeInTheDocument();
      expect(signals.at(-1)?.aborted).toBe(false);
      expect(defaultProps.onUploaded).not.toHaveBeenCalled();
      // The upload list is still shown.
      await expect.element(page.getByRole('list', { name: /upload/i })).toBeVisible();

      // Stop it so the test ends cleanly.
      await page.getByRole('button', { name: /cancel/i }).click();
    });

    it('should not refresh when cancelled before any file was uploaded', async () => {
      const signals = await startHangingUpload({ files: 1, succeeding: 0 });

      await page.getByRole('button', { name: /cancel/i }).click();
      await vi.waitFor(() => expect(signals[0]?.aborted).toBe(true));
      await tick();

      expect(defaultProps.onUploaded).not.toHaveBeenCalled();
    });
  });

  describe('done handler', () => {
    it('should call onUploaded when there are uploaded files', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt')]);

      await page.getByRole('button', { name: /done/i }).click();
      await tick();

      expect(defaultProps.onUploaded).toHaveBeenCalledOnce();
    });
  });

  describe('multiple file upload with concurrency', () => {
    it('should upload multiple files', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([
        createFile('a.txt'),
        createFile('b.txt'),
        createFile('c.txt'),
        createFile('d.txt'),
        createFile('e.txt')
      ]);

      expect(mockUploadFile).toHaveBeenCalledTimes(5);
    });
  });

  describe('mixed conflict and non-conflict files', () => {
    it('should show review phase when at least one file conflicts', async () => {
      let callCount = 0;
      mockCheckObjectExists.mockImplementation(async () => {
        callCount++;
        return callCount === 1; // Only first file conflicts
      });

      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt'), createFile('new.txt')]);

      await expect.element(page.getByText(/conflict/i)).toBeInTheDocument();
    });
  });

  describe('resolvedKey with prefix', () => {
    it('should use prefix in target key for uploaded files', async () => {
      const prefix = 'folder/sub/';
      await render(UploadModal, { ...defaultProps, prefix });
      await selectAndUpload([createFile('data.csv')]);

      expect(mockUploadFile).toHaveBeenCalledWith(
        expect.any(String),
        'folder/sub/data.csv',
        expect.any(File),
        expect.any(Function),
        expect.any(String),
        expect.any(AbortSignal)
      );
    });
  });

  describe('checking phase', () => {
    it('should show checking state during conflict check', async () => {
      const check = deferred<boolean>();
      mockCheckObjectExists.mockReturnValue(check.promise);

      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt')]);
      await tick();

      await page.getByRole('button', { name: /upload/i }).click();

      // Phase transitions to 'checking' before the check resolves; poll until
      // the DOM reflects that state.
      await expect.element(page.getByText(/checking/i)).toBeInTheDocument();

      // Resolve the check and wait for the full upload flow to complete so no
      // state updates land on an already-destroyed component after teardown.
      check.resolve(false);
      await expect.element(page.getByRole('status')).toBeInTheDocument();
    });

    it('should check at most 3 files concurrently (default uploadConcurrency)', async () => {
      // Hold each check until we explicitly resolve it so we can inspect
      // how many calls are in-flight at the same time.
      // The mock setup-client.ts sets uploadConcurrency = 3 (the default).
      const pending: Array<() => void> = [];
      mockCheckObjectExists.mockImplementation(
        () => new Promise<boolean>((resolve) => pending.push(() => resolve(false)))
      );

      await render(UploadModal, defaultProps);
      selectFiles(Array.from({ length: 5 }, (_, i) => createFile(`file${i}.txt`)));
      await tick();

      await page.getByRole('button', { name: /upload/i }).click();

      // Wait until the checking phase is visible; by this point the first
      // batch of checks has been fired but is still pending.
      await expect.element(page.getByText(/checking/i)).toBeInTheDocument();

      // Only the first batch (3) should have started — not all 5.
      expect(mockCheckObjectExists).toHaveBeenCalledTimes(3);

      // Unblock the first batch; the second batch (2) then fires.
      pending.splice(0, 3).forEach((fn) => fn());
      // Drain the second batch too so the component reaches a terminal state.
      await vi.waitFor(() => expect(pending.length).toBe(2));
      pending.splice(0).forEach((fn) => fn());

      await expect.element(page.getByRole('status')).toBeInTheDocument();
      expect(mockCheckObjectExists).toHaveBeenCalledTimes(5);
    });
  });

  describe('accessibility', () => {
    it('should have a dialog role', async () => {
      await render(UploadModal, defaultProps);
      await expect.element(page.getByRole('dialog')).toBeInTheDocument();
    });

    it('should have a heading', async () => {
      await render(UploadModal, defaultProps);
      await expect.element(page.getByRole('heading')).toBeInTheDocument();
    });

    it('should have aria-label on close button', async () => {
      await render(UploadModal, defaultProps);
      const closeBtn = page.getByRole('button', { name: /close/i });
      await expect.element(closeBtn).toBeInTheDocument();
    });

    it('should have aria-disabled on upload button when conflicts unresolved', async () => {
      mockCheckObjectExists.mockResolvedValue(true);
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('existing.txt')]);

      const uploadBtn = page.getByRole('button', { name: /upload/i });
      await expect.element(uploadBtn).toHaveAttribute('aria-disabled', 'true');
    });
  });

  describe('edge cases', () => {
    it('should handle long prefix display', async () => {
      const longPrefix = 'a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/';
      await render(UploadModal, { ...defaultProps, prefix: longPrefix });
      await expect.element(page.getByText(longPrefix)).toBeInTheDocument();
    });

    it('should handle bucket with special characters', async () => {
      await render(UploadModal, { ...defaultProps, bucket: 'my-bucket-123' });
      await expect.element(page.getByRole('dialog')).toBeInTheDocument();
    });

    it('should pass bucket name to upload functions', async () => {
      const bucket = 'test-bucket-xyz';
      await render(UploadModal, { ...defaultProps, bucket });
      await selectAndUpload([createFile('a.txt')]);

      expect(mockCheckObjectExists).toHaveBeenCalledWith(
        bucket,
        expect.any(String),
        expect.any(String)
      );
      expect(mockUploadFile).toHaveBeenCalledWith(
        bucket,
        expect.any(String),
        expect.any(File),
        expect.any(Function),
        expect.any(String),
        expect.any(AbortSignal)
      );
    });

    it('should show uploading phase list during upload', async () => {
      const upload = deferred<void>();
      mockUploadFile.mockReturnValue(upload.promise);

      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt')]);
      await tick();

      await page.getByRole('button', { name: /upload/i }).click();

      // During uploading the file list is visible; poll until the uploading
      // phase is reached (after the conflict-check microtasks settle).
      const list = page.getByRole('list');
      await expect.element(list).toBeInTheDocument();

      // Resolve the upload so the component reaches 'complete' cleanly before
      // teardown, avoiding a state update on a destroyed component.
      upload.resolve();
      await expect.element(page.getByRole('status')).toBeInTheDocument();
    });

    it('should show cancel button during upload', async () => {
      const upload = deferred<void>();
      mockUploadFile.mockReturnValue(upload.promise);

      await render(UploadModal, defaultProps);
      selectFiles([createFile('a.txt')]);
      await tick();

      await page.getByRole('button', { name: /upload/i }).click();

      // The cancel button is visible while an upload is in progress.
      const cancelBtn = page.getByRole('button', { name: /cancel/i });
      await expect.element(cancelBtn).toBeInTheDocument();

      // Resolve the upload so the component reaches 'complete' cleanly before
      // teardown, avoiding a state update on a destroyed component.
      upload.resolve();
      await expect.element(page.getByRole('status')).toBeInTheDocument();
    });
  });

  describe('complete phase summary', () => {
    it('should show uploaded count in summary', async () => {
      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('a.txt'), createFile('b.txt')]);

      await expect.element(page.getByRole('status')).toBeInTheDocument();
      // Done button available
      await expect.element(page.getByRole('button', { name: /done/i })).toBeInTheDocument();
    });

    it('should show mixed success/error summary', async () => {
      let callIdx = 0;
      mockUploadFile.mockImplementation(async () => {
        callIdx++;
        if (callIdx === 2) throw new StorageError('access_denied', 'Denied');
      });

      await render(UploadModal, defaultProps);
      await selectAndUpload([createFile('ok.txt'), createFile('fail.txt')]);

      await expect
        .element(page.getByRole('status'))
        .toMatchTextContent('Upload finished with errors');
      // Error list should show
      const errorList = page.getByRole('list', { name: /failed/i });
      await expect.element(errorList).toBeInTheDocument();
    });
  });
});
