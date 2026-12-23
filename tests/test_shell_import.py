import json
import re
import unittest
from pathlib import Path

import build
import shell_import

ROOT = Path(__file__).resolve().parents[1]


class ShellImport(unittest.TestCase):
    def test_every_place_names_the_shared_commit(self):
        for name in shell_import.PLACES + [str(path) for path in sorted((ROOT/'site').rglob('*.html'))]:
            with self.subTest(place=name):
                self.assertIn(build.REV, (ROOT/name).read_text())

    def test_a_move_names_the_new_commit_in_the_current_record_only(self):
        old, new = build.REV, 'f' * 40
        before = (ROOT/'REVIEW.md').read_text()
        after = shell_import.current_review(before, old, new)
        start = before.index('### Review instructions')
        links = before[start:before.index('\n### ', start)].count(old)
        self.assertEqual(links, 3)
        self.assertEqual(after.count(new), links + before.count('`' + old + '`'))
        dated = before[before.index('\n## 2026-12-22'):]
        self.assertTrue(after.endswith(dated), 'A dated entry keeps the commit that was reviewed')

    def test_the_copied_modules_import_only_copied_modules(self):
        for path in (ROOT/'site/shell').glob('*.mjs'):
            for name in re.findall(r"""(?:from|import)\s*\(?\s*['"]\./([\w.-]+)['"]""", path.read_text()):
                self.assertTrue((ROOT/'site/shell'/name).is_file(), path.name + ' imports ' + name)

    def test_this_shell_never_runs_on_an_older_runtime(self):
        # The shell can pause a save. v0.2.0-rc.1 saves in file order, so a paused
        # save there holds runtime files without their notices. The shell and
        # v0.2.0-rc.2 are one release, and one revert.
        self.assertIn("pause: 'Pause saving'", (ROOT/'site/shell/runtime-offline.mjs').read_text())
        tag = json.loads((ROOT/'runtime.json').read_text())['runtimes'][0]['tag']
        self.assertNotIn(tag, ('runtime-linux-v0.1.0', 'runtime-linux-v0.2.0-rc.1'))


if __name__ == '__main__':
    unittest.main()
