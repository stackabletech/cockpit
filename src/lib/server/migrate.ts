import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { db, dbSchema } from './db.js';
import { logger } from './logging/index.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const log = logger.child({ module: 'migrations' });

// Same table as drizzle-orm's migrate(), so databases migrated by it carry on where they left off.
const HISTORY_TABLE = '__drizzle_migrations';
const DEFAULT_HISTORY_SCHEMA = 'drizzle';
// Created by the first migration; its presence without a history means the history is elsewhere.
const FIRST_TABLE = 'user';
// Arbitrary, fixed key for pg_advisory_xact_lock.
const MIGRATION_LOCK_ID = 510_000_001;

function defaultMigrationsFolder(): string {
  const shippedMigrations = resolve('migrations');
  return existsSync(shippedMigrations) ? shippedMigrations : resolve('src/lib/server/migrations');
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function assertSchemaUsable(tx: Transaction, schema: string): Promise<void> {
  const { rows } = await tx.execute<{ usage: boolean; create: boolean; current: string | null }>(
    sql`select has_schema_privilege(oid, 'USAGE') as usage, has_schema_privilege(oid, 'CREATE') as create,
          current_schema() as current
        from pg_namespace where nspname = ${schema}`
  );
  if (rows.length === 0) {
    throw new Error(
      `DATABASE_SCHEMA "${schema}" does not exist. Create it and grant the database user USAGE and CREATE on it.`
    );
  }
  if (!rows[0].usage || !rows[0].create) {
    throw new Error(`The database user needs USAGE and CREATE on DATABASE_SCHEMA "${schema}".`);
  }
  // db.ts sets search_path through the startup parameter `options`, which a connection pooler
  // may drop. The tables would then go elsewhere than the history.
  if (rows[0].current !== schema) {
    throw new Error(
      `search_path does not start with DATABASE_SCHEMA "${schema}" (current schema: ${rows[0].current ?? 'none'}). ` +
        `A connection pooler may drop the "options" startup parameter; set it with ALTER ROLE ... SET search_path = ${schema} instead.`
    );
  }
}

// Fails if the tables exist but the history doesn't.
async function assertNoTablesWithoutHistory(tx: Transaction, historySchema: string): Promise<void> {
  const { rows } = await tx.execute<{ schema: string }>(
    sql`select current_schema() as schema where exists (
          select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = current_schema() and c.relname = ${FIRST_TABLE})`
  );
  if (rows.length === 0) return;
  const tablesSchema = rows[0].schema;
  throw new Error(
    `Schema "${tablesSchema}" already contains Cockpit's tables, but "${historySchema}"."${HISTORY_TABLE}" has no migration history. ` +
      (dbSchema
        ? `If this database was migrated without DATABASE_SCHEMA, its history is in "${DEFAULT_HISTORY_SCHEMA}"."${HISTORY_TABLE}": unset DATABASE_SCHEMA, or move that table to "${dbSchema}".`
        : `If it was migrated with DATABASE_SCHEMA, set it again.`)
  );
}

async function applyMigrations(migrationsFolder: string): Promise<number> {
  const migrations = readMigrationFiles({ migrationsFolder });
  const historySchema = dbSchema ?? DEFAULT_HISTORY_SCHEMA;
  const history = sql`${sql.identifier(historySchema)}.${sql.identifier(HISTORY_TABLE)}`;

  // One transaction, so a failed start leaves no empty history table behind.
  return db.transaction(async (tx) => {
    // Replicas starting at once wait here instead of running the same migrations twice.
    await tx.execute(sql`select pg_advisory_xact_lock(${MIGRATION_LOCK_ID})`);
    // Roles limited to their own schema may not run CREATE SCHEMA, not even IF NOT EXISTS.
    if (dbSchema) {
      await assertSchemaUsable(tx, dbSchema);
    } else {
      await tx.execute(sql`create schema if not exists ${sql.identifier(historySchema)}`);
    }
    await tx.execute(
      sql`create table if not exists ${history} (id serial primary key, hash text not null, created_at bigint)`
    );
    const { rows } = await tx.execute<{ created_at: string }>(
      sql`select created_at from ${history} order by created_at desc limit 1`
    );
    const lastApplied = rows[0] ? Number(rows[0].created_at) : undefined;
    if (lastApplied === undefined) await assertNoTablesWithoutHistory(tx, historySchema);

    const pending = migrations.filter(
      (migration) => lastApplied === undefined || lastApplied < migration.folderMillis
    );
    for (const migration of pending) {
      for (const statement of migration.sql) {
        await tx.execute(sql.raw(statement));
      }
      await tx.execute(
        sql`insert into ${history} (hash, created_at) values (${migration.hash}, ${migration.folderMillis})`
      );
    }
    return pending.length;
  });
}

export async function runMigrations(migrationsFolder = defaultMigrationsFolder()) {
  try {
    log.info({ migrations_folder: migrationsFolder }, 'Running database migrations...');
    const appliedCount = await applyMigrations(migrationsFolder);
    log.info({ applied_count: appliedCount }, 'Database migrations completed successfully');
    return true;
  } catch (error) {
    log.error({ err: error, migrations_folder: migrationsFolder }, 'Database migrations failed');
    return false;
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then((success) => {
      process.exit(success ? 0 : 1);
    })
    .catch((error) => {
      log.error({ err: error }, 'Migration error');
      process.exit(1);
    });
}
