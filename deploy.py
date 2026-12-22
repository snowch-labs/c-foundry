"""Deploy the course from main: the reviewed lessons and the runtime pin.

.github/workflows/deploy.yml runs it. The course ships no runtime, so its
site is site/ and runtime.json, byte for byte, and merging a pull request
is the approval. Reverting a pull request is the way back. See RELEASE.md.

Usage:
  deploy.py plan   decide whether this run deploys (GitHub Actions only)
  deploy.py gate   repeat the checks just before Pages deploys
  deploy.py live   check that Pages serves exactly main's site
  deploy.py tag    name the tag for this deployment
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import quote

import build

REPO = 'snowch-labs/c-foundry'
ROOT = 'https://snowch-labs.github.io/c-foundry/'
# A deployment of a shared release, which this course no longer uses, left
# this file on the site. It must stay gone.
MARKER = 'release.json'
REVISION = re.compile('[0-9a-f]{40}')
CHECK = 'course'
# Pages can serve old files for some minutes after a deployment: up to about 15 minutes in all.
WAITS = (15, 30, 60, 120, 240, 420)


def git(*args):
    return subprocess.run(['git', *args], check=True, capture_output=True, text=True).stdout


def api(path):
    """Read the GitHub REST API. Return None when GitHub answers 404."""
    result = subprocess.run(['gh', 'api', path], capture_output=True, text=True)
    if result.returncode and '(HTTP 404)' in result.stderr:
        return None
    result.check_returncode()
    return json.loads(result.stdout)


def get(url, limit):
    """Fetch a small file over HTTPS without credentials or redirects."""
    result = subprocess.run(['curl', '-q', '--proto', '=https', '-sS', '--retry', '3',
                             '--retry-connrefused', '--max-time', '60', '--max-filesize', str(limit),
                             '-w', '%{http_code}', url], check=True, capture_output=True)
    return int(result.stdout[-3:]), result.stdout[:-3]


def at_head(env):
    """The run's commit must still be the head of main. A re-run of an old run never deploys."""
    run = env.get('GITHUB_SHA', '')
    build.require(git('rev-parse', 'HEAD').strip() == run, 'Checkout is not the run commit')
    found = api(f'repos/{REPO}/git/ref/heads/main')
    head = ((found or {}).get('object') or {}).get('sha') if isinstance(found, dict) else None
    build.require(isinstance(head, str) and REVISION.fullmatch(head), 'Cannot read the head of main')
    build.require(head == run, f'This run is for commit {run[:12]}, but main is now at {head[:12]}. '
                  'Only a run for the head of main deploys, so a re-run of an old run deploys nothing. '
                  'Start a new run.')


def emit(env, values):
    """Write step outputs. No value may break a line."""
    for key, value in values.items():
        build.require(isinstance(value, str) and '\n' not in value and '\r' not in value,
                      'Unexpected line break in output '+key)
    with open(env['GITHUB_OUTPUT'], 'a') as out:
        for key, value in values.items():
            out.write(f'{key}={value}\n')


def expected():
    """Every file of the site and its SHA-256, from the reviewed tree."""
    files = build.pins(Path('course.sha256'))
    build.require(build.files(build.COURSE) == files, 'Unreviewed lesson files')
    return {**files, build.PIN: build.digest(Path(build.PIN))}


def wrong(files):
    """The files that Pages does not serve with the reviewed bytes, and the
    marker if it is back. Any answer but 200 or 404 is no verdict."""
    def one(row):
        name, digest = row
        status, body = get(f'{ROOT}{quote(name)}?t={time.time_ns()}', 100_000_000)
        build.require(status in (200, 404), f'Live {name} unavailable (HTTP {status})')
        if digest is None:
            return name if status == 200 else None
        return None if status == 200 and sha256(body).hexdigest() == digest else name
    with ThreadPoolExecutor(6) as pool:
        return sorted(filter(None, pool.map(one, [*files.items(), (MARKER, None)])))


def passed(commit):
    """Whether the newest `course` check of a commit, from GitHub Actions, passed."""
    found = api(f'repos/{REPO}/commits/{commit}/check-runs?check_name={CHECK}&filter=latest&per_page=100')
    runs = [run for run in (found or {}).get('check_runs', [])
            if run.get('name') == CHECK and (run.get('app') or {}).get('slug') == 'github-actions']
    return bool(runs) and all(run.get('conclusion') == 'success' for run in runs)


def gate(env):
    """Deploy only this commit, from protected main of this repository, while
    it is main's head and its checks passed."""
    build.require(env.get('GITHUB_ACTIONS') == 'true' and env.get('GITHUB_REPOSITORY') == REPO
                  and env.get('GITHUB_REF') == 'refs/heads/main', 'Deploy only from main of ' + REPO)
    build.require(env.get('GITHUB_REF_PROTECTED') == 'true', 'Protect main before deploying')
    build.require(env.get('GITHUB_EVENT_NAME') in ('workflow_run', 'workflow_dispatch'), 'Unexpected event')
    at_head(env)
    build.require(passed(env['GITHUB_SHA']), f'The {CHECK} check has not passed for this commit')


def plan(env):
    """Say whether to deploy and whether to check the live site.

    A difference deploys, except on the weekly run, which fails instead: a
    person must see why the live site is not main's."""
    values = dict(deploy='false', live='false')
    differ = wrong(expected())
    if env.get('GITHUB_EVENT_NAME') == 'schedule':
        build.require(not differ, 'Pages does not serve main\'s site: ' + ', '.join(differ[:10]))
        values['live'] = 'true'
        line = 'Pages serves main\'s site.'
    elif differ:
        gate(env)
        values.update(deploy='true', live='true')
        line = f'Deploy: {len(differ)} files differ, such as {differ[0]}.'
    else:
        line = 'Pages already serves main\'s site. Nothing to deploy.'
    emit(env, values)
    print(line)
    return values


def live(env):
    """After a deployment, a 404 or old bytes count only once the waits are over."""
    files = expected()
    for delay in (0, *WAITS):
        time.sleep(delay)
        try:
            differ, problem = wrong(files), ''
        except (ValueError, OSError, subprocess.CalledProcessError) as error:
            differ, problem = ['no answer'], f' ({error})'
        if not differ:
            print('Pages serves', len(files), 'files of', build.SITE.name, 'with the reviewed bytes')
            return
    raise ValueError('Pages does not serve main\'s site: ' + ', '.join(differ[:10]) + problem)


def tag(env):
    """c-foundry-<UTC date>-<short sha>, for a rollback."""
    emit(env, {'tag': f"c-foundry-{time.strftime('%Y-%m-%d', time.gmtime())}-{env['GITHUB_SHA'][:7]}"})


if __name__ == '__main__':
    actions = dict(plan=plan, gate=gate, live=live, tag=tag)
    if len(sys.argv) != 2 or sys.argv[1] not in actions:
        sys.exit(__doc__)
    actions[sys.argv[1]](os.environ)
