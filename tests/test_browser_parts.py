"""Every browser check runs in exactly one part, and the check `course` needs them all."""
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / 'tests')]
import browser_parts as parts
import contents

# Run by hand, or used by the other files. A new file must go into a part or here.
NOT_A_CHECK = {'serve-runtime.cjs', 'compiler-compare.cjs', 'lesson-form-real.cjs'}
# The groups of steps-browser.cjs that go through every lesson.
EVERY_LESSON = {'ten', 'fits', 'kept'}
# The group for the lessons whose programs ask for input (tests/typed-steps.json).
ASKING = 'asks'


class Parts(unittest.TestCase):
    def setUp(self):
        self.course = contents.chapters(ROOT / 'site')
        self.folders = [chapter['folder'] for chapter in self.course]
        read = lambda name, key: [item['lesson'] for item in json.loads((ROOT / 'tests' / name).read_text())[key]]
        self.given, self.asking, self.tasks = read('fix-steps.json', 'lessons'), read('typed-steps.json', 'lessons'), read('typed-steps.json', 'tasks')
        self.kinds = [[folder for folder in self.folders if any(lesson.rsplit('-', 1)[0] == folder for lesson in kind)]
                      for kind in (self.given, self.asking)]
        self.items = [(part, item) for part, lanes in parts.parts().items() for lane in lanes for item in lane]

    def test_every_check_is_in_one_part(self):
        files = {path.relative_to(ROOT / 'tests').as_posix() for path in (ROOT / 'tests').rglob('*')
                 if path.suffix in ('.cjs', '.mjs', '.js', '.ts')}
        self.assertEqual({item['file'] for _, item in self.items}, files - NOT_A_CHECK)
        for part, item in self.items:
            allowed = {'steps-browser.cjs': {'ONLY', 'CHAPTER'}, 'pilot-real-browser.cjs': {'PART'}, 'typed-input-real.cjs': {'LESSON', 'WIDTH'}, 'write-browser.cjs': {'CHAPTER'}, 'gdb-real.cjs': {'CHAPTER'}}.get(item['file'], set())
            self.assertLessEqual(item['env'].keys(), allowed)
        whole = Counter(item['file'] for _, item in self.items if not item['env'])
        self.assertEqual(set(whole.values()), {1}, whole)

    def test_every_group_of_the_steps_runs_once_for_each_lesson(self):
        text = (ROOT / 'tests/steps-browser.cjs').read_text()
        table = text[text.index('  const groups = {\n'):]
        table = table[:table.index('\n  };\n')]
        # Every entry of the table has this one form, so none is missed below.
        entries = [line for line in table.splitlines()[1:] if re.match(r'    [^ /}]', line)]
        groups = [match[1] for match in (re.fullmatch(r'    async (\w+)\(\) \{', line) for line in entries) if match]
        self.assertEqual(len(groups), len(entries), entries)
        self.assertEqual(len(groups), 15)
        self.assertLessEqual(EVERY_LESSON, set(groups))
        found = Counter((item['env']['ONLY'], item['env'].get('CHAPTER')) for _, item in self.items if item['file'] == 'steps-browser.cjs')
        self.assertEqual(found, Counter([(group, None) for group in groups if group not in EVERY_LESSON | {ASKING}] +
                                        [(group, folder) for group in EVERY_LESSON for folder in self.kinds[0]] +
                                        [(ASKING, folder) for folder in self.kinds[1]]))
        # A group goes through every lesson exactly if it is in the list above, and so has a chapter.
        bodies = re.split(r'^    async (\w+)\(\) \{$', text, flags=re.M)[1:]
        self.assertEqual({name for name, body in zip(bodies[::2], bodies[1::2]) if 'lessons(' in body}, EVERY_LESSON)
        self.assertEqual({name for name, body in zip(bodies[::2], bodies[1::2]) if 'typed-steps.json' in body}, {ASKING})

    def test_the_header_is_checked_on_five_pages(self):
        [item] = [item for _, item in self.items if item['file'] == 'header-check.cjs']
        root = 'http://127.0.0.1:8156/c-foundry/'
        self.assertEqual(item['args'], [root + page for page in (
            '', 'chapters/first-program/', 'chapters/first-program/lesson-1/', 'chapters/values/', 'chapters/values/task/')])

    def test_every_optional_page_is_checked_once(self):
        self.assertEqual(Counter(item['env']['CHAPTER'] for _, item in self.items if item['file'] == 'write-browser.cjs'),
                         Counter(path.parent.parent.name for path in (ROOT / 'site/chapters').glob('*/write/index.html')))

    def test_every_lesson_and_task_belongs_to_a_part(self):
        lessons = [lesson['id'] for chapter in self.course for lesson in chapter['lessons']]
        self.assertEqual(len(lessons), len(set(lessons)))
        # The groups above read their lessons from these two files, by chapter.
        # An optional lesson after the task is no lesson of the chapter's count, and has the same checks.
        extra = [f'{page.parent.parent.name}-{page.parent.name[7:]}' for page in (ROOT / 'site/chapters').glob('*/lesson-*/index.html')
                 if re.search(r'data-optional data-lesson="[^"]+"><a href="' + page.parent.name + '/"', (page.parent.parent / 'index.html').read_text())]
        self.assertFalse(set(extra) & set(lessons))
        self.assertEqual(sorted(self.given + self.asking), sorted([lesson for lesson in lessons if not lesson.endswith('-task')] + extra))
        self.assertEqual(self.tasks, [lesson for lesson in lessons if lesson.endswith('-task') and
                                      'data-task-inputs' in (ROOT / 'site/chapters' / lesson.removesuffix('-task') / 'task/index.html').read_text()])
        for lesson in lessons:
            self.assertEqual([folder for folder in self.folders if re.fullmatch(re.escape(folder) + r'-(\d+|task)', lesson)],
                             [next(chapter['folder'] for chapter in self.course if lesson in [item['id'] for item in chapter['lessons']])])
        edits = {item['lesson'] for item in json.loads((ROOT / 'tests/try-it-edits.json').read_text())['edits']}
        self.assertLessEqual(edits, set(lessons + extra))

    def test_every_program_that_asks_runs_once_on_real_linux(self):
        found = [(part, item['env']) for part, item in self.items if item['file'] == 'typed-input-real.cjs']
        phone = [env['LESSON'] for _, env in found if 'WIDTH' not in env]
        self.assertEqual(sorted(phone), sorted(self.asking + self.tasks))
        self.assertEqual([env for _, env in found if 'WIDTH' in env], [{'LESSON': 'decisions-loops-6', 'WIDTH': '820'}])
        for part, env in found:
            self.assertEqual(env['LESSON'].rsplit('-', 1)[0], part)

    def test_the_real_linux_check_has_every_chapter_and_the_shared_rest(self):
        found = [item['env'].get('PART') for _, item in self.items if item['file'] == 'pilot-real-browser.cjs']
        self.assertEqual(sorted(found), sorted([*self.kinds[0], 'shared']))
        text = (ROOT / 'tests/pilot-real-browser.cjs').read_text()
        table = text[text.index('    const chapters = {\n'):text.index('    const chapterChecks')]
        self.assertEqual(re.findall(r"^      '?([a-z0-9-]+)'?: async", table, re.M), self.kinds[0])

    def test_a_failed_check_fails_its_part_and_ends_its_lane(self):
        with tempfile.TemporaryDirectory() as folder:
            marks = Path(folder)
            good, bad = marks / 'good.cjs', marks / 'bad.cjs'
            good.write_text(f'require("fs").appendFileSync({json.dumps(str(marks / "ran"))}, "x")')
            bad.write_text('process.exitCode = 3')
            item = lambda path: {'file': str(path), 'args': [], 'env': {}}
            with patch.object(parts, 'ROOT', Path('/')), patch('builtins.print'), patch.dict('os.environ', {'GITHUB_STEP_SUMMARY': ''}):
                # An absolute path ignores the folder `tests` before it.
                with patch.object(parts.subprocess, 'run', lambda args, **more: subprocess_run(['node', args[1].removeprefix('tests/')], **more)):
                    with patch.object(parts, 'parts', lambda: {'x': [[item(good)], [item(bad), item(good)]], 'y': [[item(good)]]}):
                        self.assertEqual(parts.run(['x']), 1)
                        self.assertEqual((marks / 'ran').read_text(), 'x')
                        self.assertEqual(parts.run(['y']), 0)
                        self.assertEqual(parts.run(['x', 'y']), 1)


subprocess_run = subprocess.run


class Choice(unittest.TestCase):
    folders = ['one', 'two', 'three']
    every = ['one', 'two', 'three', 'all-pages', 'repeat', 'linux']

    def test_one_chapter_alone(self):
        found, why = parts.choose(['site/chapters/two/lesson-1/index.html', 'course.sha256', 'pages.sha256'], self.folders)
        self.assertEqual(found, ['two', 'all-pages', 'repeat', 'linux'])
        self.assertEqual(why, 'Only pages of two changed. Not run: one, three.')
        self.assertEqual(parts.choose(['site/chapters/two/index.html', 'site/chapters/one/index.html'], self.folders)[0], ['one', 'two', 'all-pages', 'repeat', 'linux'])

    def test_everything_else_runs_all(self):
        for files in (None, [], ['course.sha256'], ['site/chapters/pilot.mjs'], ['site/chapters/four/index.html'], ['site/c-foundry.css'],
                      ['site/shell/theme.mjs'], ['runtime.json'], ['build.py'], ['tests/fix-steps.json'], ['.github/workflows/verify.yml'],
                      ['site/chapters/two/index.html', 'site/index.html'], ['site/chapters/two'],
                      ['site/chapters/two/more.mjs'], ['site/chapters/two/lesson-1/more.mjs'], ['site/chapters/two/a/b/index.html']):
            with self.subTest(files=files):
                self.assertEqual(parts.choose(files, self.folders)[0], self.every)

    def test_a_line_break_in_a_name_adds_no_output(self):
        for name in ('site/a\nparts=["all-pages", "linux"]', 'site/chapters/two/index.html\n', 'a\rb', 'a\u2028b'):
            with patch.object(parts, 'changed', lambda base: [name]), patch('builtins.print'):
                self.assertEqual(parts.plan('x').splitlines(), [
                    'parts=' + json.dumps([*parts.chapters(), 'all-pages', 'repeat', 'linux']),
                    'why=All parts run: a file with an unusual name is not a page of one chapter.'])

    def test_changed_files_come_from_git_and_are_unknown_when_it_fails(self):
        self.assertIsNone(parts.changed('no-such-commit'))
        self.assertIn('parts=' + json.dumps([*parts.chapters(), 'all-pages', 'repeat', 'linux']) + '\n', parts.plan('no-such-commit'))
        self.assertIn('parts=' + json.dumps([*parts.chapters(), 'all-pages', 'repeat', 'linux']) + '\n', parts.plan(None))


class Verdict(unittest.TestCase):
    def needs(self, **results):
        jobs = {name: {'result': 'success', 'outputs': {}} for name in ('inputs', 'site', 'licence', 'parts')}
        jobs['site']['outputs'] = {'parts': '["values", "all-pages", "repeat", "linux"]'}
        for name, result in results.items():
            jobs[name]['result'] = result
        return jobs

    def test_passes_only_when_every_job_passed(self):
        self.assertEqual(parts.verdict(self.needs()), [])
        for name in ('inputs', 'site', 'licence', 'parts'):
            for result in ('failure', 'cancelled', 'skipped', ''):
                with self.subTest(name=name, result=result):
                    self.assertEqual(parts.verdict(self.needs(**{name: result})), [f'{name}: {result}'])
            left = self.needs()
            del left[name]
            self.assertIn(f'{name}: not there', parts.verdict(left))

    def test_needs_a_plan_with_the_shared_parts(self):
        for outputs in ({}, {'parts': ''}, {'parts': '[]'}, {'parts': '["values", "all-pages", "repeat"]'}):
            needs = self.needs()
            needs['site']['outputs'] = outputs
            self.assertEqual(len(parts.verdict(needs)), 1)

    def test_the_command_ends_with_an_error(self):
        for result, code in (('success', 0), ('failure', 1), ('skipped', 1)):
            with patch.dict('os.environ', {'NEEDS': json.dumps(self.needs(parts=result))}), patch('builtins.print'):
                self.assertEqual(parts.main(['result']), code)


class Workflow(unittest.TestCase):
    def setUp(self):
        self.flow = yaml.safe_load((ROOT / '.github/workflows/verify.yml').read_text())
        self.jobs = self.flow['jobs']

    def test_course_needs_every_job_and_always_runs(self):
        course = self.jobs['course']
        self.assertEqual(set(course['needs']), self.jobs.keys() - {'course'})
        self.assertEqual(course['if'], 'always()')
        self.assertNotIn('name', course)
        self.assertEqual(course['steps'][-1]['run'].splitlines()[-1], 'python3 -B tests/browser_parts.py result')
        self.assertEqual(course['steps'][-1]['env']['NEEDS'], '${{ toJSON(needs) }}')
        for name, job in self.jobs.items():
            self.assertNotIn('continue-on-error', job)
            if name != 'course':
                self.assertNotIn('if', job)
            for step in job.get('steps', []):
                self.assertNotIn('continue-on-error', step)

    def test_the_licence_check_reads_the_built_site_at_the_shared_pin(self):
        # LC-27: shared's check, at the commit that build.py pins, on the files of the one build
        # that the parts test and pages.sha256 pins. It needs only that build.
        import build
        job = self.jobs['licence']
        self.assertEqual(job, {
            'needs': 'site', 'permissions': {'contents': 'read'},
            'uses': f'snowch-labs/course-and-lab-shared/.github/workflows/course-licence-check.yml@{build.REV}',
            'with': {'artifact': 'site', 'site': 'web/c-foundry'}})
        self.assertEqual(self.jobs['site']['steps'][-1]['with']['name'], 'site')
        self.assertEqual(self.jobs['site']['steps'][-1]['with']['path'].split(), ['.work/web', '.work/SHA256SUMS'])

    def test_the_parts_come_from_the_plan_and_test_the_files_of_one_build(self):
        job = self.jobs['parts']
        self.assertEqual(job['strategy'], {'fail-fast': False, 'matrix': {'part': '${{ fromJSON(needs.site.outputs.parts) }}'}})
        self.assertNotIn('build.py\n', ''.join(step.get('run', '') + '\n' for step in job['steps']))
        self.assertEqual(sum('python3 -B build.py' in step.get('run', '').splitlines() for name in self.jobs for step in self.jobs[name].get('steps', [])), 1)
        self.assertIn('sha256sum --check pages.sha256', job['steps'][-1]['run'])
        plan = next(step for step in self.jobs['site']['steps'] if step.get('id') == 'plan')
        # Only a pull request to main can leave a part out. A new base starts no new run.
        self.assertEqual(plan['env'], {'BASE': "${{ github.event_name == 'pull_request' && github.base_ref == 'main' && 'HEAD^1' || '' }}"})
        self.assertEqual(self.jobs['site']['steps'][0]['with']['fetch-depth'], 2)

    def test_reads_only_and_pins_every_action(self):
        self.assertEqual(self.flow['permissions'], {'contents': 'read'})
        for name, job in self.jobs.items():
            # Shared's licence check is a reusable workflow, and reads only.
            self.assertEqual(job.get('permissions'), {'contents': 'read'} if name == 'licence' else None)
            for step in job.get('steps', []):
                self.assertNotIn('${{', step.get('run', ''))
                if 'uses' in step:
                    self.assertRegex(step['uses'], r'^actions/[a-z-]+@[0-9a-f]{40}$')
                if step.get('uses', '').startswith('actions/checkout@'):
                    self.assertIs(step['with']['persist-credentials'], False)


if __name__ == '__main__':
    unittest.main()
