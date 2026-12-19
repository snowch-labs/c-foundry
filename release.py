"""Find, verify and deploy the newest shared release built from this course.

Merging a reviewed pull request is the only human step. The shared release
is trusted for runtime and guest bytes only. Every lesson file it ships must
match this repository's own site/ at the revision the release names.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest, sha256
import json
import os
from pathlib import Path, PurePosixPath
import re
import runpy
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

import build

require = build.require
REPO = 'snowch-labs/c-foundry'
COURSE = 'c-foundry'
SHARED = 'snowch-labs/course-and-lab-shared'
PAGES = 'https://snowch-labs.github.io/'
ROOT = PAGES + COURSE + '/'
DOWNLOAD = 'https://github.com/' + SHARED + '/releases/download/'
MANIFEST = 'https://raw.githubusercontent.com/' + SHARED + '/refs/tags/{}/platform/release/manifest.json'
MARKER = 'release.json'
PIN = Path('release.pin')
STAGE = Path('.work/release-site')
REFUSED = Path('.work/refused')
RUNTIME = ('linux/', 'review/')
MIRROR = 'course-and-lab-shared/'
LIMIT = 1024**3
MAX_ASSET = 3 * 1024**3
TAG = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
REVISION = re.compile('[0-9a-f]{40}')
ASSET = re.compile(r'[a-z0-9][a-z0-9.-]*\.tar')
ROW = re.compile(r'([0-9a-f]{64})  (.+)')
# Sites deployed before this pipeline, known by their home page.
# Remove both once RC.6 has shipped and a pipeline release is live.
LEGACY = {
    '778c2289262d7abcf7daec42eae8632837bc084baa3a7052dbb7af46a1a106f0': 'rc4',
    '7b717764f524122b199ec07da7bd88bd123186f74820ff09721337ae88da1700': 'rc6',
}


def git(*args, binary=False):
    return subprocess.run(['git', *args], check=True, capture_output=True, text=not binary).stdout


def api(path):
    result = subprocess.run(['gh', 'api', path], check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def get(url, limit):
    """Fetch a small file over HTTPS without credentials or redirects."""
    result = subprocess.run(['curl', '-q', '--proto', '=https', '-sS', '--retry', '2',
                             '--max-time', '60', '--max-filesize', str(limit),
                             '-w', '%{http_code}', url], check=True, capture_output=True)
    return int(result.stdout[-3:]), result.stdout[:-3]


def download(url, path, size, follow=True):
    """Fetch a large file over HTTPS without credentials. Return the HTTP status."""
    command = ['curl', '-qfsS', '--proto', '=https', '--retry', '2', '--max-time', '1200',
               '--max-filesize', str(size), '-o', str(path), '-w', '%{http_code}', url]
    if follow:
        command[1:1] = ['-L', '--proto-redir', '=https']
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout


def parse(text):
    """Read a SHA256SUMS listing. Reject malformed rows and unsafe paths."""
    rows = {}
    for line in text.splitlines():
        match = ROW.fullmatch(line)
        require(match, 'Malformed inventory row')
        pin, name = match.groups()
        path = PurePosixPath(name)
        require(name not in rows, 'Duplicate path '+name)
        require(not path.is_absolute() and '..' not in path.parts and str(path) == name,
                'Unsafe path '+name)
        rows[name] = pin
    require(rows, 'Empty inventory')
    return rows


def pin():
    """latest follows the newest release, off deploys nothing, a tag holds there."""
    value = PIN.read_text().strip()
    require(value in ('latest', 'off') or TAG.fullmatch(value), 'Unexpected release.pin')
    return value


def manifest(tag):
    """Return the course fields of a pipeline release manifest, or None for any other release."""
    require(TAG.fullmatch(tag), 'Unexpected tag')
    status, body = get(MANIFEST.format(tag), 100_000)
    if status == 404:
        return None
    require(status == 200, 'Manifest unavailable for '+tag)
    m = json.loads(body)
    if not isinstance(m, dict) or m.get('tag') != tag or not isinstance(m.get('course'), dict):
        return None
    if m['course'].get('repository') != REPO:
        return None
    revision, assets = m['course'].get('revision'), m.get('assets')
    require(isinstance(revision, str) and REVISION.fullmatch(revision), 'Unexpected course revision')
    require(isinstance(assets, dict) and all(isinstance(assets.get(k), str) and ASSET.fullmatch(assets[k])
                                             for k in ('source', 'offline'))
            and assets['source'] != assets['offline'], 'Unexpected asset names')
    return dict(revision=revision, source=assets['source'], offline=assets['offline'])


def candidate(row):
    """Describe a published pipeline release for this course, with its API pins."""
    if row.get('draft') is not False:
        return None
    tag = row['tag_name']
    m = manifest(tag)
    if m is None:
        return None
    assets = {a['name']: a for a in row['assets']}
    require(set(assets) == {m['source'], m['offline']}, 'Release assets differ from the manifest')
    pins = {}
    for kind in ('source', 'offline'):
        a = assets[m[kind]]
        digest = a.get('digest')
        require(a.get('state') == 'uploaded', 'Asset not uploaded '+a['name'])
        require(type(a.get('size')) is int and 0 < a['size'] <= MAX_ASSET, 'Unexpected size '+a['name'])
        require(isinstance(digest, str) and re.fullmatch('sha256:[0-9a-f]{64}', digest),
                'Unexpected digest '+a['name'])
        require(a.get('browser_download_url') == DOWNLOAD+tag+'/'+a['name'], 'Unexpected download URL')
        pins[kind] = dict(name=a['name'], size=a['size'], sha256=digest[7:])
    return dict(tag=tag, revision=m['revision'], assets=pins)


def releases():
    rows, page = [], 1
    while True:
        batch = api(f'repos/{SHARED}/releases?per_page=100&page={page}')
        rows += batch
        if len(batch) < 100:
            return rows
        page += 1


def target(choice, live_state):
    """The release that should be live, or None before the first pipeline release."""
    state, found = live_state
    wanted = None if choice == 'latest' else choice
    if choice == 'off':
        if state != 'release':
            return None
        wanted = found['tag']
    rows = [r for r in releases() if r.get('draft') is False]
    for row in sorted(rows, key=lambda r: r['published_at'], reverse=True):
        if wanted and row['tag_name'] != wanted:
            continue
        release = candidate(row)
        if release:
            return release
        require(not wanted, f'Not a pipeline release for this course: {wanted}')
    require(not wanted, f'No published release {wanted}')
    require(state != 'release', 'The live release is no longer published')
    return None


def live():
    """Name what Pages serves now: a pipeline release, a legacy site, or fail."""
    # The query skips a stale CDN copy right after a deployment.
    status, body = get(f'{ROOT}{MARKER}?t={time.time_ns()}', 1_000_000)
    if status == 200:
        found = json.loads(body)
        require(isinstance(found, dict) and isinstance(found.get('tag'), str), 'Unexpected live marker')
        return 'release', found
    require(status == 404, 'Live marker unavailable')
    status, body = get(ROOT, 1_000_000)
    state = LEGACY.get(sha256(body).hexdigest()) if status == 200 else None
    require(state, 'Unrecognised live site')
    return state, None


def marker(release):
    return (json.dumps(release, indent=2, sort_keys=True) + '\n').encode()


def lessons(revision):
    """Hash site/ at the release revision. It must be on main and match its course.sha256."""
    ancestor = subprocess.run(['git', 'merge-base', '--is-ancestor', revision, 'HEAD'],
                              capture_output=True)
    require(ancestor.returncode == 0, 'Release revision is not on main: '+revision)
    files = {}
    for entry in git('ls-tree', '-r', '-z', '--full-tree', revision, 'site').split('\0'):
        if entry:
            meta, path = entry.split('\t', 1)
            mode, kind, blob = meta.split()
            require(kind == 'blob' and mode in ('100644', '100755'), 'Unexpected lesson entry '+path)
            data = git('cat-file', 'blob', blob, binary=True)
            files[path.removeprefix('site/')] = sha256(data).hexdigest()
    reviewed = parse(git('show', revision+':course.sha256'))
    require(files == reviewed, 'site/ differs from course.sha256 at '+revision)
    return files


def member(archive, name):
    try:
        item = archive.getmember(name)
    except KeyError:
        return None
    require(item.isfile(), 'Not a regular file: '+name)
    return item


def hashed(archive, name):
    item = member(archive, name)
    require(item, 'Missing '+name)
    with archive.extractfile(item) as stream:
        return file_digest(stream, 'sha256').hexdigest(), item.size


def check_asset(path, asset):
    require(path.stat().st_size == asset['size'] and build.digest(path) == asset['sha256'],
            'Download differs from the release pin '+asset['name'])


def unpack(directory, release, target_dir):
    """Copy only inventory-listed course files. Return the inventory and the mirror row."""
    source = directory/release['assets']['source']['name']
    offline = directory/release['assets']['offline']['name']
    target_dir.mkdir(parents=True, exist_ok=False)
    with tarfile.open(offline, 'r:') as bundle, tarfile.open(source, 'r:') as sources:
        require(hashed(bundle, 'source.tar')[0] == release['assets']['source']['sha256'],
                'Embedded source differs from the standalone source')
        item = member(bundle, 'SHA256SUMS')
        require(item, 'Missing SHA256SUMS')
        rows = parse(bundle.extractfile(item).read().decode())
        prefix = COURSE + '/'
        mirror = [name for name in rows if not name.startswith(prefix)]
        require(len(mirror) == 1 and mirror[0].startswith(MIRROR), 'Expected one shared mirror row')
        pin_, size = hashed(sources, mirror[0])
        require(pin_ == rows[mirror[0]], 'Shared mirror differs from the paired source')
        expected = {name[len(prefix):]: pin for name, pin in rows.items() if name.startswith(prefix)}
        for name in expected:
            for archive, base in ((bundle, 'web/'+prefix), (sources, prefix)):
                item = member(archive, base+name)
                if item:
                    break
            require(item, 'Missing course file '+name)
            path = target_dir/name
            path.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as src, path.open('xb') as dest:
                shutil.copyfileobj(src, dest)
    require(build.files(target_dir) == expected, 'Course files differ from the inventory')
    return expected, (mirror[0], size, rows[mirror[0]])


def compare(expected, reviewed):
    """Lesson files come from this repository. Only runtime paths may be added."""
    for name, pin_ in reviewed.items():
        require(expected.get(name) == pin_, 'Lesson differs from site/ at the release revision: '+name)
    for name in expected:
        require(name in reviewed or name.startswith(RUNTIME), 'Unreviewed course file '+name)
    require(MARKER not in expected, 'Inventory uses the marker path')


def check_mirror(path, size, pin_):
    """The same-site source must be served directly, byte for byte."""
    with tempfile.TemporaryDirectory() as temp:
        out = Path(temp)/'mirror'
        status = download(PAGES+path, out, size, follow=False)
        require(status == '200' and out.stat().st_size == size and build.digest(out) == pin_,
                'Shared Pages source redirected, missing or changed')


def verify(release, directory, target_dir):
    """Every check before deployment. The live check repeats them."""
    reviewed = lessons(release['revision'])
    for asset in release['assets'].values():
        path = directory/asset['name']
        download(DOWNLOAD+release['tag']+'/'+asset['name'], path, asset['size'])
        check_asset(path, asset)
    expected, mirror = unpack(directory, release, target_dir)
    compare(expected, reviewed)
    check_mirror(*mirror)
    (target_dir/MARKER).write_bytes(marker(release))
    expected[MARKER] = sha256(marker(release)).hexdigest()
    total = sum(p.stat().st_size for p in target_dir.rglob('*') if p.is_file())
    require(total < LIMIT, 'Site exceeds GitHub Pages size limit')
    return expected


def gates(env):
    """Deploy only from protected main of this repository."""
    require(env.get('GITHUB_ACTIONS') == 'true', 'Deploy only from Actions')
    require(env.get('GITHUB_REPOSITORY') == REPO, 'Deploy only from '+REPO)
    require(env.get('GITHUB_REF') == 'refs/heads/main', 'Deploy only from main')
    require(env.get('GITHUB_REF_PROTECTED') == 'true', 'Protect main before deploying')
    require(env.get('GITHUB_EVENT_NAME') in ('schedule', 'workflow_dispatch', 'push'), 'Unexpected event')
    require(git('rev-parse', 'HEAD').strip() == env.get('GITHUB_SHA'), 'Checkout is not the main commit')


def emit(env, values):
    with open(env['GITHUB_OUTPUT'], 'a') as out:
        for key, value in values.items():
            out.write(f'{key}={value}\n')


def plan(env):
    state, found = live()
    choice = pin()
    release = target(choice, (state, found))
    deploy = bool(release) and choice != 'off' and found != release
    if deploy:
        lessons(release['revision'])
    values = dict(deploy=str(deploy).lower(), tag='', key='', legacy='' if release else state)
    if release:
        values.update(tag=release['tag'], key='refused-{}-{}-{}'.format(
            release['tag'], release['assets']['offline']['sha256'], env.get('GITHUB_SHA', '')))
    emit(env, values)
    action = 'deploy ' + release['tag'] if deploy else 'no change'
    print(f"Live: {found['tag'] if found else state}. Pin: {choice}. Action: {action}.")
    return values


def stage(env):
    gates(env)
    release = target(pin(), live())
    require(release and release['tag'] == env.get('TAG'), 'The release changed after planning')
    with tempfile.TemporaryDirectory() as temp:
        try:
            verify(release, Path(temp), STAGE)
        except (ValueError, tarfile.TarError) as error:
            REFUSED.mkdir(parents=True, exist_ok=True)
            (REFUSED/'reason.txt').write_text(str(error) + '\n')
            raise
    print('Staged', release['tag'], 'from course revision', release['revision'], file=sys.stderr)


def check_live(expected):
    check = runpy.run_path('tests/hosted.py')['check']
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(check, (pin_+'  '+name for name, pin_ in expected.items())))


def hosted(env):
    state, found = live()
    release = target(pin(), (state, found))
    require(release, 'No pipeline release should be live')
    for delay in (0, 30, 90):
        time.sleep(delay)
        if found == release:
            break
        state, found = live()
    require(found == release, 'Live site is not the release that should be live')
    with tempfile.TemporaryDirectory() as temp:
        expected = verify(release, Path(temp), Path(temp)/'site')
    check_live(expected)
    print('Verified live', release['tag'], len(expected), 'files', file=sys.stderr)
    print(release['revision'])


if __name__ == '__main__':
    actions = dict(plan=plan, stage=stage, hosted=hosted)
    if len(sys.argv) != 2 or sys.argv[1] not in actions:
        sys.exit('Use release.py plan|stage|hosted')
    actions[sys.argv[1]](os.environ)
