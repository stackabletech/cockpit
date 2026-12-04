// Shared by the multipart upload endpoints under /api/storage/upload/multipart.

import { storageMultipartUploadsTotal } from '$lib/server/metrics.js';

type MultipartOperation = 'create' | 'complete' | 'abort';

/** Runs `fn` and counts it in `storage_multipart_uploads_total` by its outcome. */
export async function countMultipartOperation<T>(
  operation: MultipartOperation,
  fn: () => Promise<T>
): Promise<T> {
  try {
    const result = await fn();
    storageMultipartUploadsTotal.inc({ operation, outcome: 'success' });
    return result;
  } catch (err) {
    storageMultipartUploadsTotal.inc({ operation, outcome: 'error' });
    throw err;
  }
}
