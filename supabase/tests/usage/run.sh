#!/usr/bin/env bash
# Tests for the usage recording (shadow mode). No network, no database.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$root"
npx esbuild "$here/entry.ts" --bundle --platform=node --format=esm --outfile="$out/entry.mjs" --log-level=error
US_BUNDLE="$out/entry.mjs" US_ROOT="$root" node --test --test-reporter=spec "$here/usage.test.mjs"
