import hashlib
from pathlib import Path, PurePosixPath
import tempfile
import unittest
from unittest.mock import patch

import build
import rc6_release as release

STATUS = release.status
MARKER = release.marker
RELEASE = dict(tag='v0.1.0-rc.7', commit='a'*40, revision='b'*40,
               assets=dict(source=dict(name='c-foundry-source.tar', size=1, sha256='c'*64),
                           offline=dict(name='c-foundry-offline.tar', size=2, sha256='d'*64)))

def sha(data):
    return hashlib.sha256(data).hexdigest()


class Release(unittest.TestCase):
    def setUp(self):
        # No live release module: the plain site or a legacy site.
        patcher = patch.object(release, 'status', return_value='404')
        self.status = patcher.start()
        self.addCleanup(patcher.stop)
        # No release.json either.
        patcher = patch.object(release, 'marker', return_value=None)
        self.marker = patcher.start()
        self.addCleanup(patcher.stop)

    def test_rc4_rollback_and_unknown_hosted_bytes(self):
        with patch('subprocess.check_output', return_value=Path('site/index.html').read_bytes()):
            self.assertEqual(release.current(), 'rc4')
        self.status.assert_called_once_with('linux/release.mjs')
        with patch('subprocess.check_output', return_value=b'unknown'):
            with self.assertRaisesRegex(ValueError, 'Unrecognised live lesson'):
                release.current()

    def test_a_pipeline_release_is_not_the_plain_site(self):
        # Same home page as this revision's plain build, plus the release module and release.json.
        for page in (Path('site/index.html').read_bytes(), b'a later reviewed home page'):
            with patch('subprocess.check_output', return_value=page):
                self.status.return_value, self.marker.return_value = '200', RELEASE
                self.assertEqual(release.current(), 'release')
        # Either file alone is not a pipeline release, and not the plain site either.
        with patch('subprocess.check_output', return_value=Path('site/index.html').read_bytes()):
            for module, marker, missing in (('200', None, 'is missing'), ('404', RELEASE, 'is present')):
                self.status.return_value, self.marker.return_value = module, marker
                with self.assertRaisesRegex(ValueError, f'linux/release.mjs answered {module}, but release.json '
                                                        + missing):
                    release.current()
        self.marker.return_value = None
        with patch('subprocess.check_output', return_value=Path('site/index.html').read_bytes()):
            for answer in ('500', '301', '000'):
                self.status.return_value = answer
                with self.assertRaisesRegex(ValueError, 'Cannot tell which site is live.*answered '+answer):
                    release.current()

    def test_weekly_check_leaves_a_pipeline_release_to_release_yml(self):
        import yaml
        flow = yaml.safe_load(Path('.github/workflows/verify.yml').read_text())
        run = flow['jobs']['hosted']['steps'][-1]['run']
        lines = [line.strip() for line in run.splitlines()]
        current = lines.index('revision=$(python3 -B rc6_release.py current)')
        expected = lines.index('if [[ "$GITHUB_EVENT_NAME" != schedule ]]; then test "$revision" = "$EXPECTED"; fi')
        skip = lines.index('if [[ "$revision" == release ]]; then')
        # A manual deployment must still find its own site. Only then is a pipeline release skipped.
        self.assertLess(current, expected)
        self.assertLess(expected, skip)
        self.assertEqual(lines[skip+4:skip+6], ['exit 0', 'fi'])
        self.assertIn('release.yml checks it', lines[skip+1])
        self.assertLess(skip, lines.index('npm ci --prefix .work/shared/templates/minimal-lab/tests --ignore-scripts '
                                          '--no-audit --no-fund'))

    def test_course_job_runs_the_browser_checks_on_the_pinned_runtime(self):
        import json
        import yaml
        flow = yaml.safe_load(Path('.github/workflows/verify.yml').read_text())
        steps = flow['jobs']['course']['steps']
        names = [step.get('name') for step in steps]
        download = steps[names.index("Download the pinned runtime's offline archive")]
        browser = steps[names.index('Exercise the course over HTTP with real Linux and GCC')]
        self.assertLess(names.index('Build the course site (lessons, shell copies and runtime.json)'), names.index(browser['name']))
        self.assertLess(names.index(download['name']), names.index(browser['name']))
        tag = json.loads(Path('runtime.json').read_text())['runtimes'][0]['tag']
        self.assertTrue(download['env']['ARCHIVE'].endswith('/releases/download/' + tag + '/' + tag + '-offline.tar'))
        self.assertRegex(download['env']['SHA256'], r'^[0-9a-f]{64}$')
        self.assertIn('sha256sum --strict -c -', download['run'])
        self.assertIn('RUNTIME_ROOT="$PWD/.work/runtime/' + tag + '"', browser['run'])
        self.assertEqual(browser['run'].splitlines()[-1], 'bash tests/check-browser.sh')
        script = Path('tests/check-browser.sh').read_text()
        self.assertIn('node tests/serve-runtime.cjs "$RUNTIME_ROOT" .work/web/c-foundry', script)
        self.assertIn('node tests/runtime-browser.cjs "$RUNTIME_ROOT"', script)
        # The v0.1 release-mode checks are gone with the release loader.
        self.assertNotIn('release-candidate', flow['jobs'])
        self.assertFalse(Path('tests/release-stub.cjs').exists())
        self.assertFalse(Path('tests/release-candidate.sh').exists())

    def test_supplement_carries_every_pin_file_build_py_reads(self):
        import re
        pins = set(re.findall(r"Path\('([\w.-]+\.sha256)'\)", Path('build.py').read_text()))
        self.assertTrue({'course.sha256', 'shared.sha256', 'shell.sha256'} <= pins, pins)
        packed = re.search(r"^for name in \(('README\.md'.*?)\):$", Path('experiments/rc6/static/source.py').read_text(), re.M)
        names = set(re.findall(r"'([^']+)'", packed.group(1)))
        self.assertLessEqual(pins | {'build.py'}, names)
        # The offline notes name the MIT text where each archive holds it.
        notes = Path('experiments/rc6/static/OFFLINE.md').read_text()
        self.assertIn('web/c-foundry/LICENSE.txt', notes)
        self.assertIn('supplement/course/site/LICENSE.txt', notes)
        self.assertIn('LICENSE.txt', Path('course.sha256').read_text().split())

    def test_hosted_browser_check_knows_the_original_rc4_page(self):
        import re
        script = Path('tests/browser.cjs').read_text()
        self.assertEqual(re.findall(r"^const ORIGINAL_RC4 = '([0-9a-f]{64})';$", script, re.M),
                         [release.RC4['index.html']])

    def test_marker_must_be_a_pipeline_release_marker(self):
        def served(body, code=b'200'):
            run = patch('subprocess.run')
            mock = run.start()
            self.addCleanup(run.stop)
            mock.return_value.stdout = body + code
            return mock
        import json
        run = served(json.dumps(RELEASE).encode())
        self.assertEqual(MARKER(), RELEASE)
        self.assertEqual(run.call_args.args[0][-1], 'https://snowch-labs.github.io/c-foundry/release.json')
        self.assertTrue(run.call_args.kwargs['check'])
        served(b'Not Found', b'404')
        self.assertIsNone(MARKER())
        bad = [b'{not json', b'[]', b'{}', json.dumps(dict(RELEASE, tag=7)).encode(),
               json.dumps(dict(RELEASE, assets=dict(source=RELEASE['assets']['source']))).encode(),
               json.dumps(dict(RELEASE, assets=dict(RELEASE['assets'], offline=dict(name='x')))).encode()]
        for body in bad:
            served(body)
            with self.assertRaisesRegex(ValueError, 'release.json is not a pipeline release marker', msg=body):
                MARKER()
        for code in (b'500', b'301', b'000'):
            served(b'', code)
            with self.assertRaisesRegex(ValueError, 'release.json answered '+code.decode()):
                MARKER()

    def test_status_asks_pages_for_the_live_file(self):
        with patch('subprocess.run') as run:
            run.return_value.stdout = '404'
            self.assertEqual(STATUS('linux/release.mjs'), '404')
        command = run.call_args.args[0]
        self.assertEqual(command[-1], 'https://snowch-labs.github.io/c-foundry/linux/release.mjs')
        self.assertNotIn('-f', command)
        self.assertTrue(run.call_args.kwargs['check'])

    def test_original_rc4_and_rc6_sites_stay_recognised(self):
        with patch.dict(release.RC4, {'index.html': sha(b'rc4 home')}):
            with patch('subprocess.check_output', return_value=b'rc4 home'):
                self.assertEqual(release.current(), 'rc4')
        with patch.object(release, 'HOME', sha(b'rc6 home')):
            with patch('subprocess.check_output', return_value=b'rc6 home'):
                self.status.return_value = '200'
                self.assertEqual(release.current(), 'rc6')

    def test_rc4_inventory_for_this_build_or_the_original_site(self):
        course = build.pins(Path('course.sha256'))
        runtime = {'linux/guest.mjs': 'a'*64, 'linux/site/SHA256SUMS': 'b'*64}
        rows = {**course, **runtime}
        order = lambda names: sorted(names, key=PurePosixPath)
        manifest = ''.join(rows[n]+'  '+n+'\n' for n in order(rows))
        with patch('subprocess.run') as run:
            self.assertEqual(release.rc4_inventory(manifest, course['index.html']), manifest)
            self.assertEqual(run.call_args.args[0], ['sha256sum', '--check', 'pages.sha256'])
        old = {'index.html': 'c'*64, 'chapters/first-program/lesson.mjs': 'd'*64}
        rows = {**runtime, **old}
        original = ''.join(rows[n]+'  '+n+'\n' for n in order(rows))
        with patch.dict(release.RC4, old, clear=True), \
                patch.object(release, 'RC4_INVENTORY', sha(original.encode())), \
                patch('subprocess.run', side_effect=AssertionError('pages.sha256 is for this build')):
            self.assertEqual(release.rc4_inventory(manifest, 'c'*64), original)
            changed = manifest.replace('a'*64, 'e'*64)
            with self.assertRaisesRegex(ValueError, 'RC.4 inventory'):
                release.rc4_inventory(changed, 'c'*64)
            with self.assertRaisesRegex(ValueError, 'Unrecognised'):
                release.rc4_inventory(manifest, 'f'*64)

    def test_archive_checks_size_and_digest_before_extraction(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp)/'offline.tar'
            with patch.dict(release.PINS, {'offline.tar': (hashlib.sha256(b'good').hexdigest(), 4)}):
                archive.write_bytes(b'good')
                release.verify_asset(archive)
                for value in (b'bad', b'evil', b'oversize'):
                    archive.write_bytes(value)
                    with self.assertRaises(ValueError):
                        release.verify_asset(archive)
