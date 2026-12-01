/**
 * Client-side utilities for uploading a single file to S3 via the server proxy.
 *
 * Strategy:
 * - `checkObjectExists` performs a lightweight HEAD request against the download
 *   endpoint to check whether an object with the target key already exists.
 * - `uploadFile` sends files up to one part (`MULTIPART_PART_SIZE`) as the raw
 *   body of a single request, which the server streams to S3. Larger files go
 *   through a multipart upload driven by the client (`multipart-upload.ts`),
 *   one part per request, so no request exceeds the server's body size limit.
 * - Both use XMLHttpRequest for byte-level progress (`xhr-upload.ts`).
 * - The active connection UUID is passed via the `x-storage-connection-id` header.
 */

import { StorageError } from '$lib/storage/errors.js';
import { MAX_UPLOAD_FILE_SIZE, MULTIPART_PART_SIZE } from '$lib/storage/multipart.js';
import { uploadMultipart } from '$lib/storage/multipart-upload.js';
import { createStorageFetch } from '$lib/storage/storage-fetch.js';
import { sendWithProgress } from '$lib/storage/xhr-upload.js';

/**
 * Check whether an object with the given key already exists in the bucket.
 *
 * Uses a HEAD request to the download endpoint (which calls HeadObject internally)
 * so no object body is transferred. Returns `true` if the object exists, `false`
 * if it does not. Throws on any other failure (`StorageError` for auth or server
 * errors, the fetch error for network failures); callers must not treat that as
 * "does not exist".
 */
export async function checkObjectExists(
  bucket: string,
  key: string,
  connectionId: string
): Promise<boolean> {
  const fetch_ = createStorageFetch(() => connectionId);
  try {
    // storageFetch throws on any non-2xx response, so reaching here means it exists.
    await fetch_(
      `/api/storage/download?bucket=${encodeURIComponent(bucket)}&key=${encodeURIComponent(key)}`,
      { method: 'HEAD' }
    );
    return true;
  } catch (err) {
    if (err instanceof StorageError && err.code === 'not_found') return false;
    throw err;
  }
}

/**
 * Upload a single file to the given bucket + key.
 *
 * @param onProgress - Called with a progress percentage (0–100) during upload.
 * @param signal - Aborts the upload.
 * @throws {StorageError} on failure; `exceeds_upload_limit` above
 *   `MAX_UPLOAD_FILE_SIZE`, before anything is sent.
 */
export async function uploadFile(
  bucket: string,
  key: string,
  file: File,
  onProgress: (pct: number) => void,
  connectionId: string,
  signal?: AbortSignal
): Promise<void> {
  if (file.size > MAX_UPLOAD_FILE_SIZE) {
    throw new StorageError('exceeds_upload_limit', `File exceeds ${MAX_UPLOAD_FILE_SIZE} bytes`);
  }
  const reportBytes = (loaded: number) => {
    // 100 % only once the upload has finished, including the complete call.
    if (file.size > 0) onProgress(Math.min(99, Math.round((loaded / file.size) * 100)));
  };

  if (file.size > MULTIPART_PART_SIZE) {
    await uploadMultipart({ bucket, key, file, connectionId, onProgress: reportBytes, signal });
  } else {
    await sendWithProgress({
      method: 'POST',
      url: `/api/storage/upload?bucket=${encodeURIComponent(bucket)}&key=${encodeURIComponent(key)}`,
      body: file,
      contentType: file.type || 'application/octet-stream',
      connectionId,
      onProgress: reportBytes,
      signal
    });
  }
  onProgress(100);
}
