"""Find, verify and deploy the newest shared release built from this course.

Merging a reviewed pull request is the only human step. A release counts only
if the shared release workflow published it from shared main. It is trusted
for runtime and guest bytes only. Every lesson file it ships must match this
repository's own site/ at the revision the release names.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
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
# Read at the commit the tag names, never through the movable tag.
MANIFEST = 'https://raw.githubusercontent.com/' + SHARED + '/{}/platform/release/manifest.json'
BOT = 'github-actions[bot]'
WORKFLOW = '.github/workflows/release.yml'
WARNING = ('Use trusted code only', 'Keep secrets out of the guest')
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


class Skip(ValueError):
    """This release cannot be used. Plan warns and falls back to an older one."""


class Blocked(Exception):
    """A person must act. Plan reports it once and deploys nothing."""


class Transient(Exception):
    """No verdict yet. Nothing deploys, and it is not remembered as a refusal."""


def skip_unless(condition, message):
    if not condition:
        raise Skip(message)


def annotate(level, text):
    text = text.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    print(f'::{level}::{text}', flush=True)


def git(*args, binary=False):
    return subprocess.run(['git', *args], check=True, capture_output=True, text=not binary).stdout


def api(path):
    """Read the GitHub REST API. Return None when GitHub answers 404."""
    result = subprocess.run(['gh', 'api', path], capture_output=True, text=True)
    if result.returncode and '(HTTP 404)' in result.stderr:
        return None
    result.check_returncode()
    return json.loads(result.stdout)


def get(url, limit):
    """Fetch a small file over HTTPS without credentials or redirects."""
    result = subprocess.run(['curl', '-q', '--proto', '=https', '-sS', '--retry', '3',
                             '--retry-connrefused', '--max-time', '60', '--max-filesize', str(limit),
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


def tagged(tag):
    """The commit a tag names. An annotated tag is followed once."""
    ref = api(f'repos/{SHARED}/git/ref/tags/{tag}')
    skip_unless(ref and ref.get('ref') == 'refs/tags/'+tag, 'Tag not found')
    target_ = ref.get('object') or {}
    if target_.get('type') == 'tag':
        target_ = (api(f"repos/{SHARED}/git/tags/{target_.get('sha')}") or {}).get('object', {})
    skip_unless(target_.get('type') == 'commit' and REVISION.fullmatch(str(target_.get('sha'))),
                'The tag does not name a commit')
    return target_['sha']


def manifest(tag, commit):
    """Return the course fields of a pipeline release manifest, or None for any other release."""
    status, body = get(MANIFEST.format(commit), 100_000)
    if status == 404:
        return None
    if status != 200:
        raise Transient(f'Manifest unavailable for {tag} (HTTP {status})')
    try:
        m = json.loads(body)
    except ValueError:
        raise Skip('Manifest is not JSON') from None
    if not isinstance(m, dict) or m.get('tag') != tag or not isinstance(m.get('course'), dict):
        return None
    if m['course'].get('repository') != REPO:
        return None
    revision, assets = m['course'].get('revision'), m.get('assets')
    skip_unless(isinstance(revision, str) and REVISION.fullmatch(revision), 'Unexpected course revision')
    skip_unless(isinstance(assets, dict) and all(isinstance(assets.get(k), str) and ASSET.fullmatch(assets[k])
                                                 for k in ('source', 'offline'))
                and assets['source'] != assets['offline'], 'Unexpected asset names')
    return dict(revision=revision, source=assets['source'], offline=assets['offline'])


def when(value):
    skip_unless(isinstance(value, str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ', value),
                'Unexpected time')
    return datetime.fromisoformat(value)


def on_main(commit):
    """compare/<commit>...main is 'ahead' or 'identical' only when main contains the commit."""
    found = api(f'repos/{SHARED}/compare/{commit}...main?per_page=1')
    skip_unless(found and found.get('status') in ('ahead', 'identical'), 'Tag commit is not on shared main')


def published_by_pipeline(row, commit):
    """A successful shared release run on main for this commit published the release and both files.

    The run passes only after it has downloaded both public files and compared every byte.
    A release still being checked, or published or changed outside the run, does not count.
    """
    found = api(f'repos/{SHARED}/actions/workflows/release.yml/runs'
                f'?branch=main&head_sha={commit}&status=success&per_page=100')
    # Times are whole seconds in UTC. Both sides come from GitHub's clock.
    times = [when(row.get('published_at'))] + [when(a.get('created_at')) for a in row['assets']]
    for run in (found or {}).get('workflow_runs', []):
        if (run.get('path') == WORKFLOW and run.get('head_sha') == commit and run.get('head_branch') == 'main'
                and run.get('event') in ('workflow_run', 'workflow_dispatch')
                and run.get('status') == 'completed' and run.get('conclusion') == 'success'
                and (run.get('repository') or {}).get('full_name') == SHARED
                and (run.get('head_repository') or {}).get('full_name') == SHARED
                and all(when(run.get('created_at')) <= t <= when(run.get('updated_at')) for t in times)):
            return
    raise Skip('No successful shared release run on main published it')


def candidate(row):
    """Describe a published pipeline release for this course, with its API pins.

    Return None for any other release. Raise Skip if it is this course's but cannot be used.
    """
    if row.get('draft') is not False:
        return None
    tag = row.get('tag_name')
    skip_unless(isinstance(tag, str) and TAG.fullmatch(tag), 'Unexpected tag')
    commit = tagged(tag)
    m = manifest(tag, commit)
    if m is None:
        return None
    skip_unless((row.get('author') or {}).get('login') == BOT, 'Not published by the shared release workflow')
    skip_unless(row.get('target_commitish') == commit, 'Release target differs from its tag')
    assets = {a.get('name'): a for a in row.get('assets', [])}
    skip_unless(set(assets) != {m['source']}, 'Bundle withdrawn. Only the source is left')
    skip_unless(set(assets) == {m['source'], m['offline']}, 'Release assets differ from the manifest')
    pins = {}
    for kind in ('source', 'offline'):
        a = assets[m[kind]]
        digest = a.get('digest')
        skip_unless(a.get('state') == 'uploaded', 'Asset not uploaded '+a['name'])
        skip_unless(type(a.get('size')) is int and 0 < a['size'] <= MAX_ASSET, 'Unexpected size '+a['name'])
        skip_unless(isinstance(digest, str) and re.fullmatch('sha256:[0-9a-f]{64}', digest),
                    'Unexpected digest '+a['name'])
        skip_unless(a.get('browser_download_url') == DOWNLOAD+tag+'/'+a['name'], 'Unexpected download URL')
        pins[kind] = dict(name=a['name'], size=a['size'], sha256=digest[7:])
    on_main(commit)
    published_by_pipeline(row, commit)
    return dict(tag=tag, revision=m['revision'], assets=pins)


def releases():
    rows, page = [], 1
    while True:
        batch = api(f'repos/{SHARED}/releases?per_page=100&page={page}')
        require(isinstance(batch, list), 'Unexpected release list')
        rows += batch
        if len(batch) < 100:
            return rows
        page += 1


def target(choice, live_state):
    """The release that should be live, or None before the first pipeline release.

    Broken newer releases are skipped with a warning. Raise Blocked when the pinned
    or live release is not valid, or when the live release changed after deployment.
    """
    state, found = live_state
    live_tag = found['tag'] if state == 'release' else None
    if choice == 'off' and not live_tag:
        return None
    wanted = {'latest': None, 'off': live_tag}.get(choice, choice)
    rows = [r for r in releases() if r.get('draft') is False]
    for row in sorted(rows, key=lambda r: str(r.get('published_at')), reverse=True):
        tag = row.get('tag_name')
        if wanted and tag != wanted:
            continue
        try:
            release = candidate(row)
        except Skip as error:
            if wanted or tag == live_tag:
                raise Blocked(f'Release {tag} cannot be used: {error}. Change release.pin.') from error
            annotate('warning', f'Skipped shared release {tag}: {error}')
            continue
        if tag == live_tag and release != found:
            raise Blocked(f'The live release {tag} changed after deployment or is no longer a pipeline '
                          'release. A person must check it and change release.pin.')
        if release:
            return release
        if wanted:
            raise Blocked(f'Not a pipeline release for this course: {wanted}. Change release.pin.')
    if wanted:
        raise Blocked(f'No published release {wanted}. Change release.pin.')
    if live_tag:
        raise Blocked(f'The live release {live_tag} is no longer published. Change release.pin.')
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


def reviewed(release):
    """site/ at the release revision. Its home page must offer this release's source and the warning."""
    files = lessons(release['revision'])
    require('index.html' in files, 'No site/index.html at '+release['revision'])
    html = git('show', release['revision']+':site/index.html')
    tag, name = release['tag'], release['assets']['source']['name']
    links = (DOWNLOAD+tag+'/'+name, f'https://github.com/{SHARED}/releases/tag/{tag}')
    require(any(f'href="{link}"' in html for link in links),
            f'site/index.html must link to the source of {tag}: {links[0]}')
    for text in WARNING:
        require(text in html, 'site/index.html must say: '+text)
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
        if status != '200':
            raise Transient(f'Shared Pages answered {status} for {path}. A later run tries again.')
        require(out.stat().st_size == size and build.digest(out) == pin_, 'Shared Pages source changed')


def verify(release, directory, target_dir):
    """Every check before deployment. The live check repeats them."""
    lesson_pins = reviewed(release)
    for asset in release['assets'].values():
        path = directory/asset['name']
        download(DOWNLOAD+release['tag']+'/'+asset['name'], path, asset['size'])
        check_asset(path, asset)
    expected, mirror = unpack(directory, release, target_dir)
    compare(expected, lesson_pins)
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
    """Decide what this run does. A blocked deployment is reported once and is not a crash."""
    state, found = live()
    choice = pin()
    values = dict(deploy='false', tag='', key='', blocked='false',
                  live=found['tag'] if state == 'release' else '',
                  legacy='' if state == 'release' else state)
    action = 'no change'
    try:
        release = target(choice, (state, found))
        if release and choice != 'off' and release != found:
            try:
                gates(env)
                reviewed(release)
            except ValueError as error:
                raise Blocked(f'Not deploying {release["tag"]}: {error}') from error
            values.update(deploy='true', tag=release['tag'], key='refused-{}-{}-{}'.format(
                release['tag'], release['assets']['offline']['sha256'], env.get('GITHUB_SHA', '')))
            action = 'deploy ' + release['tag']
    except Blocked as error:
        values['blocked'] = 'true'
        action = 'blocked'
        annotate('error', str(error))
    emit(env, values)
    line = f"Live: {found['tag'] if found else state}. Pin: {choice}. Action: {action}."
    print(line)
    if env.get('GITHUB_STEP_SUMMARY'):
        with open(env['GITHUB_STEP_SUMMARY'], 'a') as out:
            out.write(line + '\n')
    return values


def stage(env):
    gates(env)
    choice = pin()
    require(choice != 'off', 'release.pin is off. Nothing deploys')
    release = target(choice, live())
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
    """Check that Pages serves the release plan named, and every public file."""
    tag = env.get('TAG', '')
    require(TAG.fullmatch(tag), 'No pipeline release to check')
    rows = [r for r in releases() if r.get('draft') is False and r.get('tag_name') == tag]
    require(len(rows) == 1, 'Not published: '+tag)
    release = candidate(rows[0])
    require(release, 'Not a pipeline release for this course: '+tag)
    found = live()[1]
    for delay in (30, 90):
        if found == release:
            break
        time.sleep(delay)
        found = live()[1]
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
