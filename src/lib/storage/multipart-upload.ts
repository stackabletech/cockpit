/**
 * Client-driven multipart upload through the server proxy.
 *
 * The file is split into parts of `MULTIPART_PART_SIZE`, each sent in its own
 * request, so no request comes near the server's body size limit or request
 * timeout. A failed part is retried; when the upload fails or is aborted, the
 * multipart upload is aborted so S3 discards the parts.
 */

import { StorageError } from '$lib/storage/errors.js';
import { MULTIPART_PART_SIZE, type UploadedPart } from '$lib/storage/multipart.js';
import { createStorageFetch } from '$lib/storage/storage-fetch.js';
import { sendWithProgress, UPLOAD_ABORTED } from '$lib/storage/xhr-upload.js';

/** Parts of one file uploaded in parallel. */
const PART_CONCURRENCY = 3;

/**
 * Parts in flight across all files (the upload modal runs several at once,
 * `PUBLIC_STACKABLE_COCKPIT_UPLOAD_CONCURRENCY`). Browsers open at most six
 * HTTP/1.1 connections per host; this leaves room for listings and previews.
 */
const MAX_PARTS_IN_FLIGHT = 4;

let partsInFlight = 0;
const waitingForSlot: (() => void)[] = [];

async function withPartSlot<T>(send: () => Promise<T>): Promise<T> {
  while (partsInFlight >= MAX_PARTS_IN_FLIGHT) {
    await new Promise<void>((resolve) => waitingForSlot.push(resolve));
  }
  partsInFlight++;
  try {
    return await send();
  } finally {
    partsInFlight--;
    waitingForSlot.shift()?.();
  }
}

/** Retries of a part or of completing the upload after a network error or a 5xx response. */
const RETRIES = 2;

/** Delay before the first retry; doubles for each further one. */
const RETRY_DELAY_MS = 500;

export interface MultipartUploadOptions {
  bucket: string;
  key: string;
  file: File;
  connectionId: string;
  /** Called with the bytes of `file` sent so far. */
  onProgress: (loaded: number) => void;
  signal?: AbortSignal;
  /** Waits before a retry; replaced in tests. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new StorageError('unknown', UPLOAD_ABORTED));
      },
      { once: true }
    );
  });
}

function isRetryable(err: unknown): boolean {
  return err instanceof StorageError && err.code === 'server_error';
}

/**
 * `fetch` rejects with a `DOMException` when aborted and a `TypeError` on
 * network failures; map both like `sendWithProgress` does.
 */
function toStorageError(err: unknown, signal: AbortSignal): StorageError {
  if (err instanceof StorageError) return err;
  if (signal.aborted) return new StorageError('unknown', UPLOAD_ABORTED);
  return new StorageError('server_error', err instanceof Error ? err.message : 'Network error');
}

/** Uploads `file` in parts; rejects with a `StorageError`. */
export async function uploadMultipart(options: MultipartUploadOptions): Promise<void> {
  const { bucket, key, file, connectionId, onProgress } = options;
  const wait = options.wait ?? waitFor;
  const storageFetch = createStorageFetch(() => connectionId);
  const query = `bucket=${encodeURIComponent(bucket)}&key=${encodeURIComponent(key)}`;

  // Stops the parts still running when one fails for good, or the caller aborts.
  const controller = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;
  if (signal.aborted) throw new StorageError('unknown', UPLOAD_ABORTED);

  /** Runs `request`, retrying it after network errors and 5xx responses. */
  async function withRetries<T>(request: () => Promise<T>, onFailure?: () => void): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await request();
      } catch (err) {
        onFailure?.();
        const storageError = toStorageError(err, signal);
        if (signal.aborted || attempt >= RETRIES || !isRetryable(storageError)) {
          throw storageError;
        }
        await wait(RETRY_DELAY_MS * 2 ** attempt, signal);
      }
    }
  }

  // Not retried: a lost answer would leave an upload behind that nobody knows of.
  let uploadId: string;
  try {
    const created = await storageFetch(`/api/storage/upload/multipart?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      signal
    });
    ({ uploadId } = (await created.json()) as { uploadId: string });
  } catch (err) {
    throw toStorageError(err, signal);
  }
  const uploadQuery = `${query}&uploadId=${encodeURIComponent(uploadId)}`;

  /** Whether the object exists with `size` bytes. */
  async function storedWithSize(size: number): Promise<boolean> {
    try {
      const head = await storageFetch(`/api/storage/download?${query}`, { method: 'HEAD' });
      return head.headers.get('Content-Length') === String(size);
    } catch {
      return false;
    }
  }

  const partCount = Math.ceil(file.size / MULTIPART_PART_SIZE);
  const loaded = new Array<number>(partCount).fill(0);
  const reportProgress = () => onProgress(loaded.reduce((sum, bytes) => sum + bytes, 0));

  async function uploadPart(index: number): Promise<UploadedPart> {
    const partNumber = index + 1;
    const start = index * MULTIPART_PART_SIZE;
    const body = file.slice(start, Math.min(start + MULTIPART_PART_SIZE, file.size));
    const response = await withRetries(
      () =>
        withPartSlot(() =>
          sendWithProgress({
            method: 'PUT',
            url: `/api/storage/upload/multipart/part?${uploadQuery}&partNumber=${partNumber}`,
            body,
            contentType: 'application/octet-stream',
            connectionId,
            onProgress: (bytes) => {
              loaded[index] = bytes;
              reportProgress();
            },
            signal
          })
        ),
      () => {
        loaded[index] = 0;
        reportProgress();
      }
    );
    loaded[index] = body.size;
    reportProgress();
    const { etag } = JSON.parse(response) as { etag: string };
    return { partNumber, etag };
  }

  try {
    const parts: UploadedPart[] = [];
    let next = 0;
    const worker = async () => {
      while (next < partCount) {
        parts.push(await uploadPart(next++));
      }
    };
    await Promise.all(Array.from({ length: Math.min(PART_CONCURRENCY, partCount) }, worker));

    // Retried like the parts: losing a finished upload to one failed request
    // would cost the user the whole file.
    let completeAttempts = 0;
    try {
      await withRetries(() => {
        completeAttempts++;
        return storageFetch(`/api/storage/upload/multipart/complete?${uploadQuery}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parts }),
          signal
        });
      });
    } catch (err) {
      // An earlier attempt may have completed the upload with only its
      // response lost; S3 then answers the retry with NoSuchUpload.
      const retriedAfterLoss =
        completeAttempts > 1 && err instanceof StorageError && err.code === 'not_found';
      if (!retriedAfterLoss || !(await storedWithSize(file.size))) throw err;
    }
  } catch (err) {
    controller.abort();
    // Not tied to `signal`, which is aborted by now: S3 must still discard the
    // parts. Cancelling the part requests does not stop a part the server is
    // already sending to S3; it can still land after the abort. That is rare
    // and accepted, waiting here would not help.
    await storageFetch(`/api/storage/upload/multipart?${uploadQuery}`, { method: 'DELETE' }).catch(
      () => {
        // Best effort: the documented lifecycle rule removes uploads left behind.
      }
    );
    if (options.signal?.aborted) throw new StorageError('unknown', UPLOAD_ABORTED);
    throw err;
  }
}
