import { error } from '@sveltejs/kit';
import {
  createStorageProvider,
  requireObjectKey,
  requireUploadId
} from '$lib/server/storage/request-context.js';
import { MAX_MULTIPART_PARTS, MULTIPART_PART_SIZE } from '$lib/storage/multipart.js';
import type { RequestHandler } from './$types';

/**
 * PUT /api/storage/upload/multipart/part?bucket=<bucket>&key=<object-key>&uploadId=<id>&partNumber=<n>
 *
 * Uploads one part of a multipart upload; the body is the raw part. Answers
 * `{ etag }`, which the client passes to `../complete`.
 *
 * The part is buffered before it is sent to S3, so a request holds at most
 * `MULTIPART_PART_SIZE` in memory. A larger body is rejected by its declared
 * length before it is read.
 */
export const PUT: RequestHandler = async (event) => {
  const { provider, bucket } = createStorageProvider(event);
  const key = requireObjectKey(event);
  const uploadId = requireUploadId(event);
  const partNumber = Number(event.url.searchParams.get('partNumber'));
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_MULTIPART_PARTS) {
    error(400, 'Missing or invalid query parameter: partNumber');
  }

  const contentLength = Number(event.request.headers.get('Content-Length') ?? NaN);
  if (!Number.isInteger(contentLength) || contentLength < 1) {
    error(411, 'Content-Length required');
  }
  if (contentLength > MULTIPART_PART_SIZE) {
    error(413, `Part exceeds the part size of ${MULTIPART_PART_SIZE} bytes`);
  }

  const body = Buffer.from(await event.request.arrayBuffer());
  // SvelteKit's Node adapter passes no body for a request without a Content-Type.
  if (body.length !== contentLength) {
    error(400, 'Part body does not match its Content-Length; is the Content-Type missing?');
  }
  const etag = await provider.uploadPart(key, uploadId, partNumber, body);

  event.locals.logger.debug(
    { bucket, key, upload_id: uploadId, part_number: partNumber, content_length: body.length },
    'multipart upload part stored'
  );
  return Response.json({ etag });
};
