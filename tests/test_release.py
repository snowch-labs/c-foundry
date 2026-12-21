"""Release pipeline checks with a fixture repository, fake API and fake downloads."""
from contextlib import redirect_stdout
from hashlib import sha1, sha256
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qsl

import yaml

import release

HOME = b'legacy RC.4 home page'
MAIN = '2026-12-20T00:00:00Z'
WARNING = b'<p>Use trusted code only. Keep secrets out of the guest.</p>'
LAUNCH = b'<a href="linux/site/index.html">Runtime source and notices</a>'


def sha(data):
    return sha256(data).hexdigest()


def shared(tag):
    """The fake shared commit that a tag names."""
    return sha1(tag.encode()).hexdigest()


def placeholder(up=b''):
    """The hidden element that a deployment replaces with the release source links."""
    return (b'<div id="release-sources" data-release hidden><p><a id="release-source">Complete source</a> '
            b'<a href="' + up + b'review/source-supplement.tar" download>Supplement</a></p></div>')


def home(body=b'<main>home A</main>'):
    """A course home page that names no release: the warning, the notices link and the hidden release element."""
    return body + LAUNCH + WARNING + placeholder()


def chapter(body=b'<main>chapter one</main>', up=b'../../'):
    return body + b'<footer>' + placeholder(up) + b'</footer>'


def notices(tag, name='c-foundry-source.tar'):
    """The runtime notices page the builder writes. It names the release source."""
    return b'<h1>Notices</h1><p><a href="%s%s/%s">Complete source</a></p>' % (
        release.DOWNLOAD.encode(), tag.encode(), name.encode())


def git(*args):
    return subprocess.run(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                           '-c', 'commit.gpgsign=false', *args],
                          check=True, capture_output=True, text=True).stdout.strip()


def commit(files, message):
    for name, data in files.items():
        path = Path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    site = {p.relative_to('site').as_posix(): sha(p.read_bytes())
            for p in sorted(Path('site').rglob('*')) if p.is_file()}
    Path('course.sha256').write_text(''.join(f'{d}  {n}\n' for n, d in site.items()))
    git('add', '-A')
    git('commit', '-qm', message)
    return git('rev-parse', 'HEAD')


def tar(members):
    """members: name -> bytes, or name -> ('link', target)."""
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w') as archive:
        for name, data in members.items():
            info = tarfile.TarInfo(name)
            if isinstance(data, tuple):
                info.type, info.linkname = tarfile.SYMTYPE, data[1]
                archive.addfile(info)
            else:
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


# A chapter page lists its lessons. Each lesson has its own page, one folder down.
LESSONS = {'index.html': home(), 'course.css': b'css', 'chapters/one/lesson.mjs': b'lesson',
           'chapters/one/index.html': chapter(), 'chapters/one/lesson-1/index.html': chapter(b'<main>lesson</main>', b'../../../')}
BASE = 'course-and-lab-shared/linux/base.tar.gz'


def runtime(tag='v0.1.0-rc.7'):
    """The runtime and review files every release bundle has, in web/."""
    return {'linux/site/runtime.bin': b'guest', 'linux/site/index.html': notices(tag),
            'linux/release.mjs': b'export const tag=%s;' % tag.encode(), 'review/index.html': b'<h1>Notices</h1>',
            'review/GPL-2.txt': b'GPL 2', 'review/LGPL-2.txt': b'LGPL 2', 'review/LGPL-2.1.txt': b'LGPL 2.1'}


def bundle(web=None, supplement=None, rows=None, embedded=None, mirror=b'base', extra_rows='', tag='v0.1.0-rc.7'):
    """Build a source and offline pair in the layout of experiments/rc6/static/assemble.sh."""
    web = dict({**LESSONS, **runtime(tag)} if web is None else web)
    # The supplement is only in source.tar, as assemble.sh leaves it out of web/.
    supplement = {'review/source-supplement.tar': b'supplement'} if supplement is None else supplement
    # The release notes member makes each tag's files distinct, as real releases are.
    source = tar({BASE: mirror, 'NOTES': tag.encode(), **{'c-foundry/'+n: d for n, d in supplement.items()}})
    if rows is None:
        listed = {**{'c-foundry/'+n: d for n, d in {**web, **supplement}.items()}, BASE: b'base'}
        rows = ''.join(f'{sha(d)}  {n}\n' for n, d in sorted(listed.items())) + extra_rows
    members = {'SHA256SUMS': rows.encode(), 'source.tar': source if embedded is None else embedded}
    members.update({'web/c-foundry/'+n: d for n, d in web.items()})
    return source, tar(members)


def asset(tag, name, data):
    return dict(name=name, size=len(data), digest='sha256:'+sha(data), state='uploaded',
                browser_download_url=release.DOWNLOAD+tag+'/'+name)


class Fake:
    """Stands in for the GitHub API, raw manifests, Pages, release downloads and attestations."""

    def __init__(self, home=HOME):
        self.rows, self.manifests, self.urls = [], {}, {}
        self.tags, self.annotated, self.status = {}, {}, {}
        # digest -> the shared commits whose release workflow on main attested it
        self.attested = {}
        # digests that carry only another kind of attestation, such as an SBOM
        self.other = set()
        self.caches = []
        self.marker, self.home, self.mirror, self.mirror_status = None, home, b'base', '200'
        self.module = False
        self.downloads, self.verified = [], []

    def publish(self, tag, revision, pair=None, published=MAIN, manifest=True, repository=release.REPO):
        """Publish as the shared release workflow does, from a commit on shared main, and attest both files."""
        source, offline = pair or bundle(tag=tag)
        commit = shared(tag)
        names = ('c-foundry-source.tar', 'c-foundry-offline.tar')
        self.rows.append(dict(tag_name=tag, draft=False, published_at=published, target_commitish=commit,
                              author=dict(login='github-actions[bot]'),
                              assets=[asset(tag, n, d) for n, d in zip(names, (source, offline))]))
        for name, data in zip(names, (source, offline)):
            self.urls[release.DOWNLOAD+tag+'/'+name] = data
            self.attested.setdefault(sha(data), set()).add(commit)
        self.tags[tag] = dict(ref='refs/tags/'+tag, object=dict(type='commit', sha=commit))
        self.status[commit] = 'ahead'
        if manifest:
            self.manifests[commit] = dict(tag=tag, title='x', course=dict(
                repository=repository, revision=revision),
                assets=dict(source=names[0], offline=names[1]))
        return self.rows[-1]

    def cache(self, key, ref='refs/heads/main'):
        self.caches.append(dict(key=key, ref=ref))

    def attest(self, path, commit):
        """gh attestation verify: the file's digest must be attested by shared main at this commit."""
        self.verified.append((Path(path).name, commit))
        if commit not in self.attested.get(sha(Path(path).read_bytes()), ()):
            raise release.Unattested('Attestation check failed for '+Path(path).name)

    def api(self, path):
        if path == f'repos/{release.REPO}/git/ref/heads/main':
            return dict(ref='refs/heads/main', object=dict(type='commit', sha=self.head))
        own = f'repos/{release.REPO}/actions/caches?'
        if path.startswith(own):
            query = dict(parse_qsl(path[len(own):]))
            assert query['ref'] == 'refs/heads/main', query
            page = int(query['page']) - 1
            return dict(total_count=len(self.caches), actions_caches=self.caches[page*100:page*100+100])
        base = f'repos/{release.SHARED}/'
        assert path.startswith(base), path
        path = path[len(base):]
        if path.startswith('attestations/sha256:'):
            digest, query = path.removeprefix('attestations/sha256:').split('?')
            # GitHub filters by predicate type only when asked. Without it any attestation counts.
            provenance = query == 'per_page=1&predicate_type=https%3A%2F%2Fslsa.dev%2Fprovenance%2Fv1'
            assert provenance or query == 'per_page=1', query
            found = self.attested.get(digest) or (not provenance and digest in self.other)
            return dict(attestations=[dict(bundle={})]) if found else None
        if path.startswith('releases?'):
            return self.rows if path.endswith('page=1') else []
        if path.startswith('git/ref/tags/'):
            return self.tags.get(path.removeprefix('git/ref/tags/'))
        if path.startswith('git/tags/'):
            return self.annotated.get(path.removeprefix('git/tags/'))
        if path.startswith('compare/'):
            commit, rest = path.removeprefix('compare/').split('...')
            assert rest == 'main?per_page=1', rest
            return dict(status=self.status[commit]) if commit in self.status else None
        raise AssertionError(path)

    def get(self, url, limit):
        if url.startswith(release.ROOT+release.MARKER+'?t='):
            return (200, self.marker) if self.marker is not None else (404, b'Not found')
        if url.startswith(release.ROOT+release.MODULE+'?t='):
            return (200, b'export') if self.module else (404, b'Not found')
        if url == release.ROOT:
            return 200, self.home
        for commit, m in self.manifests.items():
            if url == release.MANIFEST.format(commit):
                return 200, m if isinstance(m, bytes) else json.dumps(m).encode()
        return 404, b'Not found'

    def download(self, url, path, size, follow=True):
        self.downloads.append(url)
        if url == release.PAGES+BASE:
            self.assert_false(follow)
            Path(path).write_bytes(self.mirror)
            return self.mirror_status
        Path(path).write_bytes(self.urls[url][:size])
        return '200'

    @staticmethod
    def assert_false(value):
        assert value is False, 'The mirror check must not follow redirects'


class Pipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cwd = os.getcwd()
        cls.temp = tempfile.TemporaryDirectory()
        os.chdir(cls.temp.name)
        try:
            git('init', '-q', '-b', 'main')
            Path('.gitignore').write_text('.work/\n.output\nrelease.pin\n')
            cls.released = commit({'site/'+n: d for n, d in LESSONS.items()}, 'Release A')
            git('checkout', '-qb', 'side')
            cls.side = commit({'site/index.html': b'home C'}, 'Side')
            git('checkout', '-q', 'main')
            cls.main = commit({'site/index.html': b'home B'}, 'Main moves on')
            Path('release.pin').write_text('latest\n')
        finally:
            os.chdir(cls.cwd)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def setUp(self):
        os.chdir(self.temp.name)
        self.addCleanup(os.chdir, self.cwd)
        subprocess.run(['rm', '-rf', '.work'], check=True)
        Path('release.pin').write_text('latest\n')
        self.fake = Fake()
        self.output = Path(self.temp.name)/'.output'
        self.output.write_text('')
        self.env = dict(GITHUB_ACTIONS='true', GITHUB_REPOSITORY=release.REPO,
                        GITHUB_REF='refs/heads/main', GITHUB_REF_PROTECTED='true',
                        GITHUB_EVENT_NAME='schedule', GITHUB_SHA=self.main,
                        GITHUB_OUTPUT=str(self.output))
        # Tests replace self.fake. Always use the current one.
        for name in ('api', 'get', 'download', 'attest'):
            patcher = patch.object(release, name, lambda *a, _name=name, **k: getattr(self.fake, _name)(*a, **k))
            patcher.start()
            self.addCleanup(patcher.stop)
        for patcher in (patch.object(release.time, 'sleep'), patch.object(Fake, 'head', self.main, create=True),
                        patch.dict(release.LEGACY, {sha(HOME): 'rc4'}, clear=True)):
            patcher.start()
            self.addCleanup(patcher.stop)

    def outputs(self):
        return dict(line.split('=', 1) for line in self.output.read_text().splitlines())

    def plan(self, env=None):
        """Run plan. Keep its annotations as (level, text) pairs."""
        out = io.StringIO()
        with redirect_stdout(out):
            values = release.plan(env or self.env)
        self.annotations = re.findall(r'^::(\w+)::(.*)$', out.getvalue(), re.M)
        return values

    def assertBlocked(self, values, message):
        self.assertEqual((values['deploy'], values['blocked']), ('false', 'true'))
        self.assertEqual(len(self.annotations), 1, self.annotations)
        self.assertEqual(self.annotations[0][0], 'error')
        self.assertRegex(self.annotations[0][1], message)

    def stage(self, tag='v0.1.0-rc.7'):
        """Stage with the tag and pair that plan would pass on."""
        rows = [r for r in self.fake.rows if r['tag_name'] == tag]
        try:
            pair = release.pair(release.candidate(rows[0]))
        except (IndexError, TypeError, ValueError):
            pair = ''
        return release.stage({**self.env, 'TAG': tag, 'PAIR': pair})

    def verdict(self, kind):
        return (release.VERDICT/kind).read_text() if (release.VERDICT/kind).exists() else None

    def row(self, tag='v0.1.0-rc.7'):
        return next(r for r in self.fake.rows if r['tag_name'] == tag)

    def expected_release(self, tag='v0.1.0-rc.7'):
        return release.candidate(self.row(tag))

    # Discovery and planning

    def test_no_pipeline_release_keeps_the_legacy_site(self):
        self.fake.publish('v0.1.0-rc.4', self.released, manifest=False)
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag'], values['legacy']), ('false', '', 'rc4'))
        self.assertEqual(self.outputs()['legacy'], 'rc4')
        self.assertEqual(self.fake.downloads, [])

    def test_unknown_live_content_fails(self):
        self.fake.home = b'unknown'
        with self.assertRaisesRegex(ValueError, 'Unrecognised live site'):
            release.plan(self.env)
        self.fake.home = HOME
        for marker in (b'[]', b'{"tag": "v0.1.0-rc.7"}', b'{"tag": "x", "assets": {"source": {}}}'):
            self.fake.marker = marker
            with self.assertRaisesRegex(ValueError, 'Unexpected live marker'):
                release.plan(self.env)
        self.fake.marker = None
        with patch.object(release, 'get', return_value=(500, b'')):
            with self.assertRaisesRegex(ValueError, 'Live marker unavailable'):
                release.live()

    def test_plain_build_of_a_main_revision_is_a_legacy_site_with_no_floor(self):
        """verify.yml deploys main's plain build by hand: site/index.html as is, and no release module."""
        self.fake.publish('v0.1.0-rc.7', self.released)
        for page in (LESSONS['index.html'], b'home B'):
            self.fake.home = page
            values = self.plan()
            self.assertEqual((values['deploy'], values['tag'], values['legacy'], values['live']),
                             ('true', 'v0.1.0-rc.7', 'plain', ''))
            self.assertEqual(self.outputs()['legacy'], 'plain')
            self.output.write_text('')
        # Under off it stays, and nothing is blocked.
        Path('release.pin').write_text('off\n')
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked'], values['legacy']), ('false', 'false', 'plain'))
        Path('release.pin').write_text('latest\n')
        # A release bundle without its marker is not a plain build.
        self.fake.module = True
        with self.assertRaisesRegex(ValueError, 'Unrecognised live site'):
            release.live()
        self.fake.module = False
        with patch.object(self.fake, 'get', side_effect=lambda url, limit: (
                (502, b'') if release.MODULE in url else Fake.get(self.fake, url, limit))):
            with self.assertRaisesRegex(ValueError, 'linux/release.mjs unavailable'):
                release.live()
        # Only a home page on main counts, byte for byte.
        for page in (b'home C', b'home B\n', b'home', b'unknown'):
            self.fake.home = page
            with self.assertRaisesRegex(ValueError, 'Unrecognised live site', msg=page):
                release.live()
        # The blob id only finds the candidate. The bytes decide, so a SHA-1 collision is not enough.
        blob = git('rev-parse', self.main+':site/index.html')
        with patch.object(release, 'sha1', return_value=unittest.mock.Mock(hexdigest=lambda: blob)):
            self.fake.home = b'forged'
            with self.assertRaisesRegex(ValueError, 'Unrecognised live site'):
                release.live()
            self.fake.home = b'home B'
            self.assertEqual(release.live(), ('plain', None))

    def test_plain_build_page_made_by_a_merge_is_recognised(self):
        try:
            git('checkout', '-qb', 'topic')
            commit({'site/index.html': b'home B\ntopic'}, 'Topic')
            git('checkout', '-q', 'main')
            commit({'site/index.html': b'home B\nmain'}, 'Main')
            # The two sides conflict, so the merge stops and waits for the resolved page.
            subprocess.run(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                            '-c', 'commit.gpgsign=false', 'merge', '-q', 'topic'], capture_output=True)
            self.assertTrue(Path(git('rev-parse', '--git-path', 'MERGE_HEAD')).exists())
            Path('site/index.html').write_bytes(b'home B\nmerged')
            merged = commit({}, 'Merge topic')
            self.assertEqual(len(git('rev-list', '--parents', '-n1', merged).split()), 3)
            for page in (b'home B\ntopic', b'home B\nmain', b'home B\nmerged', b'home B'):
                self.fake.home = page
                self.assertEqual(release.live(), ('plain', None), page)
        finally:
            git('reset', '-q', '--hard', self.main)
            git('branch', '-qD', 'topic')

    def test_new_release_is_planned_then_staged(self):
        self.fake.publish('v0.1.0-rc.4', self.released, manifest=False, published='2026-12-18T00:00:00Z')
        self.fake.publish('v0.1.0-rc.7', self.released)
        values = self.plan()
        # RC.4 stays live, and checked, until the release is actually deployed.
        self.assertEqual((values['deploy'], values['tag'], values['legacy']), ('true', 'v0.1.0-rc.7', 'rc4'))
        self.assertEqual((values['blocked'], values['live'], self.annotations), ('false', '', []))
        assets = self.expected_release()['assets']
        pair = f"v0.1.0-rc.7-{shared('v0.1.0-rc.7')}-{assets['source']['sha256']}-{assets['offline']['sha256']}"
        self.assertEqual((values['pair'], values['verified']), (pair, 'false'))
        self.assertEqual(self.fake.downloads, [])
        self.assertEqual(self.fake.verified, [])
        self.stage()
        staged = release.build.files(release.STAGE)
        marker = json.loads((release.STAGE/'release.json').read_bytes())
        self.assertEqual(marker, self.expected_release())
        self.assertEqual(marker['commit'], shared('v0.1.0-rc.7'))
        for name, data in LESSONS.items():
            if name.endswith('.html'):
                self.assertSources(name)
            else:
                self.assertEqual(staged[name], sha(data))
        self.assertEqual(staged['review/source-supplement.tar'], sha(b'supplement'))
        # Both files were verified against the commit the tag names.
        self.assertEqual(sorted(self.fake.verified), [('c-foundry-offline.tar', shared('v0.1.0-rc.7')),
                                                      ('c-foundry-source.tar', shared('v0.1.0-rc.7'))])
        self.assertEqual((self.verdict('verified'), self.verdict('refused'), self.verdict('unattested')),
                         (pair+'\n', None, None))
        # Once stage has verified the pair, plan says so.
        self.fake.cache('verified-'+pair)
        self.assertEqual(self.plan()['verified'], 'true')

    def test_main_ahead_of_the_release_still_deploys_the_release(self):
        self.assertNotEqual(Path('site/index.html').read_bytes(), LESSONS['index.html'])
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.stage()
        self.assertSources('index.html')

    def test_already_live_release_is_a_cheap_no_op(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag'], values['live'], values['legacy']),
                         ('false', '', 'v0.1.0-rc.7', ''))
        self.assertEqual(self.fake.downloads, [])

    def test_changed_asset_under_a_deployed_tag_needs_a_person(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        old = self.expected_release()
        old['assets']['offline']['sha256'] = '0'*64
        self.fake.marker = release.marker(old)
        values = self.plan()
        self.assertBlocked(values, 'live release v0.1.0-rc.7 changed after deployment')
        self.assertEqual(values['live'], 'v0.1.0-rc.7')
        # A newer valid release replaces it without a person.
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.8')

    def test_live_release_whose_source_changed_is_reported_once(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        deployed = self.expected_release()
        deployed['assets']['source']['sha256'] = '0'*64
        self.fake.marker = release.marker(deployed)
        values = self.plan()
        self.assertBlocked(values, '^The live release v0.1.0-rc.7 no longer offers its source c-foundry-source.tar '
                                   'as deployed')
        self.assertEqual(values['urgent'], 'true')

    def test_live_release_that_became_invalid_needs_a_person(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        self.fake.status[shared('v0.1.0-rc.7')] = 'diverged'
        self.assertBlocked(self.plan(), 'v0.1.0-rc.7 cannot be used: Tag commit is not on shared main')
        self.assertEqual(self.outputs()['urgent'], 'false')
        self.fake.status[shared('v0.1.0-rc.7')] = 'ahead'
        del self.fake.manifests[shared('v0.1.0-rc.7')]
        self.assertBlocked(self.plan(), 'no longer a pipeline release')
        self.fake.manifests[shared('v0.1.0-rc.7')] = dict(
            tag='v0.1.0-rc.7', course=dict(repository=release.REPO, revision=self.released),
            assets=dict(source='c-foundry-source.tar', offline='c-foundry-offline.tar'))
        self.fake.attested.clear()
        self.assertBlocked(self.plan(), 'v0.1.0-rc.7 cannot be used: No provenance attestation for c-foundry-source.tar')

    def test_live_release_whose_source_is_gone_fails_every_run(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        source = self.row()['assets'][0]
        for change in (lambda: self.row()['assets'].pop(0), lambda: source.update(state='starter'),
                       lambda: source.update(digest='sha256:'+'0'*64), lambda: self.fake.rows.clear()):
            self.fake.rows[:] = []
            self.fake.publish('v0.1.0-rc.7', self.released)
            source = self.row()['assets'][0]
            change()
            self.output.write_text('')
            values = self.plan()
            self.assertBlocked(values, 'live release v0.1.0-rc.7 (no longer offers its source|is no longer published)')
            self.assertEqual(self.outputs()['urgent'], 'true')
        # A newer valid release replaces it. Nothing is blocked.
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.output.write_text('')
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['urgent'], self.annotations),
                         ('true', 'v0.1.0-rc.8', 'false', []))
        # A problem with the newer release is its own annotation. Each message appears once.
        self.output.write_text('')
        values = self.plan({**self.env, 'GITHUB_REF_PROTECTED': 'false'})
        self.assertEqual((values['deploy'], values['blocked'], values['urgent']), ('false', 'true', 'true'))
        self.assertEqual([level for level, _ in self.annotations], ['error', 'error'])
        self.assertRegex(self.annotations[0][1], '^The live release v0.1.0-rc.7 is no longer published. Its source')
        self.assertRegex(self.annotations[1][1], '^Not deploying v0.1.0-rc.8: Protect main')
        # A pin to another release that cannot be used is a separate problem and stays.
        self.fake.publish('v0.1.0-rc.6', self.released, published='2026-12-19T00:00:00Z')
        for asset_ in self.row('v0.1.0-rc.6')['assets']:
            del self.fake.attested[asset_['digest'][7:]]
        Path('release.pin').write_text('v0.1.0-rc.6\n')
        self.output.write_text('')
        values = self.plan()
        self.assertEqual([text[:40] for _, text in self.annotations],
                         ['The live release v0.1.0-rc.7 is no longe', 'Release v0.1.0-rc.6 cannot be used: No p'])
        self.assertEqual(values['urgent'], 'true')
        # A pin to the gone release cannot be honoured, and still fails every run. The gone
        # source says it all, so the pin's own message is not repeated.
        Path('release.pin').write_text('off\n')
        values = self.plan()
        self.assertBlocked(values, '^The live release v0.1.0-rc.7 is no longer published. Its source is gone. '
                                   'Change release.pin and restore the source.$')
        self.assertEqual(values['urgent'], 'true')

    def test_newest_pipeline_release_wins_and_others_are_ignored(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('other', self.released, published='2026-12-22T00:00:00Z', repository='snowch-labs/x')
        self.fake.publish('notes', self.released, published='2026-12-23T00:00:00Z', manifest=False)
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-24T00:00:00Z')['draft'] = True
        self.fake.publish('moved', self.released, published='2026-12-25T00:00:00Z', manifest=False)
        self.fake.manifests[shared('moved')] = self.fake.manifests[shared('v0.1.0-rc.8')]
        values = self.plan()
        self.assertEqual(values['tag'], 'v0.1.0-rc.8')
        self.assertEqual(self.annotations, [])

    # Never move backwards on its own

    def test_latest_orders_by_version_not_by_publication_time(self):
        self.fake.publish('v0.1.0-rc.10', self.released, published='2026-12-19T00:00:00Z')
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-22T00:00:00Z')
        self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.10')
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.9'))
        self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.10')

    def test_an_older_release_republished_does_not_replace_the_live_one(self):
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-20T00:00:00Z')
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.8'))
        # rc.7 deleted and published again with its own attested files: newest by time.
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-25T00:00:00Z')
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked'], values['skipped'], self.annotations),
                         ('false', 'false', 'false', []))
        # Older releases are not even read.
        with patch.object(release, 'candidate', wraps=release.candidate) as seen:
            self.plan()
        self.assertEqual([c.args[0]['tag_name'] for c in seen.call_args_list], ['v0.1.0-rc.8'])

    def test_live_release_gone_never_falls_back_to_an_older_one(self):
        def deleted(row):
            self.fake.rows.remove(row)

        def draft(row):
            row['draft'] = True

        def withdrawn(row):
            row['assets'].pop(1)

        def changed(row):
            row['assets'][1]['digest'] = 'sha256:' + '0'*64

        def moved(row):
            self.fake.tags['v0.1.0-rc.8'] = dict(self.fake.tags['v0.1.0-rc.7'], ref='refs/tags/v0.1.0-rc.8')

        for change, message in ((deleted, 'v0.1.0-rc.8 is no longer published'),
                                (draft, 'v0.1.0-rc.8 is no longer published'),
                                (withdrawn, 'v0.1.0-rc.8 cannot be used: Bundle withdrawn'),
                                (changed, 'v0.1.0-rc.8 cannot be used: No provenance attestation'),
                                (moved, 'v0.1.0-rc.8 changed after deployment')):
            self.fake = Fake()
            self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
            self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
            self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.8'))
            change(self.row('v0.1.0-rc.8'))
            values = self.plan()
            self.assertBlocked(values, message)
            self.assertEqual((values['deploy'], values['tag']), ('false', ''), change.__name__)
            # The 30-minute run stays green. Every other run fails.
            self.assertEqual(values['fail'], values['urgent'], change.__name__)
            for event, schedule in (('schedule', release.WEEKLY), ('push', ''), ('workflow_dispatch', '')):
                self.assertEqual(self.plan({**self.env, 'GITHUB_EVENT_NAME': event, 'SCHEDULE': schedule})['fail'],
                                 'true', (change.__name__, event))
            # A pin is the only way back.
            Path('release.pin').write_text('v0.1.0-rc.7\n')
            self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.7', change.__name__)
            Path('release.pin').write_text('latest\n')

    def test_a_newer_valid_release_still_replaces_a_gone_live_release(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        self.fake.rows.clear()
        self.fake.publish('v0.1.0-rc.8', self.released)
        self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.8')

    def test_a_refused_newest_release_neither_blocks_nor_rolls_back(self):
        for tag in ('v0.1.0-rc.7', 'v0.1.0-rc.8', 'v0.1.0-rc.9'):
            self.fake.publish(tag, self.released)
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.7'))
        self.fake.cache(f"refused-{self.pair('v0.1.0-rc.9')}-{self.main}")
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['blocked'], values['skipped']),
                         ('true', 'v0.1.0-rc.8', 'false', 'true'))
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.8'))
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked'], values['skipped'], values['fail']),
                         ('false', 'false', 'true', 'false'))
        self.assertEqual(self.plan({**self.env, 'SCHEDULE': release.WEEKLY})['fail'], 'true')

    def test_live_release_without_a_version_needs_a_pin(self):
        self.fake.publish('hotfix', self.released)
        self.fake.marker = release.marker(self.expected_release('hotfix'))
        self.fake.publish('v0.1.0-rc.8', self.released)
        self.assertBlocked(self.plan(), 'live release hotfix has no version number')
        Path('release.pin').write_text('v0.1.0-rc.8\n')
        self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.8')

    def test_a_marker_value_with_a_line_break_is_refused(self):
        self.fake.marker = json.dumps(dict(tag='v1\ndeploy=true', assets=dict(
            source=dict(name='a', sha256='b'), offline=dict(name='c', sha256='d')))).encode()
        with self.assertRaisesRegex(ValueError, 'Unexpected line break in output live'):
            self.plan()
        self.assertEqual(self.output.read_text(), '')
        for value in ('a\rb', 'a\nb', 1):
            with self.assertRaisesRegex(ValueError, 'Unexpected line break'):
                release.emit(self.env, dict(tag=value))

    def test_which_runs_fail(self):
        def failing(event, schedule='', **values):
            outputs = {**dict(urgent='false', blocked='false', skipped='false'), **values}
            return release.failing(dict(GITHUB_EVENT_NAME=event, SCHEDULE=schedule), outputs)
        runs = (('schedule', '17,47 * * * *'), ('schedule', release.WEEKLY), ('push', ''), ('workflow_dispatch', ''))
        for (event, schedule), expected in zip(runs, (False, False, False, False)):
            self.assertIs(failing(event, schedule), expected, event)
        for (event, schedule), expected in zip(runs, (True, True, True, True)):
            self.assertIs(failing(event, schedule, urgent='true', blocked='true'), expected, event)
        for (event, schedule), expected in zip(runs, (False, True, True, True)):
            self.assertIs(failing(event, schedule, blocked='true'), expected, event)
        for (event, schedule), expected in zip(runs, (False, True, False, True)):
            self.assertIs(failing(event, schedule, skipped='true'), expected, event)

    def test_draft_is_never_a_candidate(self):
        row = self.fake.publish('v0.1.0-rc.7', self.released)
        row['draft'] = True
        self.assertIsNone(release.candidate(row))

    def test_release_from_a_revision_not_on_main_is_refused(self):
        for revision in (self.side, 'f'*40):
            self.fake = Fake()
            self.fake.publish('v0.1.0-rc.7', revision)
            with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
                self.assertBlocked(self.plan(), 'Not deploying v0.1.0-rc.7: Release revision is not on main')
                with self.assertRaisesRegex(ValueError, 'not on main'):
                    self.stage()
            self.assertEqual(self.fake.downloads, [])

    def test_live_release_that_disappeared_needs_a_person(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        self.fake.rows.clear()
        values = self.plan()
        self.assertBlocked(values, 'no longer published')
        self.assertEqual(values['urgent'], 'true')

    # Pin and rollback

    def test_pin_holds_an_older_release_and_rejects_bad_values(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('v0.1.0-rc.4', self.released, published='2026-12-19T00:00:00Z', manifest=False)
        Path('release.pin').write_text('v0.1.0-rc.7\n')
        self.assertEqual(release.plan(self.env)['tag'], 'v0.1.0-rc.7')
        Path('release.pin').write_text('v0.1.0-rc.4\n')
        self.assertBlocked(self.plan(), 'Not a pipeline release for this course: v0.1.0-rc.4')
        Path('release.pin').write_text('v9\n')
        self.assertBlocked(self.plan(), 'No published release v9')
        self.fake.attested.pop(self.row('v0.1.0-rc.7')['assets'][1]['digest'][7:])
        Path('release.pin').write_text('v0.1.0-rc.7\n')
        self.assertBlocked(self.plan(), 'v0.1.0-rc.7 cannot be used: No provenance attestation for c-foundry-offline.tar')
        for bad in ('', 'two words', '../x', '-x'):
            Path('release.pin').write_text(bad+'\n')
            with self.assertRaisesRegex(ValueError, 'release.pin'):
                release.pin()

    def test_off_deploys_nothing_and_keeps_checking_the_live_site(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        Path('release.pin').write_text('off\n')
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag'], values['legacy']), ('false', '', 'rc4'))
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.7'))
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag'], values['live']), ('false', '', 'v0.1.0-rc.7'))
        for tag in ('v0.1.0-rc.7', 'v0.1.0-rc.8'):
            with self.assertRaisesRegex(ValueError, 'release.pin is off'):
                self.stage(tag)
        self.assertEqual(self.fake.downloads, [])
        self.assertFalse(release.STAGE.exists())

    # Release metadata

    def test_manifest_is_strict_for_this_course_only(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        commit = shared('v0.1.0-rc.7')
        good = self.fake.manifests[commit]
        self.assertEqual(release.manifest('v0.1.0-rc.7', commit)['revision'], self.released)
        self.assertIsNone(release.manifest('v0.1.0-rc.7', 'f'*40))
        for ignored in (None, [], dict(good, tag='v1'), dict(good, course='x'),
                        dict(good, course=dict(good['course'], repository='snowch-labs/other'))):
            self.fake.manifests[commit] = ignored
            self.assertIsNone(release.manifest('v0.1.0-rc.7', commit))
        for revision in ('abc', None, 'F'*40):
            self.fake.manifests[commit] = dict(good, course=dict(good['course'], revision=revision))
            with self.assertRaisesRegex(release.Skip, 'course revision'):
                release.manifest('v0.1.0-rc.7', commit)
        for assets in (None, dict(source='a.tar'), dict(source='a.tar', offline='a.tar'),
                       dict(source='../a.tar', offline='b.tar'), dict(source='a.tar', offline=1)):
            self.fake.manifests[commit] = dict(good, assets=assets)
            with self.assertRaisesRegex(release.Skip, 'asset names'):
                release.manifest('v0.1.0-rc.7', commit)
        self.fake.manifests[commit] = b'{not json'
        with self.assertRaisesRegex(release.Skip, 'not JSON'):
            release.manifest('v0.1.0-rc.7', commit)
        with patch.object(release, 'get', return_value=(500, b'')):
            with self.assertRaisesRegex(release.Transient, 'Manifest unavailable'):
                release.manifest('v0.1.0-rc.7', commit)

    def test_manifest_is_read_at_the_tagged_commit(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        urls = []
        with patch.object(release, 'get', side_effect=lambda url, limit: urls.append(url) or self.fake.get(url, limit)):
            self.assertIsNotNone(self.expected_release())
        self.assertEqual(urls, [f'https://raw.githubusercontent.com/{release.SHARED}/{shared("v0.1.0-rc.7")}'
                                '/platform/release/manifest.json'])

    def test_asset_metadata_is_strict(self):
        row = self.fake.publish('v0.1.0-rc.7', self.released)
        self.assertIsNotNone(release.candidate(row))
        cases = {'not uploaded': [('state', 'new')],
                 'size': [('size', 0), ('size', True), ('size', '5'), ('size', release.MAX_ASSET+1)],
                 'digest': [('digest', 'sha1:'+'0'*64), ('digest', 'sha256:'+'0'*63), ('digest', None)],
                 'URL': [('browser_download_url', 'https://example.com/x.tar')]}
        for message, changes in cases.items():
            for key, value in changes:
                broken = json.loads(json.dumps(row))
                broken['assets'][1][key] = value
                with self.assertRaisesRegex(release.Skip, message, msg=(key, value)):
                    release.candidate(broken)
        broken = json.loads(json.dumps(row))
        broken['assets'].append(asset('v0.1.0-rc.7', 'extra.tar', b'x'))
        with self.assertRaisesRegex(release.Skip, 'differ from the manifest'):
            release.candidate(broken)
        broken['assets'] = broken['assets'][:1]
        with self.assertRaisesRegex(release.Skip, 'Bundle withdrawn'):
            release.candidate(broken)
        for tag in ('../x', 'a/b', '', None):
            with self.assertRaisesRegex(release.Skip, 'Unexpected tag'):
                release.candidate(dict(row, tag_name=tag))

    # Provenance: only files attested by the shared release workflow on shared main count

    def assertSkipped(self, message):
        with self.assertRaisesRegex(release.Skip, message):
            self.expected_release()

    def test_authorship_and_target_are_not_trusted_attestation_is(self):
        row = self.fake.publish('v0.1.0-rc.7', self.released)
        row['author'], row['target_commitish'] = dict(login='maintainer'), 'main'
        self.assertEqual(self.expected_release()['commit'], shared('v0.1.0-rc.7'))
        for asset_ in row['assets']:
            del self.fake.attested[asset_['digest'][7:]]
            self.assertSkipped('No provenance attestation for '+asset_['name'])
            self.fake.attested[asset_['digest'][7:]] = {shared('v0.1.0-rc.7')}

    def test_tag_must_name_a_commit(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        commit = shared('v0.1.0-rc.7')
        good = self.fake.tags['v0.1.0-rc.7']
        for broken in (None, dict(good, ref='refs/tags/v0.1.0-rc.70')):
            self.fake.tags['v0.1.0-rc.7'] = broken
            self.assertSkipped('Tag not found')
        for kind, sha_ in (('tree', commit), ('commit', 'abc')):
            self.fake.tags['v0.1.0-rc.7'] = dict(good, object=dict(type=kind, sha=sha_))
            self.assertSkipped('does not name a commit')
        # An annotated tag is followed once, to a commit only.
        self.fake.tags['v0.1.0-rc.7'] = dict(good, object=dict(type='tag', sha='a'*40))
        self.fake.annotated['a'*40] = dict(object=dict(type='commit', sha=commit))
        self.assertEqual(self.expected_release()['tag'], 'v0.1.0-rc.7')
        self.fake.annotated['a'*40] = dict(object=dict(type='tag', sha='b'*40))
        self.assertSkipped('does not name a commit')
        del self.fake.annotated['a'*40]
        self.assertSkipped('does not name a commit')

    def test_tagged_commit_must_be_on_shared_main(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        commit = shared('v0.1.0-rc.7')
        # compare/<commit>...main: ahead means main contains the commit, identical means it is main.
        for status in ('ahead', 'identical'):
            self.fake.status[commit] = status
            self.assertIsNotNone(self.expected_release())
        for status in ('behind', 'diverged', None):
            self.fake.status[commit] = status
            self.assertSkipped('not on shared main')
        del self.fake.status[commit]
        self.assertSkipped('not on shared main')

    def test_attestation_from_another_commit_or_workflow_is_refused_at_stage(self):
        # An attestation exists, so plan chooses the release. Stage verifies it and refuses.
        self.fake.publish('v0.1.0-rc.7', self.released)
        offline = self.row()['assets'][1]['digest'][7:]
        self.fake.attested[offline] = {'f'*40}
        values = self.plan()
        self.assertEqual((values['deploy'], values['verified']), ('true', 'false'))
        with self.assertRaisesRegex(release.Unattested, 'c-foundry-offline.tar'):
            self.stage()
        self.assertIsNotNone(self.verdict('unattested'))
        self.assertIsNone(self.verdict('refused'))
        self.assertFalse(release.STAGE.exists())
        # Nothing was unpacked: origin is checked before the files are used.
        self.assertFalse(any(release.STAGE.parent.glob('release-site*')))

    def test_a_swapped_asset_has_no_attestation(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        row = self.row()
        source, offline = bundle(web={**LESSONS, 'linux/site/runtime.bin': b'other guest',
                                      'linux/site/index.html': notices('v0.1.0-rc.7')})
        row['assets'][1] = asset('v0.1.0-rc.7', 'c-foundry-offline.tar', offline)
        self.fake.urls[release.DOWNLOAD+'v0.1.0-rc.7/c-foundry-offline.tar'] = offline
        self.assertSkipped('No provenance attestation for c-foundry-offline.tar')

    def test_hand_published_release_from_a_branch_is_never_deployed(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.status[shared('v0.1.0-rc.7')] = 'behind'
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked'], values['legacy']), ('false', 'false', 'rc4'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.7: '
                                             'Tag commit is not on shared main')])
        self.fake.status[shared('v0.1.0-rc.7')] = 'ahead'
        self.fake.attested.clear()
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked']), ('false', 'false'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.7: '
                                             'No provenance attestation for c-foundry-source.tar')])
        with self.assertRaisesRegex(release.Skip, 'No provenance attestation'):
            self.stage()
        self.assertEqual(self.fake.downloads, [])

    # Verdicts that stage saved in the Actions cache

    def pair(self, tag='v0.1.0-rc.7'):
        return release.pair(self.expected_release(tag))

    def test_failed_attestation_check_falls_back_until_main_changes(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.fake.cache(f"unattested-{self.pair('v0.1.0-rc.8')}-{self.main}")
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['blocked']), ('true', 'v0.1.0-rc.7', 'false'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.8: '
                                             'Its attestation check failed earlier on this main commit')])
        # Pinned, or live, it needs a person.
        Path('release.pin').write_text('v0.1.0-rc.8\n')
        self.assertBlocked(self.plan(), 'v0.1.0-rc.8 cannot be used: Its attestation check failed')
        # Another main commit, another ref or another pair: no verdict.
        Path('release.pin').write_text('latest\n')
        for key, ref in ((f"unattested-{self.pair('v0.1.0-rc.8')}-{self.released}", 'refs/heads/main'),
                         (f"unattested-{self.pair('v0.1.0-rc.8')}-{self.main}", 'refs/pull/1/merge'),
                         (f"unattested-{self.pair('v0.1.0-rc.7')}x-{self.main}", 'refs/heads/main')):
            self.fake.caches = [dict(key=key, ref=ref)]
            self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.8', key)

    def test_refused_release_is_skipped_under_latest_until_main_changes(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.fake.cache(f"refused-{self.pair('v0.1.0-rc.8')}-{self.main}")
        self.fake.cache(f"verified-{self.pair('v0.1.0-rc.8')}")
        # The refused newest release does not stop an older one that is still newer than the live site.
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['blocked'], values['skipped']),
                         ('true', 'v0.1.0-rc.7', 'false', 'true'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.8: '
                                             'It failed verification earlier on this main commit. Read that run')])
        # With rc.7 live it does not cause a rollback or a block. The weekly run fails.
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.7'))
        values = self.plan({**self.env, 'SCHEDULE': release.WEEKLY})
        self.assertEqual((values['deploy'], values['blocked'], values['skipped'], values['fail']),
                         ('false', 'false', 'true', 'true'))
        # Pinned, it needs a person.
        Path('release.pin').write_text('v0.1.0-rc.8\n')
        self.assertBlocked(self.plan(), 'v0.1.0-rc.8 cannot be used: It failed verification earlier')
        Path('release.pin').write_text('latest\n')
        self.fake.caches[0]['key'] = f"refused-{self.pair('v0.1.0-rc.8')}-{self.released}"
        self.assertEqual(self.plan()['tag'], 'v0.1.0-rc.8')

    def test_verdict_belongs_to_the_commit_the_tag_named(self):
        """A tag moved briefly to another commit cannot poison the verdict for the real pair."""
        self.fake.publish('v0.1.0-rc.7', self.released)
        real = self.expected_release()
        moved = dict(real, commit='f'*40)
        self.assertNotEqual(release.pair(moved), release.pair(real))
        self.assertIn(real['commit'], release.pair(real))
        self.fake.cache(f'unattested-{release.pair(moved)}-{self.main}')
        self.fake.cache(f'refused-{release.pair(moved)}-{self.main}')
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['skipped']), ('true', 'v0.1.0-rc.7', 'false'))
        self.fake.cache(f'unattested-{release.pair(real)}-{self.main}')
        self.assertEqual(self.plan()['deploy'], 'false')

    def test_a_transient_attestation_failure_leaves_no_verdict(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with patch.object(release, 'attest', side_effect=release.Transient('signing service down')):
            with self.assertRaises(release.Transient):
                self.stage()
        self.assertFalse(release.VERDICT.exists())
        self.assertFalse(release.STAGE.exists())

    def test_verdicts_are_read_page_by_page(self):
        self.fake.caches = [dict(key=f'other-{i}', ref='refs/heads/main') for i in range(100)]
        self.fake.cache(f'unattested-x-{self.main}')
        self.assertEqual(release.verdicts(self.main), {'x': 'unattested'})
        with patch.object(release, 'api', return_value=None):
            with self.assertRaisesRegex(ValueError, 'Unexpected cache list'):
                release.verdicts(self.main)

    # Falling back past releases that cannot be used

    def test_withdrawn_or_unverified_newer_release_keeps_the_live_one(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.marker = release.marker(self.expected_release())
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.row('v0.1.0-rc.8')['assets'].pop(1)
        values = self.plan()
        self.assertEqual((values['deploy'], values['live'], values['blocked']), ('false', 'v0.1.0-rc.7', 'false'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.8: '
                                             'Bundle withdrawn. Only the source is left')])
        # Shared has not attested it.
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-22T00:00:00Z')
        for asset_ in self.row('v0.1.0-rc.9')['assets']:
            del self.fake.attested[asset_['digest'][7:]]
        values = self.plan()
        self.assertEqual((values['deploy'], values['live']), ('false', 'v0.1.0-rc.7'))
        self.assertEqual([a[1].split(':')[0] for a in self.annotations],
                         ['Skipped shared release v0.1.0-rc.9', 'Skipped shared release v0.1.0-rc.8'])

    def test_newer_release_with_only_another_kind_of_attestation_is_skipped_at_plan(self):
        """gh verifies SLSA provenance only. A file with only an SBOM, say, must not reach stage."""
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        for asset_ in self.row('v0.1.0-rc.8')['assets']:
            digest = asset_['digest'][7:]
            del self.fake.attested[digest]
            self.fake.other.add(digest)
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['skipped'], values['blocked']),
                         ('true', 'v0.1.0-rc.7', 'true', 'false'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.8: '
                                             'No provenance attestation for c-foundry-source.tar')])
        self.stage()
        self.assertEqual(self.verdict('verified').strip(), values['pair'])
        # The same holds once rc.7 is live: rc.8 never blocks it.
        self.fake.marker = release.marker(self.expected_release())
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked'], values['live']), ('false', 'false', 'v0.1.0-rc.7'))

    def test_broken_newer_release_falls_back_to_the_next_valid_one(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        # A tag that is not a version is never a candidate under latest.
        self.fake.publish('bad tag', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-22T00:00:00Z')
        self.fake.manifests[shared('v0.1.0-rc.8')] = b'{not json'
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-23T00:00:00Z')
        self.fake.manifests[shared('v0.1.0-rc.9')]['course']['revision'] = 'abc'
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag'], values['skipped']), ('true', 'v0.1.0-rc.7', 'true'))
        self.assertEqual([text.split(':')[0] for _, text in self.annotations],
                         ['Skipped shared release v0.1.0-rc.9', 'Skipped shared release v0.1.0-rc.8'])

    def test_unreadable_newer_manifest_stops_the_plan(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        url = release.MANIFEST.format(shared('v0.1.0-rc.8'))
        with patch.object(release, 'get', side_effect=lambda u, n: (503, b'') if u == url else self.fake.get(u, n)):
            with self.assertRaisesRegex(release.Transient, 'Manifest unavailable for v0.1.0-rc.8'):
                release.plan(self.env)

    def test_releases_are_read_page_by_page(self):
        pages = [[{}]*100, [{}]]
        with patch.object(release, 'api', side_effect=pages) as api:
            self.assertEqual(len(release.releases()), 101)
        self.assertTrue(api.call_args.args[0].endswith('page=2'))

    # Verification before deployment

    def refuse(self, pair, message):
        self.fake.publish('v0.1.0-rc.7', self.released, pair)
        with self.assertRaisesRegex(ValueError, message):
            self.stage()
        self.assertRegex(self.verdict('refused'), message)
        self.assertIsNone(self.verdict('verified'))

    def test_wrong_digest_or_size_is_refused(self):
        source, offline = bundle()
        self.fake.publish('v0.1.0-rc.7', self.released, (source, offline))
        url = release.DOWNLOAD+'v0.1.0-rc.7/c-foundry-offline.tar'
        for data in (offline[:-1], offline[:-1]+b'x'):
            subprocess.run(['rm', '-rf', '.work'], check=True)
            self.fake.urls[url] = data
            with self.assertRaisesRegex(ValueError, 'differs from the release pin'):
                self.stage()

    def test_bundle_lessons_must_match_site_at_the_release_revision(self):
        self.refuse(bundle(web={**LESSONS, 'index.html': b'home B'}), 'Lesson differs.*index.html')

    def test_missing_lesson_is_refused(self):
        web = {n: d for n, d in LESSONS.items() if n != 'course.css'}
        self.refuse(bundle(web=web), 'Lesson differs.*course.css')

    def test_unreviewed_course_file_is_refused(self):
        self.refuse(bundle(web={**LESSONS, 'chapters/two.html': b'new'}), 'Unreviewed course file')

    def test_marker_path_is_reserved(self):
        with self.assertRaisesRegex(ValueError, 'marker path'):
            release.compare({'release.json': '0'*64}, {'release.json': '0'*64})

    def test_unsafe_inventory_paths_are_refused(self):
        for name in ('../x', '/x', 'c-foundry/../x', 'c-foundry/./x', 'c-foundry//x', 'c-foundry/x/'):
            with self.assertRaisesRegex(ValueError, 'Unsafe path', msg=name):
                release.parse(f'{"0"*64}  {name}\n')
        for text, message in (('', 'Empty'), ('0'*64+' x\n', 'Malformed'), ('0'*63+'  x\n', 'Malformed'),
                              ('0'*64+'  x\n'+'1'*64+'  x\n', 'Duplicate')):
            with self.assertRaisesRegex(ValueError, message):
                release.parse(text)
        rows = ''.join(f'{sha(d)}  c-foundry/{n}\n' for n, d in LESSONS.items())
        self.refuse(bundle(rows=rows+f'{sha(b"base")}  {BASE}\n{"0"*64}  c-foundry/../escape\n'), 'Unsafe path')

    def test_links_and_special_members_are_refused(self):
        self.refuse(bundle(web={**LESSONS, 'linux/site/runtime.bin': ('link', '/etc/passwd')},
                           rows=''.join(f'{sha(d)}  c-foundry/{n}\n' for n, d in
                                        {**LESSONS, 'linux/site/runtime.bin': b'x'}.items())
                           + f'{sha(b"base")}  {BASE}\n'), 'Not a regular file')

    def test_embedded_source_must_match_the_standalone_source(self):
        self.refuse(bundle(embedded=b'other'), 'Embedded source differs')

    def test_inventory_and_files_must_agree(self):
        self.refuse(bundle(extra_rows=f'{"0"*64}  c-foundry/linux/missing\n'), 'Missing course file')
        subprocess.run(['rm', '-rf', '.work'], check=True)
        self.fake = Fake()
        with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
            rows = ''.join(f'{sha(d)}  c-foundry/{n}\n' for n, d in
                           {**LESSONS, 'linux/site/runtime.bin': b'other'}.items())
            self.refuse(bundle(rows=rows+f'{sha(b"base")}  {BASE}\n'), 'differ from the inventory')

    def test_bundle_needs_its_inventory(self):
        source, offline = bundle()
        with tarfile.open(fileobj=io.BytesIO(offline)) as archive:
            members = {m.name: archive.extractfile(m).read() for m in archive if m.name != 'SHA256SUMS'}
        self.refuse((source, tar(members)), 'Missing SHA256SUMS')

    def test_bundle_needs_its_embedded_source_and_mirror(self):
        source, offline = bundle()
        with tarfile.open(fileobj=io.BytesIO(offline)) as archive:
            members = {m.name: archive.extractfile(m).read() for m in archive if m.name != 'source.tar'}
        self.refuse((source, tar(members)), 'Missing source.tar')
        subprocess.run(['rm', '-rf', '.work'], check=True)
        self.fake = Fake()
        source = tar({'c-foundry/review/source-supplement.tar': b'supplement'})
        _, offline = bundle(embedded=source)
        with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
            self.refuse((source, offline), 'Missing '+BASE)

    def test_exactly_one_shared_mirror_row_is_allowed(self):
        lessons = ''.join(f'{sha(d)}  c-foundry/{n}\n' for n, d in LESSONS.items())
        for rows in (lessons, lessons+f'{sha(b"base")}  {BASE}\n{sha(b"base")}  {BASE}.2\n',
                     lessons+f'{sha(b"base")}  elsewhere/base.tar.gz\n'):
            subprocess.run(['rm', '-rf', '.work'], check=True)
            self.fake = Fake()
            with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
                self.refuse(bundle(rows=rows), 'one shared mirror row')

    def test_mirror_must_match_the_paired_source_and_shared_pages(self):
        self.refuse(bundle(mirror=b'changed'), 'Shared mirror differs')
        subprocess.run(['rm', '-rf', '.work'], check=True)
        self.fake = Fake()
        self.fake.mirror = b'bad!'
        with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
            self.refuse(bundle(), 'Shared Pages source changed')

    def test_redirected_mirror_blocks_without_a_refusal(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.mirror_status = '301'
        with self.assertRaisesRegex(release.Transient, 'Shared Pages answered 301'):
            self.stage()
        self.assertFalse(release.VERDICT.exists())
        self.fake.marker = release.marker(self.expected_release())
        with patch.object(release, 'check_live') as check:
            with self.assertRaises(release.Transient):
                release.hosted({**self.env, 'TAG': 'v0.1.0-rc.7'})
            check.assert_not_called()

    # The home page shows the warning and links to the runtime notices in its own HTML (licence)

    def test_home_page_must_show_the_warning_and_the_notices_link_without_scripts(self):
        sentences = b'Use trusted code only. Keep secrets out of the guest.'
        good = (home(),
                b'<p hidden>Old <b>text</b></p><img src="x"><input type="checkbox" hidden><br/><section><div class="controls"><button>Start'
                b'</button> ' + LAUNCH + b'</div><p>' + sentences + b'</p></section>' + placeholder(),
                b'<p>Use   trusted\n code only. Keep secrets out of the&#32;guest.</p>' + LAUNCH + placeholder())
        bad = {'must say "Use trusted code only"': (
                   home().replace(b'Use trusted', b'Use any'),
                   LAUNCH + b'<p hidden>' + sentences + b'</p>',
                   LAUNCH + b'<div hidden><p>' + sentences + b'</p></div>',
                   LAUNCH + b'<p><span data-release hidden>' + sentences + b'</span></p>',
                   LAUNCH + b'<div hidden/><p>' + sentences + b'</p>',
                   LAUNCH + b'<script>"' + sentences + b'"</script>',
                   LAUNCH + b'<template><p>' + sentences + b'</p></template>',
                   LAUNCH + b'<style>/*' + sentences + b'*/</style>',
                   LAUNCH + b'<!-- ' + sentences + b' -->',
                   LAUNCH + b'<p title="' + sentences + b'">x</p>',
                   LAUNCH + b'<p>Use trusted code <i>only</i>. Keep secrets out of the guest.</p>'),
               'must say "Keep secrets out of the guest"': (home().replace(b'Keep secrets', b'Keep'),),
               'must link to linux/site/index.html': (
                   WARNING,
                   WARNING + b'<p hidden>' + LAUNCH + b'</p>',
                   WARNING + b'<a hidden href="linux/site/index.html">x</a>',
                   WARNING + b'<a href="./linux/site/index.html">x</a>',
                   WARNING + b'<a href="/c-foundry/linux/site/index.html">x</a>',
                   WARNING + b'<link href="linux/site/index.html">',
                   WARNING + b'<script>x = \'' + LAUNCH + b'\'</script>')}
        try:
            for page in good:
                revision = commit({'site/index.html': page}, 'Home')
                self.fake = Fake()
                self.fake.publish('v0.1.0-rc.7', revision)
                self.assertEqual(release.reviewed(self.expected_release())['index.html'], sha(page))
            for message, pages in bad.items():
                for page in pages:
                    revision = commit({'site/index.html': page}, 'Home')
                    self.fake = Fake()
                    self.fake.publish('v0.1.0-rc.7', revision)
                    with self.assertRaisesRegex(ValueError, 'site/index.html ' + message, msg=page):
                        release.reviewed(self.expected_release())
            # Plan reports it once, and stage refuses it.
            page = home().replace(b'Keep secrets', b'Keep')
            revision = commit({'site/index.html': page}, 'Home')
            self.env['GITHUB_SHA'] = revision
            self.fake = Fake()
            self.fake.head = revision
            self.fake.publish('v0.1.0-rc.7', revision, bundle(web={**LESSONS, 'index.html': page}))
            self.assertBlocked(self.plan(), 'Not deploying v0.1.0-rc.7: site/index.html must say')
            with self.assertRaisesRegex(ValueError, 'must say'):
                self.stage()
            Path('site/index.html').unlink()
            revision = commit({}, 'No home')
            self.fake = Fake()
            self.fake.publish('v0.1.0-rc.7', revision)
            with self.assertRaisesRegex(ValueError, 'No site/index.html'):
                release.reviewed(self.expected_release())
        finally:
            git('reset', '-q', '--hard', self.main)

    def test_home_page_over_1_mib_is_refused(self):
        try:
            for size, ok in ((release.HOME_LIMIT, True), (release.HOME_LIMIT + 1, False)):
                page = home() + b'<!--' + b'x' * (size - len(home()) - 7) + b'-->'
                self.assertEqual(len(page), size)
                revision = commit({'site/index.html': page}, 'Big home')
                self.fake = Fake()
                self.fake.publish('v0.1.0-rc.7', revision)
                if ok:
                    release.reviewed(self.expected_release())
                else:
                    with self.assertRaisesRegex(ValueError, 'over 1 MiB'):
                        release.reviewed(self.expected_release())
        finally:
            git('reset', '-q', '--hard', self.main)

    def test_bundle_notices_page_must_contain_this_release_source(self):
        files = {k: v for k, v in runtime().items() if k != 'linux/site/index.html'}
        for page, message in ((notices('v0.1.0-rc.6'), 'must contain .*/v0.1.0-rc.7/c-foundry-source.tar'),
                              (notices('v0.1.0-rc.7', 'other.tar'), 'must contain'),
                              (notices('v0.1.0-rc.7').replace(b'rc.7/', b'rc.7//'), 'must contain'),
                              (None, 'must list linux/site/index.html')):
            web = {**LESSONS, **files, **({'linux/site/index.html': page} if page else {})}
            subprocess.run(['rm', '-rf', '.work'], check=True)
            self.fake = Fake()
            self.refuse(bundle(web=web), message)

    def test_inventory_must_list_the_notices_licences_module_and_supplement(self):
        self.assertEqual(release.LISTED, (
            'linux/site/index.html', 'linux/release.mjs', 'review/index.html', 'review/GPL-2.txt',
            'review/LGPL-2.txt', 'review/LGPL-2.1.txt', 'review/source-supplement.tar'))
        source, offline = bundle()
        with tarfile.open(fileobj=io.BytesIO(offline)) as archive:
            members = {m.name: archive.extractfile(m).read() for m in archive.getmembers()}
        with tarfile.open(fileobj=io.BytesIO(source)) as archive:
            self.assertIn('c-foundry/review/source-supplement.tar', archive.getnames())
        for name in release.LISTED:
            subprocess.run(['rm', '-rf', '.work'], check=True)
            self.fake = Fake()
            # The file still ships, in web/ or in source.tar. Only its row is gone.
            rows = [row for row in members['SHA256SUMS'].decode().splitlines(True)
                    if not row.endswith('  c-foundry/'+name+'\n')]
            self.assertEqual(len(rows), members['SHA256SUMS'].count(b'\n') - 1)
            pair = source, tar({**members, 'SHA256SUMS': ''.join(rows).encode()})
            self.refuse(pair, 'The inventory must list '+name)

    def test_pages_size_limit(self):
        with patch.object(release, 'LIMIT', 10):
            self.refuse(bundle(), 'size limit')

    def test_revision_must_match_its_own_course_pins(self):
        try:
            stale = commit({'site/index.html': b'home D'}, 'Stale pins')
            Path('course.sha256').write_text(f'{sha(b"other")}  index.html\n')
            git('commit', '-qam', 'Break pins')
            broken = git('rev-parse', 'HEAD')
            with self.assertRaisesRegex(ValueError, 'differs from course.sha256'):
                release.lessons(broken)
            self.assertEqual(release.lessons(stale)['index.html'], sha(b'home D'))
            Path('site/link').symlink_to('index.html')
            linked = commit({}, 'Link')
            with self.assertRaisesRegex(ValueError, 'Unexpected lesson entry'):
                release.lessons(linked)
        finally:
            git('reset', '-q', '--hard', self.main)

    def test_network_errors_do_not_mark_a_release_refused(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with patch.object(release, 'download', side_effect=subprocess.CalledProcessError(22, 'curl')):
            with self.assertRaises(subprocess.CalledProcessError):
                self.stage()
        self.assertFalse(release.VERDICT.exists())

    # Deployment gates

    def test_deploy_gates(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        for key, value in (('GITHUB_ACTIONS', None), ('GITHUB_REPOSITORY', 'fork/c-foundry'),
                           ('GITHUB_REF', 'refs/heads/feature'), ('GITHUB_REF', 'refs/pull/1/merge'),
                           ('GITHUB_REF_PROTECTED', 'false'), ('GITHUB_EVENT_NAME', 'pull_request'),
                           ('GITHUB_SHA', self.released)):
            env = {**self.env, 'TAG': 'v0.1.0-rc.7', key: value}
            with self.assertRaises(ValueError, msg=key):
                release.stage(env)
        self.assertEqual(self.fake.downloads, [])
        self.assertFalse(release.STAGE.exists())

    def test_plan_reports_failed_gates_once_and_deploys_nothing(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        values = self.plan({**self.env, 'GITHUB_REF_PROTECTED': 'false'})
        self.assertBlocked(values, 'Not deploying v0.1.0-rc.7: Protect main before deploying')
        self.assertEqual((values['tag'], values['pair'], values['legacy']), ('', '', 'rc4'))
        self.assertEqual(self.outputs()['blocked'], 'true')
        self.assertEqual(self.fake.downloads, [])
        # Nothing to deploy: the gates do not matter and nothing is reported.
        self.fake.marker = release.marker(self.expected_release())
        self.output.write_text('')
        values = self.plan({**self.env, 'GITHUB_REF_PROTECTED': 'false'})
        self.assertEqual((values['blocked'], self.annotations), ('false', []))

    def test_only_a_run_for_the_head_of_main_deploys(self):
        """A re-run of an old run keeps its old commit. It must not deploy."""
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.head = 'f'*40
        values = self.plan()
        self.assertBlocked(values, f'Not deploying v0.1.0-rc.7: This run is for commit {self.main[:12]}, but main '
                                   'is now at ffffffffffff. Only a run for the head of main deploys')
        self.assertEqual(values['tag'], '')
        for event, schedule, fails in (('schedule', '17,47 * * * *', 'false'), ('schedule', release.WEEKLY, 'true'),
                                       ('workflow_dispatch', '', 'true'), ('push', '', 'true')):
            self.output.write_text('')
            self.plan({**self.env, 'GITHUB_EVENT_NAME': event, 'SCHEDULE': schedule})
            self.assertEqual(self.outputs()['fail'], fails, event+schedule)
        with self.assertRaisesRegex(ValueError, 'main is now at ffffffffffff'):
            self.stage()
        with self.assertRaisesRegex(ValueError, 'main is now at ffffffffffff'):
            release.deploying(self.env)
        for head in (None, 'abc', 7):
            self.fake.head = head
            with self.assertRaisesRegex(ValueError, 'Cannot read the head of main'):
                release.deploying(self.env)
        with patch.object(self.fake, 'api', return_value=None):
            with self.assertRaisesRegex(ValueError, 'Cannot read the head of main'):
                release.at_head(self.env)
        self.assertEqual(self.fake.downloads, [])
        self.assertFalse(release.STAGE.exists())
        self.fake.head = self.main
        release.deploying(self.env)
        with self.assertRaisesRegex(ValueError, 'Checkout is not the run commit'):
            release.deploying({**self.env, 'GITHUB_SHA': self.released})

    def test_every_manual_deployment_needs_release_pin_off(self):
        env = {**self.env, 'GITHUB_EVENT_NAME': 'workflow_dispatch'}
        # With or without a live pipeline release, only a merged pin of off allows it.
        for live in (False, True):
            if live:
                self.fake.publish('v0.1.0-rc.7', self.released)
                self.fake.marker = release.marker(self.expected_release())
            for pin in ('latest', 'v0.1.0-rc.7'):
                Path('release.pin').write_text(pin+'\n')
                with self.assertRaisesRegex(ValueError, '^A manual deployment needs release.pin to be off. '
                                                        'First merge a pull request that sets release.pin to off'):
                    release.manual(env)
            Path('release.pin').write_text('off\n')
            with patch('builtins.print') as out:
                release.manual(env)
            self.assertIn('release.pin is off', out.call_args.args[0])
        # Even with off, an old run never deploys, and only main of this repository does.
        self.fake.head = 'f'*40
        with self.assertRaisesRegex(ValueError, 'main is now at ffffffffffff'):
            release.manual(env)
        self.fake.head = self.main
        for key, value in (('GITHUB_REPOSITORY', 'fork/c-foundry'), ('GITHUB_REF', 'refs/heads/feature')):
            with self.assertRaisesRegex(ValueError, 'Deploy only from main'):
                release.manual({**env, key: value})
        Path('release.pin').write_text('../x\n')
        with self.assertRaisesRegex(ValueError, 'Unexpected release.pin'):
            release.manual(env)

    def test_stage_requires_the_planned_release(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with self.assertRaisesRegex(ValueError, 'changed after planning'):
            self.stage('v0.1.0-rc.6')
        pair = self.pair()
        for tag, pin, planned in (('v0.1.0-rc.7', 'latest', pair.replace('-', '-0', 1)),
                                  ('v0.1.0-rc.7', 'v0.1.0-rc.8', pair), ('../x', 'latest', pair)):
            Path('release.pin').write_text(pin+'\n')
            with self.assertRaisesRegex(ValueError, 'changed after planning'):
                release.stage({**self.env, 'TAG': tag, 'PAIR': planned})
        self.assertEqual(self.fake.downloads, [])

    def assertSources(self, name, tag='v0.1.0-rc.7', lesson=None):
        """The staged page is the lesson page with its release element replaced by visible source links."""
        page = (release.STAGE/name).read_bytes()
        lesson = LESSONS[name] if lesson is None else lesson
        up = b'../' * name.count('/')
        before, after = lesson.split(placeholder(up))
        self.assertTrue(page.startswith(before) and page.endswith(after), page)
        self.assertNotIn(b'hidden', page[len(before):len(page)-len(after)])
        source = self.expected_release(tag)['assets']['source']
        seen = release.Visible(page.decode())
        text = ' '.join(seen.text)
        for link in (release.DOWNLOAD+tag+'/'+source['name'], release.RELEASE_PAGE+tag,
                     up.decode()+'review/source-supplement.tar', up.decode()+'review/index.html'):
            self.assertIn(link, seen.links, name)
        for value in (f"{source['size']:,} bytes", source['sha256'],
                      f"{len(b'supplement'):,} bytes", sha(b'supplement'), 'RC.' + tag.rsplit('.', 1)[1]):
            self.assertIn(value, text, name)
        return page

    def test_deployment_writes_size_and_sha256_beside_each_source_link_on_every_page(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.stage()
        home_page = self.assertSources('index.html')
        chapter_page = self.assertSources('chapters/one/index.html')
        lesson_page = self.assertSources('chapters/one/lesson-1/index.html')
        # Each source file's row holds its link, its size and its SHA-256, in that order.
        source = self.expected_release()['assets']['source']
        for page in (home_page, chapter_page, lesson_page):
            row = re.search(rb'<li><a id="release-source" href="([^"]+)">.*?</li>', page)[0].decode()
            self.assertRegex(row, re.escape(source['name']) + '.*' + f"{source['size']:,} bytes" +
                             r'.*SHA-256 <code>' + source['sha256'] + '</code></li>$')
            row = re.search(rb'<li><a href="[./]*review/source-supplement.tar" download>.*?</li>', page)[0].decode()
            self.assertRegex(row, f"{len(b'supplement'):,} bytes" + r'.*SHA-256 <code>' + sha(b'supplement') + '</code></li>$')
            # The release page link carries no digest.
            self.assertEqual(len(re.findall(rb'SHA-256', page)), 2)
        self.assertEqual(release.size(816824320), '816,824,320 bytes (817 MB)')
        self.assertEqual(release.size(2181120), '2,181,120 bytes (2.2 MB)')
        self.assertEqual(release.size(10), '10 bytes')

    def test_bundle_pages_with_offline_source_links_deploy_as_the_reviewed_pages_would(self):
        """The shared build fills the element with the bundle's own links. The deployment does not keep them."""
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.stage()
        plain = {name: (release.STAGE/name).read_bytes() for name in ('index.html', 'chapters/one/index.html')}
        offline = b'<div id="release-sources"><p><a href="review/source-supplement.tar">Supplement</a> 10 bytes</p></div>'
        web = {**LESSONS, **runtime(), 'index.html': home().replace(placeholder(), offline),
               'chapters/one/index.html': chapter().replace(placeholder(b'../../'), offline)}
        self.fake = Fake()
        subprocess.run(['rm', '-rf', '.work'], check=True)
        self.fake.publish('v0.1.0-rc.7', self.released, bundle(web=web))
        self.stage()
        for name, data in plain.items():
            self.assertEqual((release.STAGE/name).read_bytes(), data, name)
        # The live check expects the same deployed pages.
        self.fake.marker = release.marker(self.expected_release())
        with patch.object(release, 'check_live') as check, patch('builtins.print'):
            release.hosted({**self.env, 'TAG': 'v0.1.0-rc.7'})
        for name, data in plain.items():
            self.assertEqual(check.call_args.args[0][name], sha(data))

    def test_a_bundle_may_change_a_lesson_page_only_inside_the_source_element(self):
        offline = b'<div id="release-sources"><p>Offline links</p></div>'
        for page in (home().replace(placeholder(), offline).replace(b'home A', b'home X'),
                     home().replace(placeholder(), offline + b'<script>x</script>'),
                     home().replace(placeholder(), b'<div id="release-sources"><div>x</div></div>'),
                     home().replace(placeholder(), b'<div id="release-sources" hidden>x</div>'),
                     home().replace(placeholder(), b'<div class="release-sources">x</div>'),
                     b'other'):
            subprocess.run(['rm', '-rf', '.work'], check=True)
            self.fake = Fake()
            self.refuse(bundle(web={**LESSONS, **runtime(), 'index.html': page}),
                        'Lesson differs from site/ at the release revision: index.html')

    def test_restore_deploys_the_reviewed_page_whatever_the_filled_element_holds(self):
        """Shared's stage refuses these. If one got past it, the site would still get the reviewed page."""
        reviewed = chapter() + b'<p><a href="../../LICENSE.txt">MIT</a></p>'
        name, pin_ = 'chapters/one/index.html', sha(reviewed)
        hidden = placeholder(b'../../')
        bodies = (b'', b'<script type="module" src="../../review/x.mjs"></script>',
                  b'<meta http-equiv="refresh" content="0;url=https://example.invalid/">',
                  b'<a href="https://example.invalid/s.tar">s</a> 1 bytes. SHA-256 <code>' + b'a'*64 + b'</code>',
                  b'<DIV>x</DIV>', b'</footer><main><h1>Injected</h1></main><footer>', b'<!-- ',
                  b'<iframe src="https://example.invalid/"></iframe>', b'<template><p>x</p></template>',
                  b'<link rel="stylesheet" href="https://example.invalid/x.css">', b'<p onclick="x()">x</p>',
                  b'<p hidden>x</p>', b'<p>x')
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            (site/name).parent.mkdir(parents=True)
            for body in bodies:
                page = reviewed.replace(hidden, b'<div id="release-sources">' + body + b'</div>')
                (site/name).write_bytes(page)
                expected = {name: sha(page)}
                with self.subTest(body=body):
                    try:
                        release.restore(site, expected, {name: pin_}, lambda _: reviewed)
                    except ValueError:
                        continue
                    self.assertEqual((site/name).read_bytes(), reviewed)
                    self.assertEqual(expected, {name: pin_})

    def test_a_new_release_needs_the_source_element_on_every_lesson_page(self):
        try:
            for name, page, message in (
                    ('site/index.html', home().replace(placeholder(), b''), 'site/index.html has no'),
                    ('site/chapters/one/index.html', b'<main>chapter</main>', 'site/chapters/one/index.html has no'),
                    ('site/chapters/one/lesson-1/index.html', b'<main>lesson</main>', 'site/chapters/one/lesson-1/index.html has no'),
                    ('site/index.html', home() + placeholder(), 'Unexpected release source element in index.html'),
                    ('site/index.html', home().replace(b'<p><a', b'<div><p><a'), 'Unexpected release source element')):
                git('reset', '-q', '--hard', self.main)
                revision = commit({**{'site/'+n: d for n, d in LESSONS.items()}, name: page}, 'No element')
                self.env['GITHUB_SHA'] = revision
                self.fake = Fake()
                self.fake.head = revision
                web = {**LESSONS, **runtime(), name.removeprefix('site/'): page}
                self.fake.publish('v0.1.0-rc.7', revision, bundle(web=web))
                self.assertBlocked(self.plan(), 'Not deploying v0.1.0-rc.7: ' + message)
                with self.assertRaisesRegex(ValueError, message):
                    self.stage()
                self.assertRegex(self.verdict('refused'), message)
                subprocess.run(['rm', '-rf', '.work'], check=True)
        finally:
            git('reset', '-q', '--hard', self.main)

    def test_live_check_of_a_release_from_before_the_source_element_expects_its_pages_unchanged(self):
        try:
            old = {**LESSONS, 'index.html': home().replace(placeholder(), b''),
                   'chapters/one/index.html': b'<main>chapter</main>', 'chapters/one/lesson-1/index.html': b'<main>lesson</main>'}
            revision = commit({'site/'+n: d for n, d in old.items()}, 'Before the element')
            self.fake.publish('v0.1.0-rc.7', revision, bundle(web={**old, **runtime()}))
            self.fake.marker = release.marker(self.expected_release())
            with patch.object(release, 'check_live') as check, patch('builtins.print'):
                self.hosted()
            expected = check.call_args.args[0]
            for name, data in old.items():
                self.assertEqual(expected[name], sha(data))
        finally:
            git('reset', '-q', '--hard', self.main)

    # Live check

    def hosted(self, tag='v0.1.0-rc.7'):
        return release.hosted({**self.env, 'TAG': tag})

    def test_hosted_checks_every_file_of_the_release_that_should_be_live(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        with patch.object(release, 'check_live') as check, patch('builtins.print') as out:
            self.hosted()
        # Already live: no wait.
        self.assertEqual(sum(call.args[0] for call in release.time.sleep.call_args_list), 0)
        expected = check.call_args.args[0]
        self.assertEqual(expected['release.json'], sha(self.fake.marker))
        self.assertEqual(expected['course.css'], sha(LESSONS['course.css']))
        # The live pages carry the source links that the deployment wrote.
        self.stage()
        for name in ('index.html', 'chapters/one/index.html', 'chapters/one/lesson-1/index.html'):
            self.assertEqual(expected[name], sha((release.STAGE/name).read_bytes()))
        self.assertEqual(out.call_args.args, (self.released,))

    def test_hosted_fails_when_the_wrong_site_is_live(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with patch.object(release, 'check_live') as check:
            with self.assertRaisesRegex(ValueError, 'not the release that should be live'):
                self.hosted()
            check.assert_not_called()
            self.fake.marker = release.marker(self.expected_release())
            url = release.DOWNLOAD+'v0.1.0-rc.7/c-foundry-offline.tar'
            good, self.fake.urls[url] = self.fake.urls[url], b'changed'
            with self.assertRaisesRegex(ValueError, 'release pin'):
                self.hosted()
            self.fake.urls[url] = good
            self.fake.attested[sha(good)] = {'f'*40}
            with self.assertRaisesRegex(release.Unattested, 'c-foundry-offline.tar'):
                self.hosted()
            check.assert_not_called()

    def test_hosted_waits_minutes_for_pages_to_serve_the_new_release(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        served = release.marker(self.expected_release())
        self.fake.home = b'not yet recognised'
        waited = []

        def sleep(seconds):
            waited.append(seconds)
            # Pages serves the release after about five minutes.
            if sum(waited) >= 300:
                self.fake.marker = served
        with patch.object(release.time, 'sleep', side_effect=sleep), patch.object(release, 'check_live'), \
                patch('builtins.print'):
            self.hosted()
        self.assertGreaterEqual(sum(waited), 300)
        self.assertEqual(waited, sorted(waited))
        self.assertGreaterEqual(sum(release.WAITS), 600)
        self.fake.marker = None
        with patch.object(release.time, 'sleep') as sleep, patch.object(release, 'check_live') as check:
            with self.assertRaisesRegex(ValueError, r'not the release that should be live \(Unrecognised live site\)'):
                self.hosted()
        self.assertEqual(sum(call.args[0] for call in sleep.call_args_list), sum(release.WAITS))
        check.assert_not_called()

    def test_hosted_needs_a_pipeline_release(self):
        for tag in ('', '../x'):
            with self.assertRaisesRegex(ValueError, 'No pipeline release'):
                self.hosted(tag)
        with self.assertRaisesRegex(ValueError, 'Not published'):
            self.hosted()
        self.fake.publish('v0.1.0-rc.7', self.released, manifest=False)
        with self.assertRaisesRegex(ValueError, 'Not a pipeline release'):
            self.hosted()


class Helpers(unittest.TestCase):
    def test_annotations_stay_on_one_line(self):
        out = io.StringIO()
        with redirect_stdout(out):
            release.annotate('error', 'a\nb 100%')
        self.assertEqual(out.getvalue(), '::error::a%0Ab 100%25\n')

    def test_versions_sort_as_semantic_versions(self):
        ordered = ['v0.1.0-alpha', 'v0.1.0-rc.1', 'v0.1.0-rc.2', 'v0.1.0-rc.9', 'v0.1.0-rc.10',
                   'v0.1.0-rc.10.1', 'v0.1.0-rc.a', 'v0.1.0', 'v0.1.1-rc.1', 'v0.2.0', 'v0.10.0', 'v1.0.0-rc.1']
        keys = [release.version(tag) for tag in ordered]
        self.assertTrue(all(keys))
        for low, high in zip(keys, keys[1:]):
            self.assertLess(low, high)
        self.assertEqual(sorted(ordered, key=release.version), ordered)
        for bad in ('0.1.0', 'v0.1', 'v01.1.0', 'v0.1.0-rc.07', 'v0.1.0-', 'v0.1.0-rc..1', 'v0.1.0+build',
                    'v0.1.0-rc.1 ', 'v0.1.0-r٣', 'v١.0.0', 'V0.1.0', '', None, 7, 'v' + '1'*70 + '.0.0'):
            self.assertIsNone(release.version(bad), bad)

    def test_missing_release_list_fails(self):
        with patch.object(release, 'api', return_value=None):
            with self.assertRaisesRegex(ValueError, 'Unexpected release list'):
                release.releases()

    def test_small_fetches_retry(self):
        with patch.object(release.subprocess, 'run') as run_:
            run_.return_value.stdout = b'{}200'
            self.assertEqual(release.get('https://example.invalid/x', 10), (200, b'{}'))
        command = run_.call_args.args[0]
        self.assertIn('--retry', command)
        self.assertIn('--retry-connrefused', command)

    def test_attestation_is_verified_for_shared_main_at_the_tagged_commit(self):
        ok = subprocess.CompletedProcess([], 0, '', '')
        bad = subprocess.CompletedProcess([], 1, '', '✗ Sigstore verification failed\n\n'
                                          'Error: verifying with issuer "sigstore.dev"\n')
        with patch.object(release.subprocess, 'run', return_value=ok) as run_, \
                patch.object(release.time, 'sleep') as sleep:
            release.attest(Path('/tmp/c-foundry-source.tar'), 'a'*40)
        # --cert-identity is an exact match. --signer-workflow would be a prefix regex.
        self.assertEqual(run_.call_args.args[0], [
            'gh', 'attestation', 'verify', '/tmp/c-foundry-source.tar',
            '--repo', 'snowch-labs/course-and-lab-shared',
            '--cert-identity',
            'https://github.com/snowch-labs/course-and-lab-shared/.github/workflows/release.yml@refs/heads/main',
            '--source-ref', 'refs/heads/main', '--source-digest', 'a'*40, '--deny-self-hosted-runners'])
        self.assertEqual(run_.call_count, 1)
        # One retry, then a verdict.
        with patch.object(release.subprocess, 'run', side_effect=[bad, ok]) as run_, \
                patch.object(release.time, 'sleep'):
            release.attest(Path('x.tar'), 'a'*40)
        with patch.object(release.subprocess, 'run', return_value=bad) as run_, \
                patch.object(release.time, 'sleep'):
            with self.assertRaisesRegex(release.Unattested, 'x.tar: Error: verifying with issuer'):
                release.attest(Path('x.tar'), 'a'*40)
        self.assertEqual(run_.call_count, 2)

    def test_only_a_definite_attestation_failure_is_unattested(self):
        """gh 2.89 prints these last lines when verification itself says no."""
        definite = (
            '✗ No attestations found for subject sha256:abc\n\nError: no attestations found',
            '✗ Sigstore verification failed\n\nError: verifying with issuer "sigstore.dev"',
            '✗ Policy verification failed\n\nError: expected SourceRepositoryDigest to be aaa, got bbb',
            '✗ Policy verification failed\n\nError: expected SourceRepositoryRef to be refs/heads/main, '
            'got refs/heads/evil')
        transient = (
            '✗ Loading attestations from GitHub API failed\n\nError: HTTP 503: Service Unavailable',
            '✗ Loading attestations from GitHub API failed\n\nError: Get "https://api.github.com/": '
            'dial tcp: lookup api.github.com: no such host',
            'error creating Sigstore verifier: no valid Sigstore verifiers could be initialized',
            '✗ Sigstore verification failed\n\nError: failed to choose verifier based on provided bundle '
            'issuer: public good verifier is not available (initialization may have failed)',
            '✗ Loading digest for x.tar failed\n\nError: open x.tar: no such file or directory',
            'Error: no attestations found\nsomething after it',
            # Errors the list does not name are not verdicts.
            'Error: no attestations were verified',
            'Error: expected the leaf certificate issuer to only have one organization',
            '', 'killed')
        for code, stderr, kind in ([(1, e, release.Unattested) for e in definite]
                                   + [(1, e, release.Transient) for e in transient]
                                   + [(2, definite[0], release.Transient), (-9, definite[1], release.Transient)]):
            result = subprocess.CompletedProcess([], code, '', stderr)
            with patch.object(release.subprocess, 'run', return_value=result), patch.object(release.time, 'sleep'):
                with self.assertRaises(kind, msg=(code, stderr)) as caught:
                    release.attest(Path('x.tar'), 'a'*40)
            self.assertIs(type(caught.exception), kind, (code, stderr))

    def test_gh_2_106_not_found_is_definite_for_this_file_only(self):
        """gh 2.106 on GitHub's runners reports a file with no provenance attestation as a 404."""
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'x.tar'
            path.write_bytes(b'bundle')
            query = 'predicate_type=https%3A%2F%2Fslsa.dev%2Fprovenance%2Fv1'
            url = ('https://api.github.com/repos/snowch-labs/course-and-lab-shared/attestations/sha256:{}'
                   '?per_page={}&{}')
            line = 'Error: HTTP 404: Not Found ({})'
            definite = [line.format(url.format(sha(b'bundle'), 30, query)),
                        line.format(url.format(sha(b'bundle'), 100, query))]
            transient = [line.format(url.format(sha(b'other'), 30, query)),
                         line.format(url.format(sha(b'bundle'), 30, 'predicate_type=https%3A%2F%2Fspdx.dev%2FDocument')),
                         line.format(url.format(sha(b'bundle'), 30, query).replace('snowch-labs/course-and-lab-shared',
                                                                                    'evil/repo')),
                         line.format(url.format(sha(b'bundle'), 30, query).replace('api.github.com', 'example.com')),
                         line.format(url.format(sha(b'bundle'), 30, query)) + ' after',
                         line.format(url.format(sha(b'bundle'), 30, query) + '&x=1'),
                         line.format(url.format(sha(b'bundle'), 0, query)),
                         'Error: HTTP 404: Not Found (https://api.github.com/repos/snowch-labs/course-and-lab-shared)',
                         'Error: HTTP 404: Not Found',
                         line.format(url.format(sha(b'bundle'), 30, query)).replace('404: Not Found', '403: Forbidden')]
            for code, stderr, kind in ([(1, d, release.Unattested) for d in definite]
                                       + [(1, t, release.Transient) for t in transient]
                                       + [(2, definite[0], release.Transient)]):
                result = subprocess.CompletedProcess([], code, '', '\u2717 Loading attestations from GitHub API '
                                                     'failed\n\n' + stderr + '\n')
                with patch.object(release.subprocess, 'run', return_value=result), \
                        patch.object(release, 'api', return_value=None), patch.object(release.time, 'sleep'):
                    with self.assertRaises(kind, msg=stderr) as caught:
                        release.attest(path, 'a'*40)
                self.assertIs(type(caught.exception), kind, stderr)

    def test_a_404_is_a_verdict_only_if_the_api_answers_404_again(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'x.tar'
            path.write_bytes(b'bundle')
            url = (f'https://api.github.com/repos/snowch-labs/course-and-lab-shared/attestations/sha256:'
                   f'{sha(b"bundle")}?per_page=30&predicate_type=https%3A%2F%2Fslsa.dev%2Fprovenance%2Fv1')
            result = subprocess.CompletedProcess([], 1, '', f'Error: HTTP 404: Not Found ({url})\n')
            failed = subprocess.CalledProcessError(1, ['gh'], '', 'gh: Server Error (HTTP 502)')
            for answer, kind in ((None, release.Unattested), (dict(attestations=[dict(bundle={})]), release.Transient),
                                 (dict(attestations=[]), release.Transient), ({}, release.Transient),
                                 (failed, release.Transient), (ValueError('bad JSON'), release.Transient),
                                 (OSError('no gh'), release.Transient)):
                again = dict(side_effect=answer) if isinstance(answer, Exception) else dict(return_value=answer)
                with patch.object(release.subprocess, 'run', return_value=result), \
                        patch.object(release, 'api', **again) as api, patch.object(release.time, 'sleep'):
                    with self.assertRaises(kind, msg=answer) as caught:
                        release.attest(path, 'a'*40)
                self.assertIs(type(caught.exception), kind, answer)
                # The same predicate-filtered lookup that plan uses.
                api.assert_called_once_with(f'repos/snowch-labs/course-and-lab-shared/attestations/sha256:'
                                            f'{sha(b"bundle")}?per_page=1'
                                            '&predicate_type=https%3A%2F%2Fslsa.dev%2Fprovenance%2Fv1')
        # A verdict from verification itself needs no second lookup.
        bad = subprocess.CompletedProcess([], 1, '', 'Error: no attestations found\n')
        with patch.object(release.subprocess, 'run', return_value=bad), \
                patch.object(release, 'api') as api, patch.object(release.time, 'sleep'):
            with self.assertRaises(release.Unattested):
                release.attest(Path('x.tar'), 'a'*40)
        api.assert_not_called()

    def test_existing_attestation_is_looked_up_by_digest(self):
        asset_ = dict(name='x.tar', sha256='b'*64)
        for found in (None, {}, dict(attestations=[]), []):
            with patch.object(release, 'api', return_value=found) as api:
                with self.assertRaisesRegex(release.Skip, 'No provenance attestation for x.tar'):
                    release.attested(asset_)
        self.assertEqual(api.call_args.args[0],
                         f'repos/snowch-labs/course-and-lab-shared/attestations/sha256:{"b"*64}?per_page=1'
                         '&predicate_type=https%3A%2F%2Fslsa.dev%2Fprovenance%2Fv1')
        with patch.object(release, 'api', return_value=dict(attestations=[{}])):
            release.attested(asset_)

    def test_api_returns_none_for_404_only(self):
        missing = subprocess.CompletedProcess([], 1, '{"message": "Not Found"}', 'gh: Not Found (HTTP 404)\n')
        failed = subprocess.CompletedProcess([], 1, '', 'gh: Server Error (HTTP 502)\n')
        with patch.object(release.subprocess, 'run', return_value=missing):
            self.assertIsNone(release.api('repos/x/y'))
        with patch.object(release.subprocess, 'run', return_value=failed):
            with self.assertRaises(subprocess.CalledProcessError):
                release.api('repos/x/y')


WORKFLOWS = Path(release.__file__).resolve().parent/'.github/workflows'


def workflow(name):
    return yaml.safe_load((WORKFLOWS/name).read_text())


def steps(flow):
    return [(job, step) for job, spec in flow['jobs'].items() for step in spec.get('steps', [])]


class Workflow(unittest.TestCase):
    """The deployment rules that live in release.yml rather than in release.py."""

    def setUp(self):
        self.flow = workflow('release.yml')
        self.jobs = self.flow['jobs']

    def test_pages_deploys_only_after_a_successful_stage(self):
        pages = self.jobs['pages']
        self.assertEqual(pages['needs'], 'stage')
        # Without a status function GitHub adds success(): every needed job must have passed.
        self.assertNotRegex(pages['if'], r'always\(|failure\(|cancelled\(')
        self.assertEqual(self.jobs['stage']['if'], "needs.plan.outputs.deploy == 'true'")

    def test_only_pages_can_write_and_nothing_writes_contents(self):
        self.assertEqual(self.flow['permissions'], dict(contents='read'))
        attestations = dict(contents='read', attestations='read')
        expected = dict(plan=dict(attestations, actions='read'), stage=attestations, hosted=attestations,
                        pages=dict(contents='read', pages='write', **{'id-token': 'write'}))
        for name, job in self.jobs.items():
            self.assertEqual(job.get('permissions'), expected.get(name), name)
        for name in ('release.yml', 'verify.yml'):
            self.assertNotRegex((WORKFLOWS/name).read_text(), r'contents:\s*write')

    def test_stage_saves_its_verdict_where_plan_reads_it(self):
        plan = self.jobs['plan']
        self.assertEqual(len(plan['steps']), 2)
        for name in ('deploy', 'blocked', 'urgent', 'fail', 'tag', 'pair', 'verified', 'live', 'legacy'):
            self.assertEqual(plan['outputs'][name], '${{ steps.plan.outputs.%s }}' % name)
        stage = self.jobs['stage']['steps']
        run = next(s for s in stage if 'release.py stage' in s.get('run', ''))
        self.assertEqual(run['env']['PAIR'], '${{ needs.plan.outputs.pair }}')
        saves = {s['with']['key']: s for s in stage if s.get('uses', '').startswith('actions/cache/save@')}
        self.assertEqual(saves.keys(), {'refused-${{ needs.plan.outputs.pair }}-${{ github.sha }}',
                                        'unattested-${{ needs.plan.outputs.pair }}-${{ github.sha }}',
                                        'verified-${{ needs.plan.outputs.pair }}'})
        for key, save in saves.items():
            kind = key.split('-')[0]
            self.assertEqual(save['with']['path'], str(release.VERDICT))
            self.assertLess(stage.index(run), stage.index(save))
            self.assertEqual(save['if'], "needs.plan.outputs.verified != 'true'" if kind == 'verified' else
                             f"failure() && hashFiles('.work/verdict/{kind}') != ''")
        # The verified verdict is saved only after stage passed: no status function means success().
        upload = next(s for s in stage if s.get('uses', '').startswith('actions/upload-pages-artifact@'))
        self.assertEqual(stage.index(upload), len(stage) - 1)

    def test_plan_decides_which_runs_fail(self):
        blocked = self.jobs['blocked']
        self.assertEqual(blocked['if'], "needs.plan.outputs.fail == 'true'")
        self.assertEqual(self.jobs['plan']['outputs']['fail'], '${{ steps.plan.outputs.fail }}')
        self.assertIn('exit 1', blocked['steps'][-1]['run'])
        # release.py knows the weekly run by the schedule that started it.
        plan = next(s for s in self.jobs['plan']['steps'] if s.get('id') == 'plan')
        self.assertEqual(plan['env']['SCHEDULE'], '${{ github.event.schedule }}')
        self.assertIn(dict(cron=release.WEEKLY), self.flow[True]['schedule'])
        self.assertIn(f"github.event.schedule == '{release.WEEKLY}'", self.jobs['hosted']['if'])
        for name in ('stage', 'pages', 'hosted', 'legacy'):
            self.assertNotIn('blocked', str(self.jobs[name].get('needs')), name)

    def test_both_pages_jobs_check_the_head_of_main_last_and_share_one_queue(self):
        verify = workflow('verify.yml')
        self.assertNotIn('concurrency', self.flow)
        for flow, guard in ((self.flow, 'python3 -B release.py deploying'),
                            (verify, 'python3 -B release.py manual')):
            pages = flow['jobs']['pages']
            self.assertEqual(pages['concurrency'], {'group': 'c-foundry-pages', 'cancel-in-progress': False})
            self.assertEqual(pages['environment']['name'], 'github-pages')
            names = [s.get('uses', '').split('@')[0] or s.get('run') for s in pages['steps']]
            self.assertEqual(names, ['actions/checkout', guard, 'actions/deploy-pages'])
            self.assertEqual(pages['steps'][1]['env'], {'GH_TOKEN': '${{ github.token }}'})
            self.assertFalse(pages['steps'][0]['with']['persist-credentials'])
        # Only Pages jobs queue. Plan, the failure signal and the checks never wait or cancel.
        for flow in (self.flow, verify):
            for name, job in flow['jobs'].items():
                self.assertEqual('concurrency' in job, name == 'pages', name)
        self.assertNotIn('cancel-in-progress: true', (WORKFLOWS/'release.yml').read_text())
        # A manual deployment needs the same run and branch rules as before.
        self.assertIn("inputs.deploy && inputs.rc6 && github.ref == 'refs/heads/main'", verify['jobs']['pages']['if'])

    def test_legacy_checks_run_until_a_release_is_deployed(self):
        condition = ' '.join(self.jobs['legacy']['if'].split())
        self.assertIn("needs.plan.outputs.legacy != '' && needs.plan.outputs.legacy != 'plain' && "
                      "needs.plan.outputs.deploy != 'true'", condition)

    def test_token_reaches_release_py_only(self):
        self.assertNotIn('env', self.flow)
        for flow in (self.flow, workflow('verify.yml')):
            for job, spec in flow['jobs'].items():
                self.assertNotIn('GH_TOKEN', str(spec.get('env')), job)
                for step in spec.get('steps', []):
                    if 'GH_TOKEN' in str(step.get('env')):
                        commands = [line.strip() for line in step['run'].splitlines()]
                        self.assertTrue(all(c in ('set -eu', '') or 'release.py ' in c or c.startswith('echo ')
                                            for c in commands), (job, step['run']))
                        self.assertNotRegex(step['run'], r'\b(node|npm|npx|bash|tests/)')
        browser = self.jobs['hosted']['steps'][-1]
        self.assertIn('release-browser.cjs', browser['run'])
        self.assertNotIn('GH_TOKEN', str(browser.get('env')))

    def test_missing_browser_check_is_a_visible_gap(self):
        run = self.jobs['hosted']['steps'][-1]['run']
        self.assertIn('::warning::', run)
        self.assertIn('>> "$GITHUB_STEP_SUMMARY"', run)

    def test_actions_are_pinned_and_run_blocks_take_no_expressions(self):
        for name in ('release.yml', 'verify.yml'):
            for job, step in steps(workflow(name)):
                if 'uses' in step:
                    self.assertRegex(step['uses'], r'^[\w.-]+/[\w./-]+@[0-9a-f]{40}$', (name, job))
                if 'run' in step:
                    self.assertNotIn('${{', step['run'], (name, job))


class Legacy(unittest.TestCase):
    def test_only_the_known_rc4_and_rc6_pages_are_legacy(self):
        import rc6_release
        self.assertEqual(release.LEGACY[rc6_release.HOME], 'rc6')
        self.assertEqual(sorted(release.LEGACY.values()), ['rc4', 'rc6'])


if __name__ == '__main__':
    unittest.main()
