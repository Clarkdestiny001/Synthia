#!/usr/bin/env bash
# Runs the provider stabilisation tests. No network and no real keys: every provider and database call is mocked.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node "$here/build.mjs" "$out"
PV_BUNDLE_DIR="$out" node --test --test-reporter=spec "$here/providers.unit.test.mjs" "$here/providers.chain.test.mjs" "$here/providers.routes.test.mjs"
