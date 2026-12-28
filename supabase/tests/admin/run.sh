#!/usr/bin/env bash
# Tests for the Admin Centre data layer. No real network and no database: fetch is replaced by a stub.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$root"
npx esbuild "$here/entry.ts" --bundle --platform=node --format=esm --outfile="$out/entry.mjs" --log-level=error \
  --define:import.meta.env='{"VITE_SUPABASE_URL":"https://example.invalid","VITE_SUPABASE_ANON_KEY":"anon"}'
AD_BUNDLE="$out/entry.mjs" AD_ROOT="$root" node --test --test-reporter=spec "$here/admin.test.mjs"
