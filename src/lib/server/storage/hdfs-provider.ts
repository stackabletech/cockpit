import type {
  StorageProvider,
  ObjectDownload,
  DeleteObjectsResult,
  SearchOptions,
  SearchResult
} from './provider.js';
import type { HDFSConfig } from './types.js';
import type { StoragePage, StorageMetadata } from '$lib/storage/types.js';
import type { LifecycleRule, BucketAcl, BucketVersioning } from '$lib/storage/details-types.js';
import type { UploadedPart } from '$lib/storage/multipart.js';

/* TODO: Remove this file and related HDFS provider code until we have a concrete plan for HDFS support.
 For now, this serves as a placeholder to prevent compile errors. */
/* eslint-disable  @typescript-eslint/no-unused-vars */

/** Stub implementation — HDFS support is not yet implemented. */
export class HDFSStorageProvider implements StorageProvider {
  constructor(_config: HDFSConfig) {}

  listContainers(): Promise<string[]> {
    throw new Error('HDFS not implemented');
  }

  listObjects(
    _prefix: string,
    _pageSize: number,
    _continuationToken?: string | null
  ): Promise<StoragePage> {
    throw new Error('HDFS not implemented');
  }

  getObject(_key: string): Promise<ObjectDownload> {
    throw new Error('HDFS not implemented');
  }

  getObjectRange(_key: string, _start: number, _end: number): Promise<ReadableStream> {
    throw new Error('HDFS not implemented');
  }

  getMetadata(_key: string): Promise<StorageMetadata> {
    throw new Error('HDFS not implemented');
  }

  exists(_key: string): Promise<boolean> {
    throw new Error('HDFS not implemented');
  }

  putObject(
    _key: string,
    _body: ReadableStream | Buffer,
    _contentType: string,
    _contentLength?: number
  ): Promise<void> {
    throw new Error('HDFS not implemented');
  }

  createMultipartUpload(_key: string, _contentType: string): Promise<string> {
    throw new Error('HDFS not implemented');
  }

  uploadPart(_key: string, _uploadId: string, _partNumber: number, _body: Buffer): Promise<string> {
    throw new Error('HDFS not implemented');
  }

  completeMultipartUpload(_key: string, _uploadId: string, _parts: UploadedPart[]): Promise<void> {
    throw new Error('HDFS not implemented');
  }

  abortMultipartUpload(_key: string, _uploadId: string): Promise<void> {
    throw new Error('HDFS not implemented');
  }

  putObjectIfMatch(
    _key: string,
    _body: Buffer,
    _contentType: string,
    _etag: string
  ): Promise<string | undefined> {
    throw new Error('HDFS not implemented');
  }

  deleteObjects(_keys: string[], _expandDirectories: boolean): Promise<DeleteObjectsResult> {
    throw new Error('HDFS not implemented');
  }

  prefixExists(_prefix: string, _signal?: AbortSignal): Promise<boolean> {
    throw new Error('HDFS not implemented');
  }

  listAllKeysProgressively(
    _prefix: string,
    _onBatch: (keys: Array<{ key: string; size: number }>) => void,
    _options?: import('./provider.js').ProgressiveListOptions
  ): Promise<void> {
    throw new Error('HDFS not implemented');
  }

  search(_query: string, _options?: SearchOptions): Promise<SearchResult> {
    throw new Error('HDFS not implemented');
  }

  getBucketVersioning(): Promise<BucketVersioning | null> {
    throw new Error('HDFS not implemented');
  }

  getBucketLifecycleRules(): Promise<LifecycleRule[] | null> {
    throw new Error('HDFS not implemented');
  }

  getBucketTags(): Promise<Record<string, string> | null> {
    throw new Error('HDFS not implemented');
  }

  getBucketAcl(): Promise<BucketAcl | null> {
    throw new Error('HDFS not implemented');
  }

  copyObject(_sourceKey: string, _destKey: string): Promise<void> {
    throw new Error('HDFS not implemented');
  }
}
