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
// test nothing. New migrations are picked up from the journal.

const MIGRATIONS = 'src/lib/server/migrations';
const DATA = 'e2e/database/upgrade-data';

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

  async function expectConnectionsKept(): Promise<void> {
    const { rows } = await db.query(
      'select user_id, name, encrypted_payload, additional_buckets from user_storage_connections order by id'
    );
    expect(rows).toEqual([
      {
        user_id: 'user-alice',
        name: 'Garage',
        encrypted_payload: 'payload-1',
        additional_buckets: ['extra']
      },
      {
        user_id: 'user-alice',
        name: 'Archive',
        encrypted_payload: 'payload-2',
        additional_buckets: []
      },
      {
        user_id: 'user-bob',
        name: 'Garage',
        encrypted_payload: 'payload-3',
        additional_buckets: []
      }
    ]);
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

    await test.step('everything is kept', async () => {
      expect(await count('user')).toBe(3);
      expect(await count('account')).toBe(2);
      expect(await count('session')).toBe(2);
      expect(await count('__drizzle_migrations')).toBe(journal.entries.length);
      await expectConnectionsKept();

      const searches = await db.query(
        'select user_id, buckets, query, use_regex, exclude_patterns from user_recent_searches order by id'
      );
      expect(searches.rows).toEqual([
        {
          user_id: 'user-alice',
          buckets: ['data'],
          query: 'report',
          use_regex: false,
          exclude_patterns: []
        },
        {
          user_id: 'user-alice',
          buckets: [],
          query: '^log-.*',
          use_regex: true,
          exclude_patterns: ['tmp']
        },
        {
          user_id: 'user-bob',
          buckets: [],
          query: 'report',
          use_regex: false,
          exclude_patterns: []
        }
      ]);

      const bookmarks = await db.query(
        'select user_id, name, environment, url, pinned from user_bookmarks order by id'
      );
      expect(bookmarks.rows).toEqual([
        {
          user_id: 'user-alice',
          name: 'Trino prod',
          environment: 'prod',
          url: 'https://trino.example.com',
          pinned: true
        },
        {
          user_id: 'user-alice',
          name: 'Garage',
          environment: 'dev',
          url: 'https://garage.example.com',
          pinned: false
        }
      ]);
    });

    await test.step('0002 drops the manifest whose connection is gone', async () => {
      const { rows } = await db.query<{ id: string }>(
        'select id from storage_download_manifests order by id'
      );
      expect(rows.map((row) => row.id)).toEqual([
        'd0000000-0000-4000-8000-000000000001',
        'd0000000-0000-4000-8000-000000000003'
      ]);
    });

    await test.step('0003 gives existing searches their own id as key', async () => {
      expect(await count('user_recent_searches', 'search_key = id::text')).toBe(3);
    });

    await test.step('0005 keeps the Trino user', async () => {
      const { rows } = await db.query<{ id: string; trino_user: string | null }>(
        'select id, trino_user from "user" order by id'
      );
      expect(rows).toEqual([
        { id: 'user-alice', trino_user: 'alice_trino' },
        { id: 'user-bob', trino_user: 'bob_trino' },
        { id: 'user-carol', trino_user: null }
      ]);
    });

    await test.step('foreign keys cascade', async () => {
      await db.query(
        "delete from user_storage_connections where id = 'a0000000-0000-4000-8000-000000000001'"
      );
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
