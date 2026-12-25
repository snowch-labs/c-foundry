"""The projects at the end of a part: every step's check, answer and links."""
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

import contents

ROOT = Path(__file__).resolve().parent.parent
PROGRAMS = json.loads((ROOT/'tests/projects.json').read_text())
PAGES = {name: (ROOT/'site/projects'/name/'index.html').read_text() for name in PROGRAMS}


def steps(page):
    return page[page.index('project-steps'):page.index('<div class="lesson-form">')].split('<li class="step">')[1:]


def lines(text):
    return [line.strip() for line in text.splitlines() if line.strip()]


class Projects(unittest.TestCase):
    def test_every_project_is_in_the_plan_and_on_the_home_page(self):
        plan = [part['project'] for part in contents.read_plan() if 'project' in part]
        self.assertEqual([item['folder'] for item in plan], [path.parent.name for path in sorted((ROOT/'site/projects').glob('*/index.html'))])
        self.assertEqual(sorted(PROGRAMS), sorted(item['folder'] for item in plan))
        for item in plan:
            self.assertIn(f'data-lesson="{item["id"]}"', PAGES[item['folder']])
            self.assertIn(f"'projects/{item['folder']}/'", (ROOT/'site/app.mjs').read_text())
            self.assertIn(f'href="projects/{item["folder"]}/"', (ROOT/'site/index.html').read_text())

    def test_each_step_passes_with_its_program_and_not_with_the_one_before(self):
        for name, programs in PROGRAMS.items():
            page = PAGES[name]
            self.assertEqual(len(steps(page)), len(programs) - 1)
            given = re.search(r'<textarea[^>]*>(.*?)</textarea>', page, re.S)[1]
            self.assertEqual(unescape(given), programs[0])
            with tempfile.TemporaryDirectory() as folder:
                for number, program in enumerate(programs):
                    (Path(folder)/'main.c').write_text(program)
                    subprocess.run(['gcc', '-std=c17', '-Wall', '-Wextra', '-Werror', '-o', f'p{number}', 'main.c'], cwd=folder, check=True)
                    self.assertLessEqual(max(map(len, program.splitlines())), 48)

                def right(number, item):
                    out = subprocess.run([f'{folder}/p{number}'], input='\n'.join(item['lines']) + '\n', capture_output=True, text=True, timeout=10)
                    return out.returncode == 0 and out.stdout == ''.join(item['turns'])
                for number, step in enumerate(steps(page), 1):
                    inputs = json.loads(re.search(r'data-project-inputs>(.*?)</script>', step, re.S)[1])
                    self.assertTrue(all(right(number, item) for item in inputs), f'{name} step {number}')
                    self.assertFalse(right(number - 1, inputs[0]), f'{name} step {number} passes without a change')

    def test_each_answer_is_in_the_program_of_its_step(self):
        for name, programs in PROGRAMS.items():
            for number, step in enumerate(steps(PAGES[name]), 1):
                answer = step[step.index('<template data-answer>'):]
                blocks = re.findall(r'<pre[^>]*>(.*?)</pre>', answer, re.S)
                self.assertTrue(blocks)
                for block in blocks:
                    self.assertIn('\n'.join(lines(unescape(block))), '\n'.join(lines(programs[number])))
                self.assertIn('Show an outline', step)


if __name__ == '__main__':
    unittest.main()
