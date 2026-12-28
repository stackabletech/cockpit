import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { logger } from './logging';
import { trustCaCerts } from './ca-certs';
import { databaseSsl, databaseTlsMode } from './db-tls';
import { databaseSchema } from './db-schema';

const log = logger.child({ module: 'database' });

// Vite loads .env.development into SvelteKit's env, not process.env.
// The fallback also supports the standalone migration CLI used by dev/setup.sh.
const envModule = await import('$env/dynamic/private').catch(() => null);
const env = envModule?.env ?? process.env;

const isProduction = process.env.NODE_ENV === 'production';

// The first server module to load, both in the app (via auth, before OIDC discovery) and in
// the migration CLI, so the CA certificates are trusted before any TLS connection opens.
const trustedCaFiles = trustCaCerts(env);
if (trustedCaFiles.length > 0) {
  log.info({ ca_files: trustedCaFiles }, 'Trusting additional CA certificates');
}

if (isProduction && !env.DATABASE_PASSWORD) {
  throw new Error('DATABASE_PASSWORD must be set in production');
}

// Parse connection credentials from environment variables
const dbHost = env.DATABASE_HOST || 'localhost';
const dbPort = parseInt(env.DATABASE_PORT || '5432', 10);
const dbName = env.DATABASE_NAME || 'cockpit';
const dbUser = env.DATABASE_USER || 'cockpit';
if (!env.DATABASE_PASSWORD) {
  log.warn('DATABASE_PASSWORD not set, using default development password');
}
const dbPassword = env.DATABASE_PASSWORD || 'cockpit-dev-password';

// DATABASE_TLS_MODE: verify-full (production default), require or disable (development default).
// For a private CA, add it to STACKABLE_COCKPIT_TLS_CA_CERTS.
const tlsMode = databaseTlsMode(env, isProduction);
if (isProduction && tlsMode !== 'verify-full') {
  log.warn(
    { tls_mode: tlsMode },
    tlsMode === 'disable'
      ? 'Database TLS is disabled'
      : 'Database TLS certificate verification is disabled'
  );
}
log.debug({ tls_mode: tlsMode }, 'Database TLS');
const sslMode = databaseSsl(tlsMode);

/** The schema set with DATABASE_SCHEMA, or `undefined` for the role's default search_path. */
export const dbSchema = databaseSchema(env);
if (dbSchema) log.info({ schema: dbSchema }, 'Using database schema');

// Create a connection pool
const pool = new Pool({
  host: dbHost,
  port: dbPort,
  database: dbName,
  user: dbUser,
  password: dbPassword,
  ssl: sslMode,
  // Unqualified table names in queries and migrations resolve to this schema.
  ...(dbSchema && { options: `-c search_path=${dbSchema}` }),
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000
});

pool.on('error', (err) => {
  log.error({ error: err }, 'Unexpected error on idle client');
});

// Create Drizzle instance
export const db = drizzle({ client: pool });

// Graceful shutdown
export async function closeDb(): Promise<void> {
  try {
    await pool.end();
    log.info('Database pool closed');
  } catch (error) {
    log.error({ error }, 'Error closing database pool');
  }
}
