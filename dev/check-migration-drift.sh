#!/usr/bin/env bash
# Fails if src/lib/server/schema.ts or auth-schema.ts changed without a migration, i.e. if
# `npm run db:generate` would write a new one. Generates into a copy, so the repo stays untouched.
set -euo pipefail

cd "$(dirname "$0")/.."
migrations=src/lib/server/migrations

copy=$(mktemp -d)
log=$(mktemp)
trap 'rm -rf "$copy" "$log"' EXIT
cp -r "$migrations/." "$copy"

# generate never connects, but drizzle.config.ts requires the connection variables.
# drizzle-kit prefixes "./" to the output folder, so it must be relative.
# Without a terminal, drizzle-kit can't ask whether a column or table was renamed: it prints an
# error and still exits 0. So only its "no changes" message counts as a pass.
status=0
DRIZZLE_ENV_FILE=/nonexistent DRIZZLE_OUT=$(realpath --relative-to=. "$copy") \
  DATABASE_HOST=unused DATABASE_PORT=5432 DATABASE_NAME=unused \
  DATABASE_USER=unused DATABASE_PASSWORD=unused \
  timeout 120 npx drizzle-kit generate < /dev/null > "$log" 2>&1 || status=$?

if [ "$status" -eq 0 ] && grep -q 'No schema changes, nothing to migrate' "$log"; then
  exit 0
fi

echo "The database schema changed without a migration. Run npm run db:generate and commit the result."
if ! diff -rq "$migrations" "$copy"; then
  exit 1
fi
echo "drizzle-kit could not generate it here (exit code $status), e.g. because it has to ask about a rename:"
cat "$log"
exit 1
