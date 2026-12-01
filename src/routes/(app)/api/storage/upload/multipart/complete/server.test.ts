import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockProvider = { completeMultipartUpload: vi.fn() };
vi.mock('$lib/server/storage/utils.js', () => ({
  getProvider: () => mockProvider
}));

import { POST } from './+server.js';

function mockEvent(body: unknown) {
  return {
    url: new URL(
      'http://localhost/api/storage/upload/multipart/complete?bucket=b1&key=big.bin&uploadId=u1'
    ),
    request: { headers: new Headers(), json: () => Promise.resolve(body) },
    locals: {
      logger: { info: vi.fn() },
      storageConfig: { type: 's3', region: { name: 'us-east-1' } }
    }
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/storage/upload/multipart/complete', () => {
  beforeEach(() => vi.clearAllMocks());

  it('completes the upload with the given parts', async () => {
    mockProvider.completeMultipartUpload.mockResolvedValue(undefined);
    const parts = [
      { partNumber: 2, etag: '"b"' },
      { partNumber: 1, etag: '"a"' }
    ];

    const res = await POST(mockEvent({ parts }));

    expect(res.status).toBe(201);
    expect(mockProvider.completeMultipartUpload).toHaveBeenCalledWith('big.bin', 'u1', parts);
  });

  it.each([
    ['no body', null],
    ['no parts', { parts: [] }],
    ['an invalid part number', { parts: [{ partNumber: 0, etag: '"a"' }] }],
    ['an empty ETag', { parts: [{ partNumber: 1, etag: '' }] }]
  ])('throws 400 for %s', async (_, body) => {
    await expect(POST(mockEvent(body))).rejects.toMatchObject({ status: 400 });
    expect(mockProvider.completeMultipartUpload).not.toHaveBeenCalled();
  });
});
