#!/usr/bin/env bash
# Tests for owner recognition, Synthia's authority text and owner request handling.
# No network and no database: fetch is replaced by a stub, and the SQL is checked as text.
# Works from any folder inside the project (it finds package.json by walking up).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here"
while [ ! -f "$root/package.json" ] && [ "$root" != "/" ]; do root="$(dirname "$root")"; done
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$root"
cat > "$out/entry.ts" <<ENTRY
export { buildSystemPrompt, describeAuthority, escalationOffered, standingOf, DEFAULT_CAPABILITIES } from "$root/api/_lib/prompt";
export { checkOwner } from "$root/api/_lib/owner";
export { factLines, stepLabel } from "$root/src/admin/adminText";
ENTRY
npx esbuild "$out/entry.ts" --bundle --platform=node --format=esm --outfile="$out/entry.mjs" --log-level=error \
  --define:import.meta.env='{"VITE_SUPABASE_URL":"https://example.invalid","VITE_SUPABASE_ANON_KEY":"anon"}'
OW_BUNDLE="$out/entry.mjs" OW_ROOT="$root" node --test --test-reporter=spec "$here/owner.test.mjs"
