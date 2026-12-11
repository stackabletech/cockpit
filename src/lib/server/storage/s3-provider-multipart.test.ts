import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';

vi.mock('$lib/server/logging', () => import('$lib/test-utils/mock-logger.js'));

// Mock createS3Client — we inject a fake client directly so this is never called
vi.mock('./s3-client.js', () => ({
  createS3Client: vi.fn().mockReturnValue({ send: vi.fn() })
}));

import { S3StorageProvider } from './s3-provider.js';

function makeProvider() {
  const send = vi.fn();
  const client = { send } as unknown as S3Client;
  const config = {
    type: 's3' as const,
    host: 'minio.example.com',
    accessStyle: 'Path' as const,
    region: { name: 'us-east-1' },
    bucket: 'test-bucket'
  };
  return { provider: new S3StorageProvider(config, client), send };
}

describe('S3StorageProvider client-driven multipart upload', () => {
  let provider: S3StorageProvider;
  let send: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ({ provider, send } = makeProvider());
  });

  it('creates an upload with the content type and returns its id', async () => {
    send.mockResolvedValueOnce({ UploadId: 'upload-1' });

    expect(await provider.createMultipartUpload('dir/big.bin', 'image/png')).toBe('upload-1');
    expect(send.mock.calls[0][0].constructor.name).toBe('CreateMultipartUploadCommand');
    expect(send.mock.calls[0][0].input).toEqual({
      Bucket: 'test-bucket',
      Key: 'dir/big.bin',
      ContentType: 'image/png'
    });
  });

  it('answers 502 when S3 returns no upload id', async () => {
    send.mockResolvedValueOnce({});

    await expect(provider.createMultipartUpload('big.bin', 'text/plain')).rejects.toMatchObject({
      status: 502
    });
  });

  it('uploads a part with its length and returns the ETag', async () => {
    send.mockResolvedValueOnce({ ETag: '"etag-2"' });
    const body = Buffer.from('part data');

    expect(await provider.uploadPart('big.bin', 'upload-1', 2, body)).toBe('"etag-2"');
    expect(send.mock.calls[0][0].constructor.name).toBe('UploadPartCommand');
    expect(send.mock.calls[0][0].input).toEqual({
      Bucket: 'test-bucket',
      Key: 'big.bin',
      UploadId: 'upload-1',
      PartNumber: 2,
      Body: body,
      ContentLength: body.length
    });
  });

  it('completes with the parts sorted by part number', async () => {
    send.mockResolvedValueOnce({});

    await provider.completeMultipartUpload('big.bin', 'upload-1', [
      { partNumber: 2, etag: '"b"' },
      { partNumber: 1, etag: '"a"' }
    ]);

    expect(send.mock.calls[0][0].constructor.name).toBe('CompleteMultipartUploadCommand');
    expect(send.mock.calls[0][0].input).toEqual({
      Bucket: 'test-bucket',
      Key: 'big.bin',
      UploadId: 'upload-1',
      MultipartUpload: {
        Parts: [
          { PartNumber: 1, ETag: '"a"' },
          { PartNumber: 2, ETag: '"b"' }
        ]
      }
    });
  });

  it('aborts an upload', async () => {
    send.mockResolvedValueOnce({});

    await provider.abortMultipartUpload('big.bin', 'upload-1');

    expect(send.mock.calls[0][0].constructor.name).toBe('AbortMultipartUploadCommand');
    expect(send.mock.calls[0][0].input).toEqual({
      Bucket: 'test-bucket',
      Key: 'big.bin',
      UploadId: 'upload-1'
    });
  });
});
