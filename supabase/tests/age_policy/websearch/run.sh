#!/usr/bin/env bash
# Runs the web search tests. No network and no real keys: every provider and database call is mocked.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node "$here/build.mjs" "$out"
WS_BUNDLE_DIR="$out" node --test --test-reporter=spec "$here/websearch.unit.test.mjs" "$here/websearch.handler.test.mjs"
