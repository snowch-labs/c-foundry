import re
import shutil
import subprocess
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

    def test_the_list_for_a_saved_copy_is_the_one_that_the_shell_makes(self):
        # A stale list would leave a learner's saved copy without a file.
        subprocess.run(['node', 'site/shell/course-files.mjs', 'site', '--add', 'runtime.json=runtime.json', '--check'],
                       check=True, capture_output=True)
        with patch.object(build, 'course_files', lambda: 'another list'), self.assertRaisesRegex(ValueError, 'course-files.json is not current'):
            build.preflight()

    def test_every_page_names_the_version_of_its_styles_and_scripts(self):
        # Without the version, a browser shows a new page with styles that it still has.
        mark = build.version()
        for page in build.COURSE.rglob('*.html'):
            rows = re.findall(r'<(?:link rel="stylesheet" href|script[^>]* src)="([^"]+)"', page.read_text())
            self.assertTrue(all(row.endswith('?v=' + mark) for row in rows), page)
        old = '<link rel="stylesheet" href="../a.css?v=0123"><script src="b.js"></script><link rel="icon" href="i.svg">'
        self.assertEqual(build.with_version(old, 'new'),
                         '<link rel="stylesheet" href="../a.css?v=new"><script src="b.js?v=new"></script><link rel="icon" href="i.svg">')
        with patch.object(build, 'version', lambda: 'another'), self.assertRaisesRegex(ValueError, 'another version of the styles'):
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

    def test_duplicate_and_escaping_paths_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'inventory'
            for entries in ('abc  one\nabc  one\n', 'abc  ../outside\n','abc  /tmp/outside\n'):
                path.write_text(entries)
                with self.assertRaises(ValueError):
                    build.pins(path)

    def test_build_holds_the_lessons_and_the_pin_and_no_linux(self):
        # Linux is the pinned runtime's own folder now, never part of the course site.
        with tempfile.TemporaryDirectory() as temp:
            site = Path(temp)/'web/c-foundry'
            manifest = Path(temp)/'SHA256SUMS'
            with patch.object(build, 'SITE', site), patch.object(build, 'preflight'), \
                    patch('build.Path', side_effect=lambda name: manifest if name == '.work/SHA256SUMS' else Path(name)):
                build.build()
                expected = {**build.pins(Path('course.sha256')), build.PIN: build.digest(Path(build.PIN))}
                self.assertEqual(build.files(site), expected)
                self.assertFalse((site/'linux').exists())
                self.assertEqual(manifest.read_text(), ''.join(sha+'  '+name+'\n' for name, sha in build.files(site).items()))
                for extra in ('linux/site/index.html', 'linux/guest.mjs'):
                    (site/extra).parent.mkdir(parents=True, exist_ok=True)
                    (site/extra).write_text('runtime')
                    with self.assertRaisesRegex(ValueError, 'Site differs from the reviewed inventory'):
                        build.inventory()
                    (site/extra).unlink()
                (site/build.PIN).write_text('{}')
                with self.assertRaisesRegex(ValueError, 'Site differs from the reviewed inventory'):
                    build.inventory()
                # A second build refuses to write over the first.
                with self.assertRaises(FileExistsError):
                    build.build()
