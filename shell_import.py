"""Copy the shared app shell at one commit of course-and-lab-shared.

    python3 -B shell_import.py COMMIT          # a full commit id
    python3 -B shell_import.py COMMIT --check  # change nothing, only compare
    python3 -B shell_import.py COMMIT --add NAME.mjs  # and a module the course starts to use

It checks out that commit in .work/shared, copies the shell files that
shell.sha256 lists into site/shell/, byte for byte, with any new module they
import, and writes the commit wherever this repository names it. Then it
writes shell.sha256, shared.sha256, course.sha256 and pages.sha256 again.
Running it twice changes nothing. To see the result, use `git diff`. The
course's own code is not touched: read the shared change first, then run every
check (README.md, "Verify locally").
"""
from pathlib import Path
import re
import shutil
import subprocess
import sys

import build

SOURCE = 'platform/shell/src/'
# Everything that names the shared commit. In REVIEW.md only the current
# record does; the links in its dated entries stay as they were reviewed.
PLACES = ['build.py', 'README.md', 'MIGRATION-PILOT.md', '.github/workflows/verify.yml',
          '.github/workflows/deploy.yml', 'site/shell/README.txt']


def git(*args):
    return subprocess.check_output(['git', '-C', build.SHARED, *args], text=True).strip()


def checkout(commit):
    if subprocess.run(['git', '-C', build.SHARED, 'cat-file', '-e', commit + '^{commit}'],
                      stderr=subprocess.DEVNULL).returncode:
        git('fetch', '--quiet', 'origin', commit)
    git('checkout', '--quiet', '--detach', commit)
    build.require(git('rev-parse', 'HEAD') == commit, 'Unexpected shared revision')


def shell_files(added):
    """The listed files that still exist, the added ones, and every module they import."""
    for name in added:
        build.require((build.SHARED/SOURCE/name).is_file(), 'The shared shell has no ' + name)
    todo = [Path(path).name for path in build.pins(Path('shell.sha256'))] + added
    found = []
    while todo:
        name = todo.pop(0)
        path = build.SHARED/SOURCE/name
        if name in found or not path.exists():
            continue
        found.append(name)
        if name.endswith('.mjs'):
            todo += re.findall(r"""(?:from|import)\s*\(?\s*['"]\./([\w.-]+)['"]""", path.read_text())
    return found


def icons():
    """The Material Symbols that header-controls.mjs draws, for the notice."""
    text = (build.SHARED/SOURCE/'header-controls.mjs').read_text()
    names = re.findall(r'^  (\w+): \{\n    viewBox', text, re.M)
    build.require(names, 'No icons found in header-controls.mjs')
    return ', '.join(names[:-1]) + ' and ' + names[-1]


def notice(text):
    lines, line = [], 'header-controls.mjs contains the path data of Material Symbols Rounded icons'
    words = (line + ' (' + icons() + '). The icons are (c) Google and are licensed under the Apache License, '
             'Version 2.0. The licence text is header-controls.LICENSE.txt, in this folder.').split()
    line = ''
    for word in words:
        if len(line) + len(word) > 70:
            lines.append(line)
            line = ''
        line += (' ' if line else '') + word
    head = text[:text.index('header-controls.mjs contains')]
    return head + '\n'.join([*lines, line]) + '\n'


def current_review(text, old, new):
    """Names the new commit in the current record: between backticks, and in the
    links under Review instructions."""
    text = text.replace('`' + old + '`', '`' + new + '`')
    head, title, rest = text.partition('### Review instructions\n')
    links, line, rest = rest.partition('\n### ')
    return head + title + links.replace('/' + old + '/', '/' + new + '/') + line + rest


def sums(names, root, prefix=''):
    return ''.join(f'{build.digest(root/name)}  {prefix}{name}\n' for name in names)


def main(argv):
    added = argv[2:] if argv[1:2] == ['--add'] else []
    build.require(argv and re.fullmatch('[0-9a-f]{40}', argv[0]) and (added or argv[1:] in ([], ['--check'])), __doc__)
    new, old = argv[0], build.REV
    if argv[1:] == ['--check']:
        build.require(old == new, 'The course pins shared at ' + old)
        build.preflight()
        print('site/shell/ is the shared shell at ' + new)
        return
    checkout(new)
    names = shell_files(added)
    copies = build.COURSE/'shell'
    for path in copies.iterdir():
        if path.name != build.SHELL_NOTICE and path.name not in names:
            path.unlink()
    for name in names:
        shutil.copyfile(build.SHARED/SOURCE/name, copies/name)
    for path in [Path(name) for name in PLACES] + sorted(build.COURSE.rglob('*.html')):
        text = path.read_text()
        build.require(old in text, f'{path} does not name {old}')
        path.write_text(text.replace(old, new))
    review = Path('REVIEW.md')
    review.write_text(current_review(review.read_text(), old, new))
    readme = copies/build.SHELL_NOTICE
    readme.write_text(notice(readme.read_text()))
    Path('shell.sha256').write_text(sums(names, build.SHARED/SOURCE, SOURCE))
    Path('shared.sha256').write_text(sums(build.pins(Path('shared.sha256')), build.SHARED))
    Path('course.sha256').write_text(sums(sorted(build.files(build.COURSE)), build.COURSE))
    shutil.rmtree('.work/web', ignore_errors=True)
    # A new process, because build.py itself has changed.
    subprocess.run([sys.executable, '-B', 'build.py'], check=True)
    Path('pages.sha256').write_text(build.digest(Path('.work/SHA256SUMS')) + '  .work/SHA256SUMS\n')
    print('site/shell/ is the shared shell at ' + new)


if __name__ == '__main__':
    main(sys.argv[1:])
