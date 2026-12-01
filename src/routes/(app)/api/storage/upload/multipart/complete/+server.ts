import { error } from '@sveltejs/kit';
import {
  createStorageProvider,
  requireObjectKey,
  requireUploadId
} from '$lib/server/storage/request-context.js';
import { countMultipartOperation } from '$lib/server/storage/multipart.js';
import { CompleteMultipartUploadSchema } from '$lib/storage/multipart.js';
import type { RequestHandler } from './$types';

/**
 * POST /api/storage/upload/multipart/complete?bucket=<bucket>&key=<object-key>&uploadId=<id>
 *
 * Assembles the uploaded parts into the object. Body:
 * `{ parts: [{ partNumber, etag }] }`, in any order.
 */
export const POST: RequestHandler = async (event) => {
  const { provider, bucket } = createStorageProvider(event);
  const key = requireObjectKey(event);
  const uploadId = requireUploadId(event);
  const parsed = CompleteMultipartUploadSchema.safeParse(
    await event.request.json().catch(() => null)
  );
  if (!parsed.success) error(400, 'Invalid list of parts');
  const { parts } = parsed.data;

  await countMultipartOperation('complete', () =>
    provider.completeMultipartUpload(key, uploadId, parts)
  );

  event.locals.logger.info(
    { bucket, key, upload_id: uploadId, part_count: parts.length },
    'multipart upload completed'
  );
  return new Response(null, { status: 201 });
};
