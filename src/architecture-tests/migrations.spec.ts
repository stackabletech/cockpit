/**
 * Migrations must not name a schema. Tables go to the first schema of the search_path, which
 * DATABASE_SCHEMA sets, so a reference to "public" points at a table that may not exist there.
 * drizzle-kit writes `"public".` into foreign keys and enum types; `npm run db:generate` strips it.
 */

import { describe, expect, it } from 'vitest';
import { checkFiles, findFiles } from './helpers';

describe('Database migrations', () => {
  it('do not qualify table names with the public schema', () => {
    const files = findFiles('src/lib/server/migrations', /\.sql$/);
    const violations = checkFiles(
      files,
      (content) => !content.includes('"public".'),
      'must not reference "public": run npm run db:generate, which strips it'
    );

    expect(files.length).toBeGreaterThan(0);
    expect(violations).toStrictEqual([]);
  });
});
