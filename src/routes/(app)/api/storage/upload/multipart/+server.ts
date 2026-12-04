import {
  createStorageProvider,
  requireObjectKey,
  requireUploadId
} from '$lib/server/storage/request-context.js';
import { countMultipartOperation } from '$lib/server/storage/multipart.js';
import type { RequestHandler } from './$types';

/**
 * POST /api/storage/upload/multipart?bucket=<bucket>&key=<object-key>
 *
 * Starts a client-driven multipart upload for files larger than one part (see
 * `$lib/storage/multipart.ts`). Answers `{ uploadId }`; the client then sends
 * the parts to `./part` and finishes with `./complete` or `DELETE` here.
 */
export const POST: RequestHandler = async (event) => {
  const { provider, bucket } = createStorageProvider(event);
  const key = requireObjectKey(event);
  const contentType = (event.request.headers.get('Content-Type') ?? 'application/octet-stream')
    .split(';')[0]
    .trim();

  const uploadId = await countMultipartOperation('create', () =>
    provider.createMultipartUpload(key, contentType)
  );

  event.locals.logger.debug(
    { bucket, key, content_type: contentType, upload_id: uploadId },
    'multipart upload created'
  );
  return Response.json({ uploadId }, { status: 201 });
};

/**
 * DELETE /api/storage/upload/multipart?bucket=<bucket>&key=<object-key>&uploadId=<id>
 *
 * Aborts a multipart upload, e.g. when the user stops it, and discards the
 * parts uploaded so far. Not behind the feature flag, so that uploads started
 * before it was turned off can still be cleaned up.
 */
export const DELETE: RequestHandler = async (event) => {
  const { provider, bucket } = createStorageProvider(event);
  const key = requireObjectKey(event);
  const uploadId = requireUploadId(event);

  await countMultipartOperation('abort', () => provider.abortMultipartUpload(key, uploadId));

  event.locals.logger.info({ bucket, key, upload_id: uploadId }, 'multipart upload aborted');
  return new Response(null, { status: 204 });
};
