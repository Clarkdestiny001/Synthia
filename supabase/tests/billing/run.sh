#!/bin/bash
# Billing foundation test harness. Runs ONLY against a disposable PostgreSQL on this machine, reached through a Unix socket.
#
#   PGHOST=/path/to/dedicated/socket/dir PGPORT=54329 PGUSER=postgres ./run.sh
#
# Same safety rules as ../age_policy/run.sh: PGHOST must be an absolute Unix socket directory (TCP is never accepted),
# the server must have no Supabase platform roles, and the database "billing_test" must carry the harness marker.
# It builds a throwaway database from the age-policy stand-ins (../age_policy/00_stub.sql, original_defs/, 01_seed.sql),
# invented accounts (01_seed_users.sql), the three age-policy migrations and the billing migration, all pinned by
# migrations.sha256. Nothing here touches a real project.
#
# Exit codes: 0 all passed | 1 a check failed | 2 safety refusal | 3 build failed | 4 a SQL file failed to execute
#             5 wrong number of checks ran | 6 migration checksum mismatch | 7 missing tool or setup problem
set -u -o pipefail
cd "$(dirname "$0")"

EXPECTED_TOTAL=141
AP=../age_policy
DB=billing_test
MARKER=billing_harness_disposable
MIG="${MIG:-../../migrations}"
ERR=$(mktemp)
trap 'rm -f "$ERR"' EXIT

refuse() { echo "REFUSING: $*" >&2; exit 2; }
die()    { local code="$1"; shift; echo "HARNESS FAILURE: $*" >&2; exit "$code"; }

# ------------------------------------------------------------------------------------------------
# 1. Safety checks. Nothing below this block that creates or drops anything may run before it ends.
# ------------------------------------------------------------------------------------------------
command -v psql >/dev/null 2>&1 || die 7 "psql not found"
command -v python3 >/dev/null 2>&1 || die 7 "python3 not found (needed to build the mutation copy)"
command -v sha256sum >/dev/null 2>&1 || die 7 "sha256sum not found"

# Settings that could silently point psql somewhere else.
for v in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR; do
  [ -z "${!v:-}" ] || refuse "$v is set. This harness only uses an explicit Unix socket directory."
done
while IFS='=' read -r name value; do
  case "$name" in PG*|DATABASE_URL|SUPABASE_DB_URL)
    if printf '%s' "$value" | grep -qiE 'supabase|pooler|amazonaws|\.co(m)?($|[:/])'; then refuse "$name looks like a hosted database"; fi;;
  esac
done < <(env)

export PGHOST="${PGHOST:-/tmp/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"

# PGHOST must be an absolute path. Hostnames, localhost, 127.0.0.1 and ::1 are all rejected.
case "$PGHOST" in
  /*) ;;
  *)  refuse "PGHOST=$PGHOST is not an absolute Unix socket directory. TCP connections (including localhost and 127.0.0.1) are never allowed." ;;
esac
case "$PGHOST" in *..*|*\ *|*,*|*\'*|*\"*|*\;*) refuse "PGHOST contains a character that is not allowed" ;; esac
case "$PGPORT" in ''|*[!0-9]*) refuse "PGPORT must be a number" ;; esac
# Dedicated socket directory only. Shared system directories could belong to someone's real server.
case "${PGHOST%/}" in
  ""|/tmp|/var/tmp|/var/run|/run|/var/run/postgresql|/run/postgresql|/var/lib/postgresql)
    refuse "PGHOST=$PGHOST is a shared system directory. Start a dedicated disposable server with its own socket directory." ;;
esac
[ -d "$PGHOST" ] || refuse "socket directory $PGHOST does not exist"
[ -S "$PGHOST/.s.PGSQL.$PGPORT" ] || refuse "no Unix socket $PGHOST/.s.PGSQL.$PGPORT. Is the disposable server running on that port?"

# Every connection below names the socket directory explicitly, ignores ~/.psqlrc and never asks for a password.
PSQL=(psql -X -w -h "$PGHOST" -p "$PGPORT" -U "$PGUSER")

# Verify the server we are really connected to, using read-only queries only.
INFO=$("${PSQL[@]}" -d postgres -At -F '|' -v ON_ERROR_STOP=1 -c "
  select inet_server_addr() is null,
         current_setting('server_version_num')::int >= 140000,
         (select count(*) from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','supabase_storage_admin','supabase_read_only_user','dashboard_user','authenticator','pgbouncer')),
         position(rtrim('$PGHOST', '/') in (select setting from pg_settings where name = 'unix_socket_directories')) > 0,
         (select count(*) from pg_database where datname = '$DB'),
         coalesce((select shobj_description(oid, 'pg_database') from pg_database where datname = '$DB'), '')" 2>"$ERR") \
  || { cat "$ERR" >&2; refuse "could not connect to the disposable server through $PGHOST"; }
IFS='|' read -r IS_SOCKET VER_OK SUPA_ROLES SOCKET_MATCH DB_EXISTS DB_MARK <<< "$INFO"
[ "$IS_SOCKET" = "t" ]    || refuse "the connection is not a Unix socket connection (server reports a TCP address)"
[ "$VER_OK" = "t" ]       || refuse "PostgreSQL 14 or newer is required"
[ "$SUPA_ROLES" = "0" ]   || refuse "this server has Supabase platform roles. It looks like a hosted Supabase database."
[ "$SOCKET_MATCH" = "t" ] || refuse "the connected server does not list $PGHOST in its unix_socket_directories"
if [ "$DB_EXISTS" != "0" ] && [ "$DB_MARK" != "$MARKER" ]; then
  refuse "a database named $DB already exists here and is not marked as a disposable harness database. Drop or rename it yourself first."
fi
echo "safety checks passed: unix socket $PGHOST port $PGPORT, local server, no hosted-platform roles, database $DB is disposable"

# The migrations must be exactly the pinned ones (the harness must test the real files).
if [ "$MIG" != "../../migrations" ]; then
  [ "${HARNESS_ALLOW_CUSTOM_MIG:-}" = "1" ] || refuse "MIG override needs HARNESS_ALLOW_CUSTOM_MIG=1 (custom migrations are not a verification of the repository)"
  echo "WARNING: custom migration directory $MIG. Checksum verification skipped. This run does NOT verify the repository migrations."
else
  ( cd "$MIG" && sha256sum -c --quiet "$OLDPWD/migrations.sha256" ) >"$ERR" 2>&1 \
    || { cat "$ERR" >&2; die 6 "migration files do not match migrations.sha256"; }
  echo "migration checksums verified (migrations.sha256)"
fi

# ------------------------------------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------------------------------------
run_sql() {
  local f="$1" label="${2:-$1}" tmp rc
  [ -f "$f" ] || die 4 "missing SQL file: $f"
  tmp=$(mktemp)
  sed 's/^\\set ON_ERROR_STOP 0[[:space:]]*$/-- runner enforces ON_ERROR_STOP=1/' "$f" > "$tmp"
  "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -d "$DB" -o /dev/null -f "$tmp" 2>"$ERR"
  rc=$?
  rm -f "$tmp"
  if [ "$rc" -ne 0 ] || grep -q 'ERROR:' "$ERR"; then
    echo "FAILED TO EXECUTE: $label (psql exit status $rc)" >&2
    sed -n '1,10p' "$ERR" >&2
    exit 4
  fi
}
q() { "${PSQL[@]}" -d "$DB" -At -F '|' -v ON_ERROR_STOP=1 -c "$1" 2>"$ERR" || { cat "$ERR" >&2; die 4 "query failed: $1"; }; }

# 1 = migration dir. Creates the disposable database and loads everything except the test suites.
build() {
  local mig="$1" f
  "${PSQL[@]}" -d postgres -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB" -c "comment on database $DB is '$MARKER'" >/dev/null 2>"$ERR" \
    || { cat "$ERR" >&2; die 3 "could not (re)create $DB"; }
  run_sql "$AP/00_stub.sql" 00_stub.sql
  for f in "$AP"/original_defs/*.sql; do run_sql "$f" "$f"; done
  run_sql "$AP/01_seed.sql" 01_seed.sql
  run_sql 01_seed_users.sql 01_seed_users.sql
  run_sql "$mig/20261218100000_age_policy_foundation.sql" "migration age_policy_foundation"
  run_sql "$mig/20261218100100_age_policy_enforcement.sql" "migration age_policy_enforcement"
  run_sql "$mig/20261219100000_age_policy_fail_closed.sql" "migration age_policy_fail_closed"
  run_sql "$mig/20261221100120_billing_foundation.sql" "migration billing_foundation"
  run_sql "$AP/10_helpers.sql" "age 10_helpers.sql"
  run_sql 10_helpers.sql 10_helpers.sql
}

# Parallel calls from separate database sessions. $1 = SQL expression, $2 = how many, prints one result per line.
parallel_calls() {
  local expr="$1" n="$2" i out
  out=$(mktemp -d)
  for i in $(seq 1 "$n"); do
    "${PSQL[@]}" -d "$DB" -At -c "select ${expr//__I__/$i}" >"$out/$i" 2>>"$out/err" &
  done
  wait
  cat "$out"/[0-9]* 2>/dev/null
  rm -rf "$out"
}

# The concurrency stage. Many sessions hit the same allowance at the same moment. The server must never hand out more
# than the allowance, must never create two operations for one key, and must settle or release an operation once.
# Each call prints a tag such as true:new, true:replay or false:allowance_exceeded (see t_tag in 10_helpers.sql).
count_tag() { printf '%s\n' "$1" | grep -c "^$2\$"; }
concurrency_stage() {
  local r out i
  # dave: chat allowance 5, twenty different keys at the same moment, one unit each
  r=$(parallel_calls "public.t_tag(public.t_res('dave@test', 'chat', 1, 'conc-dave-' || lpad(__I__::text, 4, '0')))" 20)
  DAVE_NEW=$(count_tag "$r" 'true:new'); DAVE_NO=$(count_tag "$r" 'false:allowance_exceeded')
  # erin: voice allowance 100, twelve requests of 30 units: at most three can fit
  r=$(parallel_calls "public.t_tag(public.t_res('erin@test', 'voice', 30, 'conc-erin-' || lpad(__I__::text, 4, '0')))" 12)
  ERIN_NEW=$(count_tag "$r" 'true:new'); ERIN_NO=$(count_tag "$r" 'false:allowance_exceeded')
  # frank: the SAME key twenty times at the same moment
  r=$(parallel_calls "public.t_tag(public.t_res('frank@test', 'chat', 1, 'conc-frank-same-key'))" 20)
  FRANK_NEW=$(count_tag "$r" 'true:new'); FRANK_REPLAY=$(count_tag "$r" 'true:replay')
  # heidi: one operation, ten settles at the same moment. Exactly one may do the work.
  q "select public.t_res('heidi@test', 'chat', 1, 'conc-heidi-settle')" >/dev/null
  r=$(parallel_calls "public.t_tag(public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('heidi@test', 'conc-heidi-settle'))))" 10)
  HEIDI_NEW=$(count_tag "$r" 'true:new'); HEIDI_REPLAY=$(count_tag "$r" 'true:replay')
  # grace: one operation, ten settles and ten releases at the same moment. Exactly one outcome may win.
  q "select public.t_res('grace@test', 'chat', 1, 'conc-grace-race')" >/dev/null
  out=$(mktemp -d)
  for i in 1 2 3 4 5 6 7 8 9 10; do
    "${PSQL[@]}" -d "$DB" -At -c "select public.t_tag(public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('grace@test', 'conc-grace-race'))))" >"$out/s$i" 2>>"$out/err" &
    "${PSQL[@]}" -d "$DB" -At -c "select public.t_tag(public.t_srv('usage_release', format('%L::uuid, ''race''', public.t_op('grace@test', 'conc-grace-race'))))" >"$out/r$i" 2>>"$out/err" &
  done
  wait
  RACE_SETTLE_NEW=$(cat "$out"/s* | grep -c '^true:new$'); RACE_RELEASE_NEW=$(cat "$out"/r* | grep -c '^true:new$')
  [ ! -s "$out/err" ] || { echo "concurrency stage printed errors:" >&2; head -5 "$out/err" >&2; }
  rm -rf "$out"
}

FAILURES=0
CUM=(42 74)   # results after suites A and B; C is checked after the concurrency stage

# ------------------------------------------------------------------------------------------------
# Static checks on the migration text (style rules and the "no user metadata" rule)
# ------------------------------------------------------------------------------------------------
BM="$MIG/20261221100120_billing_foundation.sql"
STATIC=0
BMC=$(mktemp); grep -vE '^[[:space:]]*--' "$BM" > "$BMC"   # comments are allowed to explain what the code does NOT do
if grep -nP '[\x{2013}\x{2014}]' "$BM" >/dev/null 2>&1; then echo "FAIL static: the billing migration contains an em or en dash"; STATIC=$((STATIC + 1)); fi
if grep -n 'satisfies' "$BM" >/dev/null 2>&1; then echo "FAIL static: the billing migration contains the word satisfies"; STATIC=$((STATIC + 1)); fi
if grep -niE 'raw_user_meta_data|raw_app_meta_data|user_metadata' "$BMC" >/dev/null 2>&1; then echo "FAIL static: the billing migration reads user metadata"; STATIC=$((STATIC + 1)); fi
if grep -niE 'scheduler_secret|scheduler_config' "$BMC" >/dev/null 2>&1; then echo "FAIL static: the billing migration refers to the scheduler secret"; STATIC=$((STATIC + 1)); fi
if grep -niE 'service_role' "$BMC" >/dev/null 2>&1; then echo "FAIL static: the billing migration refers to a service role"; STATIC=$((STATIC + 1)); fi
rm -f "$BMC"
echo "static checks on the billing migration: $STATIC problems"
FAILURES=$((FAILURES + STATIC))

# ------------------------------------------------------------------------------------------------
# The full run: build, suites A and B, the concurrency stage, suite C. Used for the real migration and for the mutation proofs.
# ------------------------------------------------------------------------------------------------
full_run() {
  local mig="$1" got
  build "$mig"
  run_sql 20_tests_a.sql 20_tests_a.sql
  got=$(q "select count(*) from public.t_results"); [ "$got" = "${CUM[0]}" ] || die 5 "after suite A there are $got results, expected ${CUM[0]}"
  run_sql 30_tests_b.sql 30_tests_b.sql
  got=$(q "select count(*) from public.t_results"); [ "$got" = "${CUM[1]}" ] || die 5 "after suite B there are $got results, expected ${CUM[1]}"
  concurrency_stage
  "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -d "$DB" -o /dev/null \
    -v dave_new="$DAVE_NEW" -v dave_no="$DAVE_NO" -v erin_new="$ERIN_NEW" -v erin_no="$ERIN_NO" \
    -v frank_new="$FRANK_NEW" -v frank_replay="$FRANK_REPLAY" -v heidi_new="$HEIDI_NEW" -v heidi_replay="$HEIDI_REPLAY" \
    -v race_settle_new="$RACE_SETTLE_NEW" -v race_release_new="$RACE_RELEASE_NEW" -f 35_conc_check.sql 2>"$ERR" \
    || { cat "$ERR" >&2; die 4 "35_conc_check.sql failed to execute"; }
  grep -q 'ERROR:' "$ERR" && { sed -n '1,10p' "$ERR" >&2; die 4 "35_conc_check.sql printed errors"; }
  got=$(q "select count(*) from public.t_results"); [ "$got" = "$((CUM[1] + 5))" ] || die 5 "after the concurrency checks there are $got results, expected $((CUM[1] + 5))"
  run_sql 40_tests_c.sql 40_tests_c.sql
}

echo
echo "== run 1: the real migrations =="
full_run "$MIG"
TOTAL=$(q "select count(*) from public.t_results")
DISTINCT=$(q "select count(distinct name) from public.t_results")
FAILS=$(q "select count(*) from public.t_results where not ok")
[ "$TOTAL" = "$EXPECTED_TOTAL" ] || die 5 "$TOTAL checks ran, expected $EXPECTED_TOTAL"
[ "$DISTINCT" = "$TOTAL" ] || die 5 "duplicate check names ($DISTINCT distinct of $TOTAL)"
echo "concurrency counts: dave new/refused $DAVE_NEW/$DAVE_NO, erin $ERIN_NEW/$ERIN_NO, frank new/replay $FRANK_NEW/$FRANK_REPLAY, heidi settle new/replay $HEIDI_NEW/$HEIDI_REPLAY, race settle/release wins $RACE_SETTLE_NEW/$RACE_RELEASE_NEW"
echo "billing checks: $TOTAL run, $FAILS failed"
q "select 'FAIL ' || name || ' :: ' || detail from public.t_results where not ok order by n"
FAILURES=$((FAILURES + FAILS))

# ------------------------------------------------------------------------------------------------
# Mutation proofs. A temporary COPY of the billing migration is broken on purpose. The suite must then FAIL on the
# checks that guard that behaviour. The repository files are never edited.
# ------------------------------------------------------------------------------------------------
MUT=$(mktemp -d)
trap 'rm -f "$ERR"; rm -rf "$MUT"' EXIT
mutate() {  # $1 = label, $2 = python regex, $3 = replacement, $4 = expected failing check ids (comma list, in order), $5 = expected count of matches
  local label="$1" pat="$2" rep="$3" want="$4" n="$5" got failed
  cp "$MIG/20261218100000_age_policy_foundation.sql" "$MIG/20261218100100_age_policy_enforcement.sql" "$MIG/20261219100000_age_policy_fail_closed.sql" "$MUT/"
  python3 - "$BM" "$MUT/20261221100120_billing_foundation.sql" "$pat" "$rep" "$n" <<'PY' || die 7 "could not build mutated copy for $label"
import re, sys
src, dst, pat, rep, n = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5])
s = open(src).read()
found = len(re.findall(pat, s, flags=re.S))
if found != n:
    sys.exit("mutation %r: expected %d match(es), found %d" % (pat, n, found))
open(dst, "w").write(re.sub(pat, rep, s, flags=re.S))
PY
  echo
  echo "== mutation: $label =="
  HARNESS_ALLOW_CUSTOM_MIG=1 full_run "$MUT"
  failed=$(q "select coalesce(string_agg(left(name, 3), ',' order by n), '') from public.t_results where not ok")
  echo "checks that failed on the broken copy: $failed"
  if [ "$failed" = "$want" ]; then echo "mutation detected as expected"; else echo "MUTATION MISMATCH: expected [$want] but got [$failed]" >&2; FAILURES=$((FAILURES + 1)); fi
}

mutate "the atomic allowance guard is removed from usage_reserve" 'and reserved \+ consumed \+ p_units <= granted' '' "F02,F03,F09,G01,G02" 1
mutate "the policy check is removed from usage_reserve (Premium would override age rules)" "if not public\\.policy_allows_user\\(p_user, f\\.policy_capability\\) then\\s+return jsonb_build_object\\('ok', false, 'reason', 'policy_restricted'\\);\\s+end if;" '' "P16,P18,P20" 1
mutate "a draft plan becomes purchasable" "or ps is distinct from 'active'" '' "P08" 1
mutate "a missing settings row reads as enforce instead of off" "where id\\), 'off'\\)" "where id), 'enforce')" "B09,B10,C02,C07" 1
mutate "the billing secret check always passes" 'p_secret is not null and length\(p_secret\) >= 32 and exists' 'true or exists' "B01,B06,B07,K06" 1
mutate "the ledger update and delete guard is removed" 'create trigger usage_ledger_no_change before update or delete on public\.usage_ledger\s+for each row execute function public\._billing_append_only\(\);' '' "F19,R01,R03" 1
mutate "ordinary people may read every billing table" 'using \(\(select public\.is_platform_admin\(\)\)\)' 'using (true)' "S02,S03" 1

# ------------------------------------------------------------------------------------------------
# Result
# ------------------------------------------------------------------------------------------------
echo
echo "TOTAL: $TOTAL billing checks, 7 mutation proofs, $FAILURES failures"
[ "$FAILURES" = "0" ]
