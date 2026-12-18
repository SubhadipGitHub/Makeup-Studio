#!/usr/bin/env bash
# Runs the database tests in supabase/tests against a LOCAL Supabase database
# (`npx supabase db start`). Each test file runs in a transaction that is rolled back.
set -euo pipefail

export PGOPTIONS="-c client_min_messages=warning"
DB_URL="${TEST_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing to run tests against a non-local database: $DB_URL" >&2; exit 2 ;;
esac

dir="$(cd "$(dirname "$0")/../supabase/tests" && pwd)"
psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$dir/_helpers.sql" >/dev/null

failed=0
for f in "$dir"/[0-9]*.sql; do
  name="$(basename "$f")"
  if out="$( { echo 'begin;'; cat "$f"; echo; echo 'rollback;'; } | psql "$DB_URL" -q -X -v ON_ERROR_STOP=1 2>&1 )"; then
    echo "ok    $name"
  else
    echo "FAIL  $name"
    echo "$out" | grep -E 'ERROR|FAIL|CONTEXT' | sed 's/^/      /'
    failed=1
  fi
done
exit $failed
