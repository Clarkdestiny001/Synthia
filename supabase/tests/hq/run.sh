#!/usr/bin/env bash
# Tests for Synthia HQ (the private owner chat).
# No network and no database: fetch is replaced by a stub that plays Supabase and the AI provider.
# The SQL is checked as text here. The same rules were also run on the live database in a rolled back test.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here"
while [ ! -f "$root/package.json" ] && [ "$root" != "/" ]; do root="$(dirname "$root")"; done
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$root"
cat > "$out/entry.ts" <<ENTRY
export { default as handler } from "$root/api/hq-chat";
export { buildHqSystem, splitProposals, cleanReply, renderSnapshot, MAX_OWNER_MESSAGE_CHARS } from "$root/api/_lib/hq";
ENTRY
npx esbuild "$out/entry.ts" --bundle --platform=node --format=esm --outfile="$out/entry.mjs" --log-level=error \
  --define:import.meta.env='{"VITE_SUPABASE_URL":"https://example.invalid","VITE_SUPABASE_ANON_KEY":"anon"}'
HQ_BUNDLE="$out/entry.mjs" HQ_ROOT="$root" \
  VITE_SUPABASE_URL="https://db.test" VITE_SUPABASE_ANON_KEY="anon-key" GROQ_API_KEY="g-test" SCHEDULER_SECRET="sched" \
  node --test --test-reporter=spec "$here/hq.test.mjs"
