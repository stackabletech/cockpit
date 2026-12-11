// Kept free of SvelteKit imports: drizzle.config.ts uses it outside Vite.

// Lower case only: PostgreSQL folds unquoted names to lower case, so `Cockpit` in psql is
// `cockpit`. No `$`, so `$user` in search_path keeps its special meaning out of reach.
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Reads `DATABASE_SCHEMA`, the PostgreSQL schema that holds Cockpit's tables and migration
 * history. `undefined` (unset or blank) keeps the defaults: tables in the first schema of the
 * role's `search_path`, history in `drizzle`.
 */
export function databaseSchema(env: Record<string, string | undefined>): string | undefined {
  const raw = env.DATABASE_SCHEMA?.trim();
  if (!raw) return undefined;
  if (!SCHEMA_NAME.test(raw)) {
    throw new Error(
      `DATABASE_SCHEMA must be a lower-case PostgreSQL name (a-z, 0-9 and _, not starting with a digit, at most 63 characters; got "${raw}")`
    );
  }
  return raw;
}
