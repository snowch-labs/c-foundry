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
