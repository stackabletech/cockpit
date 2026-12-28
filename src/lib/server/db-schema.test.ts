import { describe, expect, it } from 'vitest';
import { databaseSchema } from './db-schema';

describe('databaseSchema', () => {
  it.each([undefined, '', '  '])('is undefined for %j', (value) => {
    expect(databaseSchema({ DATABASE_SCHEMA: value })).toBeUndefined();
  });

  it.each(['cockpit', '_tenant_1', ' cockpit ', 'a'.repeat(63)])('accepts %j', (value) => {
    expect(databaseSchema({ DATABASE_SCHEMA: value })).toBe(value.trim());
  });

  it.each([
    'Cockpit',
    '1cockpit',
    '$user',
    'a'.repeat(64),
    'app,public',
    'app public',
    'app"; drop table "user',
    'schéma'
  ])('rejects %j', (value) => {
    expect(() => databaseSchema({ DATABASE_SCHEMA: value })).toThrow('DATABASE_SCHEMA must be');
  });
});
