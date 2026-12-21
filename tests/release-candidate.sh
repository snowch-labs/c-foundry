#!/bin/bash
# Runs the release checks on this course's pages without building a release.
# It lays site/ over a published release's offline bundle, which holds the
# release runtime, its snapshot and its source files. As the shared build does
# (build.cjs), it fills each lesson page's release source element with the
# bundle's own source links, then runs experiments/rc6/static/check.cjs as the
# shared release build does (platform/release/build.sh). check.cjs opens every
# lesson page without scripts and checks those links, sizes and SHA-256. Then
# it makes the changes a deployment makes (release.py): the reviewed pages back,
# the online source links, sizes and SHA-256 in every lesson page, and
# release.json. It runs tests/release-browser.cjs on that site on a local server.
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
# The release's source file is this source.tar. The deployment shows its size and SHA-256.
source_size=$(stat -c %s "$dir/source.tar")
source_sha=$(sha256sum "$dir/source.tar" | cut -d' ' -f1)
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
PY
node - "$dir/web/c-foundry" "$PWD" <<'JS'
// As build.cjs fills them, with the bundle's own release module and supplement.
const fs = require('node:fs');
const path = require('node:path');
const [site, course] = process.argv.slice(2);
const build = require(path.join(course, 'experiments/rc6/static/build.cjs'));
const { parse } = require(path.join(course, 'tests/release-browser.cjs'));
const info = parse(fs.readFileSync(path.join(site, 'linux/release.mjs'), 'utf8'));
const reviewed = new Map(fs.readFileSync(path.join(course, 'course.sha256'), 'utf8').trimEnd().split('\n')
  .map((row) => row.split('  ').reverse()));
const files = new Map([...reviewed.keys()].filter((name) => name.endsWith('.html'))
  .map((name) => ['/c-foundry/' + name, fs.readFileSync(path.join(site, name))]));
build.fillOffline(files, info, info.supplement, reviewed);
for (const [key, data] of files) fs.writeFileSync(path.join(site, key.slice('/c-foundry/'.length)), data);
JS
python3 -B -I - "$dir" <<'PY'
import hashlib, sys
from pathlib import Path
dir = Path(sys.argv[1])
web = dir/'web'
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
python3 -B -I - "$dir/web/c-foundry" "$PWD" "$source_size" "$source_sha" "$(stat -c %s "$bundle")" "$expect" <<'PY'
# As release.py's verify() does after its checks, with the bundle's own values.
import re, sys
from pathlib import Path
site, course = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(course))
import build, release
info = re.fullmatch(r'export const tag="([^"]+)",label="[^"]+",source="([^"]+)",.*;\n',
                    (site/release.MODULE).read_text(), re.S)
assets = dict(source=dict(name=info[2], size=int(sys.argv[3]), sha256=sys.argv[4]),
              offline=dict(name='c-foundry-offline.tar', size=int(sys.argv[5]), sha256=sys.argv[6]))
found = dict(tag=info[1], commit='0'*40, revision='0'*40, assets=assets)
lessons = build.pins(course/'course.sha256')
expected = build.files(site)
release.restore(site, expected, lessons, lambda name: (course/'site'/name).read_bytes())
release.publish_sources(found, site, expected, lessons)
for name in lessons:
    if name.endswith('.html'):
        build.require(release.SOURCES not in (site/name).read_text(), 'Not filled: '+name)
(site/release.MARKER).write_bytes(release.marker(found))
PY
port=${PORT:-8157}
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$dir/web" >/dev/null 2>&1 &
server=$!
for n in {1..30}; do
  if curl -fsS "http://127.0.0.1:$port/c-foundry/" >/dev/null 2>&1; then break; fi
  sleep 1
done
ROOT="http://127.0.0.1:$port/c-foundry/" node tests/release-browser.cjs
