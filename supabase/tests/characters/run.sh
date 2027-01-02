#!/usr/bin/env bash
# Tests for picture and character removal in the app layer. No network and no database: fetch plays Supabase.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$root"
npx esbuild "$here/entry.ts" --bundle --platform=node --format=esm --outfile="$out/entry.mjs" --log-level=error \
  --define:import.meta.env='{"VITE_SUPABASE_URL":"https://db.test","VITE_SUPABASE_ANON_KEY":"anon-key"}'
CH_BUNDLE="$out/entry.mjs" CH_ROOT="$root" node --test --test-reporter=spec "$here/removal.test.mjs"
