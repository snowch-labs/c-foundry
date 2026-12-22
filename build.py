"""Build the course site: exactly the reviewed lessons, the shared shell
copies and the runtime pin.

Linux is not part of the course site. The runtime that runtime.json pins
serves itself from its own folder, and the course starts it through its
frame (runtime release contract, section 5). runtime_pin.py checks that pin.

The RC.4 constants and check_pages() stay for the legacy checks of the
RC.4 and RC.6 sites (rc6_release.py, release.yml), which the rollback
path still uses until those sites are retired."""
from pathlib import Path
import gzip
import hashlib
import subprocess
import shutil
import sys
import tempfile

SHARED = Path('.work/shared')
REV = '75fb0fbc4e1c8c0070d921815539b43eba5395a8'
# Legacy: the RC.4 guest's source, for rc6_release.py and check_pages().
VERSION = 'v0.1.0-rc.4'
SOURCE = 'complete-corresponding-source.tar'
SOURCE_SHA = '9979ae93bf509671d94be769a554af8a1d70cc9c28f0adfc15f3e3780a6a7e08'
BASE = 'https://github.com/snowch-labs/course-and-lab-shared'
TAG = BASE+'/releases/tag/'+VERSION
TAR = BASE+'/releases/download/'+VERSION+'/'+SOURCE
SHARED_PATH = '/course-and-lab-shared/linux/'+SOURCE+'.gz'
MIRROR = Path('.work/web')/SHARED_PATH.lstrip('/')
GZIP_SIZE = 790303732
GZIP_SHA = 'ad14eda8be42ba91b8c35626e9b8aba6dd160884ef2262201fd6e680023a7613'
SITE = Path('.work/web/c-foundry')
COURSE = Path('site')
# The runtime pin, copied to the site root unchanged.
PIN = 'runtime.json'
# The shared app shell is copied unchanged into site/shell/ beside a course notice.
SHELL_NOTICE = 'README.txt'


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


def check_shell(pinned):
    """Each copy in site/shell/ is the pinned shared file at REV, byte for byte."""
    copies = {}
    for path, sha in pinned.items():
        require(Path(path).parent == Path('platform/shell/src'), 'Unexpected shell pin ' + path)
        actual = SHARED / path
        require(not actual.is_symlink() and digest(actual) == sha, 'Changed shared file ' + path)
        copies[Path(path).name] = sha
    present = files(COURSE/'shell')
    require(present.pop(SHELL_NOTICE, None) is not None, 'Missing site/shell/' + SHELL_NOTICE)
    require(present == copies, 'site/shell/ differs from the shared shell at ' + REV)


def preflight():
    rev = subprocess.check_output(['git', '-C', SHARED, 'rev-parse', 'HEAD'], text=True).strip()
    require(rev == REV, 'Unexpected shared revision')
    check_inputs()


def check_inputs():
    """The reviewed pins. Unlike preflight this needs no git."""
    for path, sha in pins(Path('shared.sha256')).items():
        actual = SHARED / path
        require(not actual.is_symlink() and digest(actual) == sha, 'Changed shared file ' + path)
    check_shell(pins(Path('shell.sha256')))
    licence = Path('LICENSE').read_bytes()
    require(licence == (SHARED/'LICENSE').read_bytes(), 'Course licence differs from shared MIT licence')
    require(licence == (COURSE/'LICENSE.txt').read_bytes(), 'Shipped course licence differs from repository licence')
    require(files(COURSE) == pins(Path('course.sha256')), 'Unreviewed lesson files')


def check_gzip(path):
    require(path.stat().st_size == GZIP_SIZE and digest(path) == GZIP_SHA,
            'Unexpected Pages archive')
    with gzip.open(path) as stream:
        require(hashlib.file_digest(stream, 'sha256').hexdigest() == SOURCE_SHA, 'Source mismatch')


def check_pages():
    # Do not follow redirects. Both the status and the bytes must match.
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp)/MIRROR.name
        result = subprocess.run(['curl', '-q', '--proto', '=https', '-fsS', '--retry', '2',
                                 '--max-time', '600', '--max-filesize', str(GZIP_SIZE),
                                 '-o', archive, '-w', '%{http_code}',
                                 'https://snowch-labs.github.io'+SHARED_PATH],
                                check=True, text=True, capture_output=True)
        require(result.stdout == '200', 'Shared Pages source redirected or unavailable')
        check_gzip(archive)
        print('Verified shared Pages gzip', GZIP_SIZE, GZIP_SHA, flush=True)


def verify():
    preflight()
    return inventory()


def inventory():
    """The built site must be the reviewed lessons and the runtime pin, nothing else."""
    require(SITE.is_dir(), 'No built site at '+str(SITE)+'. Run build.py first')
    expected = pins(Path('course.sha256'))
    # The runtime pin, at the site root, where machine.mjs reads runtime_url.
    expected[PIN] = digest(Path(PIN))
    actual = files(SITE)
    require(actual == expected, 'Site differs from the reviewed inventory')
    total = sum((SITE/name).stat().st_size for name in actual)
    require(total < 1024**3, 'Site exceeds GitHub Pages size limit')
    manifest = ''.join(sha+'  '+name+'\n' for name,sha in actual.items())
    print(len(actual), 'files,', total, 'bytes. SHA-256', hashlib.sha256(manifest.encode()).hexdigest())
    return manifest


def sealed(manifest=Path('.work/SHA256SUMS')):
    """Check the sealed site against the pins inside the guest build, which has no git."""
    check_inputs()
    require(inventory() == manifest.read_text(), 'Build changed after sealing')


def build():
    preflight()
    SITE.mkdir(parents=True, exist_ok=False)
    for name in files(COURSE):
        (SITE/name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(COURSE/name, SITE/name)
    shutil.copyfile(PIN, SITE/PIN)
    Path('.work/SHA256SUMS').write_text(verify())


if __name__ == '__main__':
    if sys.argv[1:] == ['verify']:
        require(verify() == Path('.work/SHA256SUMS').read_text(), 'Build changed after sealing')
    elif sys.argv[1:] == ['preflight']:
        preflight()
    elif sys.argv[1:] == ['sealed']:
        sealed()
    # live is kept for the workflows that call it. The build downloads
    # nothing now, so it is the same as a plain build.
    elif sys.argv[1:] == ['live'] or len(sys.argv) == 1:
        build()
    else:
        raise SystemExit('Use build.py [preflight|live|verify|sealed]')
