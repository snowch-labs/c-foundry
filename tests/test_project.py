"""The projects at the end of a part: every step's check, answer and links."""
from html import unescape
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

import contents
import taught

ROOT = Path(__file__).resolve().parent.parent
PROGRAMS = json.loads((ROOT/'tests/projects.json').read_text())
PAGES = {name: (ROOT/'site/projects'/name/'index.html').read_text() for name in PROGRAMS}


def steps(page):
    return page[page.index('project-steps'):page.index('<div class="lesson-form">')].split('<li class="step">')[1:]


def lines(text):
    return [line.strip() for line in text.splitlines() if line.strip()]


def files(program):
    """The files of a program: one main.c, or each file after its line `#file NAME`."""
    if not program.startswith('#file '):
        return {'main.c': program}
    found = {}
    for part in program.split('#file ')[1:]:
        name, text = part.split('\n', 1)
        found[name.strip()] = text
    return found


class Projects(unittest.TestCase):
    def test_every_project_is_in_the_plan_and_on_the_home_page(self):
        plan = [project for _, project in contents.projects()]
        self.assertEqual(sorted(item['folder'] for item in plan), [path.parent.name for path in sorted((ROOT/'site/projects').glob('*/index.html'))])
        self.assertEqual(sorted(PROGRAMS), sorted(item['folder'] for item in plan))
        for item in plan:
            self.assertIn(f'data-lesson="{item["id"]}"', PAGES[item['folder']])
            self.assertIn(f"'projects/{item['folder']}/'", (ROOT/'site/app.mjs').read_text())
            self.assertIn(f'href="projects/{item["folder"]}/"', (ROOT/'site/index.html').read_text())

    def test_a_planned_project_is_a_plain_row(self):
        """Parts 1 to 4 and 8 each have their project now (issue 105), and the others have none, so no part plans one.
        A planned project would be a row of text marked Planned, as a planned chapter is: no link, no
        data-project, nothing that counts (test_a_project_in_the_plan_has_a_page_or_is_planned)."""
        plan = contents.read_plan()
        self.assertEqual([number for number, part in enumerate(plan, 1) if part.get('project', {}).get('planned')], [])
        self.assertEqual([number for number, part in enumerate(plan, 1) if part.get('project')], [1, 2, 3, 4, 8])
        home = (ROOT/'site/index.html').read_text()
        self.assertNotIn('<span class="what">Optional project</span>', home)
        for number in (1, 2, 3, 4, 8):
            part = home.split('<span class="home-label">Part ')[number]
            rows = part[part.index('<ol class="home-rows">'):part.index('</ol>')]
            # Last in its part, after the chapters.
            self.assertRegex(rows.rstrip('\n').split('\n')[-1], r'^<li><a href="projects/[\w-]+/" data-project="part-%d-project">' % number)
        self.assertEqual(home.count('data-project='), len(contents.projects()))
        # The counts and the card know chapters only.
        self.assertEqual(json.loads(contents.counts(contents.chapters(ROOT/'site'))),
                         json.loads((ROOT/'site/course.json').read_text()))
        self.assertNotIn('Project', (ROOT/'site/course.json').read_text())

    def test_a_project_in_the_plan_has_a_page_or_is_planned(self):
        def plan(project):
            with tempfile.TemporaryDirectory() as folder:
                path = Path(folder)/'plan.json'
                path.write_text(json.dumps({'parts': [{'title': 'Main', 'summary': 'One line.', 'project': project,
                                                       'chapters': [{'folder': 'pointers', 'title': 'A title', 'summary': 'One line.'}]}]}))
                return contents.read_plan(path)
        self.assertEqual(contents.projects(plan({'planned': True})), [])
        self.assertEqual(len(contents.projects(plan({'folder': 'f', 'id': 'i', 'title': 'T'}))), 1)
        for wrong in ({}, {'planned': False}, {'planned': 1}, {'planned': True, 'title': 'A guess'}, {'folder': 'f', 'title': 'T'}):
            with self.assertRaisesRegex(ValueError, 'or only "planned": true'):
                plan(wrong)

    def test_each_step_passes_with_its_program_and_not_with_the_one_before(self):
        for name, programs in PROGRAMS.items():
            page = PAGES[name]
            self.assertEqual(len(steps(page)), len(programs) - 1)
            given = re.search(r'<textarea[^>]*>(.*?)</textarea>', page, re.S)[1]
            self.assertEqual(unescape(given), programs[0])
            with tempfile.TemporaryDirectory() as folder:
                for number, program in enumerate(programs):
                    # Each program in a folder of its own, as Linux on the page builds it. The files that it writes stay there.
                    (Path(folder)/f'p{number}').mkdir()
                    for name, text in files(program).items():
                        (Path(folder)/f'p{number}'/name).write_text(text)
                    sources = sorted(name for name in files(program) if name.endswith('.c'))
                    subprocess.run(['gcc', '-std=c17', '-Wall', '-Wextra', '-Werror', '-o', 'program', *sources], cwd=Path(folder)/f'p{number}', check=True)
                    self.assertLessEqual(max(map(len, program.splitlines())), 48)

                def right(number, item):
                    out = subprocess.run(['./program'], cwd=Path(folder)/f'p{number}', input='\n'.join(item['lines']) + '\n', capture_output=True, text=True, errors='replace', timeout=10)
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

    def test_each_program_uses_only_what_its_part_has_shown(self):
        # A project comes after the last chapter of its part: it may use what the chapters up to there show (CDG-183).
        parts = contents.read_plan()
        for number, part in enumerate(parts):
            if not part.get('project') or part['project']['planned']:
                continue
            name = part['project']['folder']
            order = [chapter['folder'] for earlier in parts[:number + 1] for chapter in earlier['chapters']]
            seen = taught.seen(order) | taught.words(PAGES[name])
            for program in PROGRAMS[name]:
                own = {found + '()' for found in re.findall(r'(?m)^(?:static )?\w+ \**(\w+)\(', program)}
                self.assertEqual(sorted(taught.feats(program) - seen - own), [], name)


    def test_each_wrong_program_gets_the_hint_that_fits(self):
        """Wrong programs (tests/project-tries.json), checked as the page checks them, by its own fixVerdict.
        A hint chosen by the output must be true for each program that gets it (CDG-184)."""
        node = shutil.which('node')
        if node is None:
            self.skipTest('Node.js is unavailable')
        tries = json.loads((ROOT/'tests/project-tries.json').read_text())['tries']
        self.assertEqual(len(tries), 97)
        for item in tries:
            with self.subTest(project=item['project'], step=item['step'], name=item['name']):
                page = PAGES[item['project']]
                step = steps(page)[item['step'] - 1]
                inputs = json.loads(re.search(r'data-project-inputs>(.*?)</script>', step, re.S)[1])
                # The hints of the step, then those of the whole project, as site/chapters/project.mjs reads them.
                found = re.findall(r'<template data-task-hint([^>]*)><span>(.*?)</span>', step, re.S) + \
                    re.findall(r'<template data-project-hint([^>]*)><span>(.*?)</span>', page, re.S)
                rules = [{key.replace('when-', ''): unescape(value) for key, value in re.findall(r'data-([\w-]+)="([^"]*)"', attributes)} for attributes, _ in found]
                program = PROGRAMS[item['project']][item['from']]
                for old, new in item['replace']:
                    self.assertEqual(program.count(old), 1, old)
                    program = program.replace(old, new)
                with tempfile.TemporaryDirectory() as folder:
                    for name, text in files(program).items():
                        (Path(folder)/name).write_text(text)
                    subprocess.run(['gcc', '-std=c17', '-w', '-o', 'program', *sorted(name for name in files(program) if name.endswith('.c'))], cwd=folder, check=True)
                    results = []
                    for one in inputs:
                        out = subprocess.run(['./program'], cwd=folder, input='\n'.join(one['lines']) + '\n', capture_output=True, text=True, errors='replace', timeout=10)
                        # Each question ends in "? ", where the page types the next line.
                        parts = out.stdout.split('? ')
                        results.append({'turns': [part + '? ' for part in parts[:-1]] + [parts[-1]], 'state': 'exit', 'err': '',
                                        'status': out.returncode if out.returncode >= 0 else 128 - out.returncode})
                script = ("import {fixVerdict} from './site/chapters/messages.mjs';"
                          "const input = JSON.parse((await import('node:fs')).readFileSync(0, 'utf8'));"
                          "console.log(JSON.stringify(fixVerdict(input.result, input.spec)));")
                reply = subprocess.run([node, '--input-type=module', '-e', script], cwd=ROOT, capture_output=True, text=True, timeout=30,
                                       input=json.dumps({'result': {'results': results, 'source': program}, 'spec': {'inputs': inputs, 'hints': rules}}))
                verdict = json.loads(reply.stdout)
                text = re.sub(r'<[^>]+>', '', unescape(found[verdict['hint']][1])) if verdict['hint'] >= 0 else ''
                self.assertEqual(verdict['phase'], item['phase'], text)
                self.assertEqual(text[:len(item['hint'])] if item['hint'] else text, item['hint'])


if __name__ == '__main__':
    unittest.main()
