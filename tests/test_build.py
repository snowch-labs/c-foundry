import hashlib
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build


class Verification(unittest.TestCase):
    def test_inventory_rejects_extra_changed_missing_and_linked_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for name in build.files(build.COURSE):
                (root/name).parent.mkdir(parents=True, exist_ok=True)
                (root/name).write_bytes((build.COURSE/name).read_bytes())
            with patch.object(build, 'COURSE', root):
                build.preflight()
                extra = root/'notes'
                extra.write_text('unreviewed')
                with self.assertRaises(ValueError):
                    build.preflight()
                extra.unlink()
                index = root/'index.html'
                index.write_text('changed')
                with self.assertRaises(ValueError):
                    build.preflight()
                index.unlink()
                with self.assertRaises(ValueError):
                    build.preflight()
                index.symlink_to(Path('site/index.html').resolve())
                with self.assertRaises(ValueError):
                    build.preflight()

    def test_course_licence_matches_shared_and_shipped_notice(self):
        build.preflight()
        expected = (build.SHARED/'LICENSE').read_bytes()
        self.assertEqual(Path('LICENSE').read_bytes(), expected)
        self.assertEqual((build.COURSE/'LICENSE.txt').read_bytes(), expected)
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for name in build.files(build.COURSE):
                (root/name).parent.mkdir(parents=True, exist_ok=True)
                (root/name).write_bytes((build.COURSE/name).read_bytes())
            (root/'LICENSE.txt').write_text('changed')
            with patch.object(build, 'COURSE', root):
                with self.assertRaisesRegex(ValueError, 'Shipped course licence'):
                    build.preflight()

    def test_every_html_page_requires_pinned_links(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'chapters/first-program').mkdir(parents=True)
            (root/'index.html').write_bytes((build.COURSE/'index.html').read_bytes())
            chapter = (build.COURSE/'chapters/first-program/index.html').read_text()
            # Each lesson repeats the links beside its controls, so change every copy.
            (root/'chapters/first-program/index.html').write_text(chapter.replace(f'href="{build.TAG}"', 'href="changed"'))
            with self.assertRaisesRegex(ValueError, 'chapters/first-program/index.html'):
                build.check_release_links(root)

    def test_sealed_check_uses_pins_without_git(self):
        with tempfile.TemporaryDirectory() as temp, \
                patch('build.subprocess.check_output', side_effect=AssertionError('git')), \
                patch.object(build, 'inventory', return_value='reviewed\n'):
            manifest = Path(temp)/'SHA256SUMS'
            manifest.write_text('reviewed\n')
            build.sealed(manifest)
            manifest.write_text('changed\n')
            with self.assertRaisesRegex(ValueError, 'after sealing'):
                build.sealed(manifest)
            manifest.write_text('reviewed\n')
            site = Path(temp)/'site'
            shutil.copytree(build.COURSE, site)
            (site/'index.html').write_text('changed')
            with patch.object(build, 'COURSE', site):
                with self.assertRaisesRegex(ValueError, 'Unreviewed lesson'):
                    build.sealed(manifest)

    def test_sealed_command_checks_the_site(self):
        # A copy without .work/web passes the pins and then fails on the missing site.
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            shutil.copytree(build.COURSE, root/build.COURSE)
            for name in ('build.py', 'course.sha256', 'shared.sha256', 'shell.sha256', 'LICENSE'):
                if Path(name).exists():
                    shutil.copy(name, root)
            (root/build.SHARED).parent.mkdir()
            (root/build.SHARED).symlink_to(build.SHARED.resolve())
            result = subprocess.run([sys.executable, '-B', 'build.py', 'sealed'], cwd=root,
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('ValueError: No built site at .work/web/c-foundry. Run build.py first', result.stderr)

    def test_shell_copies_must_match_shared(self):
        pinned = build.pins(Path('shell.sha256'))
        build.check_shell(pinned)
        with tempfile.TemporaryDirectory() as temp:
            site = Path(temp)/'site'
            shutil.copytree(build.COURSE, site)
            with patch.object(build, 'COURSE', site):
                (site/'shell/code-runner.mjs').write_text('changed')
                with self.assertRaisesRegex(ValueError, 'differs from the shared shell'):
                    build.check_shell(pinned)
                shutil.copy(build.SHARED/'platform/shell/src/code-runner.mjs', site/'shell/code-runner.mjs')
                build.check_shell(pinned)
                (site/'shell/extra.mjs').write_text('extra')
                with self.assertRaisesRegex(ValueError, 'differs from the shared shell'):
                    build.check_shell(pinned)
                (site/'shell/extra.mjs').unlink()
                (site/'shell/README.txt').unlink()
                with self.assertRaisesRegex(ValueError, 'Missing site/shell/README.txt'):
                    build.check_shell(pinned)
        with self.assertRaisesRegex(ValueError, 'Changed shared file'):
            build.check_shell({**pinned, 'platform/shell/src/config.mjs': '0'*64})
        with self.assertRaisesRegex(ValueError, 'Unexpected shell pin'):
            build.check_shell({'platform/shell/demo/app.mjs': '0'*64})

    def test_different_shared_revision_is_rejected(self):
        with patch.object(build, 'REV', '0'*40):
            with self.assertRaisesRegex(ValueError, 'shared revision'):
                build.preflight()

    def test_release_drift_is_rejected(self):
        with patch.object(build, 'VERSION', 'latest'):
            with self.assertRaisesRegex(ValueError, 'pinned assembler'):
                build.preflight()

    def test_duplicate_and_escaping_paths_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'inventory'
            for entries in ('abc  one\nabc  one\n', 'abc  ../outside\n','abc  /tmp/outside\n'):
                path.write_text(entries)
                with self.assertRaises(ValueError):
                    build.pins(path)

    def test_live_check_requires_release_page(self):
        failure = subprocess.CalledProcessError(22, 'curl')
        with patch('build.subprocess.run', side_effect=failure) as run:
            with self.assertRaises(subprocess.CalledProcessError):
                build.assemble(live=True)
            run.assert_called_once()
            self.assertEqual(run.call_args.args[0][-1], build.BASE+'/releases/tag/'+build.VERSION)

    def test_live_assembly_cannot_use_a_warm_cache(self):
        def offline(command, *, check):
            self.assertTrue(check)
            if command[0] == 'curl':
                return
            fresh = Path(command[-1])
            self.assertNotEqual(fresh.resolve(), build.CACHE.resolve())
            self.assertEqual(list(fresh.iterdir()), [])
            raise subprocess.CalledProcessError(1, command)

        with patch('build.subprocess.run', side_effect=offline):
            with self.assertRaises(subprocess.CalledProcessError):
                build.assemble(live=True)

    def test_shared_downloader_rejects_truncation_and_same_length_corruption(self):
        build.preflight()
        shared = runpy.run_path(str(build.SHARED/'pages/rc4.py'))
        self.assertEqual(shared['FILES'][build.SOURCE], (816824320, build.SOURCE_SHA))
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            pin = (4, hashlib.sha256(b'good').hexdigest())
            with patch.dict(shared['FILES'], {build.SOURCE: pin}):
                for bad in (b'goo', b'evil'):
                    (root/build.SOURCE).write_bytes(bad)
                    with self.assertRaisesRegex(ValueError, 'Wrong rc.4 archive'):
                        shared['fetch'](root, build.SOURCE)

    def test_pages_rejects_redirect_even_with_matching_body(self):
        with patch('build.subprocess.run', return_value=subprocess.CompletedProcess([], 0, '302')) as run:
            with self.assertRaisesRegex(ValueError, 'redirected'):
                build.check_pages()
            command = run.call_args.args[0]
            self.assertEqual(command[-1], 'https://snowch-labs.github.io'+build.SHARED_PATH)
            self.assertNotIn('-L', command)

    def test_pages_rejects_truncation_corruption_and_wrong_tar(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'source.gz'
            good = build.gzip.compress(b'tar')
            with patch.multiple(build, GZIP_SIZE=len(good), GZIP_SHA=hashlib.sha256(good).hexdigest()):
                for data in (good[:-1], good[:-1]+b'x', good):
                    path.write_bytes(data)
                    with self.assertRaises(ValueError):
                        build.check_gzip(path)
                with patch.object(build, 'SOURCE_SHA', hashlib.sha256(b'tar').hexdigest()):
                    build.check_gzip(path)

    def test_runtime_index_requires_reviewed_input(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'SHA256SUMS').write_text('unexpected')
            with self.assertRaisesRegex(ValueError, 'upstream inventory'):
                build.adapt_index(root)
