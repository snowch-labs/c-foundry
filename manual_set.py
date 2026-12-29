"""Build or check the manual set in site/manuals/: the Linux man-pages project's pages, as Debian 12 ships them.

    python3 -B manual_set.py check   # the committed set, as CI checks it (Python only)
    python3 -B manual_set.py build   # build it again with Docker, check it, and write it into site/manuals/

site/manuals/pages.json says which pages the set has and where each licence was read.
site/manuals/packages.lock pins the Debian packages by version and SHA-256. Both use the
format of shared's platform/manuals (its README.md), at the commit that build.py pins.
`build` runs that tool's build.sh. To pin newer packages, run it with UPDATE_LOCK=1 and
review what changed in packages.lock and in the pages. After `build`, run
python3 -B build.py seal.

`check` runs the tool's check.py on the committed set, and checks that each entry of
manuals.py with a page names a page and a part of it that the set has.
"""
import json
import shutil
import subprocess
import sys

import build

TOOL = build.SHARED/'platform/manuals'


def anchors():
    """Each page of the set with the ids of its parts, from index.json."""
    index = json.loads((build.MANUAL_SET/'index.json').read_text())
    return {page['id']: {anchor['id'] for anchor in page['anchors']} for page in index['pages']}


def check_entries():
    import manuals
    known = anchors()
    for entry in manuals.ENTRIES:
        if 'page' in entry:
            build.require(entry['page'] in known, f'{entry["id"]}: the manual set has no page {entry["page"]}')
            build.require(entry.get('anchor') in known[entry['page']], f'{entry["id"]}: {entry["page"]} has no part {entry.get("anchor")}')
    build.require(all(key in {entry['id'] for entry in manuals.ENTRIES} for key in manuals.READ), 'manuals.READ names an entry that is not there')


def check():
    build.require(not (build.MANUAL_SET/'out').exists(), 'site/manuals/out is left from a build. Remove it')
    subprocess.run([sys.executable, '-B', str(TOOL/'check.py'), str(build.MANUAL_SET)], check=True)
    check_entries()
    print('The manual set and the entries that name its pages agree')


def main(argv):
    if argv == ['check']:
        check()
    elif argv == ['build']:
        subprocess.run(['sh', str(TOOL/'build.sh'), str(build.MANUAL_SET)], check=True)
        # build.sh leaves its work folder beside the set. It is not part of the course.
        shutil.rmtree(build.MANUAL_SET/'out')
        check()
    else:
        raise SystemExit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
