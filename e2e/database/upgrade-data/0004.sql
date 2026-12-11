-- Data as it could exist after 0004_user_bookmarks. Never change it once released, like a migration.

INSERT INTO "user_bookmarks" ("id", "user_id", "product_id", "name", "environment", "url", "pinned") VALUES
  ('e0000000-0000-4000-8000-000000000001', 'user-alice', 'trino', 'Trino prod', 'prod', 'https://trino.example.com', true),
  ('e0000000-0000-4000-8000-000000000002', 'user-alice', 'storage', 'Garage', 'dev', 'https://garage.example.com', false);
