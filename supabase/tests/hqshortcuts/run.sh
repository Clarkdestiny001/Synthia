#!/usr/bin/env bash
# Tests for the shortcut buttons under HQ replies. Pure logic, no network.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$root"
npx esbuild "$root/src/admin/hqShortcuts.ts" --bundle --platform=node --format=esm --outfile="$out/shortcuts.mjs" --log-level=error
HQS_BUNDLE="$out/shortcuts.mjs" HQS_ROOT="$root" node --test --test-reporter=spec "$here/shortcuts.test.mjs"
