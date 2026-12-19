"""Release pipeline checks with a fixture repository, fake API and fake downloads."""
from contextlib import redirect_stdout
from datetime import datetime, timedelta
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


def sha(data):
    return sha256(data).hexdigest()


def shared(tag):
    """The fake shared commit that a tag names."""
    return sha1(tag.encode()).hexdigest()


def shift(stamp, minutes):
    moved = datetime.fromisoformat(stamp) + timedelta(minutes=minutes)
    return moved.strftime('%Y-%m-%dT%H:%M:%SZ')


def home(*tags):
    links = b''.join(b'<a href="%s%s/c-foundry-source.tar">Source</a>' % (release.DOWNLOAD.encode(), t.encode())
                     for t in tags)
    return b'<main>home A</main>' + links + WARNING


def run(commit, published, **changes):
    """A successful shared release run that published at the given time."""
    return dict(dict(path=release.WORKFLOW, head_sha=commit, head_branch='main', event='workflow_run',
                     status='completed', conclusion='success', repository=dict(full_name=release.SHARED),
                     head_repository=dict(full_name=release.SHARED),
                     created_at=shift(published, -10), updated_at=shift(published, 10)), **changes)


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


LESSONS = {'index.html': home('v0.1.0-rc.7', 'v0.1.0-rc.8'), 'course.css': b'css',
           'chapters/one/lesson.mjs': b'lesson'}
BASE = 'course-and-lab-shared/linux/base.tar.gz'


def bundle(web=None, supplement=None, rows=None, embedded=None, mirror=b'base', extra_rows=''):
    """Build a source and offline pair in the RC.6 layout."""
    web = dict({**LESSONS, 'linux/site/runtime.bin': b'guest'} if web is None else web)
    supplement = {'review/extra-source.tar': b'supplement'} if supplement is None else supplement
    source = tar({BASE: mirror, **{'c-foundry/'+n: d for n, d in supplement.items()}})
    if rows is None:
        listed = {**{'c-foundry/'+n: d for n, d in {**web, **supplement}.items()}, BASE: b'base'}
        rows = ''.join(f'{sha(d)}  {n}\n' for n, d in sorted(listed.items())) + extra_rows
    members = {'SHA256SUMS': rows.encode(), 'source.tar': source if embedded is None else embedded}
    members.update({'web/c-foundry/'+n: d for n, d in web.items()})
    return source, tar(members)


def asset(tag, name, data, created=MAIN):
    return dict(name=name, size=len(data), digest='sha256:'+sha(data), state='uploaded',
                browser_download_url=release.DOWNLOAD+tag+'/'+name, created_at=created)


class Fake:
    """Stands in for the GitHub API, raw manifests, Pages and release downloads."""

    def __init__(self, home=HOME):
        self.rows, self.manifests, self.urls = [], {}, {}
        self.tags, self.annotated, self.status, self.runs = {}, {}, {}, {}
        self.marker, self.home, self.mirror, self.mirror_status = None, home, b'base', '200'
        self.downloads = []

    def publish(self, tag, revision, pair=None, published=MAIN, manifest=True, repository=release.REPO):
        """Publish as the shared release workflow does, from a commit on shared main."""
        source, offline = pair or bundle()
        commit = shared(tag)
        names = ('c-foundry-source.tar', 'c-foundry-offline.tar')
        self.rows.append(dict(tag_name=tag, draft=False, published_at=published, target_commitish=commit,
                              author=dict(login=release.BOT),
                              assets=[asset(tag, n, d, shift(published, -1))
                                      for n, d in zip(names, (source, offline))]))
        for name, data in zip(names, (source, offline)):
            self.urls[release.DOWNLOAD+tag+'/'+name] = data
        self.tags[tag] = dict(ref='refs/tags/'+tag, object=dict(type='commit', sha=commit))
        self.status[commit] = 'ahead'
        self.runs[commit] = [run(commit, published)]
        if manifest:
            self.manifests[commit] = dict(tag=tag, title='x', course=dict(
                repository=repository, revision=revision),
                assets=dict(source=names[0], offline=names[1]))
        return self.rows[-1]

    def api(self, path):
        base = f'repos/{release.SHARED}/'
        assert path.startswith(base), path
        path = path[len(base):]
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
        workflow, query = path.split('?')
        assert workflow == 'actions/workflows/release.yml/runs', workflow
        query = dict(parse_qsl(query))
        assert (query['branch'], query['status']) == ('main', 'success'), query
        # Return every run for the commit. The code must check each field itself.
        return dict(total_count=1, workflow_runs=self.runs.get(query['head_sha'], []))

    def get(self, url, limit):
        if url.startswith(release.ROOT+release.MARKER+'?t='):
            return (200, self.marker) if self.marker is not None else (404, b'Not found')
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
        for name in ('api', 'get', 'download'):
            patcher = patch.object(release, name, getattr(self.fake, name))
            patcher.start()
            self.addCleanup(patcher.stop)
        for patcher in (patch.object(release.time, 'sleep'),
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
        return release.stage({**self.env, 'TAG': tag})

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
        self.fake.marker = b'[]'
        with self.assertRaisesRegex(ValueError, 'Unexpected live marker'):
            release.plan(self.env)
        self.fake.marker = None
        with patch.object(release, 'get', return_value=(500, b'')):
            with self.assertRaisesRegex(ValueError, 'Live marker unavailable'):
                release.live()

    def test_new_release_is_planned_then_staged(self):
        self.fake.publish('v0.1.0-rc.4', self.released, manifest=False, published='2026-12-18T00:00:00Z')
        self.fake.publish('v0.1.0-rc.7', self.released)
        values = self.plan()
        # RC.4 stays live, and checked, until the release is actually deployed.
        self.assertEqual((values['deploy'], values['tag'], values['legacy']), ('true', 'v0.1.0-rc.7', 'rc4'))
        self.assertEqual((values['blocked'], values['live'], self.annotations), ('false', '', []))
        offline = self.expected_release()['assets']['offline']['sha256']
        self.assertEqual(values['key'], f'refused-v0.1.0-rc.7-{offline}-{self.main}')
        self.assertEqual(self.fake.downloads, [])
        self.stage()
        staged = release.build.files(release.STAGE)
        self.assertEqual(json.loads((release.STAGE/'release.json').read_bytes()), self.expected_release())
        for name, data in LESSONS.items():
            self.assertEqual(staged[name], sha(data))
        self.assertEqual(staged['review/extra-source.tar'], sha(b'supplement'))
        self.assertFalse(release.REFUSED.exists())

    def test_main_ahead_of_the_release_still_deploys_the_release(self):
        self.assertNotEqual(Path('site/index.html').read_bytes(), LESSONS['index.html'])
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.stage()
        self.assertEqual((release.STAGE/'index.html').read_bytes(), LESSONS['index.html'])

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

    def test_live_release_that_became_invalid_needs_a_person(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        self.fake.status[shared('v0.1.0-rc.7')] = 'diverged'
        self.assertBlocked(self.plan(), 'v0.1.0-rc.7 cannot be used: Tag commit is not on shared main')
        self.fake.status[shared('v0.1.0-rc.7')] = 'ahead'
        del self.fake.manifests[shared('v0.1.0-rc.7')]
        self.assertBlocked(self.plan(), 'no longer a pipeline release')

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
        self.fake.marker = b'{"tag": "v0.1.0-rc.7"}'
        self.assertBlocked(self.plan(), 'no longer published')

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
        self.row('v0.1.0-rc.7')['author'] = dict(login='someone')
        Path('release.pin').write_text('v0.1.0-rc.7\n')
        self.assertBlocked(self.plan(), 'v0.1.0-rc.7 cannot be used: Not published by')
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

    # Provenance: only the shared release workflow, on shared main, counts

    def assertSkipped(self, message):
        with self.assertRaisesRegex(release.Skip, message):
            self.expected_release()

    def test_release_must_be_published_by_the_workflow_from_the_tagged_commit(self):
        row = self.fake.publish('v0.1.0-rc.7', self.released)
        for author in (dict(login='maintainer'), None, {}):
            row['author'] = author
            self.assertSkipped('Not published by the shared release workflow')
        row['author'] = dict(login=release.BOT)
        row['target_commitish'] = 'main'
        self.assertSkipped('Release target differs from its tag')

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

    def test_a_successful_shared_release_run_must_have_published_it(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        commit = shared('v0.1.0-rc.7')
        good = self.fake.runs[commit][0]
        for key, value in (('path', '.github/workflows/other.yml'), ('head_sha', 'f'*40),
                           ('head_branch', 'feature'), ('event', 'push'), ('status', 'in_progress'),
                           ('conclusion', 'failure'), ('repository', dict(full_name='fork/shared')),
                           ('head_repository', dict(full_name='fork/shared')), ('head_repository', None),
                           ('created_at', shift(MAIN, 1)), ('updated_at', shift(MAIN, -2))):
            self.fake.runs[commit] = [dict(good, **{key: value})]
            self.assertSkipped('No successful shared release run')
        self.fake.runs[commit] = []
        self.assertSkipped('No successful shared release run')
        # Any one matching run is enough.
        self.fake.runs[commit] = [dict(good, conclusion='failure'), good]
        self.assertIsNotNone(self.expected_release())

    def test_files_changed_after_the_run_do_not_count(self):
        row = self.fake.publish('v0.1.0-rc.7', self.released)
        row['assets'][1]['created_at'] = shift(MAIN, 11)
        self.assertSkipped('No successful shared release run')
        row['assets'][1]['created_at'] = shift(MAIN, -11)
        self.assertSkipped('No successful shared release run')
        row['assets'][1]['created_at'] = 'yesterday'
        self.assertSkipped('Unexpected time')

    def test_hand_published_release_from_a_branch_is_never_deployed(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        row = self.row()
        row['author'] = dict(login='maintainer')
        self.fake.status[shared('v0.1.0-rc.7')] = 'behind'
        self.fake.runs[shared('v0.1.0-rc.7')] = []
        values = self.plan()
        self.assertEqual((values['deploy'], values['blocked'], values['legacy']), ('false', 'false', 'rc4'))
        self.assertEqual(self.annotations, [('warning', 'Skipped shared release v0.1.0-rc.7: '
                                             'Not published by the shared release workflow')])
        with self.assertRaisesRegex(ValueError, 'changed after planning'):
            self.stage()
        self.assertEqual(self.fake.downloads, [])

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
        # Shared is still checking the public downloads: its run has not passed yet.
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-22T00:00:00Z')
        self.fake.runs[shared('v0.1.0-rc.9')][0].update(status='in_progress', conclusion=None)
        values = self.plan()
        self.assertEqual((values['deploy'], values['live']), ('false', 'v0.1.0-rc.7'))
        self.assertEqual([a[1].split(':')[0] for a in self.annotations],
                         ['Skipped shared release v0.1.0-rc.9', 'Skipped shared release v0.1.0-rc.8'])

    def test_broken_newer_release_falls_back_to_the_next_valid_one(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('bad tag', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-22T00:00:00Z')
        self.fake.manifests[shared('v0.1.0-rc.8')] = b'{not json'
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-23T00:00:00Z')
        self.fake.manifests[shared('v0.1.0-rc.9')]['course']['revision'] = 'abc'
        values = self.plan()
        self.assertEqual((values['deploy'], values['tag']), ('true', 'v0.1.0-rc.7'))
        self.assertEqual([level for level, _ in self.annotations], ['warning']*3)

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
        self.assertTrue((release.REFUSED/'reason.txt').exists())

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
        source = tar({'c-foundry/review/extra-source.tar': b'supplement'})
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
        self.assertFalse(release.REFUSED.exists())
        self.fake.marker = release.marker(self.expected_release())
        with patch.object(release, 'check_live') as check:
            with self.assertRaises(release.Transient):
                release.hosted({**self.env, 'TAG': 'v0.1.0-rc.7'})
            check.assert_not_called()

    # The home page offers this release's source and the warning (licence)

    def test_home_page_must_offer_this_release_source_and_the_warning(self):
        tag_page = f'https://github.com/{release.SHARED}/releases/tag/v0.1.0-rc.7'.encode()
        good = (b'<a href="' + tag_page + b'">Release</a>' + WARNING,
                home('v0.1.0-rc.7'))
        bad = {'must link to the source of v0.1.0-rc.7': (home('v0.1.0-rc.6'), home()),
               'must say: Use trusted code only': (home('v0.1.0-rc.7').replace(b'Use trusted', b'Use any'),),
               'must say: Keep secrets out': (home('v0.1.0-rc.7').replace(b'Keep secrets', b'Keep'),)}
        try:
            for page in good:
                Path('release.pin').write_text('latest\n')
                revision = commit({'site/index.html': page}, 'Home')
                self.fake = Fake()
                self.fake.publish('v0.1.0-rc.7', revision)
                with patch.multiple(release, api=self.fake.api, get=self.fake.get):
                    self.assertEqual(release.reviewed(self.expected_release())['index.html'], sha(page))
            for message, pages in bad.items():
                for page in pages:
                    revision = commit({'site/index.html': page}, 'Home')
                    self.env['GITHUB_SHA'] = revision
                    self.fake = Fake()
                    self.fake.publish('v0.1.0-rc.7', revision, bundle(web={**LESSONS, 'index.html': page}))
                    with patch.multiple(release, api=self.fake.api, get=self.fake.get,
                                        download=self.fake.download):
                        self.assertBlocked(self.plan(), 'Not deploying v0.1.0-rc.7: site/index.html ' + message)
                        subprocess.run(['rm', '-rf', '.work'], check=True)
                        with self.assertRaisesRegex(ValueError, message):
                            self.stage()
            Path('site/index.html').unlink()
            revision = commit({}, 'No home')
            self.fake = Fake()
            self.fake.publish('v0.1.0-rc.7', revision)
            with patch.multiple(release, api=self.fake.api, get=self.fake.get):
                with self.assertRaisesRegex(ValueError, 'No site/index.html'):
                    release.reviewed(self.expected_release())
        finally:
            git('reset', '-q', '--hard', self.main)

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
        self.assertFalse(release.REFUSED.exists())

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
        self.assertEqual((values['tag'], values['key'], values['legacy']), ('', '', 'rc4'))
        self.assertEqual(self.outputs()['blocked'], 'true')
        self.assertEqual(self.fake.downloads, [])
        # Nothing to deploy: the gates do not matter and nothing is reported.
        self.fake.marker = release.marker(self.expected_release())
        self.output.write_text('')
        values = self.plan({**self.env, 'GITHUB_REF_PROTECTED': 'false'})
        self.assertEqual((values['blocked'], self.annotations), ('false', []))

    def test_stage_requires_the_planned_release(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with self.assertRaisesRegex(ValueError, 'changed after planning'):
            self.stage('v0.1.0-rc.6')

    # Live check

    def hosted(self, tag='v0.1.0-rc.7'):
        return release.hosted({**self.env, 'TAG': tag})

    def test_hosted_checks_every_file_of_the_release_that_should_be_live(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        with patch.object(release, 'check_live') as check, patch('builtins.print') as out:
            self.hosted()
        expected = check.call_args.args[0]
        self.assertEqual(expected['release.json'], sha(self.fake.marker))
        self.assertEqual(expected['index.html'], sha(LESSONS['index.html']))
        self.assertEqual(out.call_args.args, (self.released,))

    def test_hosted_fails_when_the_wrong_site_is_live(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with patch.object(release, 'check_live') as check:
            with self.assertRaisesRegex(ValueError, 'not the release that should be live'):
                self.hosted()
            check.assert_not_called()
            self.fake.marker = release.marker(self.expected_release())
            self.fake.urls[release.DOWNLOAD+'v0.1.0-rc.7/c-foundry-offline.tar'] = b'changed'
            with self.assertRaisesRegex(ValueError, 'release pin'):
                self.hosted()
            self.fake.runs[shared('v0.1.0-rc.7')] = []
            with self.assertRaisesRegex(ValueError, 'No successful shared release run'):
                self.hosted()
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
        for name, job in self.jobs.items():
            expected = dict(pages='write', **{'id-token': 'write'}) if name == 'pages' else None
            self.assertEqual(job.get('permissions'), expected, name)
        for name in ('release.yml', 'verify.yml'):
            self.assertNotRegex((WORKFLOWS/name).read_text(), r'contents:\s*write')

    def test_a_cached_refusal_holds_the_deployment(self):
        plan = self.jobs['plan']
        lookup = next(s for s in plan['steps'] if s.get('id') == 'refused')
        self.assertEqual(lookup['if'], "steps.plan.outputs.deploy == 'true'")
        self.assertTrue(lookup['uses'].startswith('actions/cache/restore@'))
        self.assertEqual(lookup['with'], dict(key='${{ steps.plan.outputs.key }}', path='.work/refused',
                                              **{'lookup-only': True}))
        self.assertEqual(plan['outputs']['deploy'],
                         "${{ steps.plan.outputs.deploy == 'true' && steps.refused.outputs.cache-hit != 'true' }}")
        self.assertEqual(plan['outputs']['blocked'],
                         "${{ steps.plan.outputs.blocked == 'true' || steps.refused.outputs.cache-hit == 'true' }}")
        hold = plan['steps'][-1]
        self.assertEqual(hold['if'], "steps.refused.outputs.cache-hit == 'true'")
        self.assertIn('::error::', hold['run'])
        self.assertNotIn('exit', hold['run'])
        save = next(s for s in self.jobs['stage']['steps'] if s.get('uses', '').startswith('actions/cache/save@'))
        self.assertEqual(save['if'], "failure() && hashFiles('.work/refused/reason.txt') != ''")
        self.assertEqual(save['with'], dict(key='${{ needs.plan.outputs.key }}', path='.work/refused'))

    def test_blocked_runs_fail_except_on_a_schedule(self):
        blocked = self.jobs['blocked']
        self.assertEqual(blocked['if'], "needs.plan.outputs.blocked == 'true' && github.event_name != 'schedule'")
        self.assertIn('exit 1', blocked['steps'][-1]['run'])
        for name in ('stage', 'pages', 'hosted', 'legacy'):
            self.assertNotIn('blocked', str(self.jobs[name].get('needs')), name)

    def test_legacy_checks_run_until_a_release_is_deployed(self):
        self.assertIn("needs.plan.outputs.legacy != '' && needs.plan.outputs.deploy != 'true'",
                      self.jobs['legacy']['if'])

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
