"""Build the course site: exactly the reviewed lessons, the shared shell
copies and the runtime pin.

Linux is not part of the course site. The runtime that runtime.json pins
serves itself from its own folder, and the course starts it through its
frame (runtime release contract, section 5). runtime_pin.py checks that pin."""
from pathlib import Path
import hashlib
import json
import subprocess
import re
import shutil
import sys

SHARED = Path('.work/shared')
REV = '0484b4f7e8298f42480dbdfebb4083b063eaffb5'
SITE = Path('.work/web/c-foundry')
COURSE = Path('site')
# The runtime pin, copied to the site root unchanged.
PIN = 'runtime.json'
# Every file of the course with its size and SHA-256, for the copy that a learner
# saves (site/shell/course-files.mjs writes the same list).
LIST = 'course-files.json'
# The shared app shell is copied unchanged into site/shell/ beside a course notice.
SHELL_NOTICE = 'README.txt'
# The manual set that shared's platform/manuals builds (manual_set.py). Its pages are
# fragments for the manual reader, not pages of the course.
MANUAL_SET = COURSE/'manuals'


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


def pages():
    """The course's own pages: every HTML file but the manual set's."""
    return sorted(path for path in COURSE.rglob('*.html') if MANUAL_SET not in path.parents)


def files(root):
    result = {}
    for path in sorted(root.rglob('*')):
        require(not path.is_symlink(), 'Symlink ' + str(path))
        if not path.is_dir():
            require(path.is_file(), 'Nonregular file ' + str(path))
            result[path.relative_to(root).as_posix()] = digest(path)
    return result


def version():
    """The version of the course's styles and scripts: twelve signs, the same for all of them."""
    known = ''.join(f'{sha}  {name}\n' for name, sha in files(COURSE).items() if name.endswith(('.css', '.js', '.mjs')))
    return hashlib.sha256(known.encode()).hexdigest()[:12]


def with_version(text, mark):
    """A page that names its styles and its own scripts with the version, so that no
    browser uses earlier ones that it still has (GitHub Pages lets it, for ten minutes)."""
    return re.sub(r'(<(?:link rel="stylesheet" href|script(?: type="module")? src)="[^":?]+\.(?:css|m?js))(?:\?v=\w+)?"',
                  rf'\g<1>?v={mark}"', text)


def course_files():
    """The list of the course's files, as site/shell/course-files.mjs makes it."""
    names = {path.relative_to(COURSE).as_posix(): path for path in COURSE.rglob('*') if path.is_file()}
    names[PIN] = Path(PIN)
    rows = [{'path': name, 'bytes': names[name].stat().st_size, 'sha256': digest(names[name])}
            for name in sorted(names) if name not in (LIST, 'sw.js')]
    known = ''.join(f"{row['sha256']}  {row['path']}\n" for row in rows)
    tag = json.loads(Path(PIN).read_text())['runtimes'][0]['tag']
    return json.dumps({'schema': 1, 'id': hashlib.sha256(known.encode()).hexdigest(), 'runtime': tag[tag.rindex('-v') + 1:],
                       'bytes': sum(row['bytes'] for row in rows), 'files': rows}, indent=1) + '\n'


def seal():
    """Write the list and the pins again after a change of the course or the runtime pin."""
    mark = version()
    for page in pages():
        page.write_text(with_version(page.read_text(), mark))
    (COURSE/LIST).write_text(course_files())
    Path('course.sha256').write_text(''.join(f'{sha}  {name}\n' for name, sha in sorted(files(COURSE).items())))
    shutil.rmtree('.work/web', ignore_errors=True)
    build()
    Path('pages.sha256').write_text(digest(Path('.work/SHA256SUMS')) + '  .work/SHA256SUMS\n')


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
    """The shared checkout is at REV and every input matches its reviewed pin."""
    rev = subprocess.check_output(['git', '-C', SHARED, 'rev-parse', 'HEAD'], text=True).strip()
    require(rev == REV, 'Unexpected shared revision')
    for path, sha in pins(Path('shared.sha256')).items():
        actual = SHARED / path
        require(not actual.is_symlink() and digest(actual) == sha, 'Changed shared file ' + path)
    check_shell(pins(Path('shell.sha256')))
    licence = Path('LICENSE').read_bytes()
    require(licence == (SHARED/'LICENSE').read_bytes(), 'Course licence differs from shared MIT licence')
    require(licence == (COURSE/'LICENSE.txt').read_bytes(), 'Shipped course licence differs from repository licence')
    mark = version()
    for page in pages():
        text = page.read_text()
        require(text == with_version(text, mark), f'{page} names another version of the styles and scripts. Run build.py seal')
    require((COURSE/LIST).read_text() == course_files(), f'site/{LIST} is not current. Run build.py seal')
    require(files(COURSE) == pins(Path('course.sha256')), 'Unreviewed lesson files')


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
    elif sys.argv[1:] == ['seal']:
        seal()
    elif len(sys.argv) == 1:
        build()
    else:
        raise SystemExit('Use build.py [preflight|verify|seal]')
