"""Release pipeline checks with a fixture repository, fake API and fake downloads."""
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import release

HOME = b'legacy RC.4 home page'
MAIN = '2026-12-20T00:00:00Z'


def sha(data):
    return sha256(data).hexdigest()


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


LESSONS = {'index.html': b'home A', 'course.css': b'css',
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


def asset(tag, name, data):
    return dict(name=name, size=len(data), digest='sha256:'+sha(data), state='uploaded',
                browser_download_url=release.DOWNLOAD+tag+'/'+name)


class Fake:
    """Stands in for the GitHub API, raw manifests, Pages and release downloads."""

    def __init__(self, home=HOME):
        self.rows, self.manifests, self.urls = [], {}, {}
        self.marker, self.home, self.mirror, self.mirror_status = None, home, b'base', '200'
        self.downloads = []

    def publish(self, tag, revision, pair=None, published=MAIN, manifest=True, repository=release.REPO):
        source, offline = pair or bundle()
        names = ('c-foundry-source.tar', 'c-foundry-offline.tar')
        self.rows.append(dict(tag_name=tag, draft=False, published_at=published,
                              assets=[asset(tag, names[0], source), asset(tag, names[1], offline)]))
        for name, data in zip(names, (source, offline)):
            self.urls[release.DOWNLOAD+tag+'/'+name] = data
        if manifest:
            self.manifests[tag] = dict(tag=tag, title='x', course=dict(
                repository=repository, revision=revision, harness='0'*40),
                assets=dict(source=names[0], offline=names[1]))
        return self.rows[-1]

    def api(self, path):
        return self.rows if path.endswith('page=1') else []

    def get(self, url, limit):
        if url.startswith(release.ROOT+release.MARKER+'?t='):
            return (200, self.marker) if self.marker is not None else (404, b'Not found')
        if url == release.ROOT:
            return 200, self.home
        for tag, m in self.manifests.items():
            if url == release.MANIFEST.format(tag):
                return 200, json.dumps(m).encode()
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

    def stage(self, tag='v0.1.0-rc.7'):
        return release.stage({**self.env, 'TAG': tag})

    def expected_release(self, tag='v0.1.0-rc.7'):
        return release.candidate(next(r for r in self.fake.rows if r['tag_name'] == tag))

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
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag'], values['legacy']), ('true', 'v0.1.0-rc.7', ''))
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
        self.assertEqual((release.STAGE/'index.html').read_bytes(), b'home A')

    def test_already_live_release_is_a_cheap_no_op(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag'], values['legacy']), ('false', 'v0.1.0-rc.7', ''))
        self.assertEqual(self.fake.downloads, [])

    def test_changed_asset_under_the_same_tag_redeploys(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        old = self.expected_release()
        old['assets']['offline']['sha256'] = '0'*64
        self.fake.marker = release.marker(old)
        self.assertEqual(release.plan(self.env)['deploy'], 'true')

    def test_newest_pipeline_release_wins_and_others_are_ignored(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('other', self.released, published='2026-12-22T00:00:00Z', repository='snowch-labs/x')
        self.fake.publish('notes', self.released, published='2026-12-23T00:00:00Z', manifest=False)
        self.fake.publish('v0.1.0-rc.9', self.released, published='2026-12-24T00:00:00Z')['draft'] = True
        self.fake.manifests['moved'] = dict(self.fake.manifests['v0.1.0-rc.8'], tag='v0.1.0-rc.8')
        self.fake.publish('moved', self.released, published='2026-12-25T00:00:00Z', manifest=False)
        self.assertEqual(release.plan(self.env)['tag'], 'v0.1.0-rc.8')

    def test_draft_is_never_a_candidate(self):
        row = self.fake.publish('v0.1.0-rc.7', self.released)
        row['draft'] = True
        self.assertIsNone(release.candidate(row))

    def test_release_from_a_revision_not_on_main_is_refused(self):
        for revision in (self.side, 'f'*40):
            self.fake = Fake()
            self.fake.publish('v0.1.0-rc.7', revision)
            with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
                with self.assertRaisesRegex(ValueError, 'not on main'):
                    release.plan(self.env)
                with self.assertRaisesRegex(ValueError, 'not on main'):
                    self.stage()
            self.assertEqual(self.fake.downloads, [])

    def test_live_release_that_disappeared_fails(self):
        self.fake.marker = b'{"tag": "v0.1.0-rc.7"}'
        with self.assertRaisesRegex(ValueError, 'no longer published'):
            release.plan(self.env)

    # Pin and rollback

    def test_pin_holds_an_older_release_and_rejects_bad_values(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        self.fake.publish('v0.1.0-rc.4', self.released, published='2026-12-19T00:00:00Z', manifest=False)
        Path('release.pin').write_text('v0.1.0-rc.7\n')
        self.assertEqual(release.plan(self.env)['tag'], 'v0.1.0-rc.7')
        Path('release.pin').write_text('v0.1.0-rc.4\n')
        with self.assertRaisesRegex(ValueError, 'Not a pipeline release'):
            release.plan(self.env)
        Path('release.pin').write_text('v9\n')
        with self.assertRaisesRegex(ValueError, 'No published release'):
            release.plan(self.env)
        for bad in ('', 'two words', '../x', '-x'):
            Path('release.pin').write_text(bad+'\n')
            with self.assertRaisesRegex(ValueError, 'release.pin'):
                release.pin()

    def test_off_deploys_nothing_and_keeps_checking_the_live_site(self):
        self.fake.publish('v0.1.0-rc.7', self.released, published='2026-12-20T00:00:00Z')
        self.fake.publish('v0.1.0-rc.8', self.released, published='2026-12-21T00:00:00Z')
        Path('release.pin').write_text('off\n')
        self.assertEqual(release.plan(self.env)['legacy'], 'rc4')
        self.fake.marker = release.marker(self.expected_release('v0.1.0-rc.7'))
        values = release.plan(self.env)
        self.assertEqual((values['deploy'], values['tag']), ('false', 'v0.1.0-rc.7'))

    # Release metadata

    def test_manifest_is_strict_for_this_course_only(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        good = self.fake.manifests['v0.1.0-rc.7']
        self.assertEqual(release.manifest('v0.1.0-rc.7')['revision'], self.released)
        self.assertIsNone(release.manifest('missing'))
        for ignored in (None, [], dict(good, tag='v1'), dict(good, course='x'),
                        dict(good, course=dict(good['course'], repository='snowch-labs/other'))):
            self.fake.manifests['v0.1.0-rc.7'] = ignored
            self.assertIsNone(release.manifest('v0.1.0-rc.7'))
        for revision in ('abc', None, 'F'*40):
            self.fake.manifests['v0.1.0-rc.7'] = dict(good, course=dict(good['course'], revision=revision))
            with self.assertRaisesRegex(ValueError, 'course revision'):
                release.manifest('v0.1.0-rc.7')
        for assets in (None, dict(source='a.tar'), dict(source='a.tar', offline='a.tar'),
                       dict(source='../a.tar', offline='b.tar'), dict(source='a.tar', offline=1)):
            self.fake.manifests['v0.1.0-rc.7'] = dict(good, assets=assets)
            with self.assertRaisesRegex(ValueError, 'asset names'):
                release.manifest('v0.1.0-rc.7')
        with patch.object(release, 'get', return_value=(500, b'')):
            with self.assertRaisesRegex(ValueError, 'Manifest unavailable'):
                release.manifest('v0.1.0-rc.7')
        for tag in ('../x', 'a/b', ''):
            with self.assertRaisesRegex(ValueError, 'Unexpected tag'):
                release.manifest(tag)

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
                with self.assertRaisesRegex(ValueError, message, msg=(key, value)):
                    release.candidate(broken)
        broken = json.loads(json.dumps(row))
        broken['assets'].append(asset('v0.1.0-rc.7', 'extra.tar', b'x'))
        with self.assertRaisesRegex(ValueError, 'differ from the manifest'):
            release.candidate(broken)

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
        for status, data in (('301', b'base'), ('200', b'bad!')):
            subprocess.run(['rm', '-rf', '.work'], check=True)
            self.fake = Fake()
            self.fake.mirror_status, self.fake.mirror = status, data
            with patch.multiple(release, api=self.fake.api, get=self.fake.get, download=self.fake.download):
                self.refuse(bundle(), 'Shared Pages source')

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

    def test_stage_requires_the_planned_release(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with self.assertRaisesRegex(ValueError, 'changed after planning'):
            self.stage('v0.1.0-rc.6')

    # Live check

    def test_hosted_checks_every_file_of_the_release_that_should_be_live(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        self.fake.marker = release.marker(self.expected_release())
        with patch.object(release, 'check_live') as check, patch('builtins.print') as out:
            release.hosted(self.env)
        expected = check.call_args.args[0]
        self.assertEqual(expected['release.json'], sha(self.fake.marker))
        self.assertEqual(expected['index.html'], sha(b'home A'))
        self.assertEqual(out.call_args.args, (self.released,))

    def test_hosted_fails_when_the_wrong_site_is_live(self):
        self.fake.publish('v0.1.0-rc.7', self.released)
        with patch.object(release, 'check_live') as check:
            with self.assertRaisesRegex(ValueError, 'not the release that should be live'):
                release.hosted(self.env)
            check.assert_not_called()
            self.fake.marker = release.marker(self.expected_release())
            self.fake.urls[release.DOWNLOAD+'v0.1.0-rc.7/c-foundry-offline.tar'] = b'changed'
            with self.assertRaisesRegex(ValueError, 'release pin'):
                release.hosted(self.env)
            check.assert_not_called()

    def test_hosted_needs_a_pipeline_release(self):
        with self.assertRaisesRegex(ValueError, 'No pipeline release'):
            release.hosted(self.env)



class Legacy(unittest.TestCase):
    def test_only_the_known_rc4_and_rc6_pages_are_legacy(self):
        import rc6_release
        self.assertEqual(release.LEGACY[rc6_release.HOME], 'rc6')
        self.assertEqual(sorted(release.LEGACY.values()), ['rc4', 'rc6'])


if __name__ == '__main__':
    unittest.main()
