import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import rc6_release as release


class Release(unittest.TestCase):
    def test_rc4_rollback_and_unknown_hosted_bytes(self):
        with patch('subprocess.check_output', return_value=Path('site/index.html').read_bytes()):
            self.assertEqual(release.current(), 'rc4')
        with patch('subprocess.check_output', return_value=b'unknown'):
            with self.assertRaises(ValueError):
                release.current()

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
