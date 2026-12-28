import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import { test, expect } from '../support/fixtures.js';
import { adminClient, migrateCli } from './migration-cli.js';

// Migrates databases that contain data, as on an installation that is upgraded.
//
// e2e/database/upgrade-data/<NNNN>.sql is loaded after migration NNNN, so only later migrations
// run on its rows. Rows that a migration has to convert therefore belong in the file of an
// earlier migration, usually the one right before it. In the migration's own file they would
// test nothing. New migrations are picked up from the journal, and every table needs data.

const MIGRATIONS = 'src/lib/server/migrations';
const DATA = 'e2e/database/upgrade-data';

// Ids of the storage connections in upgrade-data/0000.sql.
const ALICE_GARAGE = 'a0000000-0000-4000-8000-000000000001';
const ALICE_ARCHIVE = 'a0000000-0000-4000-8000-000000000002';
const BOB_GARAGE = 'b0000000-0000-4000-8000-000000000001';

type JournalEntry = { idx: number; tag: string };
type Journal = { entries: JournalEntry[] };

const journal: Journal = JSON.parse(readFileSync(`${MIGRATIONS}/meta/_journal.json`, 'utf8'));

const dataFile = (tag: string) => `${tag.slice(0, 4)}.sql`;
const hasData = (tag: string) => existsSync(`${DATA}/${dataFile(tag)}`);

/** A copy of the first `count` migrations, laid out like the container image's `migrations/`. */
async function migrationsUpTo(root: string, count: number): Promise<string> {
  const dir = join(root, String(count));
  await mkdir(join(dir, 'migrations', 'meta'), { recursive: true });
  const entries = journal.entries.slice(0, count);
  await writeFile(
    join(dir, 'migrations', 'meta', '_journal.json'),
    JSON.stringify({ ...journal, entries })
  );
  for (const { tag } of entries) {
    await cp(`${MIGRATIONS}/${tag}.sql`, join(dir, 'migrations', `${tag}.sql`));
  }
  return dir;
}

test.describe('Database upgrade', () => {
  // No browser involved: once is enough, and the fixtures' login isn't needed.
  test.skip(({ browserName }) => browserName !== 'chromium', 'runs without a browser');
  test.use({ storageState: { cookies: [], origins: [] } });
  test.describe.configure({ timeout: 120_000 });

  let schema: string;
  let root: string;
  let db: Client;

  test.beforeEach(async () => {
    schema = `cockpit_upgrade_${randomBytes(4).toString('hex')}`;
    root = await mkdtemp(join(tmpdir(), 'cockpit-upgrade-'));
    db = adminClient(`-c search_path=${schema}`);
    await db.connect();
    await db.query(`create schema ${schema}`);
  });

  test.afterEach(async () => {
    await db.query(`drop schema if exists ${schema} cascade`);
    await db.end();
    await rm(root, { recursive: true, force: true });
  });

  /** Runs the migration CLI with the migrations up to and including `idx`. */
  async function migrateTo(idx: number, expectedCount: number): Promise<void> {
    const result = await migrateCli(
      { DATABASE_SCHEMA: schema },
      await migrationsUpTo(root, idx + 1)
    );
    expect(result.output).toContain(`"applied_count":${expectedCount}`);
    expect(result.code).toBe(0);
  }

  async function loadData(tag: string): Promise<void> {
    if (hasData(tag)) await db.query(await readFile(`${DATA}/${dataFile(tag)}`, 'utf8'));
  }

  async function count(table: string, where = 'true'): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from "${table}" where ${where}`
    );
    return rows[0].n;
  }

  /** Compares the given columns of all rows, in the order of their ids. */
  async function expectRows(table: string, columns: string[], expected: unknown[][]) {
    const { rows } = await db.query({
      text: `select ${columns.join(', ')} from "${table}" order by id`,
      rowMode: 'array'
    });
    expect(rows, table).toEqual(expected);
  }

  async function expectConnectionsKept(): Promise<void> {
    await expectRows(
      'user_storage_connections',
      ['id', 'user_id', 'name', 'encrypted_payload', 'hash', 'additional_buckets'],
      [
        [ALICE_GARAGE, 'user-alice', 'Garage', 'payload-1', 'hash-1', ['extra']],
        [ALICE_ARCHIVE, 'user-alice', 'Archive', 'payload-2', 'hash-2', []],
        [BOB_GARAGE, 'user-bob', 'Garage', 'payload-3', 'hash-3', []]
      ]
    );
  }

  async function emptyTables(): Promise<string[]> {
    const { rows } = await db.query<{ name: string }>(
      "select table_name as name from information_schema.tables where table_schema = $1 and table_type = 'BASE TABLE' order by 1",
      [schema]
    );
    const empty: string[] = [];
    for (const { name } of rows) {
      if ((await count(name)) === 0) empty.push(name);
    }
    return empty;
  }

  test('keeps and converts existing data through every migration', async () => {
    const files = (await readdir(DATA)).filter((file) => file.endsWith('.sql'));
    const expected = new Set(journal.entries.map(({ tag }) => dataFile(tag)));
    // A data file without its migration would silently never load.
    expect(files.filter((file) => !expected.has(file))).toEqual([]);

    for (const { idx, tag } of journal.entries) {
      await test.step(tag, async () => {
        await migrateTo(idx, 1);
        await loadData(tag);
      });
    }

    await test.step('every table has data', async () => {
      // Migrations that change an empty table pass even if they fail on existing rows.
      expect(await emptyTables(), `tables without rows, add some to ${DATA}`).toEqual([]);
    });

    await test.step('everything is kept', async () => {
      expect(await count('__drizzle_migrations')).toBe(journal.entries.length);
      // 0005 renamed username to trino_user.
      await expectRows(
        'user',
        ['id', 'name', 'email', 'trino_user'],
        [
          ['user-alice', 'Alice', 'alice@example.com', 'alice_trino'],
          ['user-bob', 'Bob', 'bob@example.com', 'bob_trino'],
          ['user-carol', 'Carol', 'carol@example.com', null]
        ]
      );
      await expectRows(
        'account',
        ['id', 'account_id', 'provider_id', 'user_id'],
        [
          ['account-alice', 'oidc-alice', 'oidc', 'user-alice'],
          ['account-bob', 'oidc-bob', 'oidc', 'user-bob']
        ]
      );
      await expectRows(
        'session',
        ['id', 'token', 'user_id', 'active_storage_connection_id'],
        [
          ['session-alice', 'token-alice', 'user-alice', ALICE_GARAGE],
          ['session-bob', 'token-bob', 'user-bob', null]
        ]
      );
      await expectRows(
        'verification',
        ['id', 'identifier', 'value'],
        [['verification-1', 'state-1', 'value-1']]
      );
      await expectConnectionsKept();
      await expectRows(
        'user_recent_searches',
        ['user_id', 'connection_id', 'buckets', 'query', 'use_regex', 'exclude_patterns'],
        [
          ['user-alice', ALICE_GARAGE, ['data'], 'report', false, []],
          ['user-alice', ALICE_GARAGE, [], '^log-.*', true, ['tmp']],
          ['user-bob', BOB_GARAGE, [], 'report', false, []]
        ]
      );
      await expectRows(
        'user_bookmarks',
        ['user_id', 'product_id', 'name', 'environment', 'url', 'pinned'],
        [
          ['user-alice', 'trino', 'Trino prod', 'prod', 'https://trino.example.com', true],
          ['user-alice', 'storage', 'Garage', 'dev', 'https://garage.example.com', false]
        ]
      );
    });

    await test.step('0002 drops only the manifest whose connection is gone', async () => {
      await expectRows(
        'storage_download_manifests',
        ['id', 'user_id', 'connection_id', 'bucket', 'prefix', 'entries', 'format'],
        [
          [
            'd0000000-0000-4000-8000-000000000001',
            'user-alice',
            ALICE_GARAGE,
            'data',
            'reports/',
            [],
            'zip'
          ],
          ['d0000000-0000-4000-8000-000000000003', 'user-bob', BOB_GARAGE, 'logs', '', [], 'tar']
        ]
      );
    });

    await test.step('0003 gives existing searches their own id as key', async () => {
      expect(await count('user_recent_searches', 'search_key = id::text')).toBe(3);
    });

    await test.step('foreign keys cascade', async () => {
      await db.query('delete from user_storage_connections where id = $1', [ALICE_GARAGE]);
      expect(await count('user_recent_searches', "user_id = 'user-alice'")).toBe(0);
      expect(await count('storage_download_manifests', "user_id = 'user-alice'")).toBe(0);

      await db.query(`delete from "user" where id = 'user-bob'`);
      expect(await count('account', "user_id = 'user-bob'")).toBe(0);
      expect(await count('session', "user_id = 'user-bob'")).toBe(0);
    });

    await test.step('the repository migrations have nothing left to apply', async () => {
      const result = await migrateCli({ DATABASE_SCHEMA: schema });
      expect(result.output).toContain('"applied_count":0');
      expect(result.code).toBe(0);
    });
  });

  // The runner applies all pending migrations in one transaction. Some statements only fail
  // there, e.g. using an enum value that an earlier pending migration adds to an existing type.
  // The last two entries are left out: from there at most one migration is pending.
  for (const start of journal.entries.slice(0, -2)) {
    test(`applies everything after ${start.tag} in one run`, async () => {
      let applied = 0;
      for (const { idx, tag } of journal.entries.slice(0, start.idx + 1)) {
        if (!hasData(tag) && idx !== start.idx) continue;
        await migrateTo(idx, idx + 1 - applied);
        await loadData(tag);
        applied = idx + 1;
      }

      await migrateTo(journal.entries.length - 1, journal.entries.length - applied);

      await expectConnectionsKept();
    });
  }
});
