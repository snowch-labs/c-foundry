"""The browser checks in parts, which run at the same time on separate machines.

Each chapter is a part, from the course's own list of chapters (contents.py),
so a new chapter has a part without a change here. Three more parts hold what
all chapters share: `all-pages` and `repeat` start no Linux, and `linux` does. tests/test_browser_parts.py
proves that every check belongs to exactly one part.

    python3 -B tests/browser_parts.py plan [BASE]   # which parts run, as JSON lines for GitHub
    python3 -B tests/browser_parts.py run PART...   # run parts; tests/check-browser.sh starts the server
    python3 -B tests/browser_parts.py result        # did every job pass? For the check `course`
"""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
import time

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import contents

URL = 'http://127.0.0.1:8156/c-foundry/'
HEADERS = ['', 'chapters/first-program/', 'chapters/first-program/lesson-1/', 'chapters/values/', 'chapters/values/task/']


# The lesson that also runs at a tablet's width: its lines to type stand above the field.
WIDE = 'decisions-loops-6'


def check(name, *args, **env):
    return {'file': name + '.cjs', 'args': list(args), 'env': env}


def steps(*groups, **env):
    return [check('steps-browser', ONLY=group, **env) for group in groups]


def listed(name, folder, *keys):
    found = json.loads((ROOT / 'tests' / name).read_text())
    return [item['lesson'] for key in keys for item in found[key] if item['lesson'].rsplit('-', 1)[0] == folder]


# A part is a list of lanes. The lanes run side by side, the checks of a lane one after another.
def chapter(folder):
    lanes = []
    if listed('fix-steps.json', folder, 'lessons'):
        lanes += [
            steps('kept', CHAPTER=folder),
            steps('ten', CHAPTER=folder),
            [*steps('fits', CHAPTER=folder), check('pilot-real-browser', PART=folder)],
        ]
    # The lessons and tasks whose programs ask for input answer only on real Linux.
    # One of them runs at a tablet's width too, for the place of the field beside the steps.
    asking = listed('typed-steps.json', folder, 'lessons', 'tasks')
    if asking:
        real = [check('typed-input-real', LESSON=lesson) for lesson in asking] + [check('typed-input-real', LESSON=WIDE, WIDTH='820')] * (WIDE in asking)
        # The group goes through lessons only, and a chapter may ask in its task alone.
        asks = [steps('asks', CHAPTER=folder)] if listed('typed-steps.json', folder, 'lessons') else []
        lanes += [*asks, *(real[start::5] for start in range(5) if real[start::5])]
    # The lessons that run their example in GDB: their commands, typed into GDB on real Linux.
    if any('data-debugger' in page.read_text() for page in (ROOT / 'site/chapters' / folder).glob('lesson-*/index.html')):
        lanes.append([check('gdb-real', CHAPTER=folder)])
    # The optional page after the task: its answer, typed into the page.
    if (ROOT / 'site/chapters' / folder / 'write/index.html').is_file():
        lanes.append([check('write-browser', CHAPTER=folder)])
    return lanes


SHARED = {
    'all-pages': [
        steps('tabs', 'early', 'motion'),
        steps('lesson', 'whole', 'saved', 'repeat', 'places', 'quiet'),
        steps('answer'), steps('start'), [check('file-tabs-browser')],
        [check('browser'), check('chapter-end-browser'), check('manuals-browser'), check('manual-set-browser'), check('pictures-browser'), check('pilot-browser'), check('reply-browser'), check('stay-browser'), check('update-browser')],
    ],
    # It opens every lesson many times, and was two thirds of the time of `all-pages`.
    'repeat': [[check('repeat-browser')]],
    'linux': [
        [check('pilot-real-browser', PART='shared'), check('runtime-browser', '$RUNTIME_ROOT')],
        [check('project-browser')],
        # Step 3 from the learner's own run, in Lessons 1.1, 1.4 and 14.3.
        [check('your-run-real')],
        [check('high-scores-browser')],
        [check('list-in-order-browser')],
        [check('list-that-is-fast-browser')],
        [check('small-file-browser')],
        [check('offline-browser', '$RUNTIME_ROOT'), check('document-browser'), check('header-check', *(URL + page for page in HEADERS))],
    ],
}


def chapters():
    return [item['folder'] for item in contents.chapters(ROOT / 'site')]


def parts():
    # A chapter with the name of a shared part would hide it, or be hidden.
    assert not set(chapters()) & set(SHARED), 'A chapter has the name of a shared part'
    return {**{folder: chapter(folder) for folder in chapters()}, **SHARED}


# Files that follow from the pages. The build checks them, whatever parts run.
DIGESTS = {'course.sha256', 'pages.sha256', 'site/course-files.json'}


def choose(files, folders):
    """The parts for a change to these files, and why. files: None if they are not known."""
    every = [*folders, *SHARED]
    if not files:
        return every, 'All parts run: the changed files are not known.'
    touched = set()
    for name in files:
        if name in DIGESTS:
            continue
        # Only pages count as one chapter's. Other pages could load a script from its folder.
        found = re.fullmatch(r'site/chapters/([a-z0-9-]+)/(?:[a-z0-9-]+/)?index\.html', name)
        if not found or found[1] not in folders:
            # The reason goes into GitHub's file of outputs, where a line break would start another one.
            shown = name if re.fullmatch(r'[A-Za-z0-9_./-]+', name) else 'a file with an unusual name'
            return every, f'All parts run: {shown} is not a page of one chapter.'
        touched.add(found[1])
    if not touched:
        return every, 'All parts run: no chapter changed.'
    left = [folder for folder in folders if folder not in touched]
    return [part for part in every if part not in left], (
        f'Only pages of {", ".join(sorted(touched))} changed. Not run: {", ".join(left)}.' if left else 'All parts run.')


def changed(base):
    """The files that differ from a commit, or None. A renamed file counts under both names."""
    found = subprocess.run(['git', 'diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'], cwd=ROOT, capture_output=True, text=True)
    return [name for name in found.stdout.split('\0') if name] if found.returncode == 0 else None


def plan(base):
    wanted, why = choose(changed(base) if base else None, chapters()) if base else ([*chapters(), *SHARED], 'All parts run.')
    print(why, file=sys.stderr)
    return f'parts={json.dumps(wanted)}\nwhy={why}\n'


def verdict(needs):
    """What is wrong with the jobs of this run. No job of the workflow may be skipped:
    a part that a change does not need is not in the plan, and the plan says why. The
    licence check is one of them: deploy.py deploys only a commit whose check passed (LC-27)."""
    wrong = [f'{name}: {job.get("result")}' for name, job in sorted(needs.items()) if job.get('result') != 'success']
    missing = {'inputs', 'site', 'licence', 'parts'} - needs.keys()
    wrong += [f'{name}: not there' for name in sorted(missing)]
    try:
        planned = json.loads(needs['site']['outputs']['parts'])
        if not set(SHARED) <= set(planned):
            wrong.append('The plan has no shared parts')
    except (KeyError, TypeError, ValueError):
        wrong.append('There is no plan')
    return wrong


def run_lane(lane):
    done = []
    for item in lane:
        args = [os.path.expandvars(arg) for arg in item['args']]
        name = ' '.join([item['file'], *(f'{key}={value}' for key, value in item['env'].items())])
        start = time.monotonic()
        found = subprocess.run(['node', 'tests/' + item['file'], *args], cwd=ROOT, env={**os.environ, **item['env']},
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
        took = round(time.monotonic() - start)
        done.append((name, found.returncode, took))
        print(f'{"PASS" if found.returncode == 0 else "FAIL"} {name} ({took} s)\n{found.stdout}', flush=True)
        if found.returncode:
            break
    return done


def run(wanted):
    known, failed = parts(), False
    for part in wanted:
        lanes, start = known[part], time.monotonic()
        with ThreadPoolExecutor(len(lanes)) as pool:
            results = list(pool.map(run_lane, lanes))
        ran = [item for lane in results for item in lane]
        # A lane stops at its first failure, so the checks after it count as not run.
        ok = len(ran) == sum(map(len, lanes)) and all(code == 0 for _, code, _ in ran)
        failed |= not ok
        table = ''.join(f'| {name} | {"pass" if code == 0 else "FAIL"} | {took} s |\n' for name, code, took in ran)
        summary = f'### {part}: {"pass" if ok else "FAIL"} in {round(time.monotonic() - start)} s\n\n| Check | Result | Time |\n| --- | --- | --- |\n{table}\n'
        print(summary, flush=True)
        if os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as out:
                out.write(summary)
    return 1 if failed else 0


def main(args):
    if args[:1] == ['plan'] and len(args) < 3:
        print(plan(args[1] if len(args) == 2 else None), end='')
        return 0
    if args[:1] == ['run']:
        return run(args[1:] or list(parts()))
    if args == ['result']:
        wrong = verdict(json.loads(os.environ['NEEDS']))
        print('\n'.join(wrong) or 'Every job passed.')
        return 1 if wrong else 0
    raise SystemExit(__doc__)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
