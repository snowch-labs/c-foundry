#!/bin/bash
# Runs the release checks on this course's pages without building a release.
# It lays site/ over a published release's offline bundle, which holds the
# release runtime, its snapshot and its source files, then runs
# experiments/rc6/static/check.cjs as the shared release build does
# (platform/release/build.sh) and tests/release-browser.cjs on a local server.
# A pipeline release builds its own capture; this checks that the lesson code
# still drives a release runtime.
# Usage: bash tests/release-candidate.sh BUNDLE.tar
# Needs SHARED (a shared checkout at the bundle's release), NODE_PATH and CHROMIUM.
set -euo pipefail
umask 077
: "${SHARED:?}" "${CHROMIUM:?}"
bundle=$1
# v0.1.0-rc.9 c-foundry-offline.tar. When a newer release ships, update this
# pin and the shared revision that verify.yml checks out as SHARED.
expect=31ca086be74a3c8440e5481bc712f21777e3638f28602939b269d4d070e7718c
echo "$expect  $bundle" | sha256sum --strict -c -
dir=$(mktemp -d /dev/shm/rc6-private-XXXXXXXX)
server=
trap 'test -z "$server" || kill "$server"; rm -rf "$dir"' EXIT
tar -xf "$bundle" -C "$dir" SHA256SUMS web source.tar
# Two listed files are only in the embedded source.tar, as in a deployment:
# the RC.4 source mirror and the course's source supplement.
tar -xf "$dir/source.tar" -C "$dir/web" \
  course-and-lab-shared/linux/complete-corresponding-source.tar.gz \
  c-foundry/review/source-supplement.tar
rm "$dir/source.tar"
python3 -B -I - "$dir" "$PWD" <<'PY'
# Replace the release's course files with this revision's site/, keep the
# runtime (linux/), the review files and the source mirror, and rewrite the
# inventory in the sorted form check.cjs compares.
import hashlib, shutil, sys
from pathlib import Path
dir, course = Path(sys.argv[1]), Path(sys.argv[2])
site, web = course/'site', Path(sys.argv[1])/'web'
target = web/'c-foundry'
for path in sorted(target.rglob('*'), reverse=True):
    name = path.relative_to(target).parts
    if name[0] in ('linux', 'review'):
        continue
    path.rmdir() if path.is_dir() else path.unlink()
for path in sorted(site.rglob('*')):
    if path.is_file() and '__pycache__' not in path.parts:
        (target/path.relative_to(site)).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target/path.relative_to(site))
rows = []
for path in sorted(p for p in web.rglob('*') if p.is_file()):
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    rows.append(digest + '  ' + path.relative_to(web).as_posix() + '\n')
rows.sort(key=lambda row: row[66:])
(dir/'SHA256SUMS').write_text(''.join(rows))
PY
pin=$(sha256sum "$dir/SHA256SUMS" | cut -d' ' -f1)
node experiments/rc6/static/check.cjs "$dir" "$pin"
port=${PORT:-8157}
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$dir/web" >/dev/null 2>&1 &
server=$!
for n in {1..30}; do
  if curl -fsS "http://127.0.0.1:$port/c-foundry/" >/dev/null 2>&1; then break; fi
  sleep 1
done
ROOT="http://127.0.0.1:$port/c-foundry/" node tests/release-browser.cjs
