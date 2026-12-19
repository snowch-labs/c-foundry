"""Build exactly the reviewed lesson with the public shared assembler."""
from pathlib import Path
import gzip
import hashlib
import subprocess
import shutil
import sys
import tempfile

SHARED = Path('.work/shared')
REV = '216e43d5f68d7645f1b9d15c6faae065f0214144'
VERSION = 'v0.1.0-rc.4'
SOURCE = 'complete-corresponding-source.tar'
SOURCE_SHA = '9979ae93bf509671d94be769a554af8a1d70cc9c28f0adfc15f3e3780a6a7e08'
BASE = 'https://github.com/snowch-labs/course-and-lab-shared'
SITE = Path('.work/web/c-foundry')
CACHE = Path('.work/cache')
RUNTIME = 'linux/site/'
COURSE = Path('site')
ADAPTER = {'linux/guest.mjs': 'templates/browser-linux/site/guest.mjs', 'linux/LICENSE.txt': 'LICENSE'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def pins(path):
    values = {}
    for row in path.read_text().splitlines():
        sha, name = row.split('  ', 1)
        require(name not in values and not Path(name).is_absolute() and '..' not in Path(name).parts, name)
        values[name] = sha
    return values


def files(root):
    result = {}
    for path in sorted(root.rglob('*')):
        require(not path.is_symlink(), 'Symlink ' + str(path))
        if not path.is_dir():
            require(path.is_file(), 'Nonregular file ' + str(path))
            result[path.relative_to(root).as_posix()] = digest(path)
    return result


def preflight():
    rev = subprocess.check_output(['git', '-C', SHARED, 'rev-parse', 'HEAD'], text=True).strip()
    require(rev == REV, 'Unexpected shared revision')
    for path, sha in pins(Path('shared.sha256')).items():
        actual = SHARED / path
        require(not actual.is_symlink() and digest(actual) == sha, 'Changed shared file ' + path)
    require(files(COURSE) == pins(Path('course.sha256')), 'Unreviewed lesson files')
    html = (COURSE/'index.html').read_text()
    release = BASE+'/releases/download/'+VERSION+'/'
    require(release in (SHARED/'pages/rc4.py').read_text(), 'Release differs from the pinned assembler')
    for link in (BASE+'/tree/'+REV, BASE+'/releases/tag/'+VERSION, release+SOURCE):
        require(f'href="{link}"' in html, 'Missing pinned link '+link)


def verify():
    preflight()
    expected = pins(Path('course.sha256'))
    for target, source in ADAPTER.items():
        expected[target] = digest(SHARED/source)
    inventory = SITE/RUNTIME/'SHA256SUMS'
    expected[RUNTIME+'SHA256SUMS'] = '0b36b8542958ac84b49ba87638ab38def203c634c328c0e15ce7a91590fdd07b'
    require(digest(inventory) == expected[RUNTIME+'SHA256SUMS'], 'Unexpected shared runtime inventory')
    for name, sha in pins(inventory).items():
        expected[RUNTIME+name] = sha
    mirror = 'linux/'+SOURCE+'.gz'
    with gzip.open(SITE/mirror) as stream:
        require(hashlib.file_digest(stream, 'sha256').hexdigest() == SOURCE_SHA, 'Source mismatch')
    expected[mirror] = digest(SITE/mirror)
    actual = files(SITE)
    require(actual == expected, 'Site differs from the reviewed inventory')
    total = sum((SITE/name).stat().st_size for name in actual)
    require(total < 1024**3, 'Site exceeds GitHub Pages size limit')
    manifest = ''.join(sha+'  '+name+'\n' for name,sha in actual.items())
    print(len(actual), 'files,', total, 'bytes. SHA-256', hashlib.sha256(manifest.encode()).hexdigest())
    return manifest


def assemble(live):
    command = [sys.executable, '-I', '-B', SHARED/'pages/rc4.py', SITE]
    if not live:
        subprocess.run([*command, CACHE], check=True)
        return
    # Check the human-facing release page and let the pinned assembler fetch
    # both tar files anonymously into a new directory, even on a warm runner.
    subprocess.run(['curl', '-q', '--proto', '=https', '--proto-redir', '=https',
                    '-fsSL', '--retry', '2', '--max-time', '60', '-o', '/dev/null',
                    BASE+'/releases/tag/'+VERSION], check=True)
    with tempfile.TemporaryDirectory() as fresh:
        subprocess.run([*command, fresh], check=True)
        for name in (SOURCE, 'complete-offline-release.tar'):
            archive = Path(fresh)/name
            print(name, archive.stat().st_size, digest(archive), flush=True)


def build(live=False):
    preflight()
    CACHE.mkdir(exist_ok=True)
    (SITE/'linux').mkdir(parents=True, exist_ok=False)
    for name in files(COURSE):
        (SITE/name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(COURSE/name, SITE/name)
    for target, source in ADAPTER.items():
        shutil.copyfile(SHARED/source, SITE/target)
    assemble(live)
    Path('.work/SHA256SUMS').write_text(verify())


if __name__ == '__main__':
    if sys.argv[1:] == ['verify']:
        require(verify() == Path('.work/SHA256SUMS').read_text(), 'Build changed after sealing')
    elif sys.argv[1:] == ['preflight']:
        preflight()
    elif sys.argv[1:] == ['live']:
        build(live=True)
    elif len(sys.argv) == 1:
        build()
    else:
        raise SystemExit('Use build.py [preflight|live|verify]')
