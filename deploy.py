"""Deploy the course from main: the reviewed lessons and the runtime pin.

.github/workflows/deploy.yml runs it. The course ships no runtime, so its
site is site/ and runtime.json, byte for byte, and merging a pull request
is the approval. It acts only while release.pin is off; otherwise
release.py deploys a shared release, which is the way back.

Usage:
  deploy.py plan   decide whether this run deploys (GitHub Actions only)
  deploy.py gate   repeat the checks just before Pages deploys
  deploy.py live   check that Pages serves exactly main's site
  deploy.py tag    name the tag for this deployment
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
import sys
import time
from urllib.parse import quote

import build
import release

CHECK = 'course'
# Pages can serve old files for some minutes after a deployment: up to about 15 minutes in all.
WAITS = (15, 30, 60, 120, 240, 420)


def expected():
    """Every file of the site and its SHA-256, from the reviewed tree."""
    files = build.pins(Path('course.sha256'))
    build.require(build.files(build.COURSE) == files, 'Unreviewed lesson files')
    return {**files, build.PIN: build.digest(Path(build.PIN))}


def wrong(files):
    """The files that Pages does not serve with the reviewed bytes, and a
    shared release's marker, which means that release.py's site is live.
    Any answer but 200 or 404 is no verdict."""
    def one(row):
        name, digest = row
        status, body = release.get(f'{release.ROOT}{quote(name)}?t={time.time_ns()}', 100_000_000)
        build.require(status in (200, 404), f'Live {name} unavailable (HTTP {status})')
        if digest is None:
            return name if status == 200 else None
        return None if status == 200 and sha256(body).hexdigest() == digest else name
    with ThreadPoolExecutor(6) as pool:
        return sorted(filter(None, pool.map(one, [*files.items(), (release.MARKER, None)])))


def passed(commit):
    """Whether the newest `course` check of a commit, from GitHub Actions, passed."""
    found = release.api(f'repos/{release.REPO}/commits/{commit}/check-runs?check_name={CHECK}&filter=latest&per_page=100')
    runs = [run for run in (found or {}).get('check_runs', [])
            if run.get('name') == CHECK and (run.get('app') or {}).get('slug') == 'github-actions']
    return bool(runs) and all(run.get('conclusion') == 'success' for run in runs)


def gate(env):
    """Deploy only this commit, from protected main of this repository, while
    it is main's head, release.pin is off and its checks passed."""
    build.require(env.get('GITHUB_ACTIONS') == 'true' and env.get('GITHUB_REPOSITORY') == release.REPO
                  and env.get('GITHUB_REF') == 'refs/heads/main', 'Deploy only from main of ' + release.REPO)
    build.require(env.get('GITHUB_REF_PROTECTED') == 'true', 'Protect main before deploying')
    build.require(env.get('GITHUB_EVENT_NAME') in ('workflow_run', 'workflow_dispatch'), 'Unexpected event')
    build.require(release.pin() == 'off', 'release.pin is not off, so release.yml deploys')
    release.at_head(env)
    build.require(passed(env['GITHUB_SHA']), f'The {CHECK} check has not passed for this commit')


def plan(env):
    """Say whether to deploy and whether to check the live site.

    A difference deploys, except on the weekly run, which fails instead: a
    person must see why the live site is not main's."""
    values = dict(deploy='false', live='false')
    if release.pin() != 'off':
        line = 'release.pin is not off, so release.yml deploys. Nothing to do.'
    else:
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
    release.emit(env, values)
    print(line)
    return values


def live(env):
    """After a deployment, a 404 or old bytes count only once the waits are over."""
    files = expected()
    for delay in (0, *WAITS):
        time.sleep(delay)
        try:
            differ, problem = wrong(files), ''
        except (ValueError, OSError, release.subprocess.CalledProcessError) as error:
            differ, problem = ['no answer'], f' ({error})'
        if not differ:
            print('Pages serves', len(files), 'files of', build.SITE.name, 'with the reviewed bytes')
            return
    raise ValueError('Pages does not serve main\'s site: ' + ', '.join(differ[:10]) + problem)


def tag(env):
    """c-foundry-<UTC date>-<short sha>, for a rollback."""
    release.emit(env, {'tag': f"c-foundry-{time.strftime('%Y-%m-%d', time.gmtime())}-{env['GITHUB_SHA'][:7]}"})


if __name__ == '__main__':
    actions = dict(plan=plan, gate=gate, live=live, tag=tag)
    if len(sys.argv) != 2 or sys.argv[1] not in actions:
        sys.exit(__doc__)
    actions[sys.argv[1]](os.environ)
