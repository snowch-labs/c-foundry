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
TAG = BASE+'/releases/tag/'+VERSION
TAR = BASE+'/releases/download/'+VERSION+'/'+SOURCE
SHARED_PATH = '/course-and-lab-shared/linux/'+SOURCE+'.gz'
MIRROR = Path('.work/web')/SHARED_PATH.lstrip('/')
GZIP_SIZE = 790303732
GZIP_SHA = 'ad14eda8be42ba91b8c35626e9b8aba6dd160884ef2262201fd6e680023a7613'
ORIGINAL = '0b36b8542958ac84b49ba87638ab38def203c634c328c0e15ce7a91590fdd07b'
UPDATED = '2215f25b51b323c5d8005829f238da54c6c942d859e4388753712db0ceb1e185'
SITE = Path('.work/web/c-foundry')
CACHE = Path('.work/cache')
RUNTIME = 'linux/site/'
COURSE = Path('site')
ADAPTER = {'linux/guest.mjs': 'templates/browser-linux/site/guest.mjs', 'linux/LICENSE.txt': 'LICENSE'}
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


def check_release_links(root):
    release = BASE+'/releases/download/'+VERSION+'/'
    for path in sorted(root.rglob('*.html')):
        html = path.read_text()
        for link in (BASE+'/tree/'+REV, TAG, release+SOURCE, SHARED_PATH):
            require(f'href="{link}"' in html,
                    f'Missing pinned link {link} in {path.relative_to(root).as_posix()}')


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
    release = BASE+'/releases/download/'+VERSION+'/'
    require(release in (SHARED/'pages/rc4.py').read_text(), 'Release differs from the pinned assembler')
    check_release_links(COURSE)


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


def adapt_index(runtime):
    inventory = runtime/'SHA256SUMS'
    index = runtime/'index.html'
    require(digest(inventory) == ORIGINAL, 'Unexpected upstream inventory')
    before = pins(inventory)['index.html']
    require(digest(index) == before, 'Unexpected upstream index')
    old = f'href="../{MIRROR.name}">Complete source (gzip, both profiles)</a>'
    new = (f'href="{SHARED_PATH}">Complete source (gzip, both profiles)</a> · '
           f'<a href="{TAR}">Complete source (tar)</a> · '
           f'<a href="{TAG}">RC.4 release and offline bundle</a>')
    html = index.read_text()
    require(html.count(old) == 1, 'Unexpected source offer')
    index.write_text(html.replace(old, new))
    inventory.write_text(inventory.read_text().replace(before+'  index.html', digest(index)+'  index.html'))


def verify():
    preflight()
    return inventory()


def inventory():
    expected = pins(Path('course.sha256'))
    for target, source in ADAPTER.items():
        expected[target] = digest(SHARED/source)
    # The runtime pin, at the site root, where machine.mjs reads runtime_url.
    expected[PIN] = digest(Path(PIN))
    inventory = SITE/RUNTIME/'SHA256SUMS'
    require(inventory.is_file(), 'No built site at '+str(SITE)+'. Run build.py first')
    expected[RUNTIME+'SHA256SUMS'] = UPDATED
    require(digest(inventory) == expected[RUNTIME+'SHA256SUMS'], 'Unexpected shared runtime inventory')
    for name, sha in pins(inventory).items():
        expected[RUNTIME+name] = sha
    check_gzip(MIRROR)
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
    shutil.copyfile(PIN, SITE/PIN)
    assemble(live)
    if live:
        check_pages()
    adapt_index(SITE/RUNTIME)
    # Simulate the shared project alongside the course for localhost only.
    MIRROR.parent.mkdir(parents=True, exist_ok=False)
    (SITE/'linux'/MIRROR.name).rename(MIRROR)
    Path('.work/SHA256SUMS').write_text(verify())


if __name__ == '__main__':
    if sys.argv[1:] == ['verify']:
        require(verify() == Path('.work/SHA256SUMS').read_text(), 'Build changed after sealing')
    elif sys.argv[1:] == ['preflight']:
        preflight()
    elif sys.argv[1:] == ['sealed']:
        sealed()
    elif sys.argv[1:] == ['live']:
        build(live=True)
    elif len(sys.argv) == 1:
        build()
    else:
        raise SystemExit('Use build.py [preflight|live|verify|sealed]')
