import { describe, it, expect, vi, beforeEach } from 'vitest';
import { register } from '$lib/server/metrics.js';

const mockProvider = { createMultipartUpload: vi.fn(), abortMultipartUpload: vi.fn() };
vi.mock('$lib/server/storage/utils.js', () => ({
  getProvider: () => mockProvider
}));

import { DELETE, POST } from './+server.js';

function mockEvent(params: string, headers: Record<string, string> = {}) {
  return {
    url: new URL(`http://localhost/api/storage/upload/multipart?${params}`),
    route: { id: '/(app)/api/storage/upload/multipart' },
    request: { headers: new Headers(headers) },
    locals: {
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
      storageConfig: { type: 's3', region: { name: 'us-east-1' } }
    }
  } as unknown as Parameters<typeof POST>[0];
}

async function counterValue(operation: string, outcome: string): Promise<number> {
  const metric = await register.getSingleMetric('storage_multipart_uploads_total')!.get();
  return (
    metric.values.find((v) => v.labels.operation === operation && v.labels.outcome === outcome)
      ?.value ?? 0
  );
}

describe('POST /api/storage/upload/multipart', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates the upload with the base content type and answers its id', async () => {
    mockProvider.createMultipartUpload.mockResolvedValue('upload-1');
    const before = await counterValue('create', 'success');

    const res = await POST(
      mockEvent('bucket=b1&key=dir/big.bin', { 'Content-Type': 'image/png; charset=binary' })
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ uploadId: 'upload-1' });
    expect(mockProvider.createMultipartUpload).toHaveBeenCalledWith('dir/big.bin', 'image/png');
    expect(await counterValue('create', 'success')).toBe(before + 1);
  });

  it('counts a failed creation and rethrows', async () => {
    mockProvider.createMultipartUpload.mockRejectedValue(new Error('S3 down'));
    const before = await counterValue('create', 'error');

    await expect(POST(mockEvent('bucket=b1&key=big.bin'))).rejects.toThrow();
    expect(await counterValue('create', 'error')).toBe(before + 1);
  });
});

describe('DELETE /api/storage/upload/multipart', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('aborts the upload and answers 204', async () => {
    mockProvider.abortMultipartUpload.mockResolvedValue(undefined);

    const res = await DELETE(mockEvent('bucket=b1&key=big.bin&uploadId=upload-1'));

    expect(res.status).toBe(204);
    expect(mockProvider.abortMultipartUpload).toHaveBeenCalledWith('big.bin', 'upload-1');
  });

  it('throws 400 without an upload id', async () => {
    await expect(DELETE(mockEvent('bucket=b1&key=big.bin'))).rejects.toMatchObject({
      status: 400
    });
    expect(mockProvider.abortMultipartUpload).not.toHaveBeenCalled();
  });
});
