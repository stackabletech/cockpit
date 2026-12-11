-- Data as it could exist after 0001_common_spot. Never change it once released, like a migration.

INSERT INTO "user_recent_searches" ("id", "user_id", "connection_id", "buckets", "query", "use_regex", "exclude_patterns") VALUES
  ('c0000000-0000-4000-8000-000000000001', 'user-alice', 'a0000000-0000-4000-8000-000000000001', '["data"]', 'report', false, '{}'),
  ('c0000000-0000-4000-8000-000000000002', 'user-alice', 'a0000000-0000-4000-8000-000000000001', '[]', '^log-.*', true, '{tmp}'),
  ('c0000000-0000-4000-8000-000000000003', 'user-bob', 'b0000000-0000-4000-8000-000000000001', '[]', 'report', false, '{}');

-- The second manifest's connection no longer exists: 0002 deletes it before adding the foreign key.
INSERT INTO "storage_download_manifests" ("id", "user_id", "connection_id", "bucket", "prefix", "entries", "format", "expires_at") VALUES
  ('d0000000-0000-4000-8000-000000000001', 'user-alice', 'a0000000-0000-4000-8000-000000000001', 'data', 'reports/', '[]', 'zip', now() + interval '1 hour'),
  ('d0000000-0000-4000-8000-000000000002', 'user-alice', 'ffffffff-0000-4000-8000-000000000000', 'data', '', '[]', 'zip', now() + interval '1 hour'),
  ('d0000000-0000-4000-8000-000000000003', 'user-bob', 'b0000000-0000-4000-8000-000000000001', 'logs', '', '[]', 'tar', now() + interval '1 hour');
