import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MULTIPART_PART_SIZE } from '$lib/storage/multipart.js';

const mockProvider = { uploadPart: vi.fn() };
vi.mock('$lib/server/storage/utils.js', () => ({
  getProvider: () => mockProvider
}));

import { PUT } from './+server.js';

function mockEvent(partNumber: string, body: Uint8Array, contentLength = String(body.length)) {
  const arrayBuffer = vi.fn().mockResolvedValue(body.buffer);
  return {
    event: {
      url: new URL(
        `http://localhost/api/storage/upload/multipart/part?bucket=b1&key=big.bin&uploadId=u1&partNumber=${partNumber}`
      ),
      request: { headers: new Headers({ 'Content-Length': contentLength }), arrayBuffer },
      locals: {
        logger: { debug: vi.fn() },
        storageConfig: { type: 's3', region: { name: 'us-east-1' } }
      }
    } as unknown as Parameters<typeof PUT>[0],
    arrayBuffer
  };
}

describe('PUT /api/storage/upload/multipart/part', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stores the part and answers its ETag', async () => {
    mockProvider.uploadPart.mockResolvedValue('"etag-3"');
    const { event } = mockEvent('3', new Uint8Array([1, 2, 3]));

    const res = await PUT(event);

    expect(await res.json()).toEqual({ etag: '"etag-3"' });
    expect(mockProvider.uploadPart).toHaveBeenCalledWith(
      'big.bin',
      'u1',
      3,
      Buffer.from([1, 2, 3])
    );
  });

  it.each(['0', '10001', '1.5', ''])('throws 400 for part number "%s"', async (partNumber) => {
    const { event } = mockEvent(partNumber, new Uint8Array([1]));
    await expect(PUT(event)).rejects.toMatchObject({ status: 400 });
  });

  it('throws 411 without a Content-Length', async () => {
    const { event } = mockEvent('1', new Uint8Array([1]), '');
    await expect(PUT(event)).rejects.toMatchObject({ status: 411 });
  });

  it('throws 400 when the body is shorter than its Content-Length', async () => {
    // SvelteKit's Node adapter passes no body for a request without a Content-Type.
    const { event } = mockEvent('1', new Uint8Array(0), '3');

    await expect(PUT(event)).rejects.toMatchObject({ status: 400 });
    expect(mockProvider.uploadPart).not.toHaveBeenCalled();
  });

  it('throws 413 for a part above the part size without reading it', async () => {
    const { event, arrayBuffer } = mockEvent(
      '1',
      new Uint8Array(1),
      String(MULTIPART_PART_SIZE + 1)
    );

    await expect(PUT(event)).rejects.toMatchObject({ status: 413 });
    expect(arrayBuffer).not.toHaveBeenCalled();
  });
});
