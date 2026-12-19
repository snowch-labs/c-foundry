"""Verify the paired RC.6 downloads before staging or checking Pages."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest, sha256
import json
from pathlib import Path, PurePosixPath
import runpy
import shutil
import subprocess
import sys
import tarfile
import tempfile

import build

TAG = 'v0.1.0-rc.6'
BASE = build.BASE + '/releases/download/' + TAG + '/c-foundry-'
PINS = {
    'source.tar': ('136db836e44d3725e116380ac67da343e31785755ff3428015a96a10e7d8d54f', 792360960),
    'offline.tar': ('34c1b87754651f619e89022234fcf0963f9fe9f37298761225b4450e230c601c', 1096796160),
}
INVENTORY = 'e282aad75fc9a262e5880dc7c83ab2933df952299c72ae73d29d6a34d1913822'
HOME = '7b717764f524122b199ec07da7bd88bd123186f74820ff09721337ae88da1700'
# The RC.4 site deployed from 886723c: its lesson files and whole inventory.
RC4 = {
    'chapters/first-program/lesson.mjs': '26ec4a40d20b612c4baa26db5baf118755ee92bcc64b9377fc831ce94c32cb63',
    'course.css': 'a124927dd11504c9f54eab5192ee005b5bc3b83ce15c8ecdb3f99a28a3ed2890',
    'index.html': '778c2289262d7abcf7daec42eae8632837bc084baa3a7052dbb7af46a1a106f0',
}
RC4_INVENTORY = 'f69cebd5b8f8ce9103982805a45c9c4a06735aafbf8435be91871d31c3d66f44'
PREFIX = 'web/c-foundry/'
LIVE = 'https://snowch-labs.github.io/c-foundry/'
# Only the release builder writes this file. The plain site and both legacy sites lack it.
RELEASE_MODULE = 'linux/release.mjs'
# Only the release pipeline in release.yml writes this file, beside the release module.
MARKER = 'release.json'
EXTRA = 'c-foundry/review/rc6-source.tar'


def download(directory):
    for name, (pin, size) in PINS.items():
        target = directory/name
        subprocess.run(['curl', '-qfsSL', '--proto', '=https', '--proto-redir', '=https',
                        '--max-time', '600', '--retry', '2', '--max-filesize', str(size),
                        '-o', target, BASE+name], check=True)
        verify_asset(target)


def verify_asset(path):
    expected, size = PINS[path.name]
    build.require(path.stat().st_size == size and build.digest(path) == expected,
                  'Missing or changed RC.6 archive '+path.name)


def unpack(directory, target):
    """Copy only reviewed regular course files. Keep base sources on the sibling site."""
    for name in PINS:
        verify_asset(directory/name)
    target.mkdir(parents=True, exist_ok=False)
    with tarfile.open(directory/'offline.tar', 'r:') as bundle:
        with bundle.extractfile('source.tar') as embedded:
            build.require(file_digest(embedded, 'sha256').hexdigest() == PINS['source.tar'][0],
                          'Embedded source differs from standalone source')
        inventory = bundle.extractfile('SHA256SUMS').read()
        build.require(sha256(inventory).hexdigest() == INVENTORY, 'Inventory mismatch')
        expected = {}
        for line in inventory.decode().splitlines():
            pin, name = line.split('  ', 1)
            if name == build.SHARED_PATH.lstrip('/'):
                build.require(pin == build.GZIP_SHA, 'Wrong shared mirror')
                continue
            build.require(name.startswith('c-foundry/'), 'Unrecognised path')
            expected[name.removeprefix('c-foundry/')] = pin
        with tarfile.open(directory/'source.tar', 'r:') as sources:
            with sources.extractfile(build.SHARED_PATH.lstrip('/')) as base:
                build.require(file_digest(base, 'sha256').hexdigest() == build.GZIP_SHA,
                              'Base source mismatch')
            for name in expected:
                relative = Path(name)
                build.require(not relative.is_absolute() and '..' not in relative.parts, 'Unsafe path')
                added = 'c-foundry/'+name == EXTRA
                archive = sources if added else bundle
                item = archive.getmember(EXTRA if added else PREFIX+name)
                build.require(item.isfile(), 'Expected regular file')
                path = target/relative
                path.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(item) as src, path.open('xb') as dest:
                    shutil.copyfileobj(src, dest)
    build.require(build.files(target) == expected, 'RC.6 course verification failed')
    build.require(sum(p.stat().st_size for p in target.rglob('*') if p.is_file()) < 1024**3,
                  'Site exceeds Pages limit')
    return expected


def home():
    page = subprocess.check_output(['curl', '-qfsS', '--max-time', '60', '--max-filesize',
                                    '100000', LIVE])
    return sha256(page).hexdigest()


def status(name):
    """The HTTP status Pages gives for a live file. A network failure raises."""
    return subprocess.run(['curl', '-qsS', '--max-time', '60', '-o', '/dev/null', '-w', '%{http_code}',
                           LIVE+name], check=True, capture_output=True, text=True).stdout


def marker():
    """The pipeline's release.json on Pages, or None for a 404. Anything else that is not one raises."""
    result = subprocess.run(['curl', '-qsS', '--max-time', '60', '--max-filesize', '1000000', '-w', '%{http_code}',
                             LIVE+MARKER], check=True, capture_output=True)
    code, body = result.stdout[-3:].decode(), result.stdout[:-3]
    if code == '404':
        return None
    build.require(code == '200', f'Cannot tell which site is live: {MARKER} answered {code}')
    try:
        found = json.loads(body)
    except ValueError:
        found = None
    assets = found.get('assets') if isinstance(found, dict) else None
    build.require(isinstance(found, dict) and isinstance(found.get('tag'), str) and isinstance(assets, dict)
                  and all(isinstance(assets.get(k), dict) and isinstance(assets[k].get('name'), str)
                          and isinstance(assets[k].get('sha256'), str) for k in ('source', 'offline')),
                  f'Cannot tell which site is live: {MARKER} is not a pipeline release marker')
    return found


def current():
    """rc6, release for a pipeline release, or rc4 for the original RC.4 site or this revision's own GCC-only build.

    A pipeline release can have the same home page as this revision's plain
    build. It has both the release module, which only the release builder
    writes, and release.json, which only release.yml writes. A site with
    one and not the other is not recognised. release.yml checks a pipeline
    release. The legacy checks do not.
    """
    page = home()
    if page == HOME:
        return 'rc6'
    found = status(RELEASE_MODULE)
    build.require(found in ('200', '404'), f'Cannot tell which site is live: {RELEASE_MODULE} answered {found}')
    released = marker()
    build.require((found == '200') == (released is not None),
                  f'Cannot tell which site is live: {RELEASE_MODULE} answered {found}, but {MARKER} '
                  + ('is missing' if released is None else 'is present'))
    if released:
        return 'release'
    build.require(page in (RC4['index.html'], build.pins(Path('course.sha256'))['index.html']),
                  'Unrecognised live lesson')
    return 'rc4'


def rc4_inventory(manifest, page):
    """The rows a live rc4 site must match, given this revision's sealed build."""
    if page == build.pins(Path('course.sha256'))['index.html']:
        subprocess.run(['sha256sum', '--check', 'pages.sha256'], check=True)
        return manifest
    build.require(page == RC4['index.html'], 'Unrecognised live lesson')
    # Lessons changed since RC.4. The runtime did not, so swap the lesson rows back.
    reviewed = build.pins(Path('course.sha256'))
    rows = {}
    for line in manifest.splitlines():
        pin, name = line.split('  ', 1)
        if name not in reviewed:
            rows[name] = pin
    rows.update(RC4)
    text = ''.join(rows[name]+'  '+name+'\n' for name in sorted(rows, key=PurePosixPath))
    build.require(sha256(text.encode()).hexdigest() == RC4_INVENTORY, 'Not the RC.4 inventory')
    return text


def main(action):
    if action == 'current':
        print(current())
        return
    build.require(action in ('stage', 'hosted'), 'Expected stage or hosted')
    build.check_pages()
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        download(directory)
        expected = unpack(directory, Path('.work/rc6-site'))
        if action == 'hosted':
            check = runpy.run_path('tests/hosted.py')['check']
            with ThreadPoolExecutor(6) as pool:
                list(pool.map(check, (pin+'  '+name for name, pin in expected.items())))
        print('Verified RC.6', action, len(expected), 'course files and both source routes')


if __name__ == '__main__':
    main(sys.argv[1])
