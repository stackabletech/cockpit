import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MAX_UPLOAD_FILE_SIZE, MULTIPART_PART_SIZE } from '$lib/storage/multipart.js';

const { mockSend, mockMultipart } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockMultipart: vi.fn()
}));
vi.mock('$lib/storage/xhr-upload.js', () => ({ sendWithProgress: mockSend }));
vi.mock('$lib/storage/multipart-upload.js', () => ({ uploadMultipart: mockMultipart }));

import { uploadFile } from './upload.js';

function fileOfSize(size: number) {
  return { name: 'f.bin', type: '', size } as File;
}

describe('uploadFile', () => {
  beforeEach(() => {
    mockSend.mockReset().mockResolvedValue('');
    mockMultipart.mockReset().mockResolvedValue(undefined);
  });

  it('sends a file of up to one part in a single request', async () => {
    const file = fileOfSize(MULTIPART_PART_SIZE);
    const onProgress = vi.fn();
    mockSend.mockImplementation(({ onProgress: report }: { onProgress: (n: number) => void }) => {
      report(MULTIPART_PART_SIZE);
      return Promise.resolve('');
    });

    await uploadFile('b1', 'dir/f.bin', file, onProgress, 'conn-1');

    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: '/api/storage/upload?bucket=b1&key=dir%2Ff.bin',
        body: file,
        contentType: 'application/octet-stream',
        connectionId: 'conn-1'
      })
    );
    expect(mockMultipart).not.toHaveBeenCalled();
    // 100 % only after the request finished.
    expect(onProgress.mock.calls.map(([pct]) => pct)).toEqual([99, 100]);
  });

  it('uses a multipart upload above one part', async () => {
    await uploadFile('b1', 'f.bin', fileOfSize(MULTIPART_PART_SIZE + 1), vi.fn(), 'conn-1');

    expect(mockMultipart).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: 'b1', key: 'f.bin', connectionId: 'conn-1' })
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('rejects a file above the maximum upload size before sending anything', async () => {
    await expect(
      uploadFile('b1', 'f.bin', fileOfSize(MAX_UPLOAD_FILE_SIZE + 1), vi.fn(), 'conn-1')
    ).rejects.toMatchObject({ code: 'exceeds_upload_limit' });
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockMultipart).not.toHaveBeenCalled();
  });
});
