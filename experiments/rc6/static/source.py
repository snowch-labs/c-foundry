"""Deterministic source supplement for a release built by build.cjs. No guest state."""
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import sys
import tarfile

course = Path.cwd()
shared = Path(os.environ['SHARED'])
inputs = Path(os.environ['REVIEW_INPUTS'])
here = Path(__file__).resolve().parent
files = {}


def add(name, path, digest=None):
    if name in files or path.is_symlink() or not path.is_file():
        raise ValueError(name)
    data = path.read_bytes()
    if digest and sha256(data).hexdigest() != digest:
        raise ValueError('Unexpected source ' + name)
    files[name] = data


for row in (here / 'repacked.sha256').read_text().splitlines():
    digest, name = row.split('  ')
    folder = Path(os.environ['TCC']).parent if name == 'tinycc-native.tar.bz2' else inputs
    add('inputs/' + name, folder / name, digest)
for name in ('GPL-2', 'LGPL-2', 'LGPL-2.1'):
    add('licenses/' + name, Path('/usr/share/common-licenses') / name)
add('licenses/TinyCC', Path(os.environ['TCC']) / 'debian/copyright',
    'cbc67ed9530ac30b60e382b02968efc5a7de2895f50cd7c51e6c70811a8df115')
add('licenses/musl', Path(os.environ['TCC']).parent / 'musl-1.2.3/COPYRIGHT',
    'f9bc4423732350eb0b3f7ed7e91d530298476f8fec0c6c427a1c04ade22655af')
for name in ('LICENSE', 'platform/experiments/rc5-profile/loader.mjs', 'platform/release/manifest.json',
             'platform/experiments/rc5-profile/session.mjs', 'platform/experiments/rc5-profile/session.c'):
    add('shared/' + name, shared / name)
for name in ('fixture.cjs', 'isolation.cjs', 'ping.mjs', 'runtime.mjs', 'static.cjs'):
    rel = 'platform/experiments/rc6/' + name
    add('shared/' + rel, shared / rel)
# build.py and every pin file it reads, so the course build can be repeated.
for name in ('README.md', 'REVIEW.md', 'build.py', 'course.sha256', 'pages.sha256', 'shared.sha256', 'shell.sha256'):
    add('course/' + name, course / name)
# Every reviewed lesson file, as pinned.
for row in (course / 'course.sha256').read_text().splitlines():
    digest, name = row.split('  ', 1)
    add('course/site/' + name, course / 'site' / name, digest)
for name in ('bench.cjs', 'compiler.cjs', 'eligibility.mjs', 'install.mjs', 'run.sh', 'start.mjs',
             'static/BUILD-LICENSE.txt', 'static/assemble.sh', 'static/preview.py', 'static/OFFLINE.md',
             'static/build.cjs', 'static/check.cjs', 'static/source.py',
             'static/inputs.sha256', 'static/repacked.sha256', 'static/repack.py', 'static/rebuild.sh', 'static/README.md'):
    rel = 'experiments/rc6/' + name
    add('course/' + rel, course / rel)
files['SHA256SUMS'] = ''.join(f'{sha256(data).hexdigest()}  {name}\n'
                              for name, data in sorted(files.items())).encode()
with tarfile.open(fileobj=sys.stdout.buffer, mode='w|', format=tarfile.USTAR_FORMAT) as archive:
    for name, data in sorted(files.items()):
        item = tarfile.TarInfo('supplement/' + name)
        item.size = len(data)
        item.mode = 0o755 if name.endswith('.sh') else 0o644
        archive.addfile(item, BytesIO(data))
