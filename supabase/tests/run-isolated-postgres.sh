#!/usr/bin/env bash
set -euo pipefail

root_dir=$(cd "$(dirname "$0")/../.." && pwd)
pg_bin_dir=${PG_BINDIR:-$(pg_config --bindir)}
test_dir=$(mktemp -d "${TMPDIR:-/tmp}/mentrily-gem-pg.XXXXXXXX")

cleanup() {
  if [[ -f "$test_dir/data/postmaster.pid" ]]; then
    "$pg_bin_dir/pg_ctl" -D "$test_dir/data" -m fast stop >/dev/null || true
  fi
  rm -rf "$test_dir"
}
trap cleanup EXIT

"$pg_bin_dir/initdb" -D "$test_dir/data" -A trust --no-locale >/dev/null
"$pg_bin_dir/pg_ctl" -D "$test_dir/data" -o "-k $test_dir -p 55449 -c listen_addresses=''" -l "$test_dir/server.log" start >/dev/null

psql_cmd=("$pg_bin_dir/psql" -X -h "$test_dir" -p 55449 -d postgres -v ON_ERROR_STOP=1)

"${psql_cmd[@]}" <<'SQL'
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
SQL

for migration in "$root_dir"/supabase/migrations/*.sql; do
  "${psql_cmd[@]}" -f "$migration"
done
"${psql_cmd[@]}" -f "$root_dir/supabase/tests/contract_rls.sql"

printf '%s\n' 'mentrily-gem isolated PostgreSQL migrations & RLS contract tests passed.'
