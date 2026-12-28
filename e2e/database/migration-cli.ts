import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';

// Helpers for specs that run the migration CLI against the test PostgreSQL.

const run = promisify(execFile);
const tsx = resolve('node_modules/.bin/tsx');
const migrateScript = resolve('src/lib/server/migrate.ts');

/** A client as the test database's owner; `options` e.g. `-c search_path=<schema>`. */
export function adminClient(options?: string) {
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

/**
 * Runs src/lib/server/migrate.ts as a child process. It applies `<cwd>/migrations` if that exists
 * (as in the container image), else the repository's migrations.
 */
export async function migrateCli(env: Record<string, string>, cwd?: string) {
  try {
    const { stdout } = await run(tsx, [migrateScript], {
      cwd,
      env: { ...process.env, LOG_PRETTY: 'false', LOG_LEVEL: 'info', ...env }
    });
    return { code: 0, output: stdout };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    return { code, output: stdout + stderr };
  }
}
