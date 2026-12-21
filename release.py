"""Find, verify and deploy shared releases built from this course.

Merging a reviewed pull request is the only human step. Under release.pin
latest, the pipeline deploys the valid release with the highest version, and
only if that version is higher than the live one. It never moves to an older
release on its own. A release counts only if both of its files carry a GitHub
artifact attestation from the shared release workflow on shared main, at the
commit the tag names. It is trusted for runtime and guest bytes only. Every
lesson file it ships must match this repository's own site/ at the revision
the release names. The deployment then writes the release's source links,
sizes and SHA-256 into each lesson page's Source and licences block.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest, sha1, sha256
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import re
import runpy
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

import build

require = build.require
REPO = 'snowch-labs/c-foundry'
COURSE = 'c-foundry'
SHARED = 'snowch-labs/course-and-lab-shared'
PAGES = 'https://snowch-labs.github.io/'
ROOT = PAGES + COURSE + '/'
DOWNLOAD = 'https://github.com/' + SHARED + '/releases/download/'
RELEASE_PAGE = 'https://github.com/' + SHARED + '/releases/tag/'
# Read at the commit the tag names, never through the movable tag.
MANIFEST = 'https://raw.githubusercontent.com/' + SHARED + '/{}/platform/release/manifest.json'
# The only workflow whose attestations count, and the ref it must run from.
# gh matches --cert-identity exactly. --signer-workflow would be a prefix match.
SOURCE_REF = 'refs/heads/main'
SIGNER = f'https://github.com/{SHARED}/.github/workflows/release.yml@{SOURCE_REF}'
# The course home page must show both sentences and link to the runtime
# notices page in its own HTML, not only after a script runs.
WARNING = ('Use trusted code only', 'Keep secrets out of the guest')
LAUNCH = 'linux/site/index.html'
MARKER = 'release.json'
# Only the release builder writes this file. A plain build of main lacks it.
MODULE = 'linux/release.mjs'
# The inventory must list these, not only the bundle: the runtime notices, the
# release module, the review notices and licence texts, and the source supplement.
# Shared's plan requires the same list.
LISTED = (LAUNCH, MODULE, 'review/index.html', 'review/GPL-2.txt', 'review/LGPL-2.txt', 'review/LGPL-2.1.txt',
          'review/source-supplement.tar')
# Each lesson page holds this element, hidden, in its Source and licences block.
# A deployment replaces it with the release's source files, with their sizes
# and SHA-256, and the release page, as static HTML. A plain build keeps it hidden.
SOURCES = '<div id="release-sources" data-release hidden>'
# The same element as the offline bundle's pages carry it, filled with the
# bundle's own source links (experiments/rc6/static/build.cjs).
OFFLINE = '<div id="release-sources">'
SUPPLEMENT = 'review/source-supplement.tar'
# The builder's label rule (experiments/rc6/static/build.cjs): v0.1.0-rc.N is RC.N.
LABEL = re.compile(r'v0\.1\.0-rc\.([1-9][0-9]{0,3})')
PIN = Path('release.pin')
STAGE = Path('.work/release-site')
VERDICT = Path('.work/verdict')
RUNTIME = ('linux/', 'review/')
MIRROR = 'course-and-lab-shared/'
LIMIT = 1024**3
MAX_ASSET = 3 * 1024**3
TAG = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
# A version tag: v<major>.<minor>.<patch>, with an optional pre-release such as -rc.7.
NUMBER = '(?:0|[1-9][0-9]*)'
IDENT = f'(?:{NUMBER}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)'
VERSION = re.compile(fr'v({NUMBER})\.({NUMBER})\.({NUMBER})(?:-({IDENT}(?:\.{IDENT})*))?')
# GitHub's contents API gives no content for a larger file, so shared refuses it too.
HOME_LIMIT = 1024**2
# The weekly scheduled run. A blocked or stuck state fails it.
WEEKLY = '7 6 * * 2'
REVISION = re.compile('[0-9a-f]{40}')
# Seconds between looks for the new release on Pages after a deployment: about 12 minutes in all.
WAITS = (15, 30, 60, 120, 240, 240)
ASSET = re.compile(r'[a-z0-9][a-z0-9.-]*\.tar')
ROW = re.compile(r'([0-9a-f]{64})  (.+)')
# Sites deployed before this pipeline, known by their home page. A plain build
# of a main revision is also recognised, by plain(). Remove these two entries
# and the legacy job once a pipeline release is live.
LEGACY = {
    '778c2289262d7abcf7daec42eae8632837bc084baa3a7052dbb7af46a1a106f0': 'rc4',
    '7b717764f524122b199ec07da7bd88bd123186f74820ff09721337ae88da1700': 'rc6',
}


class Skip(ValueError):
    """This release cannot be used. Plan warns and falls back to an older one."""


class Blocked(Exception):
    """A person must act. Plan reports it once and deploys nothing."""


class Transient(Exception):
    """No verdict yet. Nothing deploys, and it is not remembered as a refusal."""


class Unattested(Skip):
    """gh gave a definite verdict: these files did not come from the shared pipeline."""


class SourceGone(Blocked):
    """The live release no longer offers the source it was deployed with. Every run fails."""


class LiveInvalid(Blocked):
    """The live release, kept or pinned, is gone or no longer valid."""


def skip_unless(condition, message):
    if not condition:
        raise Skip(message)


def annotate(level, text):
    text = text.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    print(f'::{level}::{text}', flush=True)


def git(*args, binary=False):
    return subprocess.run(['git', *args], check=True, capture_output=True, text=not binary).stdout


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


def download(url, path, size, follow=True):
    """Fetch a large file over HTTPS without credentials. Return the HTTP status."""
    command = ['curl', '-qfsS', '--proto', '=https', '--retry', '2', '--max-time', '1200',
               '--max-filesize', str(size), '-o', str(path), '-w', '%{http_code}', url]
    if follow:
        command[1:1] = ['-L', '--proto-redir', '=https']
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout


def parse(text):
    """Read a SHA256SUMS listing. Reject malformed rows and unsafe paths."""
    rows = {}
    for line in text.splitlines():
        match = ROW.fullmatch(line)
        require(match, 'Malformed inventory row')
        pin, name = match.groups()
        path = PurePosixPath(name)
        require(name not in rows, 'Duplicate path '+name)
        require(not path.is_absolute() and '..' not in path.parts and str(path) == name,
                'Unsafe path '+name)
        rows[name] = pin
    require(rows, 'Empty inventory')
    return rows


def pin():
    """latest moves up to the highest valid version, off deploys nothing, a tag holds there."""
    value = PIN.read_text().strip()
    require(value in ('latest', 'off') or TAG.fullmatch(value), 'Unexpected release.pin')
    return value


def tagged(tag):
    """The commit a tag names. An annotated tag is followed once."""
    ref = api(f'repos/{SHARED}/git/ref/tags/{tag}')
    skip_unless(ref and ref.get('ref') == 'refs/tags/'+tag, 'Tag not found')
    target_ = ref.get('object') or {}
    if target_.get('type') == 'tag':
        target_ = (api(f"repos/{SHARED}/git/tags/{target_.get('sha')}") or {}).get('object', {})
    skip_unless(target_.get('type') == 'commit' and REVISION.fullmatch(str(target_.get('sha'))),
                'The tag does not name a commit')
    return target_['sha']


def manifest(tag, commit):
    """Return the course fields of a pipeline release manifest, or None for any other release."""
    status, body = get(MANIFEST.format(commit), 100_000)
    if status == 404:
        return None
    if status != 200:
        raise Transient(f'Manifest unavailable for {tag} (HTTP {status})')
    try:
        m = json.loads(body)
    except ValueError:
        raise Skip('Manifest is not JSON') from None
    if not isinstance(m, dict) or m.get('tag') != tag or not isinstance(m.get('course'), dict):
        return None
    if m['course'].get('repository') != REPO:
        return None
    revision, assets = m['course'].get('revision'), m.get('assets')
    skip_unless(isinstance(revision, str) and REVISION.fullmatch(revision), 'Unexpected course revision')
    skip_unless(isinstance(assets, dict) and all(isinstance(assets.get(k), str) and ASSET.fullmatch(assets[k])
                                                 for k in ('source', 'offline'))
                and assets['source'] != assets['offline'], 'Unexpected asset names')
    return dict(revision=revision, source=assets['source'], offline=assets['offline'])


def on_main(commit):
    """compare/<commit>...main is 'ahead' or 'identical' only when main contains the commit."""
    found = api(f'repos/{SHARED}/compare/{commit}...main?per_page=1')
    skip_unless(found and found.get('status') in ('ahead', 'identical'), 'Tag commit is not on shared main')


# gh attestation verify asks for SLSA provenance only. Plan asks the same.
PROVENANCE = 'predicate_type=https%3A%2F%2Fslsa.dev%2Fprovenance%2Fv1'


def provenance(digest):
    """Shared's provenance attestations for a digest. None when GitHub answers 404."""
    return api(f'repos/{SHARED}/attestations/sha256:{digest}?per_page=1&{PROVENANCE}')


def attested(asset):
    """Cheap filter before any download: shared holds a provenance attestation for this digest.

    This only shows that one exists. attest() verifies it once the file is here.
    A file with only another kind of attestation is skipped here, as stage would refuse it.
    """
    found = provenance(asset['sha256'])
    skip_unless(isinstance(found, dict) and found.get('attestations'),
                'No provenance attestation for '+asset['name'])


# The last line gh prints when verification itself says no, in gh 2.89 (pkg/cmd/attestation):
# no attestation for the digest, a signature or certificate identity that does not match,
# or a certificate extension (repository, ref, commit, runner) that does not match.
DEFINITE = re.compile(r'Error: (no attestations found|verifying with issuer "|expected [A-Za-z]+ to be )')
# gh 2.106 on GitHub's runners prints this instead when the file has no provenance attestation.
# Only a 404 for exactly this file's digest counts.
MISSING = 'Error: HTTP 404: Not Found (https://api.github.com/repos/{}/attestations/sha256:{}?per_page={}&{})'


def missing(reason, path):
    """Whether gh's last line says GitHub holds no provenance attestation for this file."""
    found = re.fullmatch(r'Error: HTTP 404: Not Found \(https://api\.github\.com/repos/[^ ]*'
                         r'\?per_page=([1-9][0-9]{0,3})&[^ ]*\)', reason)
    return bool(found) and reason == MISSING.format(SHARED, build.digest(path), found[1], PROVENANCE)


def attest(path, commit):
    """Verify the file's attestation: shared's release workflow, on main, at the tagged commit.

    Raise Unattested only when gh gives a definite verdict. Any other failure,
    such as a network or signing service error, raises Transient.
    """
    command = ['gh', 'attestation', 'verify', str(path), '--repo', SHARED, '--cert-identity', SIGNER,
               '--source-ref', SOURCE_REF, '--source-digest', commit, '--deny-self-hosted-runners']
    for delay in (0, 20):
        time.sleep(delay)
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode == 0:
            return
    lines = [line.strip() for line in result.stderr.splitlines() if line.strip()]
    reason = lines[-1] if lines else 'no reason given'
    if result.returncode == 1 and DEFINITE.match(reason):
        raise Unattested(f'Attestation check failed for {path.name}: {reason}')
    if result.returncode == 1 and missing(reason, path):
        # A 404 is a verdict only if GitHub gives it again. A short API fault must not refuse a release.
        try:
            again = provenance(build.digest(path))
        except (subprocess.SubprocessError, OSError, ValueError) as error:
            raise Transient(f'Attestation lookup did not finish for {path.name}: {error}') from error
        if again is None:
            raise Unattested(f'Attestation check failed for {path.name}: {reason}')
        raise Transient(f'Attestation lookup for {path.name} answered 404, then not 404. A later run tries again.')
    raise Transient(f'Attestation check did not finish for {path.name} (exit {result.returncode}): {reason}')


def candidate(row):
    """Describe a published pipeline release for this course, with its API pins.

    Return None for any other release. Raise Skip if it is this course's but cannot be used.
    These checks need no download. The attestation itself is verified in verify().
    """
    if row.get('draft') is not False:
        return None
    tag = row.get('tag_name')
    skip_unless(isinstance(tag, str) and TAG.fullmatch(tag), 'Unexpected tag')
    commit = tagged(tag)
    m = manifest(tag, commit)
    if m is None:
        return None
    assets = {a.get('name'): a for a in row.get('assets', [])}
    skip_unless(set(assets) != {m['source']}, 'Bundle withdrawn. Only the source is left')
    skip_unless(set(assets) == {m['source'], m['offline']}, 'Release assets differ from the manifest')
    pins = {}
    for kind in ('source', 'offline'):
        a = assets[m[kind]]
        digest = a.get('digest')
        skip_unless(a.get('state') == 'uploaded', 'Asset not uploaded '+a['name'])
        skip_unless(type(a.get('size')) is int and 0 < a['size'] <= MAX_ASSET, 'Unexpected size '+a['name'])
        skip_unless(isinstance(digest, str) and re.fullmatch('sha256:[0-9a-f]{64}', digest),
                    'Unexpected digest '+a['name'])
        skip_unless(a.get('browser_download_url') == DOWNLOAD+tag+'/'+a['name'], 'Unexpected download URL')
        pins[kind] = dict(name=a['name'], size=a['size'], sha256=digest[7:])
    on_main(commit)
    for pin_ in pins.values():
        attested(pin_)
    return dict(tag=tag, commit=commit, revision=m['revision'], assets=pins)


def pair(release):
    """Names one tag, the commit it named, and one pair of files. Verdicts are remembered under it."""
    return '{}-{}-{}-{}'.format(release['tag'], release['commit'], release['assets']['source']['sha256'],
                                release['assets']['offline']['sha256'])


def version(tag):
    """A sortable key for a version tag, or None. Semantic Versioning order: v0.1.0-rc.9 < v0.1.0-rc.10 < v0.1.0."""
    found = VERSION.fullmatch(tag) if isinstance(tag, str) and TAG.fullmatch(tag) else None
    if not found:
        return None
    core = tuple(int(part) for part in found.groups()[:3])
    if found[4] is None:
        return core + ((1,),)
    return core + ((0,) + tuple((0, int(p), '') if p.isdigit() else (1, 0, p) for p in found[4].split('.')),)


def verdicts(main):
    """Verdicts that stage saved in the Actions cache of main, for this main commit or any.

    Only main's own runs can write caches on refs/heads/main.
    """
    keys, page = set(), 1
    while True:
        found = api(f'repos/{REPO}/actions/caches?ref=refs/heads/main&per_page=100&page={page}')
        require(isinstance(found, dict) and isinstance(found.get('actions_caches'), list),
                'Unexpected cache list')
        keys |= {c.get('key') for c in found['actions_caches'] if c.get('ref') == 'refs/heads/main'}
        if len(found['actions_caches']) < 100:
            break
        page += 1
    status = {}
    for key in keys:
        for kind in ('refused', 'unattested'):
            if isinstance(key, str) and key.startswith(kind+'-') and key.endswith('-'+main):
                status[key[len(kind)+1:-len(main)-1]] = kind
    for key in keys:
        if isinstance(key, str) and key.startswith('verified-'):
            status.setdefault(key.removeprefix('verified-'), 'verified')
    return status


def judged(release, status):
    """Apply what an earlier stage found for exactly this tag, commit and pair of files."""
    verdict = status.get(pair(release))
    skip_unless(verdict != 'refused', 'It failed verification earlier on this main commit. Read that run')
    skip_unless(verdict != 'unattested', 'Its attestation check failed earlier on this main commit')
    return verdict == 'verified'


def releases():
    rows, page = [], 1
    while True:
        batch = api(f'repos/{SHARED}/releases?per_page=100&page={page}')
        require(isinstance(batch, list), 'Unexpected release list')
        rows += batch
        if len(batch) < 100:
            return rows
        page += 1


def source_offered(found):
    """The live release must still offer the exact source file it was deployed with."""
    source = found['assets']['source']
    row = next((r for r in releases() if r.get('draft') is False and r.get('tag_name') == found['tag']), None)
    if row is None:
        raise SourceGone(f"The live release {found['tag']} is no longer published. Its source is gone. "
                         'Change release.pin and restore the source.')
    offered = [a for a in row.get('assets', []) if a.get('name') == source['name']]
    if not (len(offered) == 1 and offered[0].get('state') == 'uploaded'
            and offered[0].get('digest') == 'sha256:'+source['sha256']):
        raise SourceGone(f"The live release {found['tag']} no longer offers its source {source['name']} "
                         'as deployed. Change release.pin and restore the source.')


def target(choice, live_state, status=None):
    """The release that should be live, or None before the first pipeline release.

    Return the release, whether an earlier stage verified exactly these files,
    and the tags of newer releases that were skipped. status holds earlier stage
    verdicts by pair().

    Under latest, only releases with a higher version than the live one count.
    The highest valid one wins. Broken ones are skipped with a warning. If none
    is valid, the live release stays, and it must still be exactly what was
    deployed. Raise Blocked when it is not, or when a pinned release is not
    valid. Only a pin can move the site to an older release.
    """
    state, found = live_state
    live_tag = found['tag'] if state == 'release' else None
    if choice == 'off' and not live_tag:
        return None, False, []
    status = status or {}
    rows = [r for r in releases() if r.get('draft') is False]
    skipped = []
    if choice == 'latest':
        floor = version(live_tag) if live_tag else None
        if live_tag and floor is None:
            raise Blocked(f'The live release {live_tag} has no version number, so no release can be '
                          'compared with it. Pin a release in release.pin.')
        newer = [(version(r.get('tag_name')), r) for r in rows]
        newer = [(key, r) for key, r in newer if key and (floor is None or key > floor)]
        for _, row in sorted(newer, key=lambda item: item[0], reverse=True):
            tag = row['tag_name']
            try:
                release = candidate(row)
                if release is None:
                    continue
                return release, judged(release, status), skipped
            except Skip as error:
                annotate('warning', f'Skipped shared release {tag}: {error}')
                skipped.append(tag)
        if not live_tag:
            return None, False, skipped
    wanted = choice if choice not in ('latest', 'off') else live_tag
    matches = [r for r in rows if r.get('tag_name') == wanted]
    if wanted == live_tag and not matches:
        raise LiveInvalid(f'The live release {wanted} is no longer published. It was deleted or made a draft. '
                      'The pipeline never moves to an older release on its own. Change release.pin.')
    if not matches:
        raise Blocked(f'No published release {wanted}. Change release.pin.')
    try:
        release = candidate(matches[0])
        verified = judged(release, status) if release else False
    except Skip as error:
        kind = LiveInvalid if wanted == live_tag else Blocked
        raise kind(f'Release {wanted} cannot be used: {error}. Change release.pin.') from error
    if wanted == live_tag and release != found:
        raise LiveInvalid(f'The live release {wanted} changed after deployment or is no longer a pipeline '
                      'release. A person must check it and change release.pin.')
    if not release:
        raise Blocked(f'Not a pipeline release for this course: {wanted}. Change release.pin.')
    return release, verified, skipped


def homes():
    """Every version of site/index.html at a commit reachable from HEAD, by git blob id.

    -m and --full-history also list a version that a merge commit made.
    """
    log = git('log', '--format=', '--raw', '--no-abbrev', '--no-renames', '--full-history', '-m', '--root',
              'HEAD', '--', 'site/index.html')
    return {line.split()[3] for line in log.splitlines() if line.startswith(':')}


def plain(page):
    """Whether Pages serves a plain build of a main revision, as verify.yml deploys it by hand.

    Its home page is site/index.html at a commit on main, byte for byte, and it has
    no release module. Plan runs at the head of main, so HEAD is main.
    """
    blob = sha1(b'blob %d\0' % len(page) + page).hexdigest()
    if blob not in homes() or git('cat-file', 'blob', blob, binary=True) != page:
        return False
    status, _ = get(f'{ROOT}{MODULE}?t={time.time_ns()}', 1_000_000)
    require(status in (200, 404), f'Live {MODULE} unavailable (HTTP {status})')
    return status == 404


def live():
    """Name what Pages serves now: a pipeline release, a legacy site, a plain build of main, or fail."""
    # The query skips a stale CDN copy right after a deployment.
    status, body = get(f'{ROOT}{MARKER}?t={time.time_ns()}', 1_000_000)
    if status == 200:
        found = json.loads(body)
        assets = found.get('assets') if isinstance(found, dict) else None
        require(isinstance(found.get('tag') if isinstance(found, dict) else None, str)
                and isinstance(assets, dict)
                and all(isinstance(assets.get(k), dict) and isinstance(assets[k].get('name'), str)
                        and isinstance(assets[k].get('sha256'), str) for k in ('source', 'offline')),
                'Unexpected live marker')
        return 'release', found
    require(status == 404, 'Live marker unavailable')
    status, body = get(ROOT, 1_000_000)
    state = LEGACY.get(sha256(body).hexdigest()) if status == 200 else None
    if not state and status == 200 and plain(body):
        state = 'plain'
    require(state, 'Unrecognised live site')
    return state, None


def marker(release):
    return (json.dumps(release, indent=2, sort_keys=True) + '\n').encode()


def lessons(revision):
    """Hash site/ at the release revision. It must be on main and match its course.sha256."""
    ancestor = subprocess.run(['git', 'merge-base', '--is-ancestor', revision, 'HEAD'],
                              capture_output=True)
    require(ancestor.returncode == 0, 'Release revision is not on main: '+revision)
    files = {}
    for entry in git('ls-tree', '-r', '-z', '--full-tree', revision, 'site').split('\0'):
        if entry:
            meta, path = entry.split('\t', 1)
            mode, kind, blob = meta.split()
            require(kind == 'blob' and mode in ('100644', '100755'), 'Unexpected lesson entry '+path)
            data = git('cat-file', 'blob', blob, binary=True)
            files[path.removeprefix('site/')] = sha256(data).hexdigest()
    reviewed = parse(git('show', revision+':course.sha256'))
    require(files == reviewed, 'site/ differs from course.sha256 at '+revision)
    return files


class Visible(HTMLParser):
    """Text and link targets a reader sees without scripts: not in script, style, template or hidden."""
    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
    CONCEALED = {'script', 'style', 'template'}

    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.stack, self.text, self.links = [], [], []
        self.feed(text)
        self.close()

    def hidden(self):
        return any(concealed for _, concealed in self.stack)

    def handle_starttag(self, tag, attrs):
        concealed = tag in self.CONCEALED or any(name == 'hidden' for name, _ in attrs)
        if tag == 'a' and not (concealed or self.hidden()):
            self.links += [value for name, value in attrs if name == 'href']
        if tag not in self.VOID:
            self.stack.append((tag, concealed))

    def handle_startendtag(self, tag, attrs):
        # HTML ignores the slash, so <div hidden/> stays open.
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        if not self.hidden():
            self.text.append(' '.join(data.split()))


def placeholder(html, name):
    """Where the release source element starts and ends in a lesson page. None if the page has none."""
    start = html.find(SOURCES)
    if start < 0:
        return None
    end = html.find('</div>', start)
    require(html.count(SOURCES) == 1 and end > 0 and '<div' not in html[start+len(SOURCES):end],
            'Unexpected release source element in '+name)
    return start, end + len('</div>')


def reviewed(release, new=True):
    """site/ at the release revision. Its home page must show the warning and link to the notices.

    For a new deployment every lesson page must also have the release source
    element, so that each page shows this release's source. The live check of
    a release deployed before this rule (new=False) checks what was deployed.

    This is a floor that a machine can check. It cannot see CSS, a closed
    <details> or similar. People review the home page.
    """
    files = lessons(release['revision'])
    require('index.html' in files, 'No site/index.html at '+release['revision'])
    data = git('show', release['revision']+':site/index.html', binary=True)
    require(len(data) <= HOME_LIMIT, 'site/index.html is over 1 MiB. Shared refuses it too')
    page = Visible(data.decode())
    for sentence in WARNING:
        require(any(sentence in text for text in page.text),
                f'site/index.html must say "{sentence}" in visible static HTML')
    require(LAUNCH in page.links, f'site/index.html must link to {LAUNCH} in visible static HTML')
    if new:
        for name in files:
            if name.endswith('.html'):
                html = git('show', release['revision']+':site/'+name)
                require(placeholder(html, name), f'site/{name} has no {SOURCES} for the release source links')
    return files


def offers_source(release, site):
    """The runtime notices page that the home page links to names this release's source file.

    As shared's plan checks it: the URL appears in the page's bytes.
    """
    url = DOWNLOAD + release['tag'] + '/' + release['assets']['source']['name']
    page = site/LAUNCH
    require(page.is_file(), 'The bundle has no '+LAUNCH)
    require(url.encode() in page.read_bytes(), f'{LAUNCH} must contain {url}')


def size(count):
    """Bytes in full, then rounded, as the page shows the RC.4 files."""
    if count >= 10**7:
        return f'{count:,} bytes ({count/10**6:.0f} MB)'
    if count >= 10**6:
        return f'{count:,} bytes ({count/10**6:.1f} MB)'
    return f'{count:,} bytes'


def sources(release, supplement, up):
    """The static HTML that replaces the release source element. up leads from the page to the site root.

    The tag and file name match TAG and ASSET, so they need no escaping.
    """
    tag, source = release['tag'], release['assets']['source']
    found = LABEL.fullmatch(tag)
    require(found, 'No label for release tag '+tag)
    label = 'RC.' + found[1]
    span = f'<span class="release-label">{label}</span>'
    return (
        '<div id="release-sources">\n'
        f'<p>The {span} guest adds a session helper and TinyCC to this guest. '
        'Complete corresponding source for exactly this version:</p>\n'
        '<ul class="source-files">\n'
        f'<li><a id="release-source" href="{DOWNLOAD}{tag}/{source["name"]}">Complete {span} course source (tar)</a>, '
        f'{source["name"]} on the {label} release, with the RC.4 base source inside, {size(source["size"])}. '
        f'SHA-256 <code>{source["sha256"]}</code></li>\n'
        f'<li><a href="{up}{SUPPLEMENT}" download>{span} source supplement (tar)</a>, from this site, '
        f'for use with the RC.4 base source, {size(supplement["size"])}. '
        f'SHA-256 <code>{supplement["sha256"]}</code></li>\n'
        '</ul>\n'
        f'<p class="source-links"><a id="release-page" href="{RELEASE_PAGE}{tag}">{span} release and offline bundle</a> '
        f'<a href="{up}review/index.html">Added licences and rebuild instructions</a></p>\n'
        '</div>')


def publish_sources(release, site, expected, lesson_pins):
    """Write this release's source links, sizes and SHA-256 into each lesson page that has the element.

    The values come from the verified release: the source file's size and
    digest from the release API, checked against the download, and the
    supplement's from the verified inventory. Update expected to match.
    """
    supplement = dict(size=(site/SUPPLEMENT).stat().st_size, sha256=expected[SUPPLEMENT])
    for name in sorted(lesson_pins):
        if not name.endswith('.html'):
            continue
        page = site/name
        html = page.read_bytes().decode()
        found = placeholder(html, name)
        if not found:
            continue
        up = '../' * (len(PurePosixPath(name).parts) - 1)
        data = (html[:found[0]] + sources(release, supplement, up) + html[found[1]:]).encode()
        page.write_bytes(data)
        expected[name] = sha256(data).hexdigest()


def member(archive, name):
    try:
        item = archive.getmember(name)
    except KeyError:
        return None
    require(item.isfile(), 'Not a regular file: '+name)
    return item


def hashed(archive, name):
    item = member(archive, name)
    require(item, 'Missing '+name)
    with archive.extractfile(item) as stream:
        return file_digest(stream, 'sha256').hexdigest(), item.size


def check_asset(path, asset):
    require(path.stat().st_size == asset['size'] and build.digest(path) == asset['sha256'],
            'Download differs from the release pin '+asset['name'])


def unpack(directory, release, target_dir):
    """Copy only inventory-listed course files. Return the inventory and the mirror row."""
    source = directory/release['assets']['source']['name']
    offline = directory/release['assets']['offline']['name']
    target_dir.mkdir(parents=True, exist_ok=False)
    with tarfile.open(offline, 'r:') as bundle, tarfile.open(source, 'r:') as sources:
        require(hashed(bundle, 'source.tar')[0] == release['assets']['source']['sha256'],
                'Embedded source differs from the standalone source')
        item = member(bundle, 'SHA256SUMS')
        require(item, 'Missing SHA256SUMS')
        rows = parse(bundle.extractfile(item).read().decode())
        prefix = COURSE + '/'
        mirror = [name for name in rows if not name.startswith(prefix)]
        require(len(mirror) == 1 and mirror[0].startswith(MIRROR), 'Expected one shared mirror row')
        pin_, size = hashed(sources, mirror[0])
        require(pin_ == rows[mirror[0]], 'Shared mirror differs from the paired source')
        expected = {name[len(prefix):]: pin for name, pin in rows.items() if name.startswith(prefix)}
        for name in expected:
            for archive, base in ((bundle, 'web/'+prefix), (sources, prefix)):
                item = member(archive, base+name)
                if item:
                    break
            require(item, 'Missing course file '+name)
            path = target_dir/name
            path.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as src, path.open('xb') as dest:
                shutil.copyfileobj(src, dest)
    require(build.files(target_dir) == expected, 'Course files differ from the inventory')
    return expected, (mirror[0], size, rows[mirror[0]])


def restore(site, expected, lesson_pins, pinned):
    """Put back each reviewed lesson page whose release source element the bundle filled for offline use.

    The shared build fills that element with the bundle's own source links.
    It is the only change a bundle may make to a lesson file. The deployment
    starts from the reviewed page and writes the online links in its place,
    so the deployed pages do not depend on the offline ones. pinned(name)
    gives the reviewed bytes of a page.
    """
    for name, pin_ in sorted(lesson_pins.items()):
        if not name.endswith('.html') or expected.get(name) in (None, pin_):
            continue
        changed = f'Lesson differs from site/ at the release revision: {name}'
        original = pinned(name)
        require(sha256(original).hexdigest() == pin_, 'Unexpected reviewed page '+name)
        html, page = original.decode(), (site/name).read_bytes().decode()
        found = placeholder(html, name)
        require(found, changed)
        start, end = found
        middle = page[start:len(page)-(len(html)-end)]
        require(page[:start] == html[:start] and page[start+len(middle):] == html[end:]
                and middle.startswith(OFFLINE) and middle.endswith('</div>')
                and '<div' not in middle[len(OFFLINE):-len('</div>')], changed)
        (site/name).write_bytes(original)
        expected[name] = pin_


def compare(expected, reviewed):
    """Lesson files come from this repository. Only runtime paths may be added.

    The inventory must list the notices, licence texts, release module and source supplement.
    """
    for name, pin_ in reviewed.items():
        require(expected.get(name) == pin_, 'Lesson differs from site/ at the release revision: '+name)
    for name in expected:
        require(name in reviewed or name.startswith(RUNTIME), 'Unreviewed course file '+name)
    require(MARKER not in expected, 'Inventory uses the marker path')
    for name in LISTED:
        require(name in expected, 'The inventory must list '+name)


def check_mirror(path, size, pin_):
    """The same-site source must be served directly, byte for byte."""
    with tempfile.TemporaryDirectory() as temp:
        out = Path(temp)/'mirror'
        status = download(PAGES+path, out, size, follow=False)
        if status != '200':
            raise Transient(f'Shared Pages answered {status} for {path}. A later run tries again.')
        require(out.stat().st_size == size and build.digest(out) == pin_, 'Shared Pages source changed')


def verify(release, directory, target_dir, new=True):
    """Every check before deployment. The live check repeats them with new=False."""
    lesson_pins = reviewed(release, new)
    for asset in release['assets'].values():
        path = directory/asset['name']
        download(DOWNLOAD+release['tag']+'/'+asset['name'], path, asset['size'])
        check_asset(path, asset)
    # Both files are here and match the API. Verify their origin before opening either.
    for asset in release['assets'].values():
        attest(directory/asset['name'], release['commit'])
    expected, mirror = unpack(directory, release, target_dir)
    restore(target_dir, expected, lesson_pins,
            lambda name: git('show', release['revision']+':site/'+name, binary=True))
    compare(expected, lesson_pins)
    offers_source(release, target_dir)
    check_mirror(*mirror)
    publish_sources(release, target_dir, expected, lesson_pins)
    (target_dir/MARKER).write_bytes(marker(release))
    expected[MARKER] = sha256(marker(release)).hexdigest()
    total = sum(p.stat().st_size for p in target_dir.rglob('*') if p.is_file())
    require(total < LIMIT, 'Site exceeds GitHub Pages size limit')
    return expected


def at_head(env):
    """The run's commit must still be the head of main. A re-run of an old run never deploys."""
    run = env.get('GITHUB_SHA', '')
    require(git('rev-parse', 'HEAD').strip() == run, 'Checkout is not the run commit')
    found = api(f'repos/{REPO}/git/ref/heads/main')
    head = ((found or {}).get('object') or {}).get('sha') if isinstance(found, dict) else None
    require(isinstance(head, str) and REVISION.fullmatch(head), 'Cannot read the head of main')
    require(head == run, f'This run is for commit {run[:12]}, but main is now at {head[:12]}. '
            'Only a run for the head of main deploys, so a re-run of an old run deploys nothing. '
            'Start a new run.')


def gates(env):
    """Deploy only from protected main of this repository, at its head."""
    require(env.get('GITHUB_ACTIONS') == 'true', 'Deploy only from Actions')
    require(env.get('GITHUB_REPOSITORY') == REPO, 'Deploy only from '+REPO)
    require(env.get('GITHUB_REF') == 'refs/heads/main', 'Deploy only from main')
    require(env.get('GITHUB_REF_PROTECTED') == 'true', 'Protect main before deploying')
    require(env.get('GITHUB_EVENT_NAME') in ('schedule', 'workflow_dispatch', 'push'), 'Unexpected event')
    at_head(env)


def emit(env, values):
    """Write step outputs. The live tag comes from Pages, so no value may break a line."""
    for key, value in values.items():
        require(isinstance(value, str) and '\n' not in value and '\r' not in value,
                'Unexpected line break in output '+key)
    with open(env['GITHUB_OUTPUT'], 'a') as out:
        for key, value in values.items():
            out.write(f'{key}={value}\n')


def failing(env, values):
    """Whether this run must fail so that a person notices.

    A gone source fails every run. A blocked deployment fails every run but the
    30-minute schedule. A skipped newer release fails the weekly run and a manual
    run. The 30-minute runs stay green with the plan job's annotations.
    """
    event = env.get('GITHUB_EVENT_NAME')
    weekly = event == 'workflow_dispatch' or (event == 'schedule' and env.get('SCHEDULE') == WEEKLY)
    frequent = event == 'schedule' and not weekly
    return (values['urgent'] == 'true' or (values['blocked'] == 'true' and not frequent)
            or (values['skipped'] == 'true' and weekly))


def plan(env):
    """Decide what this run does. A blocked deployment is reported once and is not a crash.

    Plan downloads nothing. Stage verifies the attestations, so a decision to
    deploy files no stage has verified yet is provisional.
    """
    state, found = live()
    choice = pin()
    values = dict(deploy='false', tag='', pair='', verified='false', blocked='false', urgent='false',
                  skipped='false', fail='false', live=found['tag'] if state == 'release' else '',
                  legacy='' if state == 'release' else state)
    action = 'no change'
    problem = None
    try:
        release, verified, skipped = target(choice, (state, found), verdicts(env.get('GITHUB_SHA', '')))
        values['skipped'] = str(bool(skipped)).lower()
        if release and choice != 'off' and release != found:
            try:
                gates(env)
                reviewed(release)
            except ValueError as error:
                raise Blocked(f'Not deploying {release["tag"]}: {error}') from error
            values.update(deploy='true', tag=release['tag'], pair=pair(release), verified=str(verified).lower())
            action = f"deploy {release['tag']} " + (
                '(verified earlier)' if verified else '(provisional until stage verifies the attestations)')
    except Blocked as error:
        problem = error
    problems = [problem] if problem else []
    if state == 'release' and values['deploy'] != 'true':
        # Nothing replaces the live release in this run, so its source must still be there.
        try:
            source_offered(found)
        except SourceGone as gone:
            # The gone source says what is wrong with the live release. Any other problem stays.
            problems = [gone] + [p for p in problems if not isinstance(p, LiveInvalid)]
    if problems:
        values.update(blocked='true', urgent=str(isinstance(problems[0], SourceGone)).lower())
        action = 'blocked'
        for item in problems:
            annotate('error', str(item))
    values['fail'] = str(failing(env, values)).lower()
    emit(env, values)
    line = f"Live: {found['tag'] if found else state}. Pin: {choice}. Action: {action}."
    print(line)
    if env.get('GITHUB_STEP_SUMMARY'):
        with open(env['GITHUB_STEP_SUMMARY'], 'a') as out:
            out.write(line + '\n')
    return values


def record(kind, text):
    """Leave a verdict for the workflow to save in the Actions cache."""
    VERDICT.mkdir(parents=True, exist_ok=True)
    (VERDICT/kind).write_text(text + '\n')


def stage(env):
    """Verify exactly the release plan chose, then stage it. Record the verdict."""
    gates(env)
    choice = pin()
    require(choice != 'off', 'release.pin is off. Nothing deploys')
    tag = env.get('TAG', '')
    require(TAG.fullmatch(tag) and choice in ('latest', tag), 'The release changed after planning')
    rows = [r for r in releases() if r.get('draft') is False and r.get('tag_name') == tag]
    require(len(rows) == 1, 'The release changed after planning')
    release = candidate(rows[0])
    require(release and pair(release) == env.get('PAIR'), 'The release changed after planning')
    with tempfile.TemporaryDirectory() as temp:
        try:
            verify(release, Path(temp), STAGE)
        except Unattested as error:
            record('unattested', str(error))
            raise
        except (ValueError, tarfile.TarError) as error:
            record('refused', str(error))
            raise
    record('verified', pair(release))
    print('Staged', release['tag'], 'from course revision', release['revision'], file=sys.stderr)


def check_live(expected):
    check = runpy.run_path('tests/hosted.py')['check']
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(check, (pin_+'  '+name for name, pin_ in expected.items())))


def hosted(env):
    """Check that Pages serves the release plan named, and every public file."""
    tag = env.get('TAG', '')
    require(TAG.fullmatch(tag), 'No pipeline release to check')
    rows = [r for r in releases() if r.get('draft') is False and r.get('tag_name') == tag]
    require(len(rows) == 1, 'Not published: '+tag)
    release = candidate(rows[0])
    require(release, 'Not a pipeline release for this course: '+tag)
    # Pages can take several minutes to serve a new deployment. Until then it may
    # serve a mix of old and new files that live() does not recognise.
    for delay in (0, *WAITS):
        time.sleep(delay)
        try:
            found, error = live()[1], ''
        except ValueError as problem:
            found, error = None, f' ({problem})'
        if found == release:
            break
    require(found == release, 'Live site is not the release that should be live'+error)
    with tempfile.TemporaryDirectory() as temp:
        expected = verify(release, Path(temp), Path(temp)/'site', new=False)
    check_live(expected)
    print('Verified live', release['tag'], len(expected), 'files', file=sys.stderr)
    print(release['revision'])


def deploying(env):
    """release.yml's Pages job, just before it deploys what stage verified."""
    gates(env)


def manual(env):
    """verify.yml's manual Pages job, just before it deploys.

    Every manual deployment needs release.pin to be off, so a merged pull request
    always authorises it. It must not deploy an old run either.
    """
    require(env.get('GITHUB_REPOSITORY') == REPO and env.get('GITHUB_REF') == 'refs/heads/main',
            'Deploy only from main of '+REPO)
    at_head(env)
    require(pin() == 'off',
            'A manual deployment needs release.pin to be off. First merge a pull request that sets '
            'release.pin to off. Then run this workflow again. To go back to an older release instead, '
            'set release.pin to its tag in a pull request.')
    print('Manual deployment allowed. release.pin is off.')


if __name__ == '__main__':
    actions = dict(plan=plan, stage=stage, hosted=hosted, deploying=deploying, manual=manual)
    if len(sys.argv) != 2 or sys.argv[1] not in actions:
        sys.exit('Use release.py plan|stage|hosted|deploying|manual')
    actions[sys.argv[1]](os.environ)
