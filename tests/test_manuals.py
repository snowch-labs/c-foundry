"""The Manuals panel: every entry builds and does what it says, and the lists follow the lessons."""
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import contents
import manuals
from program_files import compiler, write_program

ROOT = Path(__file__).resolve().parents[1]


class Manuals(unittest.TestCase):
    def test_the_page_has_the_current_list(self):
        self.assertEqual((ROOT/'site/manuals.mjs').read_text(), manuals.render(), 'Run python3 -B manuals.py')

    def test_every_example_builds_and_shows_what_its_entry_says(self):
        gcc = compiler()
        if not gcc:
            self.skipTest('No gcc here')
        for entry in manuals.ENTRIES:
            with self.subTest(entry['id']), tempfile.TemporaryDirectory() as folder:
                if 'gdb' in entry:
                    # A command of GDB, in the program of the tests, where the host has GDB.
                    gdb = shutil.which('gdb')
                    if not gdb:
                        continue
                    Path(folder, 'main.c').write_text(manuals.GDB_PROGRAM)
                    subprocess.run([gcc, '-std=c17', '-g', 'main.c', '-o', 'program'], cwd=folder, check=True)
                    lines = [part for line in entry['gdb'] for part in ('-ex', line)]
                    ran = subprocess.run([gdb, '-q', '-nx', '-batch', '-iex', 'set style enabled off', *lines, './program'], cwd=folder,
                                         env={'LC_ALL': 'C', 'PATH': os.environ['PATH']}, capture_output=True, text=True, timeout=60)
                    self.assertIn(entry['shows'], ran.stdout + ran.stderr)
                    continue
                if 'faulty' in entry:
                    # A message of the compiler: GCC gives this one for the program.
                    Path(folder, 'main.c').write_text(entry['faulty'])
                    built = subprocess.run([gcc, '-std=c17', 'main.c'], cwd=folder, env={'LC_ALL': 'C', 'PATH': os.environ['PATH']}, capture_output=True, text=True)
                    self.assertIn(entry['example'], built.stderr)
                    continue
                program = Path(folder, 'program')
                # The entry for #include "name.h" is a program of several files, as in Chapter 14.
                sources = write_program(folder, manuals.program(entry))
                # The entry for snprintf cuts a text short on purpose.
                loose = ['-Wno-format-truncation'] if entry.get('loose') else []
                built = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', *loose, *sources, '-o', program], cwd=folder, capture_output=True, text=True)
                self.assertEqual(built.returncode, 0, built.stderr)
                ran = subprocess.run([program], cwd=folder, input=entry.get('typed', ''), capture_output=True, text=True, timeout=10)
                self.assertEqual((ran.returncode, ran.stdout), (0, entry['shows']))

    def test_entries_are_short_and_plain(self):
        for entry in manuals.ENTRIES:
            for text in (entry['what'], entry.get('note', '')):
                for sentence in re.split(r'(?<=[.:?]) ', text):
                    self.assertLessEqual(len(sentence.split()), 20, f'{entry["id"]}: {sentence}')

    def test_an_entry_names_the_line_that_it_needs(self):
        """Without its #include line an example does not build, so the note says it."""
        for call in manuals.reference()['calls']:
            entry = next(entry for entry in manuals.ENTRIES if entry['id'] == call['id'])
            if entry.get('head'):
                self.assertIn(f'#include <{entry["head"]}>', call['note'])
        named = {name for call in manuals.reference()['calls'] for name in re.findall(r'(?<!["\w])\w+\.h', call.get('note', '') + call['example'])}
        self.assertEqual(named, {'stdio.h', 'stdbool.h', 'string.h', 'limits.h', 'assert.h', 'stdlib.h', 'stdint.h',
                                 'emmintrin.h', 'smmintrin.h', 'immintrin.h', 'arm_neon.h', 'tmmintrin.h', 'x86gprintrin.h'})

    def test_every_library_function_of_a_lesson_has_an_entry(self):
        """A function that a program calls is one of its own, or in Manuals."""
        known = {entry['id'] for entry in manuals.ENTRIES}
        words = {'main', 'if', 'for', 'while', 'return', 'sizeof'}
        for chapter in contents.chapters(ROOT/'site'):
            for unit in chapter['lessons']:
                page = (ROOT/'site'/unit['href']/'index.html').read_text()
                code, _ = manuals.shown(page)
                own = set(re.findall(r'(?m)^(?:\w+ )+\*?(\w+)\(', code))
                # A pointer to a function, or an array of them, is called by its own name.
                own |= set(re.findall(r'\(\*(\w+)(?:\[\])?\)\s*\(', code))
                called = set(re.findall(r'(?m)^ +(?:.*\W)?(\w+)\(', code))
                self.assertEqual(called - own - known - words, set(), unit['href'])

    def test_an_answer_does_not_put_its_function_in_the_list(self):
        page = '<textarea data-code>puts("a");</textarea><template data-answer><pre class="code-block">strlen(name);</pre></template>'
        self.assertNotIn('strlen', manuals.shown(page)[0])

    def test_every_program_to_mend_or_write_has_the_way_to_manuals(self):
        for chapter in contents.chapters(ROOT/'site'):
            for unit in chapter['lessons']:
                self.assertEqual((ROOT/'site'/unit['href']/'index.html').read_text().count('data-open-manuals'), 1, unit['href'])

    def test_each_page_and_part_is_in_the_manual_set(self):
        """An entry's button opens a page of site/manuals/ at a part that the page has."""
        import manual_set
        known = manual_set.anchors()
        calls = {call['id']: call for call in manuals.reference()['calls']}
        for key, (page, anchor) in manuals.READ.items():
            with self.subTest(key):
                self.assertIn(key, calls, 'READ names an entry that is not there')
                self.assertEqual((calls[key]['page'], calls[key]['anchor']), (page, anchor))
                self.assertIn(page, known)
                self.assertIn(anchor, known[page])
        manual_set.check_entries()

    def test_a_read_row_for_an_entry_that_is_not_there_is_refused(self):
        """READ may only name entries that exist. (A page of the set that no entry uses would be fine.)"""
        import manual_set
        try:
            manuals.READ['no-such-entry'] = ('size_t.3type', 'description')
            with self.assertRaisesRegex(ValueError, 'READ names an entry that is not there'):
                manual_set.check_entries()
        finally:
            del manuals.READ['no-such-entry']

    def test_no_link_goes_to_man7_for_a_page_that_the_course_ships(self):
        """The course's copy is Debian 12's, like its C library, and opens without a connection. man7.org
        shows a newer page. So a link to a page of the set goes to the set: ?manual=ID in a page, or the
        entry's Read button in the Manuals panel. Every page of the site is read, site/manuals.mjs too, so a
        new chapter or entry is covered without a change here."""
        index = json.loads((ROOT/'site/manuals/index.json').read_text())
        shipped = {(name, page['section']) for page in index['pages'] for name in (page['name'], *page['aliases'])}
        files = [path for path in sorted((ROOT/'site').rglob('*')) if path.suffix in ('.html', '.mjs', '.js', '.json')
                 and ROOT/'site/manuals' not in path.parents]
        self.assertIn(ROOT/'site/chapters/first-program/lesson-5/index.html', files)
        self.assertIn(ROOT/'site/manuals.mjs', files)
        for path in files:
            with self.subTest(path.relative_to(ROOT).as_posix()):
                linked = re.findall(r'man7\.org/linux/man-pages/man\w+/([\w.+-]+?)\.(\d\w*)\.html', path.read_text())
                self.assertEqual([f'{name}({section})' for name, section in linked if (name, section) in shipped], [])

    def test_an_entry_with_a_page_has_no_man7_link(self):
        """An entry of the Linux manual opens its page of the set and has no link to man7.org, and an entry
        without a page keeps its link, so that every entry still leads somewhere."""
        for call in manuals.reference()['calls']:
            with self.subTest(call['id']):
                self.assertTrue(call.get('page') or call.get('docs'), 'an entry with neither a page nor a link')
                if call['manual'] == 'Linux':
                    self.assertEqual('docs' in call, 'page' not in call)

    def test_every_entry_of_the_linux_manual_has_a_page_to_read(self):
        """The set has a page for each function, type and sign of the Linux manual. The sign \\n opens
        ascii(7), whose table names it as one character, LF. Only fclose has none: its page is left out, for its
        licence (site/manuals/LICENCES.md), and the entry keeps its link to man7.org."""
        missing = {entry['id'] for entry in manuals.ENTRIES if entry['manual'] == 'Linux' and 'page' not in entry}
        self.assertEqual(missing, {'fclose'})
        newline = next(entry for entry in manuals.ENTRIES if entry['id'] == 'newline')
        self.assertEqual((newline['page'], newline['anchor']), ('ascii.7', 'description'))
        # size_t opens its page at the term size_t, not at the description, which is about ssize_t too.
        size_t = next(entry for entry in manuals.ENTRIES if entry['id'] == 'size_t')
        self.assertEqual((size_t['page'], size_t['anchor']), ('size_t.3type', 'size_t'))
