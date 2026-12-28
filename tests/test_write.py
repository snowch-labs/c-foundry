"""The optional pages where a learner writes a whole program from an empty file."""
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

import contents
import taught
from program_files import compiler, split, write_program

ROOT = Path(__file__).resolve().parent.parent
PAGES = sorted((ROOT/'site/chapters').glob('*/write/index.html'))


class Write(unittest.TestCase):
    def test_the_answer_passes_every_input_and_uses_only_what_was_shown(self):
        self.assertEqual(len(PAGES), len(contents.chapters()))
        for path in PAGES:
            page, chapter = path.read_text(), path.parent.parent
            # Empty: one empty file, or in Chapter 14 empty files, each named on its #file line.
            given = unescape(re.search(r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', page, re.S)[1])
            self.assertTrue(given == '' or all(text == '' for _, text in split(given)), given)
            template = re.search(r'<template data-answer[^>]*>(.*?)</template>', page, re.S)[1]
            # A program of several files shows each file under its name.
            named = re.findall(r'<p>([\w-]+\.[ch]):</p>\n<pre class="code-block">(.*?)</pre>', template, re.S)
            answer = ''.join(f'#file {name}\n{unescape(text)}\n' for name, text in named) if named else \
                unescape(re.search(r'<pre class="code-block">(.*?)</pre>', template, re.S)[1])
            with tempfile.TemporaryDirectory() as folder:
                sources = write_program(folder, answer)
                subprocess.run([compiler(), '-std=c17', '-Wall', '-Wextra', '-Werror', '-o', 'p', *sources], cwd=folder, check=True)
                typed = re.search(r'data-task-inputs>(.*?)</script>', page, re.S)
                target = re.search(r'<pre data-target>(.*?)</pre>', page, re.S)
                for item in json.loads(typed[1]) if typed else [{'lines': [], 'turns': [unescape(target[1]) + '\n']}]:
                    out = subprocess.run([f'{folder}/p'], cwd=folder, input='\n'.join(item['lines']) + '\n', capture_output=True, text=True, timeout=10)
                    self.assertEqual((out.returncode, out.stdout), (0, ''.join(item['turns'])))
            order = [item['folder'] for part in contents.read_plan() for item in part['chapters']]
            seen = set()
            for name in order[:order.index(chapter.name) + 1]:
                for lesson in (ROOT/'site/chapters'/name).glob('lesson-*/index.html'):
                    raw = lesson.read_text()
                    seen |= set().union(*map(taught.feats, taught.tpl(raw, r'<(?:textarea|pre|code)[^>]*>(.*?)</(?:textarea|pre|code)>')))
            own = {name + '()' for name in re.findall(r'\b([a-z_]\w*)\([^()]*\) \{', answer)}
            self.assertEqual(sorted(taught.feats(answer) - seen - own), [])

    def test_the_page_is_optional(self):
        lessons = [unit['href'] for chapter in contents.chapters() for unit in chapter['lessons']]
        for path in PAGES:
            href = path.parent.relative_to(ROOT/'site').as_posix() + '/'
            self.assertNotIn(href, lessons)
            self.assertIn('data-extra', (path.parent.parent/'task/index.html').read_text())
            self.assertRegex((path.parent.parent/'index.html').read_text(), r'data-optional data-lesson="[^"]+"><a href="write/"')


if __name__ == '__main__':
    unittest.main()
