#!/bin/bash
# The course's browser checks on real Linux. serve-runtime.cjs serves the
# built course at /c-foundry/ and the pinned runtime's version folder at its
# own path on http://127.0.0.1:8156, as GitHub Pages serves both on one
# origin. runtime-browser.cjs starts its own server on a free port.
# Usage: RUNTIME_ROOT=DIR bash tests/check-browser.sh
#   DIR holds the release's SHA256SUMS and runtime-linux/<version>/, from its
#   offline archive. Needs CHROMIUM and NODE_PATH (Playwright).
set -eu
: "${RUNTIME_ROOT:?set RUNTIME_ROOT to the unpacked offline archive of the pinned runtime release}"
node tests/serve-runtime.cjs "$RUNTIME_ROOT" .work/web/c-foundry > .work/http.log 2>&1 &
server=$!
trap 'kill "$server" || true' EXIT
for n in {1..120}; do
  kill -0 "$server"
  if curl -fsS http://127.0.0.1:8156/c-foundry/ >/dev/null 2>&1; then break; fi
  sleep 1
done
kill -0 "$server"
# These start no Linux, so they run side by side.
node tests/steps-browser.cjs > .work/steps.log 2>&1 &
steps=$!
node tests/browser.cjs
node tests/pilot-browser.cjs
node tests/repeat-browser.cjs
node tests/stay-browser.cjs
wait "$steps" || { cat .work/steps.log; exit 1; }
cat .work/steps.log
node tests/pilot-real-browser.cjs
node tests/document-browser.cjs
node tests/header-check.cjs http://127.0.0.1:8156/c-foundry/ http://127.0.0.1:8156/c-foundry/chapters/first-program/ http://127.0.0.1:8156/c-foundry/chapters/first-program/lesson-1/ http://127.0.0.1:8156/c-foundry/chapters/values/ http://127.0.0.1:8156/c-foundry/chapters/values/task/
node tests/runtime-browser.cjs "$RUNTIME_ROOT"
