import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as drizzleMigrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { test, expect } from '../support/fixtures.js';

// Runs the migration CLI against the test PostgreSQL as a role that, like in environments
// without access to "public", may only create objects in its own schema (DATABASE_SCHEMA).

const run = promisify(execFile);

function adminClient(options?: string) {
  return new Client({
    options,
    host: process.env.DATABASE_HOST,
    port: parseInt(process.env.DATABASE_PORT ?? '5432', 10),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    ssl: false
  });
}

async function migrate(env: Record<string, string>) {
  try {
    const { stdout } = await run('npx', ['tsx', 'src/lib/server/migrate.ts'], {
      env: { ...process.env, LOG_PRETTY: 'false', LOG_LEVEL: 'info', ...env }
    });
    return { code: 0, output: stdout };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    return { code, output: stdout + stderr };
  }
}

async function tablesIn(admin: Client, schema: string): Promise<string[]> {
  const { rows } = await admin.query<{ table_name: string }>(
    'select table_name from information_schema.tables where table_schema = $1 order by 1',
    [schema]
  );
  return rows.map((row) => row.table_name);
}

test.describe('Database schema', () => {
  // No browser involved: once is enough.
  test.skip(({ browserName }) => browserName !== 'chromium', 'runs without a browser');
  // One worker, so the hooks run once around all tests (fullyParallel would spread them and
  // repeat the hooks).
  test.describe.configure({ mode: 'default', timeout: 60_000 });

  const id = randomBytes(4).toString('hex');
  const role = `cockpit_role_${id}`;
  const schema = `cockpit_schema_${id}`;
  const password = randomBytes(12).toString('hex');
  const admin = adminClient();
  let connected = false;

  test.beforeAll(async () => {
    await admin.connect();
    connected = true;
    // No CREATE on the database (no CREATE SCHEMA) and none on "public": only its own schema.
    await admin.query(`create role ${role} login password '${password}'`);
    await admin.query(`create schema ${schema} authorization ${role}`);
  });

  test.afterAll(async () => {
    // Playwright runs afterAll even when every test was skipped and beforeAll was not.
    if (!connected) return;
    for (const suffix of ['', '_readonly', '_drizzle']) {
      await admin.query(`drop schema if exists ${schema}${suffix} cascade`);
    }
    await admin.query(`drop role if exists ${role}`);
    await admin.end();
  });

  const asRole = (databaseSchema: string) => ({
    DATABASE_USER: role,
    DATABASE_PASSWORD: password,
    DATABASE_SCHEMA: databaseSchema
  });

  test('migrates into DATABASE_SCHEMA, history included, and is idempotent', async () => {
    const first = await migrate(asRole(schema));
    expect(first.code).toBe(0);
    expect(first.output).toMatch(/"applied_count":[1-9]/);

    const tables = await tablesIn(admin, schema);
    expect(tables).toEqual(expect.arrayContaining(['__drizzle_migrations', 'user', 'session']));

    const second = await migrate(asRole(schema));
    expect(second.code).toBe(0);
    expect(second.output).toContain('"applied_count":0');
  });

  test('stops with a clear error when DATABASE_SCHEMA does not exist', async () => {
    const result = await migrate(asRole(`${schema}_missing`));

    expect(result.code).toBe(1);
    expect(result.output).toContain(`DATABASE_SCHEMA \\"${schema}_missing\\" does not exist`);
  });

  test('stops with a clear error without CREATE on DATABASE_SCHEMA', async () => {
    await admin.query(`create schema ${schema}_readonly`);
    await admin.query(`grant usage on schema ${schema}_readonly to ${role}`);

    const result = await migrate(asRole(`${schema}_readonly`));

    expect(result.code).toBe(1);
    expect(result.output).toContain(`needs USAGE and CREATE on DATABASE_SCHEMA`);
  });

  test('carries on from a history written by drizzle-orm migrate()', async () => {
    // Existing installations were migrated by drizzle-orm's own runner.
    await admin.query(`create schema ${schema}_drizzle`);
    const legacy = adminClient(`-c search_path=${schema}_drizzle`);
    await legacy.connect();
    try {
      await drizzleMigrate(drizzle({ client: legacy }), {
        migrationsFolder: 'src/lib/server/migrations',
        migrationsSchema: `${schema}_drizzle`
      });
    } finally {
      await legacy.end();
    }

    const result = await migrate({ DATABASE_SCHEMA: `${schema}_drizzle` });

    expect(result.code).toBe(0);
    expect(result.output).toContain('"applied_count":0');
  });

  test('stops with a clear error when the tables exist without their history', async () => {
    // The app's own database was migrated without DATABASE_SCHEMA: history in "drizzle".
    const result = await migrate({ DATABASE_SCHEMA: 'public' });

    expect(result.code).toBe(1);
    expect(result.output).toContain('has no migration history');
    // Rolled back: no empty history table blocks moving the real one to "public".
    const { rows } = await admin.query("select to_regclass('public.__drizzle_migrations') as t");
    expect(rows[0].t).toBeNull();
  });
});
