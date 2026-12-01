/**
 * Shared limits and request schemas for client-driven multipart uploads.
 *
 * The browser splits a file into parts of `MULTIPART_PART_SIZE` and sends each
 * one in its own request, so every request stays below the adapter-node
 * `BODY_SIZE_LIMIT` (6M in the image). 5 MiB is the S3 minimum for every part
 * but the last.
 */

import { z } from 'zod';

const MiB = 1024 * 1024;

/** Size of every part but the last. Files up to this size use a single request. */
export const MULTIPART_PART_SIZE = 5 * MiB;

/** S3 allows at most 10,000 parts per upload. */
export const MAX_MULTIPART_PARTS = 10_000;

/** Largest file the storage browser uploads: 10,000 parts of 5 MiB (~48.8 GiB). */
export const MAX_UPLOAD_FILE_SIZE = MULTIPART_PART_SIZE * MAX_MULTIPART_PARTS;

/** An uploaded part, as reported by the part endpoint and sent to complete. */
const UploadedPartSchema = z.object({
  partNumber: z.number().int().min(1).max(MAX_MULTIPART_PARTS),
  etag: z.string().min(1)
});

export type UploadedPart = z.infer<typeof UploadedPartSchema>;

/** Body of `POST /api/storage/upload/multipart/complete`. */
export const CompleteMultipartUploadSchema = z.object({
  parts: z.array(UploadedPartSchema).min(1).max(MAX_MULTIPART_PARTS)
});
