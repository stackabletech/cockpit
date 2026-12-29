import { page } from 'vitest/browser';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from 'vitest-browser-svelte';
import { faker } from '@faker-js/faker';
import PreviewModal from './PreviewModal.svelte';
import { toasts } from '$lib/stores/toast.svelte.js';

// Prevent Monaco Editor from loading in tests by making $app/environment's
// `browser` return false. TextEditor renders a plain <pre> as fallback.
vi.mock('$app/environment', () => ({ browser: false }));

// Mock $app/paths
vi.mock('$app/paths', () => ({
  resolve: (path: string) => path
}));

// Mock storage context — provide an API that delegates to the global fetch
// Like the real API, non-OK responses throw a StorageError.
vi.mock('$lib/storage/context.js', async () => {
  const { createStorageFetch } = await import('$lib/storage/storage-fetch.js');
  const storageFetch = createStorageFetch(() => 'conn-1');
  const call = (...args: unknown[]) => storageFetch(...(args as Parameters<typeof storageFetch>));
  return {
    getStorageState: () => ({
      get api() {
        return { preview: call, archiveExtract: call, saveText: call, download: call };
      },
      bucket: 'test-bucket'
    })
  };
});

const defaultProps = {
  open: true,
  bucket: faker.word.noun(),
  objectKey: 'path/to/document.txt'
};

function mockFetchResponse(
  body: BodyInit | null,
  opts?: {
    contentType?: string;
    truncated?: boolean;
    totalSize?: number;
    previewBytes?: number;
    renderable?: boolean;
    etag?: string;
  }
): Response {
  if (opts?.renderable === false) {
    // Mirrors binaryPreview() in $lib/server/storage/preview/binary.ts.
    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': opts.contentType ?? 'application/octet-stream',
        'X-Preview-Renderable': 'false',
        'X-Preview-Total-Size': String(opts.totalSize ?? 11),
        'X-Preview-Bytes': '0',
        'X-Preview-Truncated': 'false',
        'Cache-Control': 'no-store'
      }
    });
  }
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': opts?.contentType ?? 'text/plain',
      'X-Preview-Format': 'text',
      'X-Preview-Truncated': String(opts?.truncated ?? false),
      'X-Preview-Total-Size': String(opts?.totalSize ?? 11),
      'X-Preview-Bytes': String(opts?.previewBytes ?? 11),
      ...(opts?.etag ? { 'X-Preview-ETag': opts.etag } : {})
    }
  });
}

describe('PreviewModal basics', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(mockFetchResponse('Hello world'));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  describe('initial render', () => {
    it('should render a dialog when open', async () => {
      await render(PreviewModal, defaultProps);
      await expect.element(page.getByRole('dialog')).toBeInTheDocument();
    });

    it('should show the filename in the heading', async () => {
      await render(PreviewModal, { ...defaultProps, objectKey: 'folder/report.csv' });
      await expect.element(page.getByText('report.csv')).toBeInTheDocument();
    });

    it('should show loading state initially', async () => {
      fetchMock.mockReturnValue(new Promise(() => {}));
      await render(PreviewModal, defaultProps);
      await expect.element(page.getByText('Loading preview\u2026')).toBeInTheDocument();
    });
  });

  describe('when open is false', () => {
    it('should not render dialog content', async () => {
      await render(PreviewModal, { ...defaultProps, open: false });
      const heading = page.getByRole('heading');
      await expect.element(heading).not.toBeInTheDocument();
    });
  });

  describe('close button', () => {
    it('should have a close button', async () => {
      await render(PreviewModal, defaultProps);
      const closeBtn = page.getByRole('button', { name: /close/i });
      await expect.element(closeBtn).toBeInTheDocument();
    });
  });

  describe('maximize toggle', () => {
    it('should have a maximise button', async () => {
      await render(PreviewModal, defaultProps);
      const maxBtn = page.getByRole('button', { name: /maximise/i });
      await expect.element(maxBtn).toBeInTheDocument();
    });

    it('should switch to restore button after clicking maximise', async () => {
      await render(PreviewModal, defaultProps);
      await page.getByRole('button', { name: /maximise/i }).click();
      await expect.element(page.getByRole('button', { name: /restore/i })).toBeInTheDocument();
    });

    it('should toggle back to maximise after clicking restore', async () => {
      await render(PreviewModal, defaultProps);
      await page.getByRole('button', { name: /maximise/i }).click();
      await page.getByRole('button', { name: /restore/i }).click();
      await expect.element(page.getByRole('button', { name: /maximise/i })).toBeInTheDocument();
    });
  });

  describe('text preview', () => {
    it('should render text content after fetch completes', async () => {
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('Hello world')).toBeInTheDocument();
    });

    it('should show file size badge', async () => {
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('11 B')).toBeInTheDocument();
    });

    it('should show truncated badge when content is truncated', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('Truncated content...', {
            contentType: 'text/plain',
            truncated: true,
            totalSize: 50000,
            previewBytes: 1024
          })
        )
      );
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('Truncated content...')).toBeInTheDocument();
      // Should show both total size and truncated warning badges
      await expect.element(page.getByText(/download full/i)).toBeInTheDocument();
    });

    it('should show download full button when truncated', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('Partial content', {
            contentType: 'text/plain',
            truncated: true,
            totalSize: 50000,
            previewBytes: 1024
          })
        )
      );
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('Partial content')).toBeInTheDocument();
      await expect.element(page.getByText(/download full/i)).toBeInTheDocument();
    });

    it('should show a close button in the footer', async () => {
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('Hello world')).toBeInTheDocument();
      // Footer close button
      const closeBtns = page.getByRole('button', { name: /close/i });
      await expect.element(closeBtns.first()).toBeInTheDocument();
    });
  });

  describe('CSV preview', () => {
    it('should render CSV preview for text/csv content type', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('name,value\nfoo,1\nbar,2', {
            contentType: 'text/csv',
            totalSize: 30,
            previewBytes: 30
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/test.csv' });

      await expect.element(page.getByText('30 B')).toBeInTheDocument();
    });

    it('should render CSV preview for application/csv content type', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('a,b\n1,2', {
            contentType: 'application/csv',
            totalSize: 10,
            previewBytes: 10
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/test.dat' });

      await expect.element(page.getByText('10 B')).toBeInTheDocument();
    });

    it('should render CSV preview for application/vnd.ms-excel content type', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('col1,col2\nval1,val2', {
            contentType: 'application/vnd.ms-excel',
            totalSize: 20,
            previewBytes: 20
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/test.xls' });

      await expect.element(page.getByText('20 B')).toBeInTheDocument();
    });

    it('should render CSV preview based on .csv file extension', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('x,y\n1,2', {
            contentType: 'application/octet-stream',
            totalSize: 8,
            previewBytes: 8
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.csv' });

      await expect.element(page.getByText('8 B')).toBeInTheDocument();
    });

    it('should show truncated badge for truncated CSV', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse('a,b\n1,2', {
            contentType: 'text/csv',
            truncated: true,
            totalSize: 100000,
            previewBytes: 2048
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/big.csv' });

      await expect.element(page.getByText('big.csv')).toBeInTheDocument();
      await expect.element(page.getByText(/download full/i)).toBeInTheDocument();
    });
  });

  describe('parquet preview', () => {
    /** Create a mock Response-like object whose body yields NDJSON lines. */
    function ndjsonResponse(
      messages: Record<string, unknown>[],
      options: {
        contentType?: string;
        format?: string;
        truncated?: boolean;
        totalSize?: number;
        totalRows?: number;
        previewRows?: number;
        previewBytes?: number;
        dataBlocked?: boolean;
      }
    ): Response {
      const ndjson = messages.map((m) => JSON.stringify(m)).join('\n') + '\n';
      const headerMap: Record<string, string> = {
        'content-type': options.contentType ?? 'application/json',
        'x-preview-format': options.format ?? 'parquet',
        'x-preview-truncated': String(options.truncated ?? false),
        'x-preview-total-size': String(options.totalSize ?? 0),
        'x-preview-bytes': String(options.previewBytes ?? 0),
        'x-preview-renderable': 'true'
      };
      if (options.dataBlocked) {
        headerMap['x-preview-data-blocked'] = 'true';
      }
      if (options.totalRows !== undefined) {
        headerMap['x-preview-total-rows'] = String(options.totalRows);
      }
      if (options.previewRows !== undefined) {
        headerMap['x-preview-preview-rows'] = String(options.previewRows);
      }
      const encoded = new TextEncoder().encode(ndjson);
      const mockResponse = {
        ok: true,
        status: 200,
        headers: { get: (name: string) => headerMap[name.toLowerCase()] ?? null },
        body: {
          getReader() {
            let done = false;
            return {
              read() {
                if (done) return Promise.resolve({ done: true, value: undefined });
                done = true;
                return Promise.resolve({ done: false, value: encoded });
              },
              cancel() {}
            };
          }
        },
        json: async () => ({ error: 'not available' })
      };
      return mockResponse as unknown as Response;
    }

    it('should render metadata tab by default and show schema info', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          ndjsonResponse(
            [
              {
                t: 'h',
                h: ['col1', 'col2'],
                tr: 100,
                s: [
                  {
                    name: 'col1',
                    type: 'string',
                    codec: 'SNAPPY',
                    compressedSize: 100,
                    uncompressedSize: 200,
                    stats: { nullCount: 0, distinctCount: null, min: null, max: null }
                  },
                  {
                    name: 'col2',
                    type: 'int64',
                    codec: 'SNAPPY',
                    compressedSize: 50,
                    uncompressedSize: 80,
                    stats: { nullCount: null, distinctCount: null, min: null, max: null }
                  }
                ],
                m: {
                  rowGroups: 1,
                  compressionCodecs: ['SNAPPY'],
                  compressionUniform: true,
                  hasOffsetIndex: true,
                  hasColumnIndex: true,
                  createdBy: null,
                  version: 1,
                  arrowSchema: null
                }
              },
              { t: 'c', n: 'col1', v: ['val1'] },
              { t: 'c', n: 'col2', v: ['val2'] }
            ],
            {
              format: 'parquet',
              truncated: false,
              totalSize: 5000,
              totalRows: 100,
              previewRows: 50
            }
          )
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.parquet' });

      await expect.element(page.getByText('file.parquet')).toBeInTheDocument();
      // Metadata tab should be active by default showing schema info
      await expect.element(page.getByText('col1').first()).toBeInTheDocument();
      await expect.element(page.getByText('col2').first()).toBeInTheDocument();
      // Tab labels should be visible
      await expect.element(page.getByText('Metadata')).toBeInTheDocument();
      await expect
        .element(page.getByRole('tab', { name: 'Data', exact: true }))
        .toBeInTheDocument();
    });

    it('should show row count badge when parquet is truncated', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          ndjsonResponse(
            [
              {
                t: 'h',
                h: ['col1', 'col2'],
                tr: 10000,
                s: [],
                m: {
                  rowGroups: 1,
                  compressionCodecs: ['SNAPPY'],
                  compressionUniform: true,
                  hasOffsetIndex: true,
                  hasColumnIndex: true,
                  createdBy: null,
                  version: 1,
                  arrowSchema: null
                }
              },
              { t: 'c', n: 'col1', v: ['val1'] },
              { t: 'c', n: 'col2', v: ['val2'] }
            ],
            {
              format: 'parquet',
              truncated: true,
              totalSize: 50000,
              totalRows: 10000,
              previewRows: 500
            }
          )
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.parquet' });

      await expect.element(page.getByText('file.parquet')).toBeInTheDocument();
      await expect.element(page.getByText('col1').first()).toBeInTheDocument();
      await expect
        .element(page.getByText('Showing first 1 of 10,000 rows (parquet)').first())
        .toBeInTheDocument();
    });

    it('should show data table when clicking Data tab', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          ndjsonResponse(
            [
              {
                t: 'h',
                h: ['col1', 'col2'],
                tr: 100,
                s: [],
                m: {
                  rowGroups: 1,
                  compressionCodecs: ['SNAPPY'],
                  compressionUniform: true,
                  hasOffsetIndex: true,
                  hasColumnIndex: true,
                  createdBy: null,
                  version: 1,
                  arrowSchema: null
                }
              },
              { t: 'c', n: 'col1', v: ['val1'] },
              { t: 'c', n: 'col2', v: ['val2'] }
            ],
            {
              format: 'parquet',
              truncated: false,
              totalSize: 5000,
              totalRows: 100,
              previewRows: 50
            }
          )
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.parquet' });

      await expect.element(page.getByText('file.parquet')).toBeInTheDocument();

      // Click the Data tab
      await page.getByRole('tab', { name: 'Data', exact: true }).click();

      // Parquet preview table should be visible with column headers
      await expect
        .element(page.getByRole('table', { name: 'Parquet preview' }))
        .toBeInTheDocument();
      await expect.element(page.getByText('col1').first()).toBeInTheDocument();
      await expect.element(page.getByText('col2').first()).toBeInTheDocument();
    });

    it('should show blocked message when parquet is not renderable', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          ndjsonResponse(
            [
              {
                t: 'h',
                h: ['col1', 'col2'],
                tr: 100,
                s: [
                  {
                    name: 'col1',
                    type: 'string',
                    codec: 'SNAPPY',
                    compressedSize: 100,
                    uncompressedSize: 200,
                    stats: { nullCount: null, distinctCount: null, min: null, max: null }
                  },
                  {
                    name: 'col2',
                    type: 'int64',
                    codec: 'GZIP',
                    compressedSize: 50,
                    uncompressedSize: 80,
                    stats: { nullCount: null, distinctCount: null, min: null, max: null }
                  }
                ],
                m: {
                  rowGroups: 1,
                  compressionCodecs: ['SNAPPY', 'GZIP'],
                  compressionUniform: false,
                  hasOffsetIndex: true,
                  hasColumnIndex: true,
                  createdBy: null,
                  version: 1,
                  arrowSchema: null
                }
              }
            ],
            {
              format: 'parquet',
              dataBlocked: true,
              truncated: false,
              totalSize: 5000,
              totalRows: 100,
              previewRows: 50
            }
          )
        )
      );

      await render(PreviewModal, { ...defaultProps, objectKey: 'data/blocked.parquet' });

      await expect.element(page.getByText('blocked.parquet')).toBeInTheDocument();
      await expect.element(page.getByText('Preview blocked').first()).toBeInTheDocument();
    });
  });

  describe('image preview', () => {
    it('should render image preview for image content type', async () => {
      const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
      const blob = new Blob([pngBytes], { type: 'image/png' });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'image/png',
              'X-Preview-Total-Size': '8192'
            }
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'images/photo.png' });

      await expect.element(page.getByText('photo.png')).toBeInTheDocument();
      await expect.element(page.getByText(/download full/i)).toBeInTheDocument();
    });

    it('should render image preview for image/jpeg', async () => {
      const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
      const blob = new Blob([jpgBytes], { type: 'image/jpeg' });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'image/jpeg',
              'X-Preview-Total-Size': '4096'
            }
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'images/photo.jpg' });

      await expect.element(page.getByText('photo.jpg')).toBeInTheDocument();
    });
  });

  describe('PDF preview', () => {
    it('should render PDF preview for application/pdf', async () => {
      const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'X-Preview-Total-Size': '16384'
            }
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'docs/report.pdf' });

      await expect.element(page.getByText('report.pdf')).toBeInTheDocument();
      await expect.element(page.getByText(/download full/i)).toBeInTheDocument();
    });
  });

  describe('fallback preview', () => {
    it.each([
      ['archive.rar', 'application/octet-stream'],
      ['ARCHIVE.RAR', 'binary/octet-stream'],
      ['archive', 'application/vnd.rar'],
      ['archive', 'application/x-rar-compressed'],
      ['archive', 'application/x-rar']
    ])('should show the RAR fallback for %s (%s)', async (objectKey, contentType) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            mockFetchResponse(new Uint8Array([0x52, 0x61, 0x72, 0x21]), { contentType })
          )
      );
      await render(PreviewModal, { ...defaultProps, objectKey });

      await expect.element(page.getByText('RAR archives are not supported.')).toBeInTheDocument();
      await expect
        .element(page.getByRole('button', { name: /download full/i }))
        .toBeInTheDocument();
      await expect
        .element(
          page.getByText(
            'This file appears to contain binary data and cannot be displayed as text.'
          )
        )
        .not.toBeInTheDocument();
    });

    it('should show the unsupported warning for 7zip files', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockFetchResponse(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf]), {
            contentType: 'application/x-compressed'
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'archive.7z' });

      await expect.element(page.getByText('7zip archives are not supported.')).toBeInTheDocument();
      await expect
        .element(
          page.getByText(
            'This file appears to contain binary data and cannot be displayed as text.'
          )
        )
        .not.toBeInTheDocument();
    });

    it.each([
      ['data/events.avro', 'application/avro'],
      ['logs/app.log.gz', 'application/gzip'],
      ['reports/q3.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      ['archive.zip', 'application/zip']
    ])(
      'should render the binary fallback when X-Preview-Renderable is false (%s)',
      async (objectKey, contentType) => {
        vi.stubGlobal(
          'fetch',
          vi
            .fn()
            .mockResolvedValue(
              mockFetchResponse(null, { contentType, renderable: false, totalSize: 4096 })
            )
        );
        await render(PreviewModal, { ...defaultProps, objectKey });

        await expect
          .element(
            page.getByText(
              'This file appears to contain binary data and cannot be displayed as text.'
            )
          )
          .toBeInTheDocument();
        await expect.element(page.getByTestId('editor-readonly-notice')).not.toBeInTheDocument();
        await expect.element(page.getByRole('application')).not.toBeInTheDocument();
      }
    );

    it('should render fallback for binary content that fails UTF-8 decode', async () => {
      // Create bytes that are invalid UTF-8 (not a CSV/TSV extension)
      const binaryBytes = new Uint8Array([0x80, 0x81, 0x82, 0x83, 0xff, 0xfe, 0xfd]);
      const blob = new Blob([binaryBytes]);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Preview-Format': 'raw',
              'X-Preview-Truncated': 'false',
              'X-Preview-Total-Size': '7',
              'X-Preview-Bytes': '7'
            }
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.bin' });

      await expect
        .element(
          page.getByText(
            'This file appears to contain binary data and cannot be displayed as text.'
          )
        )
        .toBeInTheDocument();
      await expect.element(page.getByRole('application')).not.toBeInTheDocument();
    });
  });

  describe('error state', () => {
    it('should show error when fetch fails', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByRole('alert')).toBeInTheDocument();
    });

    it.each([
      [403, '{}', 'You do not have permission to preview this file.'],
      [404, '{}', 'The file could not be found.'],
      [500, JSON.stringify({ message: 'Storage error: SlowDown' }), 'An error occurred']
    ])('should show a readable message for a %i response', async (status, body, text) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByRole('alert')).toMatchTextContent(text);
    });

    it('should report a failed full download with a translated message', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(mockFetchResponse('Hello', { truncated: true, totalSize: 99 }))
          .mockResolvedValueOnce(new Response('{"message":"Access Denied"}', { status: 403 }))
      );
      await render(PreviewModal, defaultProps);

      await page.getByRole('button', { name: 'Download full file' }).click();

      await expect
        .poll(() => toasts.map((t) => t.message))
        .toContain('Access denied. You do not have permission to download this file.');
    });
  });

  describe('editing safeguards', () => {
    const saveButton = () => page.getByRole('button', { name: 'Save', exact: true });

    it('offers saving for complete UTF-8 content with an ETag', async () => {
      fetchMock.mockResolvedValue(mockFetchResponse('Hello world', { etag: '"e1"' }));
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('Hello world')).toBeInTheDocument();
      await expect.element(saveButton()).toBeInTheDocument();
      await expect.element(page.getByTestId('editor-readonly-notice')).not.toBeInTheDocument();
    });

    it('makes truncated content read-only even below the edit limit', async () => {
      fetchMock.mockResolvedValue(
        mockFetchResponse('Partial content', {
          truncated: true,
          totalSize: 50000,
          previewBytes: 1024,
          etag: '"e1"'
        })
      );
      await render(PreviewModal, defaultProps);

      await expect
        .element(page.getByText(/only the beginning of this file was loaded/i))
        .toBeInTheDocument();
      await expect.element(saveButton()).not.toBeInTheDocument();
    });

    it('makes UTF-16 content read-only', async () => {
      const bytes = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
      fetchMock.mockResolvedValue(
        mockFetchResponse(new Blob([bytes]), { totalSize: 6, previewBytes: 6, etag: '"e1"' })
      );
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText(/is not UTF-8 text/i)).toBeInTheDocument();
      await expect.element(saveButton()).not.toBeInTheDocument();
    });

    it('makes content without an ETag read-only', async () => {
      fetchMock.mockResolvedValue(mockFetchResponse('Hello world'));
      await render(PreviewModal, defaultProps);

      await expect
        .element(page.getByText(/version of this file could not be determined/i))
        .toBeInTheDocument();
      await expect.element(saveButton()).not.toBeInTheDocument();
    });
  });

  describe('UTF-16 BOM detection', () => {
    it('should decode UTF-16 LE BOM content', async () => {
      // UTF-16 LE BOM (0xFF 0xFE) followed by "Hi" in UTF-16 LE
      const bytes = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
      const blob = new Blob([bytes]);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain',
              'X-Preview-Format': 'text',
              'X-Preview-Truncated': 'false',
              'X-Preview-Total-Size': '6',
              'X-Preview-Bytes': '6'
            }
          })
        )
      );
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('Hi', { exact: true })).toBeInTheDocument();
    });

    it('should decode UTF-16 BE BOM content', async () => {
      // UTF-16 BE BOM (0xFE 0xFF) followed by "OK" in UTF-16 BE
      const bytes = new Uint8Array([0xfe, 0xff, 0x00, 0x4f, 0x00, 0x4b]);
      const blob = new Blob([bytes]);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain',
              'X-Preview-Format': 'text',
              'X-Preview-Truncated': 'false',
              'X-Preview-Total-Size': '6',
              'X-Preview-Bytes': '6'
            }
          })
        )
      );
      await render(PreviewModal, defaultProps);

      await expect.element(page.getByText('OK')).toBeInTheDocument();
    });
  });

  describe('Windows-1252 fallback for CSV', () => {
    it('should decode CSV with Windows-1252 when UTF-8 fails', async () => {
      // Create bytes with 0xe4 (ä in Windows-1252) which is invalid as standalone UTF-8
      const bytes = new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0xe4]); // "Name\nä"
      const blob = new Blob([bytes]);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'text/csv',
              'X-Preview-Format': 'text',
              'X-Preview-Truncated': 'false',
              'X-Preview-Total-Size': '6',
              'X-Preview-Bytes': '6'
            }
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.csv' });

      // Should still show the filename (the content is decoded as Windows-1252)
      await expect.element(page.getByText('file.csv')).toBeInTheDocument();
    });

    it('should decode TSV with Windows-1252 when UTF-8 fails', async () => {
      const bytes = new Uint8Array([0x41, 0x09, 0x42, 0x0a, 0xe4, 0x09, 0xfc]); // "A\tB\nä\tü"
      const blob = new Blob([bytes]);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain',
              'X-Preview-Format': 'text',
              'X-Preview-Truncated': 'false',
              'X-Preview-Total-Size': '7',
              'X-Preview-Bytes': '7'
            }
          })
        )
      );
      await render(PreviewModal, { ...defaultProps, objectKey: 'data/file.tsv' });

      await expect.element(page.getByText('file.tsv')).toBeInTheDocument();
    });
  });

  describe('accessibility', () => {
    it('should have a dialog role', async () => {
      await render(PreviewModal, defaultProps);
      await expect.element(page.getByRole('dialog')).toBeInTheDocument();
    });

    it('should have aria-label on close button', async () => {
      await render(PreviewModal, defaultProps);
      const closeBtn = page.getByRole('button', { name: /close/i });
      await expect.element(closeBtn).toBeInTheDocument();
    });
  });

  describe('edge cases', () => {
    it('should handle null objectKey', async () => {
      await render(PreviewModal, { ...defaultProps, objectKey: null });
      await expect.element(page.getByRole('dialog')).toBeInTheDocument();
    });

    it('should handle deeply nested object key', async () => {
      await render(PreviewModal, {
        ...defaultProps,
        objectKey: 'a/b/c/d/e/f/deeply-nested-file.json'
      });
      await expect.element(page.getByText('deeply-nested-file.json')).toBeInTheDocument();
    });

    it('should handle object key with special characters', async () => {
      await render(PreviewModal, {
        ...defaultProps,
        objectKey: 'data/file (copy).txt'
      });
      await expect.element(page.getByText('file (copy).txt')).toBeInTheDocument();
    });
  });
});
