import { beforeEach, describe, expect, it, vi } from 'vitest';

const { select, insert, remove, transaction } = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  remove: vi.fn(),
  transaction: vi.fn()
}));

vi.mock('$lib/server/logging', () => import('$lib/test-utils/mock-logger.js'));
vi.mock('$lib/server/db.js', () => ({
  db: { select, insert, delete: remove, transaction }
}));
vi.mock('./encryption-key.js', () => ({ storageEncryptionKey: () => Buffer.alloc(32, 1) }));

import {
  deleteConnection,
  getConnectionForUser,
  isConnectionNameConflict,
  listConnectionItems,
  saveConnection
} from './connections-db.js';
import { logger } from '$lib/server/logging';

const config = {
  type: 's3' as const,
  host: 'storage.example.test',
  port: 9000,
  tls: { verification: 'Full' as const },
  accessStyle: 'Path' as const,
  region: { name: 'eu-central-1' },
  credentials: { accessKey: 'access', secretKey: 'secret' }
};

function selectRows(rows: unknown[]) {
  select.mockReturnValue({ from: () => ({ where: () => ({ limit: () => rows }) }) });
}

describe('storage connections database', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transaction.mockImplementation(async (callback) => callback({ delete: remove }));
  });

  it('reuses a connection with matching credentials', async () => {
    selectRows([{ id: 'existing-id' }]);

    await expect(saveConnection('user-id', config)).resolves.toBe('existing-id');
    expect(insert).not.toHaveBeenCalled();
  });

  it('encrypts and inserts a new connection', async () => {
    selectRows([]);
    const returning = vi.fn().mockResolvedValue([{ id: 'new-id' }]);
    const values = vi.fn(() => ({ returning }));
    insert.mockReturnValue({ values });

    await expect(saveConnection('user-id', config)).resolves.toBe('new-id');
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-id',
        name: 'storage.example.test',
        encryptedPayload: expect.any(String),
        hash: expect.any(String)
      })
    );
  });

  it('retries with a numeric suffix after a name conflict', async () => {
    selectRows([]);
    const returning = vi
      .fn()
      .mockRejectedValueOnce(new Error('user_storage_connections_user_id_name_unique'))
      .mockResolvedValue([{ id: 'new-id' }]);
    const values = vi.fn(() => ({ returning }));
    insert.mockReturnValue({ values });

    await expect(saveConnection('user-id', config)).resolves.toBe('new-id');
    expect(values).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ name: 'storage.example.test 2' })
    );
  });

  it('recognises name conflicts wrapped in a driver error cause', () => {
    const wrapped = new Error('Failed query: update ...', {
      cause: new Error(
        'duplicate key value violates unique constraint "user_storage_connections_user_id_name_unique"'
      )
    });
    expect(isConnectionNameConflict(wrapped)).toBe(true);
    expect(isConnectionNameConflict(new Error('connection refused'))).toBe(false);
  });

  it('reuses a concurrently created matching connection after a duplicate error', async () => {
    selectRows([]);
    const returning = vi
      .fn()
      .mockRejectedValueOnce(new Error('duplicate key value violates unique constraint'));
    const values = vi.fn(() => ({ returning }));
    insert.mockReturnValue({ values });
    select.mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => [] }) }) });
    select.mockReturnValueOnce({
      from: () => ({ where: () => ({ limit: () => [{ id: 'existing-id' }] }) })
    });

    await expect(saveConnection('user-id', config)).resolves.toBe('existing-id');
  });

  it('returns null for a connection not owned by the user', async () => {
    selectRows([]);
    await expect(getConnectionForUser('user-id', 'connection-id')).resolves.toBeNull();
  });

  it('decrypts a stored connection configuration', async () => {
    const { encrypt } = await import('./encryption.js');
    selectRows([
      {
        encryptedPayload: encrypt(
          JSON.stringify({ ...config, credentials: config.credentials }),
          Buffer.alloc(32, 1)
        )
      }
    ]);

    await expect(getConnectionForUser('user-id', 'connection-id')).resolves.toEqual(config);
  });

  it('lists connections with their endpoint and without credentials', async () => {
    const { encrypt } = await import('./encryption.js');
    const createdAt = new Date('2026-01-02T03:04:05Z');
    const updatedAt = new Date('2026-02-03T04:05:06Z');
    const row = (id: string, payload: object) => ({
      id,
      name: `name-${id}`,
      encryptedPayload: encrypt(JSON.stringify(payload), Buffer.alloc(32, 1)),
      additionalBuckets: ['extra'],
      createdAt,
      updatedAt
    });
    const orderBy = vi.fn(() => [
      row('with-port', config),
      row('without-port', { ...config, port: undefined })
    ]);
    select.mockReturnValue({ from: () => ({ where: () => ({ orderBy }) }) });

    const items = await listConnectionItems('user-id');

    expect(orderBy).toHaveBeenCalledOnce();
    expect(items).toEqual([
      {
        id: 'with-port',
        name: 'name-with-port',
        endpoint: 'storage.example.test:9000',
        additionalBuckets: ['extra'],
        createdAt: '2026-01-02T03:04:05.000Z',
        updatedAt: '2026-02-03T04:05:06.000Z'
      },
      expect.objectContaining({ id: 'without-port', endpoint: 'storage.example.test' })
    ]);
    expect(JSON.stringify(items)).not.toContain('secret');
  });

  it('lists a connection that cannot be decrypted without an endpoint', async () => {
    const orderBy = vi.fn(() => [
      {
        id: 'broken',
        name: 'Broken',
        encryptedPayload: 'not-encrypted',
        additionalBuckets: [],
        createdAt: new Date(0),
        updatedAt: new Date(0)
      }
    ]);
    select.mockReturnValue({ from: () => ({ where: () => ({ orderBy }) }) });

    await expect(listConnectionItems('user-id')).resolves.toEqual([
      expect.objectContaining({ id: 'broken', name: 'Broken', endpoint: null })
    ]);
    expect(logger.child({}).warn).toHaveBeenCalledWith(
      expect.objectContaining({ connection_id: 'broken' }),
      'failed to decrypt storage connection'
    );
  });

  it('atomically deletes only the owned connection history before the connection', async () => {
    const where = vi.fn().mockResolvedValue(undefined);
    remove.mockReturnValue({ where });

    await deleteConnection('user-id', 'connection-id');
    expect(transaction).toHaveBeenCalledOnce();
    expect(where).toHaveBeenCalledTimes(2);
    expect(where.mock.calls[0]?.[0]).toBeDefined();
    expect(where.mock.calls[1]?.[0]).toBeDefined();
  });
});
