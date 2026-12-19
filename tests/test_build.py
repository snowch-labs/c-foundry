import hashlib
import runpy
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
