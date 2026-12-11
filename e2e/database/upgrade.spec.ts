import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '../support/fixtures.js';
import { adminClient, migrateCli } from './migration-cli.js';

// Migrates a database one migration at a time and loads e2e/database/upgrade-data/<NNNN>.sql
// after migration NNNN, so every later migration runs on top of data, as on an installation that
// is upgraded. New migrations are picked up from the journal; add data for them if they change
// existing rows.

const MIGRATIONS = 'src/lib/server/migrations';
const DATA = 'e2e/database/upgrade-data';

type JournalEntry = { idx: number; tag: string };
type Journal = { entries: JournalEntry[] };

const journal: Journal = JSON.parse(readFileSync(`${MIGRATIONS}/meta/_journal.json`, 'utf8'));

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
  // No browser involved: once is enough.
  test.skip(({ browserName }) => browserName !== 'chromium', 'runs without a browser');
  test.describe.configure({ mode: 'default', timeout: 120_000 });

  const schema = `cockpit_upgrade_${randomBytes(4).toString('hex')}`;
  const env = { DATABASE_SCHEMA: schema };
  const db = adminClient(`-c search_path=${schema}`);
  let root = '';
  let connected = false;

  test.beforeAll(async () => {
    await db.connect();
    connected = true;
    await db.query(`create schema ${schema}`);
    root = await mkdtemp(join(tmpdir(), 'cockpit-upgrade-'));
  });

  test.afterAll(async () => {
    // Playwright runs afterAll even when every test was skipped and beforeAll was not.
    if (!connected) return;
    await db.query(`drop schema if exists ${schema} cascade`);
    await db.end();
    if (root) await rm(root, { recursive: true, force: true });
  });

  async function count(table: string, where = 'true'): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from "${table}" where ${where}`
    );
    return rows[0].n;
  }

  test('keeps and converts existing data through every migration', async () => {
    const data = new Set((await readdir(DATA)).filter((file) => file.endsWith('.sql')));
    const prefixes = new Set(journal.entries.map(({ tag }) => `${tag.slice(0, 4)}.sql`));
    // A data file without its migration would silently never load.
    expect([...data].filter((file) => !prefixes.has(file))).toEqual([]);

    for (const { idx, tag } of journal.entries) {
      await test.step(tag, async () => {
        const result = await migrateCli(env, await migrationsUpTo(root, idx + 1));
        expect(result.output).toContain('"applied_count":1');
        expect(result.code).toBe(0);

        const file = `${tag.slice(0, 4)}.sql`;
        if (data.has(file)) await db.query(await readFile(`${DATA}/${file}`, 'utf8'));
      });
    }

    await test.step('everything is kept', async () => {
      expect(await count('user')).toBe(3);
      expect(await count('account')).toBe(2);
      expect(await count('session')).toBe(2);
      expect(await count('user_storage_connections')).toBe(3);
      expect(await count('user_recent_searches')).toBe(3);
      expect(await count('user_bookmarks')).toBe(2);
      expect(await count('__drizzle_migrations')).toBe(journal.entries.length);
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
      const result = await migrateCli(env);
      expect(result.output).toContain('"applied_count":0');
      expect(result.code).toBe(0);
    });
  });
});
