import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { StorageError } from '$lib/storage/errors.js';
import { MULTIPART_PART_SIZE } from '$lib/storage/multipart.js';

const { mockSend } = vi.hoisted(() => ({ mockSend: vi.fn() }));
vi.mock('$lib/storage/xhr-upload.js', () => ({
  UPLOAD_ABORTED: 'Upload aborted',
  sendWithProgress: mockSend
}));

import { uploadMultipart } from './multipart-upload.js';

/** Two full parts and a 10-byte last part. */
const FILE_SIZE = 2 * MULTIPART_PART_SIZE + 10;

function makeFile() {
  return new File([new Uint8Array(FILE_SIZE)], 'big.bin', { type: 'image/png' });
}

type SendRequest = { url: string; body: Blob; onProgress: (n: number) => void };

function partNumberOf(request: SendRequest): number {
  return Number(new URL(request.url, 'http://x').searchParams.get('partNumber'));
}

/** Answers every part with an ETag after reporting it fully sent. */
function partsSucceed() {
  mockSend.mockImplementation((request: SendRequest) => {
    request.onProgress(request.body.size);
    return Promise.resolve(JSON.stringify({ etag: `"etag-${partNumberOf(request)}"` }));
  });
}

let fetchMock: Mock<(url: string, init?: RequestInit) => Promise<Response>>;

function fetchCalls(): { url: string; method: string; body?: string }[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url,
    method: init?.method ?? 'GET',
    body: init?.body as string | undefined
  }));
}

function upload(overrides: Partial<Parameters<typeof uploadMultipart>[0]> = {}) {
  return uploadMultipart({
    bucket: 'b1',
    key: 'dir/big.bin',
    file: makeFile(),
    connectionId: 'conn-1',
    onProgress: vi.fn(),
    wait: () => Promise.resolve(),
    ...overrides
  });
}

describe('uploadMultipart', () => {
  beforeEach(() => {
    mockSend.mockReset();
    fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>((url) =>
      Promise.resolve(
        url.startsWith('/api/storage/upload/multipart?') && !url.includes('uploadId')
          ? Response.json({ uploadId: 'u/1' }, { status: 201 })
          : new Response(null, { status: 201 })
      )
    );
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('creates the upload, sends every part and completes with all ETags', async () => {
    partsSucceed();
    const onProgress = vi.fn();

    await upload({ onProgress });

    const [create, complete] = fetchCalls();
    expect(create).toMatchObject({
      url: '/api/storage/upload/multipart?bucket=b1&key=dir%2Fbig.bin',
      method: 'POST'
    });
    expect(complete.url).toBe(
      '/api/storage/upload/multipart/complete?bucket=b1&key=dir%2Fbig.bin&uploadId=u%2F1'
    );
    const { parts } = JSON.parse(complete.body!) as { parts: { partNumber: number }[] };
    expect(parts.map((p) => p.partNumber).sort()).toEqual([1, 2, 3]);

    const sizes = (mockSend.mock.calls as [SendRequest][])
      .map(([request]) => [partNumberOf(request), request.body.size])
      .sort(([a], [b]) => a - b);
    expect(sizes).toEqual([
      [1, MULTIPART_PART_SIZE],
      [2, MULTIPART_PART_SIZE],
      [3, 10]
    ]);
    // Without a Content-Type, SvelteKit's Node adapter drops the body.
    for (const [request] of mockSend.mock.calls as [{ contentType: string }][]) {
      expect(request.contentType).toBe('application/octet-stream');
    }
    expect(onProgress).toHaveBeenLastCalledWith(FILE_SIZE);
  });

  it('retries a part after a server error', async () => {
    partsSucceed();
    mockSend.mockRejectedValueOnce(new StorageError('server_error', 'Network error'));

    await upload();

    expect(mockSend).toHaveBeenCalledTimes(4);
    expect(fetchCalls().map((c) => c.method)).toEqual(['POST', 'POST']);
  });

  it('aborts the upload when a part fails for good', async () => {
    partsSucceed();
    mockSend.mockRejectedValueOnce(new StorageError('access_denied', 'Upload failed'));

    await expect(upload()).rejects.toMatchObject({ code: 'access_denied' });

    const calls = fetchCalls();
    expect(calls.map((c) => c.method)).toEqual(['POST', 'DELETE']);
    expect(calls[1].url).toBe(
      '/api/storage/upload/multipart?bucket=b1&key=dir%2Fbig.bin&uploadId=u%2F1'
    );
  });

  it('gives up on a part after two retries', async () => {
    mockSend.mockRejectedValue(new StorageError('server_error', 'Network error'));

    await expect(upload()).rejects.toMatchObject({ code: 'server_error' });

    const tries = mockSend.mock.calls.filter(([request]) => partNumberOf(request) === 1);
    expect(tries).toHaveLength(3);
    expect(fetchCalls().at(-1)?.method).toBe('DELETE');
  });

  it('aborts the upload when the caller stops it', async () => {
    const controller = new AbortController();
    mockSend.mockImplementation(({ signal }: { signal: AbortSignal }) => {
      controller.abort();
      return Promise.reject(
        new StorageError('unknown', signal.aborted ? 'Upload aborted' : 'not aborted')
      );
    });

    await expect(upload({ signal: controller.signal })).rejects.toMatchObject({
      message: 'Upload aborted'
    });
    expect(fetchCalls().map((c) => c.method)).toEqual(['POST', 'DELETE']);
  });

  it('keeps at most three parts in flight', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mockSend.mockImplementation(async (request: SendRequest) => {
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return JSON.stringify({ etag: `"etag-${partNumberOf(request)}"` });
    });

    await upload({ file: new File([new Uint8Array(5 * MULTIPART_PART_SIZE)], 'big.bin') });

    expect(mockSend).toHaveBeenCalledTimes(5);
    expect(maxInFlight).toBe(3);
  });

  it('retries completing the upload after a server error', async () => {
    partsSucceed();
    const succeed = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      url.includes('/complete') && fetchMock.mock.calls.length === 2
        ? Promise.resolve(Response.json({ message: 'Gateway Timeout' }, { status: 504 }))
        : succeed(url, init)
    );

    await upload();

    expect(fetchCalls().map((c) => c.url.split('?')[0])).toEqual([
      '/api/storage/upload/multipart',
      '/api/storage/upload/multipart/complete',
      '/api/storage/upload/multipart/complete'
    ]);
  });

  it.each([
    [FILE_SIZE, 'resolves', ['POST', 'POST', 'POST', 'HEAD']],
    [FILE_SIZE - 1, 'rejects', ['POST', 'POST', 'POST', 'HEAD', 'DELETE']]
  ])(
    'when a retried complete finds no upload, checks the stored size (%i bytes: %s)',
    async (storedSize, outcome, methods) => {
      partsSucceed();
      const succeed = fetchMock.getMockImplementation()!;
      let completes = 0;
      fetchMock.mockImplementation((url, init) => {
        if (url.includes('/complete')) {
          // The first complete lands at S3 but its response is lost.
          return Promise.resolve(
            ++completes === 1
              ? Response.json({ message: 'Gateway Timeout' }, { status: 504 })
              : Response.json({ message: 'Not found' }, { status: 404 })
          );
        }
        if (init?.method === 'HEAD') {
          return Promise.resolve(
            new Response(null, { headers: { 'Content-Length': String(storedSize) } })
          );
        }
        return succeed(url, init);
      });

      const result = upload();
      if (outcome === 'resolves') await expect(result).resolves.toBeUndefined();
      else await expect(result).rejects.toMatchObject({ code: 'not_found' });

      const calls = fetchCalls();
      expect(calls.map((c) => c.method)).toEqual(methods);
      expect(calls[3].url).toBe('/api/storage/download?bucket=b1&key=dir%2Fbig.bin');
    }
  );

  it('keeps at most four parts in flight across uploads', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mockSend.mockImplementation(async (request: SendRequest) => {
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return JSON.stringify({ etag: `"etag-${partNumberOf(request)}"` });
    });
    const file = () => new File([new Uint8Array(3 * MULTIPART_PART_SIZE)], 'big.bin');

    await Promise.all([upload({ file: file() }), upload({ file: file() })]);

    expect(mockSend).toHaveBeenCalledTimes(6);
    expect(maxInFlight).toBe(4);
  });

  it('aborts the upload when completing it fails for good', async () => {
    partsSucceed();
    const succeed = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      url.includes('/complete')
        ? Promise.reject(new TypeError('Failed to fetch'))
        : succeed(url, init)
    );

    await expect(upload()).rejects.toMatchObject({ code: 'server_error' });

    expect(fetchCalls().map((c) => c.method)).toEqual(['POST', 'POST', 'POST', 'POST', 'DELETE']);
  });

  it('sends no part and no abort when creating the upload fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(upload()).rejects.toBeInstanceOf(StorageError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
  });
});
