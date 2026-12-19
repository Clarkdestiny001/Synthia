#!/bin/bash
# Self test for run.sh: proves the runner refuses unsafe targets and stops on errors.
# It uses the same disposable local server as run.sh (dedicated Unix socket directory) and the same safety checks.
#
#   PGHOST=/path/to/dedicated/socket/dir PGPORT=54329 PGUSER=postgres ./selftest.sh
#
# Every case runs run.sh (or a modified COPY of the harness in a temporary directory) and checks its exit code and message.
# The repository files are never modified.
set -u -o pipefail
cd "$(dirname "$0")"
HERE=$(pwd)
selfrefuse() { echo "SELFTEST REFUSING: $*" >&2; exit 2; }
# Independent safety validation. This runs BEFORE any database connection is attempted (no psql call exists above this block).
for v in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR; do
  [ -z "${!v:-}" ] || selfrefuse "$v is set. Only an explicit Unix socket directory is allowed."
done
while IFS='=' read -r name value; do
  case "$name" in PG*|DATABASE_URL|SUPABASE_DB_URL)
    if printf '%s' "$value" | grep -qiE 'supabase|pooler|amazonaws|\.co(m)?($|[:/])'; then selfrefuse "$name looks like a hosted database"; fi;;
  esac
done < <(env)
export PGHOST="${PGHOST:-/tmp/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
case "$PGHOST" in /*) ;; *) selfrefuse "PGHOST=$PGHOST is not an absolute Unix socket directory (TCP, localhost and 127.0.0.1 are never allowed)";; esac
case "$PGHOST" in *..*|*\ *|*,*|*\'*|*\"*|*\;*) selfrefuse "PGHOST contains a character that is not allowed";; esac
case "$PGPORT" in ''|*[!0-9]*) selfrefuse "PGPORT must be a number";; esac
case "${PGHOST%/}" in ""|/tmp|/var/tmp|/var/run|/run|/var/run/postgresql|/run/postgresql|/var/lib/postgresql) selfrefuse "PGHOST=$PGHOST is a shared system directory";; esac
[ -d "$PGHOST" ] || selfrefuse "socket directory $PGHOST does not exist"
[ -S "$PGHOST/.s.PGSQL.$PGPORT" ] || selfrefuse "no Unix socket $PGHOST/.s.PGSQL.$PGPORT"
command -v psql >/dev/null 2>&1 || { echo "psql not found" >&2; exit 7; }
PASS=0; FAIL=0; OUT=$(mktemp); WORK=$(mktemp -d)
trap 'rm -f "$OUT"; rm -rf "$WORK"' EXIT

check() { # name expected_exit message_regex
  local name="$1" want="$2" re="$3" got="$4"
  if [ "$got" = "$want" ] && grep -qE "$re" "$OUT" && ! grep -q '^TOTAL:' "$OUT"; then PASS=$((PASS + 1)); echo "PASS  $name (exit $got)"
  else FAIL=$((FAIL + 1)); echo "FAIL  $name: exit $got, wanted $want, message pattern '$re'"; sed -n '1,6p' "$OUT"; fi
}

MARK=age_policy_harness_disposable
psqlq() { psql -X -w -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -At -v ON_ERROR_STOP=1 "$@"; }
# Never create or change anything inside an existing database unless it carries the exact disposable marker.
dbmark() { psqlq -d postgres -c "select coalesce(shobj_description(oid, 'pg_database'), '<no comment>') from pg_database where datname = 'age_policy_test'"; }
existing=$(psqlq -d postgres -c "select count(*) from pg_database where datname = 'age_policy_test'") || exit 7
if [ "$existing" = "1" ]; then
  [ "$(dbmark)" = "$MARK" ] || selfrefuse "existing database age_policy_test does not carry the exact marker $MARK. Nothing was created or changed in it."
else
  "$HERE/run.sh" >/dev/null 2>&1 || { echo "setup run failed" >&2; exit 7; }
  [ "$(dbmark)" = "$MARK" ] || selfrefuse "age_policy_test was created without the marker"
fi
# A canary inside the disposable database. If any refused run reached a destructive command, the canary would be gone.
psqlq -d age_policy_test -c "drop table if exists public.selftest_canary; create table public.selftest_canary (id int)" >/dev/null
canary() { psqlq -d age_policy_test -c "select count(*) from information_schema.tables where table_name = 'selftest_canary'"; }

echo "== selftest.sh validates its own target before any connection =="
for h in 127.0.0.1 localhost db.abcdefgh.supabase.co /tmp relative/dir; do
  PGHOST="$h" "$HERE/selftest.sh" >"$OUT" 2>&1; check "selftest.sh itself rejects PGHOST=$h before connecting" 2 'SELFTEST REFUSING' $?
done
PGHOSTADDR=127.0.0.1 "$HERE/selftest.sh" >"$OUT" 2>&1; check "selftest.sh itself rejects PGHOSTADDR" 2 'SELFTEST REFUSING' $?
PGSERVICE=prod "$HERE/selftest.sh" >"$OUT" 2>&1; check "selftest.sh itself rejects PGSERVICE" 2 'SELFTEST REFUSING' $?
echo "== an unmarked existing database is never touched =="
psqlq -d age_policy_test -c "drop table if exists public.selftest_canary" >/dev/null
psqlq -d postgres -c "comment on database age_policy_test is 'not the marker'" >/dev/null
PGOID_BEFORE=$(psqlq -d postgres -c "select oid from pg_database where datname='age_policy_test'")
"$HERE/selftest.sh" >"$OUT" 2>&1; got=$?
psqlq -d postgres -c "comment on database age_policy_test is '$MARK'" >/dev/null
check "selftest.sh refuses an existing database without the exact marker" 2 'does not carry the exact marker' $got
[ "$(psqlq -d age_policy_test -c "select count(*) from information_schema.tables where table_name='selftest_canary'")" = "0" ] \
  && [ "$(psqlq -d postgres -c "select oid from pg_database where datname='age_policy_test'")" = "$PGOID_BEFORE" ] \
  && { PASS=$((PASS + 1)); echo "PASS  nothing was created in, and the database was not recreated by, the unmarked-database run"; } \
  || { FAIL=$((FAIL + 1)); echo "FAIL  an unmarked database was modified"; }
psqlq -d age_policy_test -c "drop table if exists public.selftest_canary; create table public.selftest_canary (id int)" >/dev/null
echo "== refusals (nothing may be dropped or created) =="
for h in 127.0.0.1 localhost ::1 db.abcdefgh.supabase.co aws-0-eu.pooler.supabase.com relative/dir; do
  PGHOST="$h" "$HERE/run.sh" >"$OUT" 2>&1; check "PGHOST=$h is rejected" 2 'REFUSING' $?
done
for h in /tmp /var/run/postgresql /run/postgresql; do
  PGHOST="$h" "$HERE/run.sh" >"$OUT" 2>&1; check "shared directory $h is rejected" 2 'REFUSING' $?
done
PGHOST="$WORK/no_such_dir" "$HERE/run.sh" >"$OUT" 2>&1; check "missing socket directory is rejected" 2 'REFUSING' $?
PGHOSTADDR=127.0.0.1 "$HERE/run.sh" >"$OUT" 2>&1; check "PGHOSTADDR is rejected even with a valid socket" 2 'REFUSING' $?
PGSERVICE=prod "$HERE/run.sh" >"$OUT" 2>&1; check "PGSERVICE is rejected" 2 'REFUSING' $?
DATABASE_URL="postgresql://postgres:x@db.abc.supabase.co:5432/postgres" "$HERE/run.sh" >"$OUT" 2>&1; check "hosted DATABASE_URL in the environment is rejected" 2 'REFUSING' $?
PGPORT=1 "$HERE/run.sh" >"$OUT" 2>&1; check "port with no socket is rejected" 2 'REFUSING' $?
MIG=/tmp "$HERE/run.sh" >"$OUT" 2>&1; check "MIG override without explicit permission is rejected" 2 'REFUSING' $?
if [ "$(canary)" = "1" ]; then PASS=$((PASS + 1)); echo "PASS  canary table survived every refused run (nothing destructive executed)"; else FAIL=$((FAIL + 1)); echo "FAIL  canary table is gone"; fi

echo "== a real TCP attempt (if the server listens on TCP) =="
# The runner must not even try. We prove it never opens a TCP connection by pointing at a TCP port nobody listens on.
PGHOST=127.0.0.1 PGPORT=1 "$HERE/run.sh" >"$OUT" 2>&1; check "TCP to 127.0.0.1:1 is rejected before connecting" 2 'never allowed' $?

echo "== static scan of run.sh =="
bad=$(awk '/^[ \t]*#/ {next} /psql/ && !/PSQL=\(psql/ && !/command -v psql/ && !/psql not found/ && !/psql exit status/ {print NR": "$0}' "$HERE/run.sh")
if [ -n "$bad" ]; then FAIL=$((FAIL + 1)); echo "FAIL  run.sh calls psql outside the PSQL array:"; echo "$bad"; else PASS=$((PASS + 1)); echo "PASS  every psql call goes through the PSQL array (explicit socket directory)"; fi
if grep -qiE 'supabase\.(co|com)|pooler\.|postgresql://|postgres://' <(grep -vE '^\s*#|refuse |grep -qiE' "$HERE/run.sh"); then FAIL=$((FAIL + 1)); echo "FAIL  run.sh mentions a hosted address outside a guard"; else PASS=$((PASS + 1)); echo "PASS  run.sh contains no connection string or hosted address (only guards that refuse them)"; fi

echo "== error handling on a COPY of the harness =="
copy() { rm -rf "$WORK/t"; mkdir -p "$WORK/t/supabase/tests" "$WORK/t/supabase/migrations"; cp -r "$HERE" "$WORK/t/supabase/tests/age_policy"; cp "$HERE"/../../migrations/20261218100*.sql "$WORK/t/supabase/migrations/"; }
runcopy() { ( cd "$WORK/t/supabase/tests/age_policy" && ./run.sh ) >"$OUT" 2>&1; }

copy; runcopy; if [ $? = 0 ] && grep -q '^TOTAL: 267 checks .* 0 failures' "$OUT"; then PASS=$((PASS + 1)); echo "PASS  unmodified copy passes (267 checks, 0 failures)"; else FAIL=$((FAIL + 1)); echo "FAIL  unmodified copy did not pass"; tail -3 "$OUT"; fi

copy; printf '\nselect * from public.this_table_does_not_exist;\n' >> "$WORK/t/supabase/tests/age_policy/70_scenarios.sql"; runcopy; check "SQL error in the scenario file stops the runner" 4 'FAILED TO EXECUTE: 70_scenarios.sql' $?
copy; printf '\nselect * from public.this_table_does_not_exist;\n' >> "$WORK/t/supabase/tests/age_policy/50_tests_d.sql"; runcopy; check "SQL error in a regression suite stops the runner" 4 'FAILED TO EXECUTE: 50_tests_d.sql' $?
copy; printf '\nselect 1/0;\n' >> "$WORK/t/supabase/tests/age_policy/01_seed.sql"; runcopy; check "SQL error in the seed file stops the build" 4 'FAILED TO EXECUTE: 01_seed.sql' $?
copy; sed -i '16,17d' "$WORK/t/supabase/tests/age_policy/60_tests_e.sql"; runcopy; check "a regression check silently missing is detected" 5 'expected' $?
copy; sed -i "0,/^select public.t_s('R02'/{/^select public.t_s('R02'/d}" "$WORK/t/supabase/tests/age_policy/70_scenarios.sql"; runcopy; check "a scenario silently missing is detected" 5 'expected 108' $?
copy; echo '-- tampered' >> "$WORK/t/supabase/migrations/20261218100100_age_policy_enforcement.sql"; runcopy; check "a changed migration file is detected" 6 'do not match migrations.sha256' $?
copy; sed -i "s/'0', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select user_id from public.feedback')/'1', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select user_id from public.feedback')/" "$WORK/t/supabase/tests/age_policy/70_scenarios.sql"
( cd "$WORK/t/supabase/tests/age_policy" && ./run.sh ) >"$OUT" 2>&1; got=$?
if [ "$got" = "1" ] && grep -qE '^TOTAL: 267 checks .* [1-9][0-9]* failures' "$OUT"; then PASS=$((PASS + 1)); echo "PASS  a genuinely failing check gives exit 1 and a non-zero failure count"; else FAIL=$((FAIL + 1)); echo "FAIL  failing check not reported correctly (exit $got)"; tail -3 "$OUT"; fi

echo
echo "SELFTEST: $PASS passed, $FAIL failed"
[ "$FAIL" = "0" ]
