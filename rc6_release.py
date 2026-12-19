"""Verify the paired RC.6 downloads before staging or checking Pages."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest, sha256
from pathlib import Path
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
    'offline.tar': ('8f81afd21f98acd9362fb1757c295f6ba5ca00f5aa047a59e8f8d2976f559eb6', 1096796160),
}
INVENTORY = '276e843dd874c572adc05724fdd22516ab1a744f5ab3a894520e3e51017df8a9'
HOME = '7b717764f524122b199ec07da7bd88bd123186f74820ff09721337ae88da1700'
PREFIX = 'web/c-foundry/'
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


def current():
    page = subprocess.check_output(['curl', '-qfsS', '--max-time', '60', '--max-filesize',
                                    '100000', 'https://snowch-labs.github.io/c-foundry/'])
    if sha256(page).hexdigest() == HOME:
        return 'rc6'
    build.require(sha256(page).hexdigest() == build.pins(Path('course.sha256'))['index.html'],
                  'Unrecognised live lesson')
    return 'rc4'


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
