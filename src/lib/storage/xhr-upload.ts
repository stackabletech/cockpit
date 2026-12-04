/**
 * Sends an upload request with XMLHttpRequest, because fetch has no upload
 * progress events without `duplex: 'half'`, which Firefox does not support.
 */

import { STORAGE_CONNECTION_ID_HEADER } from '$lib/storage/connection-id-header.js';
import { StorageError } from '$lib/storage/errors.js';
import { errorCodeFor } from '$lib/storage/storage-fetch.js';

export interface XhrUploadRequest {
  method: 'POST' | 'PUT';
  url: string;
  body: Blob;
  connectionId: string;
  /**
   * Required: SvelteKit's Node adapter drops the body of a request without a
   * Content-Type, and a `Blob` from `File.slice()` has no type to send.
   */
  contentType: string;
  /** Called with the bytes of `body` sent so far. */
  onProgress: (loaded: number) => void;
  signal?: AbortSignal;
}

/** Message of the error an aborted upload rejects with. */
export const UPLOAD_ABORTED = 'Upload aborted';

/**
 * Sends `body` and resolves with the response text on 2xx. Rejects with a
 * `StorageError`: `server_error` for network failures and 5xx, the mapped code
 * for other statuses, and `unknown` with message {@link UPLOAD_ABORTED} when
 * `signal` aborts.
 */
export function sendWithProgress(request: XhrUploadRequest): Promise<string> {
  const { signal } = request;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new StorageError('unknown', UPLOAD_ABORTED));
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    xhr.addEventListener('loadend', () => signal?.removeEventListener('abort', onAbort));

    xhr.upload.addEventListener('progress', (e) => request.onProgress(e.loaded));

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.responseText);
        return;
      }
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // Not a JSON error body, e.g. a proxy's error page.
      }
      const code = errorCodeFor(xhr.status, body);
      reject(new StorageError(code, `Upload failed with status ${xhr.status}`));
    });
    xhr.addEventListener('error', () => {
      reject(new StorageError('server_error', 'Network error during upload'));
    });
    xhr.addEventListener('abort', () => {
      reject(new StorageError('unknown', UPLOAD_ABORTED));
    });

    xhr.open(request.method, request.url);
    xhr.setRequestHeader('Content-Type', request.contentType);
    xhr.setRequestHeader(STORAGE_CONNECTION_ID_HEADER, request.connectionId);
    xhr.send(request.body);
  });
}
