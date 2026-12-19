# Age policy test harness

Purpose: prove the registration and enforcement flow works without creating real users or touching production.

## Two parts

1. `run.sh` runs entirely on a throwaway LOCAL Postgres (14 or newer). It refuses to run against any host that is not local.
   It builds a database called `age_policy_test` from:
   - `00_stub.sql`: stand-ins for the Supabase pieces (auth.users, auth.uid, roles, the app tables and their existing policies)
   - `original_defs/`: the original function bodies as they were before the age policy
   - `01_seed.sql`: four invented legacy accounts (adult, 16 year old, no DOB, impossible DOB)
   - the two REAL migrations in `../../migrations/` (nothing is re-implemented, so the tests exercise the real triggers, resolver and RLS)
   Signups are real INSERTs into the stub `auth.users`, so the real trigger functions run. The whole database is dropped and rebuilt, so
   nothing depends on a rollback and nothing can escape to a real service (no network is used).
2. `live_readonly_checks.sql` is SELECT only and safe for the production SQL Editor. It checks configuration, RLS, grants, triggers,
   hash drift against the repository, and pure resolver cases. It never reads a DOB, email or content.

## Run it

    # one time: any local Postgres server, for example
    #   initdb -D /tmp/pgtest/data && pg_ctl -D /tmp/pgtest/data -o "-p 54329 -k /tmp/pgtest" start
    cd supabase/tests/age_policy
    PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres ./run.sh

Exit code 0 means every check passed. A failure prints the expected and the actual value.
To test an edited migration copy, set `MIG=/path/to/migrations`.

## Files

| File | What it does |
|---|---|
| run.sh | builds the disposable database three times (regression suites, scenario matrix, then a mutation build that removes the main RLS gate and must make X01 to X04 fail) and prints the report |
| 20 to 60 `*_tests_*.sql` | 155 regression checks (age maths, country decisions, registration trigger, OAuth gate, appeals, RLS, scheduler, fail closed, teen switches) |
| 70_scenarios.sql | 108 scenarios, each with an EXPECTED and an ACTUAL column |
| live_readonly_checks.sql | read only production verification |
| RESULTS.md | the last recorded run |

## Fixtures are invented

Country approvals in the test database use references like `TEST-FIXTURE-NG` and a made up country code `ZZ`. Vietnam is never approved.
These exist only in the disposable database. Production approvals must come from real legal review.
