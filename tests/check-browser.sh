#!/bin/bash
set -eu
python3 -m http.server 8156 --bind 127.0.0.1 --directory .work/web > .work/http.log 2>&1 &
server=$!
trap 'kill "$server" || true' EXIT
for n in {1..30}; do
  kill -0 "$server"
  if curl -fsS http://127.0.0.1:8156/c-foundry/ >/dev/null 2>&1; then break; fi
  sleep 1
done
kill -0 "$server"
node tests/browser.cjs
node tests/pilot-browser.cjs
node tests/pilot-real-browser.cjs
node tests/document-browser.cjs
node tests/header-check.cjs http://127.0.0.1:8156/c-foundry/ http://127.0.0.1:8156/c-foundry/chapters/first-program/ http://127.0.0.1:8156/c-foundry/chapters/first-program/lesson-1/ http://127.0.0.1:8156/c-foundry/chapters/values/ http://127.0.0.1:8156/c-foundry/chapters/values/task/
