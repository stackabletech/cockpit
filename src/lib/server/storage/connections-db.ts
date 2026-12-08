import { and, desc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db.js';
import { storageDownloadManifests, userStorageConnections } from '$lib/server/schema.js';
import { encrypt, decrypt, fingerprint } from './encryption.js';
import { storageEncryptionKey } from './encryption-key.js';
import { logger } from '$lib/server/logging';
import type { S3ConnectionConfig } from './types.js';
import { StoredStorageConnectionSchema } from '$lib/storage/schemas.js';
import type { ConnectionListItem } from '$lib/storage/connection-store.svelte.js';

const log = logger.child({ module: 'connections-db' });

/**
 * Save an S3 connection for a user. If a connection with identical credentials
 * already exists (same fingerprint), return its existing ID without inserting.
 * The connection name is auto-generated from the hostname.
 * Returns the connection ID.
 */
export async function saveConnection(userId: string, config: S3ConnectionConfig): Promise<string> {
  const key = storageEncryptionKey();

  const fp = fingerprint(
    {
      endpoint: config.host,
      port: config.port,
      tls: config.tls,
      accessStyle: config.accessStyle,
      region: config.region.name,
      accessKeyId: config.credentials?.accessKey || '',
      secretAccessKey: config.credentials?.secretKey || ''
    },
    key
  );

  // Reuse existing connection if credentials are identical.
  const existing = await db
    .select({ id: userStorageConnections.id })
    .from(userStorageConnections)
    .where(and(eq(userStorageConnections.userId, userId), eq(userStorageConnections.hash, fp)))
    .limit(1);

  if (existing.length > 0) {
    log.debug({ connection_id: existing[0].id }, 'reusing existing storage connection');
    return existing[0].id;
  }

  const payload = {
    host: config.host,
    port: config.port,
    tls: config.tls,
    accessStyle: config.accessStyle,
    region: config.region,
    credentials: config.credentials
  };
  const encryptedPayload = encrypt(JSON.stringify(payload), key);

  // Auto-generate name from hostname.
  let baseName = config.host;
  if (!baseName) baseName = 'S3';

  // Insert, appending a numeric suffix on name collisions.
  let name = baseName;
  for (let suffix = 2; suffix <= 99; suffix++) {
    try {
      const [inserted] = await db
        .insert(userStorageConnections)
        .values({ userId, name, encryptedPayload, hash: fp, additionalBuckets: [] })
        .returning({ id: userStorageConnections.id });
      log.info({ connection_id: inserted.id }, 'storage connection saved');
      return inserted.id;
    } catch (err: unknown) {
      if (isConnectionNameConflict(err)) {
        // A concurrent request may have inserted the same connection after our
        // initial lookup. Reuse it rather than surfacing a database error.
        const duplicate = await db
          .select({ id: userStorageConnections.id })
          .from(userStorageConnections)
          .where(
            and(eq(userStorageConnections.userId, userId), eq(userStorageConnections.hash, fp))
          )
          .limit(1);
        if (duplicate.length > 0) return duplicate[0].id;
        name = `${baseName} ${suffix}`;
        continue;
      }
      throw err;
    }
  }

  throw new Error('Could not generate a unique connection name');
}

/**
 * List a user's saved connections, most recently updated first, without their credentials.
 * A connection whose payload cannot be decrypted is still listed, without an endpoint.
 */
export async function listConnectionItems(userId: string): Promise<ConnectionListItem[]> {
  const rows = await db
    .select()
    .from(userStorageConnections)
    .where(eq(userStorageConnections.userId, userId))
    .orderBy(desc(userStorageConnections.updatedAt));

  log.debug({ user_id: userId, count: rows.length }, 'listing storage connections');

  return rows.map((row) => {
    let endpoint: string | null = null;
    try {
      const payload = StoredStorageConnectionSchema.parse(
        JSON.parse(decrypt(row.encryptedPayload, storageEncryptionKey()))
      );
      endpoint =
        payload.host && payload.port ? `${payload.host}:${payload.port}` : (payload.host ?? null);
    } catch (err) {
      log.warn({ err, connection_id: row.id }, 'failed to decrypt storage connection');
    }
    return {
      id: row.id,
      name: row.name,
      endpoint,
      additionalBuckets: (row.additionalBuckets as string[]) ?? [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString()
    };
  });
}

/**
 * Retrieve and decrypt the S3 config for a specific connection belonging to a user.
 * Returns null if the connection does not exist or does not belong to the user.
 */
export async function getConnectionForUser(
  userId: string,
  connectionId: string
): Promise<S3ConnectionConfig | null> {
  const rows = await db
    .select()
    .from(userStorageConnections)
    .where(
      and(eq(userStorageConnections.id, connectionId), eq(userStorageConnections.userId, userId))
    )
    .limit(1);

  if (rows.length === 0) return null;

  try {
    const payload = StoredStorageConnectionSchema.parse(
      JSON.parse(decrypt(rows[0].encryptedPayload, storageEncryptionKey()))
    );
    return {
      type: 's3',
      host: payload.host,
      port: payload.port,
      tls: payload.tls,
      accessStyle: payload.accessStyle,
      region: payload.region,
      credentials: payload.credentials?.accessKey ? payload.credentials : undefined
    };
  } catch (err) {
    log.error({ err, connection_id: connectionId }, 'failed to decrypt storage connection');
    return null;
  }
}

/**
 * Delete a storage connection belonging to a user.
 */
export async function deleteConnection(userId: string, connectionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(storageDownloadManifests)
      .where(
        and(
          eq(storageDownloadManifests.connectionId, connectionId),
          eq(storageDownloadManifests.userId, userId)
        )
      );
    await tx
      .delete(userStorageConnections)
      .where(
        and(eq(userStorageConnections.id, connectionId), eq(userStorageConnections.userId, userId))
      );
  });
  log.info({ connection_id: connectionId }, 'storage connection deleted');
}

/**
 * True when a database error is a violation of the per-user unique
 * connection name constraint (or another unique constraint on the table).
 */
export function isConnectionNameConflict(err: unknown): boolean {
  const msg = [
    err instanceof Error ? err.message : String(err),
    err && typeof err === 'object' && 'cause' in err ? String(err.cause) : ''
  ].join(' ');
  return (
    msg.includes('user_storage_connections_user_id_name_unique') ||
    /unique constraint|duplicate key/i.test(msg)
  );
}
