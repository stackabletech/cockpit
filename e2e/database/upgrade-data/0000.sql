-- Data as it could exist after 0000_initial_schema.
INSERT INTO "user" ("id", "name", "email", "username") VALUES
  ('user-alice', 'Alice', 'alice@example.com', 'alice_trino'),
  ('user-bob', 'Bob', 'bob@example.com', 'bob_trino'),
  ('user-carol', 'Carol', 'carol@example.com', NULL);

INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "updated_at") VALUES
  ('account-alice', 'oidc-alice', 'oidc', 'user-alice', now()),
  ('account-bob', 'oidc-bob', 'oidc', 'user-bob', now());

INSERT INTO "session" ("id", "expires_at", "token", "updated_at", "user_id", "active_storage_connection_id") VALUES
  ('session-alice', now() + interval '1 day', 'token-alice', now(), 'user-alice', 'a0000000-0000-4000-8000-000000000001'),
  ('session-bob', now() + interval '1 day', 'token-bob', now(), 'user-bob', NULL);

INSERT INTO "user_storage_connections" ("id", "user_id", "name", "encrypted_payload", "hash", "additional_buckets") VALUES
  ('a0000000-0000-4000-8000-000000000001', 'user-alice', 'Garage', 'payload-1', 'hash-1', '["extra"]'),
  ('a0000000-0000-4000-8000-000000000002', 'user-alice', 'Archive', 'payload-2', 'hash-2', '[]'),
  ('b0000000-0000-4000-8000-000000000001', 'user-bob', 'Garage', 'payload-3', 'hash-3', '[]');

INSERT INTO "verification" ("id", "identifier", "value", "expires_at") VALUES
  ('verification-1', 'state-1', 'value-1', now() + interval '1 hour');
