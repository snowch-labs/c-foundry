"""The Manuals panel: every entry builds and does what it says, and the lists follow the lessons."""
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import contents
import manuals

ROOT = Path(__file__).resolve().parents[1]


class Manuals(unittest.TestCase):
    def test_the_page_has_the_current_list(self):
        self.assertEqual((ROOT/'site/manuals.mjs').read_text(), manuals.render(), 'Run python3 -B manuals.py')

    def test_every_example_builds_and_shows_what_its_entry_says(self):
        gcc = shutil.which('gcc')
        if not gcc:
            self.skipTest('No gcc here')
        for entry in manuals.ENTRIES:
            with self.subTest(entry['id']), tempfile.TemporaryDirectory() as folder:
                source, program = Path(folder, 'main.c'), Path(folder, 'program')
                source.write_text(manuals.program(entry))
                # The entry for snprintf cuts a text short on purpose.
                loose = ['-Wno-format-truncation'] if entry.get('loose') else []
                built = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', *loose, source, '-o', program], capture_output=True, text=True)
                self.assertEqual(built.returncode, 0, built.stderr)
                ran = subprocess.run([program], input=entry.get('typed', ''), capture_output=True, text=True, timeout=10)
                self.assertEqual((ran.returncode, ran.stdout), (0, entry['shows']))

    def test_entries_are_short_and_plain(self):
        for entry in manuals.ENTRIES:
            for text in (entry['what'], entry.get('note', '')):
                for sentence in re.split(r'(?<=[.:?]) ', text):
                    self.assertLessEqual(len(sentence.split()), 20, f'{entry["id"]}: {sentence}')

    def test_every_library_function_of_a_lesson_has_an_entry(self):
        """A function that a program calls is one of its own, or in Manuals."""
        known = {entry['id'] for entry in manuals.ENTRIES}
        words = {'main', 'if', 'for', 'while', 'return', 'sizeof'}
        for chapter in contents.chapters(ROOT/'site'):
            for unit in chapter['lessons']:
                page = (ROOT/'site'/unit['href']/'index.html').read_text()
                code, _ = manuals.shown(page)
                own = set(re.findall(r'(?m)^(?:\w+ )+\*?(\w+)\(', code))
                called = set(re.findall(r'(?m)^ +(?:.*\W)?(\w+)\(', code))
                self.assertEqual(called - own - known - words, set(), unit['href'])

    def test_an_answer_does_not_put_its_function_in_the_list(self):
        page = '<textarea data-code>puts("a");</textarea><template data-answer><pre class="code-block">strlen(name);</pre></template>'
        self.assertNotIn('strlen', manuals.shown(page)[0])

    def test_every_program_to_mend_or_write_has_the_way_to_manuals(self):
        for chapter in contents.chapters(ROOT/'site'):
            for unit in chapter['lessons']:
                self.assertEqual((ROOT/'site'/unit['href']/'index.html').read_text().count('data-open-manuals'), 1, unit['href'])
