import { error } from '@sveltejs/kit';
import { createStorageProvider, requireObjectKey } from '$lib/server/storage/request-context.js';
import type { RequestHandler } from './$types';

/**
 * POST /api/storage/upload?bucket=<bucket>&key=<object-key>
 *
 * Uploads a file of up to one part (5 MiB, see `$lib/storage/multipart.ts`)
 * in a single request; the body is streamed to S3. Larger files go through
 * the multipart upload endpoints under `./multipart`.
 *
 * The connection config is parsed and validated by the `handleStorageConnection`
 * middleware in hooks.server.ts before this handler runs.
 */
export const POST: RequestHandler = async (event) => {
  const { provider, bucket } = createStorageProvider(event);
  const key = requireObjectKey(event);
  const { locals, request } = event;
  const log = locals.logger;

  if (!request.body) {
    error(400, 'Missing request body');
  }

  const contentType = (request.headers.get('Content-Type') ?? 'application/octet-stream')
    .split(';')[0]
    .trim();

  const rawLength = request.headers.get('Content-Length');
  const contentLength = rawLength ? parseInt(rawLength, 10) : undefined;

  log.debug(
    { bucket, key, content_type: contentType, content_length: contentLength },
    'upload request received'
  );

  await provider.putObject(key, request.body, contentType, contentLength);

  log.info(
    { bucket, key, content_type: contentType, content_length: contentLength },
    'upload completed'
  );

  return new Response(null, { status: 201 });
};
