import html
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
import urllib.parse
from html.parser import HTMLParser
from pathlib import Path

import build
import taught
from program_files import compiler as host_compiler, write_program

ROOT = Path(__file__).resolve().parents[1]
# The guest's limit on every file a command writes, the program's output included.
GUEST_FILE_BYTES = int(re.search(r'MAX_SOURCE_BYTES = (\d+) \* 1024', (ROOT/'site/chapters/messages.mjs').read_text())[1]) * 1024
# Lessons whose text depends on GCC's own messages. tests/compiler-compare.cjs
# builds every lesson's code and Try it edits with both compilers in the guest.
GCC_ONLY = {
    'number-limits-7': 'this lesson teaches a warning of GCC',
    'pointers-7': 'this lesson teaches a message of GCC',
    'pointers-8': 'this lesson teaches a warning of GCC',
    'first-program-3': 'this lesson uses GCC for its warnings',
    'first-program-4': 'this lesson teaches GCC’s messages',
    'values-1': 'this lesson uses GCC for its warnings',
    'functions-1': 'this lesson uses GCC for its warnings',
    'functions-5': 'this lesson uses GCC for its warnings',
}


class PilotParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.lessons = []
        self.current = None
        self.capture = None
        self.buffer = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        classes = values.get('class', '').split()
        if tag == 'article' and 'data-lesson' in values:
            self.current = {'id': values['data-lesson'], 'code': '', 'target': '', 'question': '', 'choices': [],
                            'guess': False, 'answer': None, 'feedback': [], 'takeaway': '', 'order': [], 'quiz': False}
            self.lessons.append(self.current)
        elif self.current is not None:
            if (tag in ('div', 'section', 'fieldset', 'details') and not {'bar', 'controls'} & set(classes)) or \
                    (tag == 'p' and 'takeaway' in classes):
                self.current['order'].append(' '.join([tag, *classes]))
            if 'data-expected' in values or 'data-prediction' in values:
                self.current['quiz'] = True
            if tag == 'textarea' and 'data-code' in values:
                self.start('code')
            elif tag == 'pre' and 'data-target' in values:
                self.start('target')
            elif tag == 'span' and 'lesson-question' in classes:
                self.start('question')
            elif tag == 'template' and 'data-feedback' in values:
                self.current['feedback'].append(values['data-feedback'])
            elif tag == 'p' and 'takeaway' in classes:
                self.start('takeaway')
            elif 'data-predict' in values:
                self.current['answer'] = values['data-answer']
            elif tag == 'input' and values.get('type') == 'radio':
                self.current['choices'].append(values['value'])
            elif tag == 'input' and 'data-guess' in values:
                self.current['guess'] = True

    def start(self, name):
        self.capture = name
        self.buffer = []

    def handle_data(self, data):
        if self.capture:
            self.buffer.append(data)

    def handle_endtag(self, tag):
        if self.current is None:
            return
        ends = {'code': 'textarea', 'target': 'pre', 'question': 'span', 'takeaway': 'p'}
        if self.capture and ends[self.capture] == tag:
            self.current[self.capture] = ''.join(self.buffer)
            self.capture = None
        elif tag == 'article':
            self.current = None
            self.capture = None


class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if 'id' in values:
            self.ids.add(values['id'])
        for name in ('href', 'src'):
            if name in values:
                self.links.append(values[name])


def parse_links(path):
    parser = LinkParser()
    parser.feed(path.read_text())
    return parser


# Each lesson and each chapter task has its own page, in this order.
LESSON_PAGES = {
    'first-program': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'values': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    # Its other lessons and its task follow. tests/test_typed_input.py has more for lessons that ask for input.
    'decisions-loops': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'lesson-8', 'lesson-9', 'task'],
    'functions': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'arrays-text': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'lines-text': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'pointers': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'lesson-8', 'task'],
    'number-limits': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'heap-memory': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'structs': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'more-pointers': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'bits-bytes': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'files': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'several-files': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'find-faults': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'counting-work': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'searching': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'recursion': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'sorting': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'strategies': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'lists': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'stacks-queues': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'hash-tables': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'search-trees': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'lesson-7', 'task'],
    'heaps': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'graphs': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'table': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'parsing': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'queries': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'saving': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'pages': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'index': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'query-plans': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'recovery': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'finish-database': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'lanes': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'processor-choice': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'columns': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'row-masks': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'column-totals': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'bit-packing': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'varints': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'byte-order': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'half-floats': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'],
    'first-gpu': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
}
# Old addresses of renamed lessons: Lesson 1.5 was Lesson 1.6 until 2026-12-21.
RENAMED_ANCHORS = {'first-program': {'lesson-6': 'lesson-5'}}
CHAPTER_TITLES = {'first-program': 'Chapter 1: Your first C program', 'values': 'Chapter 2: Values, types, and expressions',
                  'decisions-loops': 'Chapter 3: Decisions and loops', 'functions': 'Chapter 4: Functions',
                  'arrays-text': 'Chapter 5: Arrays and text',
                  'lines-text': 'Chapter 6: Lines of text',
                  'pointers': 'Chapter 7: Pointers',
                  'number-limits': 'Chapter 8: Numbers at their limits',
                  'heap-memory': 'Chapter 9: Memory you ask for',
                  'structs': 'Chapter 10: Structs',
                  'more-pointers': 'Chapter 11: More with pointers',
                  'bits-bytes': 'Chapter 12: Bits and bytes',
                  'files': 'Chapter 13: Files', 'several-files': 'Chapter 14: Programs in several files',
                  'find-faults': 'Chapter 15: Finding faults',
                  'counting-work': 'Chapter 16: Counting work',
                  'searching': 'Chapter 17: Searching',
                  'recursion': 'Chapter 18: Recursion',
                  'sorting': 'Chapter 19: Sorting',
                  'strategies': 'Chapter 20: Trying, choosing, remembering',
                  'lists': 'Chapter 21: Growing arrays and linked lists',
                  'stacks-queues': 'Chapter 22: Stacks and queues',
                  'hash-tables': 'Chapter 23: Hash tables',
                  'search-trees': 'Chapter 24: Search trees',
                  'heaps': 'Chapter 25: Heaps',
                  'graphs': 'Chapter 26: Graphs',
                  'table': 'Chapter 27: A table in memory',
                  'parsing': 'Chapter 28: Understanding a command',
                  'queries': 'Chapter 29: Answering questions',
                  'saving': 'Chapter 30: Keeping the data',
                  'pages': 'Chapter 31: Pages',
                  'index': 'Chapter 32: An index',
                  'query-plans': 'Chapter 33: Choosing the fast way',
                  'recovery': 'Chapter 34: All or nothing',
                  'finish-database': 'Chapter 35: Testing and finishing',
                  'lanes': 'Chapter 36: Several values at once',
                  'processor-choice': 'Chapter 37: One program, several processors',
                  'columns': 'Chapter 38: Columns side by side',
                  'row-masks': 'Chapter 39: Choosing rows with a mask',
                  'column-totals': 'Chapter 40: Adding up a column',
                  'bit-packing': 'Chapter 41: Packing numbers into bits',
                  'varints': 'Chapter 42: Numbers of any length',
                  'byte-order': 'Chapter 43: Files from other machines',
                  'half-floats': 'Chapter 44: Half-size floats',
                  'first-gpu': 'Chapter 45: Your first GPU program'}


# Lessons after a chapter's task that nobody has to do. The chapter does not count them.
OPTIONAL_LESSONS = {'processor-choice': ['lesson-7']}


def lesson_paths(name):
    return [ROOT/'site/chapters'/name/folder/'index.html' for folder in LESSON_PAGES[name]]


def all_pages():
    pages = [ROOT/'site/index.html', ROOT/'site/how-it-works/index.html']
    for name in LESSON_PAGES:
        pages += [ROOT/'site/chapters'/name/'index.html', *lesson_paths(name)]
    pages += [ROOT/'site/chapters'/name/folder/'index.html' for name, folders in OPTIONAL_LESSONS.items() for folder in folders]
    return pages + sorted((ROOT/'site/projects').glob('*/index.html')) + sorted((ROOT/'site/chapters').glob('*/write/index.html'))


def parse_chapter(name):
    """A chapter's lesson pages, in order, as one text, and their lessons."""
    return parse_pages(lesson_paths(name))


def parse_pages(paths):
    raw = ''.join(path.read_text() for path in paths)
    parser = PilotParser()
    parser.feed(raw)
    return raw, parser.lessons


def optional_paths(name):
    return [ROOT/'site/chapters'/name/folder/'index.html' for folder in OPTIONAL_LESSONS.get(name, [])]


def host_build(gcc, source, werror=False, limit=3):
    """Builds and runs a program with the host GCC, or TinyCC, and the guest's flags."""
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        sources = write_program(root, source)
        flags = ['-Wall'] if Path(gcc).name == 'tcc' else ['-std=c17', '-Wall', '-Wextra'] + (['-Werror'] if werror else [])
        # Plain quotes and a bare file name, as GCC prints them in the guest.
        compiled = subprocess.run([gcc, *flags, *sources, '-o', 'program'], cwd=root, env={**os.environ, 'LC_ALL': 'C'},
                                  capture_output=True, text=True, timeout=30)
        if compiled.returncode:
            return compiled, None
        # The guest limits every file a command writes, its output included, to 48 KB
        # (site/chapters/messages.mjs). The output goes to files here too, as a pipe has
        # no such limit: a program that prints without end stops at 48 KB, as on the page,
        # instead of writing hundreds of megabytes in the time it is given.
        with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
            try:
                # In its own folder, as in the guest: the programs of Chapter 13 write files there.
                # ulimit -f counts blocks of 512 bytes, as in the guest's ulimit -f 96.
                executed = subprocess.run(['sh', '-c', 'ulimit -f %d && exec ./program' % (GUEST_FILE_BYTES // 512)],
                                          cwd=root, stdout=out, stderr=err, timeout=limit)
            except subprocess.TimeoutExpired:
                # As timeout reports it in the guest: a loop that never ends.
                return compiled, subprocess.CompletedProcess(['program'], 124, '', '')
            text = []
            for file in (out, err):
                file.seek(0)
                text.append(file.read().decode('utf-8', errors='replace'))
        # A signal as the guest's shell reports it: 139 for a segmentation fault, 153 past the limit.
        status = executed.returncode if executed.returncode >= 0 else 128 - executed.returncode
        return compiled, subprocess.CompletedProcess(['program'], status, *text)


class FixParser(HTMLParser):
    """Reads a lesson page's Fix this code section as pilot.mjs's fixSpec does."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.spec = {'hints': [], 'hintText': [], 'variant': None, 'noWarnings': False, 'passes': [], 'passText': []}
        self.gpu = False
        self.capture = None
        self.buffer = []
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'article':
            self.gpu = values.get('data-compiler') == 'gpu'
        if 'data-fix' in values:
            self.spec['noWarnings'] = 'data-fix-no-warnings' in values
            self.spec['gpu'] = self.gpu
            if 'data-fix-variant-pattern' in values:
                self.spec['variant'] = {'pattern': values['data-fix-variant-pattern'],
                                        'replacement': values['data-fix-variant-replacement'], 'also': None}
                if 'data-fix-variant-also-pattern' in values:
                    self.spec['variant']['also'] = {'pattern': values['data-fix-variant-also-pattern'],
                                                    'replacement': values['data-fix-variant-also-replacement']}
        for name in ('data-fix-source', 'data-fix-target', 'data-fix-variant-target'):
            if name in values:
                self.capture, self.buffer, self.tag = name, [], tag
        if tag == 'template' and 'data-fix-pass' in values:
            # The usual words first, then those for each other way of being right.
            if 'data-when-code' in values:
                self.spec['passes'].append(values['data-when-code'])
            self.capture, self.buffer, self.tag = 'pass', [], 'template'
            self.passWhen = values.get('data-when-code')
        elif tag == 'template' and 'data-fix-hint' in values:
            self.spec['hints'].append({'phase': values['data-phase'], **{
                key: values['data-when-' + name] for key, name in (('error', 'error'), ('output', 'output'),
                    ('warning', 'warning'), ('source', 'source'), ('code', 'code'), ('sourceNot', 'source-not')) if 'data-when-' + name in values}})
            self.capture, self.buffer, self.tag = 'hint', [], 'template'
        elif self.capture in ('hint', 'pass'):
            self.buffer.append(self.get_starttag_text())

    def handle_data(self, data):
        if self.capture:
            self.buffer.append(data if self.capture not in ('hint', 'pass') else html.escape(data, quote=False))

    def handle_endtag(self, tag):
        if self.capture and tag == self.tag:
            text = ''.join(self.buffer)
            if self.capture == 'hint':
                self.spec['hintText'].append(text)
            elif self.capture == 'pass':
                if self.passWhen is None:
                    self.spec['passText'].insert(0, text)
                else:
                    self.spec['passText'].append(text)
            elif self.capture == 'data-fix-source':
                self.spec['faulty'] = text + '\n'
            elif self.capture == 'data-fix-target':
                self.spec['target'] = text
            else:
                self.spec['variant']['target'] = text
            self.capture = None
        elif self.capture in ('hint', 'pass'):
            self.buffer.append('</%s>' % tag)


def fix_spec(lesson):
    chapter, number = lesson.rsplit('-', 1)
    parser = FixParser()
    parser.feed((ROOT/'site/chapters'/chapter/('lesson-' + number)/'index.html').read_text())
    return parser.spec


def gcc_result(gcc, source, spec):
    """What the runner reports for a build of the source: the build, the run and,
    when the output matches, the re-run with one value changed (site/machine.mjs)."""
    def outcome(text):
        compiled, executed = host_build(gcc, text)
        compile = {'status': compiled.returncode, 'err': compiled.stderr}
        run = executed and {'status': executed.returncode, 'out': executed.stdout, 'err': executed.stderr}
        return compile, run
    compile, run = outcome(source)
    result = {'compile': compile, 'run': run, 'warnings': compile['err'].rstrip() if not compile['status'] else '',
              'source': source}
    variant = spec['variant']
    if variant and run and not run['status'] and \
            run['out'].rstrip('\n').split('\n') == spec['target'].rstrip('\n').split('\n'):
        # A second change, made by the page before the runner makes the first (pilot.mjs).
        also = variant['also'] and re.compile(variant['also']['pattern'])
        pattern = re.compile(variant['pattern'])
        if not pattern.search(source) or (also and not also.search(source)):
            result['variant'] = {'missing': True}
        else:
            copy = also.sub(lambda _: variant['also']['replacement'], source) if also else source
            changed, changed_run = outcome(pattern.sub(lambda _: variant['replacement'], copy) + '\n')
            result['variant'] = {'compile': changed, 'run': changed_run}
    return result


def fix_verdict(node, result, spec):
    """The page's own verdict, from site/chapters/messages.mjs."""
    script = ("import {fixVerdict} from './site/chapters/messages.mjs';"
              "const input = JSON.parse(require_input());"
              "console.log(JSON.stringify(fixVerdict(input.result, input.spec)));")
    script = script.replace('require_input()', "(await import('node:fs')).readFileSync(0, 'utf8')")
    reply = subprocess.run([node, '--input-type=module', '-e', script], cwd=ROOT, capture_output=True, text=True,
                           input=json.dumps({'result': result, 'spec': spec}), timeout=30)
    if reply.returncode:
        raise AssertionError(reply.stderr)
    return json.loads(reply.stdout)


class PilotContent(unittest.TestCase):
    def test_structure_links_and_lesson_form(self):
        expected = {
            'first-program': ['first-program-1', 'first-program-2', 'first-program-3', 'first-program-4', 'first-program-5', 'first-program-task'],
            'values': ['values-1', 'values-2', 'values-3', 'values-4', 'values-5', 'values-task']
        }
        # The answers the approved draft gives (docs/lesson-form-draft.md).
        expected_answers = {'first-program': ['C', 'No', 'C', 'C', '4'], 'values': ['B', 'B', 'C', 'B', 'C']}
        for chapter, ids in expected.items():
            with self.subTest(chapter=chapter):
                raw, lessons = parse_chapter(chapter)
                self.assertEqual([lesson['id'] for lesson in lessons], ids)
                *lessons, task = lessons
                self.assertEqual([lesson['answer'] for lesson in lessons], expected_answers[chapter])
                self.assertNotIn('snowch.github.io', raw)
                self.assertNotIn('href="#/', raw)
                self.assertNotIn('Console', raw)
                self.assertNotIn('Run code', raw)
                self.assertNotIn('Editor tools', raw)
                self.assertIn('href="../../../LICENSE.txt"', raw)
                self.assertRegex(raw, r'<script type="module" src="\.\./\.\./\.\./app\.mjs\?v=[0-9a-f]{12}"></script>')
                self.assertNotIn('Write your prediction before running.', raw)
                # CDG-76 to CDG-86: no end-of-lesson quiz, no typed prediction and no
                # Expected output block. The fix step marks a lesson done.
                self.assertNotIn('Check answer', raw)
                # The page code finds a lesson's Output and build hint by these attributes, one each.
                for name in ('data-output', 'data-hint', 'data-status', 'data-code'):
                    self.assertEqual(len(re.findall(r'\s' + name + r'[\s>=]', raw)), 6, name)
                self.assertNotIn('Expected output', raw)
                for lesson in lessons:
                    with self.subTest(lesson=lesson['id']):
                        self.assertIn('int main', lesson['code'])
                        self.assertFalse(lesson['quiz'])
                        # One specific question, answered by running the example.
                        self.assertTrue(lesson['question'].strip().endswith('?'), lesson['question'])
                        if lesson['guess']:
                            # A typed answer only for one number the lesson can check (CDG-80).
                            self.assertEqual(lesson['choices'], [])
                            self.assertIn('*', lesson['feedback'])
                        else:
                            # Two to four choices, each with its own feedback, and the answer among them.
                            self.assertIn(len(lesson['choices']), (2, 3, 4))
                            self.assertEqual(lesson['feedback'][:-1], lesson['choices'])
                            self.assertIn(lesson['answer'], lesson['choices'])
                        # Feedback for a learner who ran without choosing.
                        self.assertEqual(lesson['feedback'][-1], '')
                        self.assertTrue(lesson['takeaway'].startswith('Remember:'))
                        # The program, then the question, then Build and run with Output, then
                        # the Walkthrough, Fix this code and the done bar: the page order is
                        # the reading order at every width (CDG-81, WCAG 1.3.2 and 2.4.3).
                        order = [item for item in lesson['order'] if item.split()[-1] in (
                            'lesson-predict', 'lesson-code', 'lesson-run', 'lesson-explain', 'lesson-fix', 'lesson-done')]
                        self.assertEqual([item.split()[-1] for item in order], [
                            'lesson-code', 'lesson-predict', 'lesson-run', 'lesson-explain', 'lesson-fix', 'lesson-done'])
                        self.assertEqual(lesson['order'][-1], 'div lesson-done')
                # The chapter task has a target the page checks, and no quiz.
                self.assertTrue(task['target'])
                self.assertIsNone(task['answer'])
        index = (ROOT/'site/index.html').read_text()
        self.assertIn('chapters/first-program/', index)
        self.assertIn('href="LICENSE.txt"', index)

    def test_every_page_has_the_tab_icon(self):
        icon = (ROOT/'site/icon.svg').read_text()
        self.assertIn('MIT licence: see LICENSE.txt', icon)
        self.assertNotIn('<text', icon, 'the letter is a drawing, not a font')
        # The manual set's pages are fragments for the manual reader, not pages (build.pages).
        for page in [ROOT/path for path in build.pages()]:
            with self.subTest(page=str(page.relative_to(ROOT))):
                href = re.findall(r'<link rel="icon" type="image/svg\+xml" href="([^"]+)">', page.read_text())
                self.assertEqual([(page.parent/item).resolve() for item in href], [(ROOT/'site/icon.svg').resolve()])

    def test_one_source_block_per_page(self):
        """Shared rules HC-35, HC-36, SD-1, RRC-2 and RRC-10 (source link placement of
        2026-12-20, collapsed on 2026-12-21, contract decision 47): each page has one
        Source and licences block in its footer, one line and closed by default, with the
        runtime name and version, each source file with size and SHA-256, the release page
        and reporting. The header links to it beside Code runner. The two warnings
        start the block and stand nowhere else on the page (RRC-17): the first-start
        introduction shows them in plain sight. The compiler is chosen in Settings, and a
        lesson has no line about it. CDG-49 and CDG-51:
        nothing else sits between an editor and its Output. runtime_pin.py html checks the
        runtime's part byte for byte, and the disclosure."""
        runtime = json.loads((ROOT/'runtime.json').read_text())['runtimes'][0]
        release = 'https://github.com/' + runtime['repository'] + '/releases/'
        warnings = '<p>Use trusted code only. Keep secrets out of the guest.</p>\n'
        footers = set()
        for path in all_pages():
            prefix = '../' * (len(path.relative_to(ROOT/'site').parts) - 1)
            raw = path.read_text()
            with self.subTest(page=path.relative_to(ROOT/'site').as_posix()):
                footer = raw[raw.index('<footer>'):raw.index('</footer>')]
                footers.add(footer.replace('"' + prefix, '"') if prefix else footer)
                self.assertNotIn('release-sources', raw)
                self.assertEqual(raw.count('id="source-and-licences"'), 1)
                self.assertIn('<section id="source-and-licences" class="source-block" tabindex="-1"', footer)
                self.assertTrue(footer.startswith(
                    '<footer>\n<details class="source-details">\n'
                    '<summary><h2 id="source-and-licences-title">Source and licences</h2></summary>\n<section '))
                block = footer[footer.index('<section'):footer.index('</section>')]
                self.assertNotIn('<details', block)
                # The warnings once per page, first in the block, with the runtime's version.
                self.assertEqual(raw.count('Use trusted code only'), 1)
                self.assertEqual(raw.count('Keep secrets out of the guest'), 1)
                main = raw[raw.index('<main'):raw.index('</main>')]
                self.assertRegex(block, r'^<section [^>]*>\n' + re.escape(warnings) + '<div class="runtime-sources"')
                for gone in ('safety-note', 'compiler-choice', 'pilot-runtime', 'data-run ', 'Run last build', 'App status'):
                    self.assertNotIn(gone, raw)
                self.assertIn(f'<div class="runtime-sources" data-runtime="{runtime["tag"]}">', block)
                for link in (release + 'download/' + runtime['tag'] + '/linux-base-source.tar',
                             release + 'tag/' + runtime['tag'], runtime['runtime_url'] + 'index.html',
                             prefix + 'LICENSE.txt', prefix + 'shell/header-controls.LICENSE.txt', prefix + 'manuals/NOTICE.md', '#report-a-concern',
                             'https://github.com/snowch-labs/course-and-lab-shared/tree/' + build.REV):
                    self.assertIn(link + '"', block)
                # The v0.1 runtime's folder is not part of the course any more.
                self.assertNotRegex(raw, r'href="[^"]*linux/site/|href="(\.\./)*linux/|v0\.1\.0-rc')
                # No source links in the reading path.
                for admin in ('linux-base-source', 'releases/tag', 'pilot-runtime-links',
                              'runtime-status', 'Stop Linux'):
                    self.assertNotIn(admin, main)
                # The link to the block is beside Build and run, not in the header.
                header = raw[raw.index('<header'):raw.index('</header>')]
                self.assertIn('<div class="header-actions"></div>', header)
                self.assertEqual(raw.count('data-source-link'), raw.count('data-build>'))
        # One block, the same on every page apart from relative links, so a page change keeps it.
        self.assertEqual(len(footers), 1)
        for chapter in ('first-program', 'values'):
            raw, _ = parse_chapter(chapter)
            # A lesson's editor and its Output sit together in one column (CDG-49, CDG-51).
            # In a lesson the question comes between them in the page, and the
            # layout puts it in the other column on wide screens.
            editors = re.split(r'<div class="(?:lesson-card"><div class="lesson-code|lesson-card lesson-code)">', raw)[1:]
            self.assertEqual(len(editors), raw.count('data-build'))
            self.assertEqual(len(editors), 6)
            articles = re.findall(r'<article id="[^"]+" data-lesson="([^"]+)"( data-compiler="gcc")?[ >]', raw)
            self.assertEqual(len(articles), len(editors))
            for index, editor in enumerate(editors):
                lesson, fixed = articles[index]
                with self.subTest(chapter=chapter, editor=index):
                    between = editor[editor.index('</textarea>'):editor.index('data-output')]
                    # A lesson whose text depends on GCC's own messages always builds with GCC.
                    self.assertEqual(bool(fixed), lesson in GCC_ONLY)
                    self.assertNotIn('checkbox', between)
                    # One link: to the source, beside Build and run.
                    between = between.replace('<a class="source-link" href="#source-and-licences" data-source-link>Source and licences</a>', '', 1)
                    for admin in ('<a ', 'Stop Linux', 'TinyCC'):
                        self.assertNotIn(admin, between)
            header = raw[raw.index('<header'):raw.index('</header>')]
            self.assertIn('<a class="brand" href="../../../" data-home><span aria-hidden="true">C</span> C Foundry</a>', header)
        home = (ROOT/'site/index.html').read_text()
        self.assertIn('<a class="brand" href="./" data-home>', home)
        # The home page lists the course. It has no editor and starts nothing itself:
        # the header's Code runner and the block in the footer are as on every page.
        main = home[home.index('<main'):home.index('</main>')]
        for gone in ('<textarea', '<button', 'checkbox', 'Stop Linux', 'data-release', 'id="prepared"', 'id="compiler"'):
            self.assertNotIn(gone, main)

    def test_saved_work_uses_the_draft_keys(self):
        """SE-7, SE-25 and CDG-33: the course, not Linux, keeps the learner's choice, the
        example and fix drafts, the last output, what step 3 shows (yours) and completion, under the keys
        the drafts already use. A saved typed prediction or quiz answer is not written back."""
        pilot = (ROOT/'site/chapters/pilot.mjs').read_text()
        self.assertIn("key: 'c-foundry:pilot:' + article.dataset.lesson", pilot)
        self.assertIn('return {form:2, mode:lesson.mode, code:lesson.example, fix:lesson.fix, fixVersion:lesson.form.fix.version, '
                      'choice:lesson.choice, marked:lesson.marked,\n      opened:lesson.opened, output:lesson.saved, yours:lesson.yours ?? undefined, done:lesson.done, started:lesson.started,\n      '
                      'tries:lesson.tries || undefined, questionVersion:lesson.form.question, newQuestion:lesson.unasked || undefined, newFix:lesson.unread || undefined, oldFix:lesson.oldFix || undefined, ...lesson.steps?.record()};', pilot)
        # A lesson in steps adds the learner's place, and nothing that the long form reads.
        steps = (ROOT/'site/chapters/steps.mjs').read_text()
        self.assertIn('record: () => ({step: current, ran, told, walked: walked || undefined, fixed: finished()}),', steps)
        self.assertNotIn('localStorage', steps)
        self.assertIn('return {code:lesson.code.value, output:lesson.saved, done:lesson.done, started:lesson.started, tries:lesson.tries || undefined, ...lesson.project?.record()};', pilot)
        self.assertNotIn('quiz:lesson', pilot)
        self.assertNotIn('prediction:lesson', pilot)
        # The home page reads the same records for its done marks and keeps none of its own.
        home = (ROOT/'site/home.mjs').read_text()
        self.assertIn("const PREFIX = 'c-foundry:pilot:';", home)
        self.assertNotIn('setItem', home)

    def test_a_lesson_can_be_repeated(self):
        """A learner can repeat any question, any fix step and any lesson without clearing
        browser data. tests/repeat-browser.cjs does it on every page. pilot.mjs makes the
        controls, so a page without scripts shows none and every new lesson has them."""
        pilot = (ROOT/'site/chapters/pilot.mjs').read_text()
        for label, count in (("'Try again'", 2), ("'Start this lesson again'", 1), ("'Start this task again'", 1)):
            self.assertEqual(pilot.count(label), count, label)
        # Only one lesson's record goes: nothing clears storage as a whole.
        self.assertNotRegex(pilot, r'(?:local|session)Storage\.clear|storage\.clear')
        for call in re.findall(r'localStorage\.removeItem\([^)]*\)', pilot):
            self.assertEqual(call, 'localStorage.removeItem(lesson.key)')
        # Every write checks first that no other tab started the lesson again.
        # The other writes are the note that edits are saved, which is no lesson's work,
        # and the mark a restart leaves in place of the work.
        self.assertEqual(re.findall(r'localStorage\.setItem\(.*', pilot), [
            "localStorage.setItem(EDITS_KEY, '1');",
            'localStorage.setItem(lesson.key, text);',
            'localStorage.setItem(lesson.key, mark);'])
        self.assertIn('if (restarted(lesson)) {', pilot[pilot.index('function write('):pilot.index('localStorage.setItem(lesson.key, text)')])
        # Starting again never stops Linux or changes the compiler choice.
        again = pilot[pilot.index('function toStart('):pilot.index('function mountForm(')]
        self.assertNotRegex(again, r'runner\.|environment\.|chooseCompiler')
        for page in (ROOT/'site/chapters').glob('*/*/index.html'):
            for made in ('data-again', 'Start this lesson again', 'Try again<'):
                self.assertNotIn(made, page.read_text(), page)

    def test_lessons_in_steps(self):
        """A page opts into steps with <ol class="steps">, and steps.mjs does the rest. The page
        itself has four steps in order, all open, each a heading and its parts, so it is whole
        without scripts. What the script makes is in no page, and neither is a control that steps
        do not have."""
        found = []
        for path in all_pages():
            raw = path.read_text()
            if '<ol class="steps">' not in raw:
                self.assertNotIn('is-steps', raw)
                continue
            name = path.parent.relative_to(ROOT/'site/chapters').as_posix()
            found.append(name)
            with self.subTest(page=name):
                self.check_steps(raw)
        self.assertEqual(found, [f'{chapter}/{folder}' for pages in (LESSON_PAGES, OPTIONAL_LESSONS) for chapter, folders in pages.items() for folder in folders if folder != 'task'])

    def test_step_3_shows_the_output_it_speaks_of(self):
        """On a phone Output stays in step 2. So when step 3 speaks of what the program printed, step 3 shows it:
        as a block that is the real output, or as words and numbers in its table or sentences."""
        text = lambda part: html.unescape(re.sub(r'<[^>]+>', ' ', part))
        words = lambda part: set(re.findall(r'\w+|[^\w\s]+', part.lower()))
        known = {step['lesson']: step for step in json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']}
        asks = {step['lesson']: step for step in json.loads((ROOT/'tests/typed-steps.json').read_text())['lessons']}
        silent = []
        for path in all_pages():
            raw = path.read_text()
            if '<ol class="steps">' not in raw:
                continue
            name = re.search(r'data-lesson="([^"]+)"', raw)[1]
            explain = raw.split('data-explain>\n')[1].split('\n</div>\n')[0]
            said = text(explain + ''.join(re.findall(r'<template data-feedback="[^"]*">(.*?)</template>', raw, re.S)))
            if not re.search(r'\bOutput\b|\bprint', said):
                silent.append(name)
                continue
            with self.subTest(lesson=name):
                block = re.search(r'<pre class="output has-output" data-step-output>(.*?)</pre>', explain, re.S)
                if re.search(r'<article [^>]*data-debugger', raw):
                    # Output holds what GDB showed, and step 3 shows all of it. tests/gdb-real.cjs
                    # compares it with the transcript on real Linux. Its line names the commands that step 2 lists.
                    commands = re.search(r'<article [^>]*data-lines="([^"]+)"', raw)[1].split(', then ')
                    said = ', '.join(commands[:-1]) + ' and ' + commands[-1]
                    self.assertRegex(explain, '^' + re.escape(f'<p data-changed="You changed the example. With the given program, when you type {said}, GDB shows:">'
                                                              f'When you type {said}, GDB shows:</p>') +
                                     r'\n<pre class="output has-output" data-step-output>(?:Reading symbols from \./program\.\.\.\n)?\(gdb\) ')
                    continue
                # A message of the compiler or the linker, in a block of code. tests/your-run-real.cjs compares
                # the whole block of 1.4 and of 14.3 with what GCC prints in the guest; tests/pilot-real-browser.cjs
                # also does so for 14.3, in the starters of its chapter.
                message = re.search(r'<pre class="code-block" data-step-output><code>(.*?)</code></pre>', explain, re.S)
                if message:
                    self.assertIn(known[name]['starterBuildFails'], text(message[1]))
                if name in asks:
                    # The question, the first number as the learner types it, and what the program prints then.
                    first = asks[name]['example'][0]
                    out, number = first['out'], first['lines'][0]
                    question = re.match(r'.*?\? ', out)[0]
                    if block:
                        self.assertEqual(text(block[1].replace('<b class="program-typed">', '').replace('</b>', '')), f'{question}{number}\n{out[len(question):]}'.rstrip('\n'))
                    out = out.replace(question, '')
                else:
                    out = known[name].get('starterBuildFails') or known[name].get('starterError') or known[name]['starter']
                    if block:
                        self.assertEqual(out, text(block[1]))
                self.assertLessEqual(words(out), words(text(explain)), 'step 3 speaks of an output that it does not show')
        # Their texts speak of the conditions and of the passes, and of nothing that is printed.
        self.assertEqual(silent, ['decisions-loops-4', 'decisions-loops-6'])

    def test_step_3_says_when_its_block_is_of_the_given_program(self):
        """After a run of the example, step 3's block holds the output of that run (pilot.mjs, showYours). After a run
        of a changed example it holds the output of the program as given, and the line above it says so: the usual
        line, or the lesson's own (data-changed). tests/your-run-real.cjs runs both on real Linux."""
        changed = re.search(r"const CHANGED = '([^']+)';", (ROOT/'site/chapters/pilot.mjs').read_text())[1]
        self.assertEqual(changed, 'You changed the example. The given program prints:')
        blocks = 0
        for path in all_pages():
            raw = path.read_text()
            if '<ol class="steps">' not in raw:
                continue
            with self.subTest(page=str(path.relative_to(ROOT))):
                explain = raw.split('data-explain>\n')[1].split('\n</div>\n')[0]
                self.assertNotIn('data-step-output', raw.replace(explain, ''))
                found = re.findall(r'<p( data-changed="([^"]*)")?>(.*?)</p>\n<pre class="[^"]*" data-step-output>', explain)
                # One block, right below its line.
                self.assertEqual(len(found), explain.count('data-step-output'))
                self.assertLessEqual(len(found), 1)
                for has, words, lead in found:
                    blocks += 1
                    if lead == 'The program prints:':
                        self.assertFalse(has)
                        continue
                    self.assertTrue(words.startswith('You changed the example. '), lead)
                    self.assertNotIn('<', words)
        self.assertEqual(blocks, 259)

    def test_no_step_sends_the_learner_back(self):
        """A hint or a goal never tells the learner to look at an earlier step: that step is closed."""
        for path in all_pages():
            with self.subTest(page=path.parent.name):
                self.assertNotRegex(path.read_text(), r'(?i)\b(?:look at|see|read|go back to|open|in) [^.<]*\bstep [1-3]\b')

    def check_steps(self, raw):
        self.assertEqual(raw.count('<div class="lesson-form is-steps">\n<ol class="steps">\n'), 1)
        steps = re.findall(r'<li class="step" data-step="(\w+)">\n<h2 class="step-title" id="step-(\d)">([^<]+)</h2>\n<div class="step-body">\n(.*?)</div>\n</li>\n',
                           raw, re.S)
        self.assertEqual([step[:3] for step in steps], [
            ('read', '1', 'Read the program and guess'), ('run', '2', 'Run the program'),
            ('why', '3', 'What happened'), ('fix', '4', 'Fix a program and check it')])
        for body, parts in zip([step[3] for step in steps], (
                ('data-code', 'data-storage', 'data-position', 'data-predict ', 'data-choices', 'data-predict-result'),
                ('data-build', 'data-status', 'data-output', 'data-hint'),
                ('data-predict-feedback', 'data-explain', 'takeaway'),
                ('data-fix ', 'data-fix-goal', 'data-fix-source', 'data-fix-feedback', 'data-donebar'))):
            places = [body.index(part) for part in parts]
            self.assertEqual(places, sorted(places), parts)
        # Run it says what to type or what to read before the button.
        self.assertRegex(steps[1][3], r'^<p>[A-Z].+</p>\n<div class="lesson-card lesson-run"( data-long-output)?>')
        for gone in ('data-run ', 'data-fix-load', 'data-fix-back', 'data-skip', 'data-predict-step', 'lesson-step',
                     'data-next', 'step-slot', 'steps-bench', 'aria-expanded', 'Fix this code</', 'the buttons'):
            self.assertNotIn(gone, raw)

    def test_try_it_edits(self):
        gcc = host_compiler()
        if gcc is None:
            self.skipTest('GCC is unavailable')
        # Edits the Try it steps ask for. tests/pilot-real-browser.cjs builds the same
        # edits in the guest with GCC 12.2; this check uses the host GCC.
        edits = json.loads((ROOT/'tests/try-it-edits.json').read_text())['edits']
        lessons = {lesson['id']: lesson for chapter in ('first-program', 'values', 'decisions-loops', 'functions', 'arrays-text', 'pointers', 'number-limits', 'heap-memory', 'structs', 'more-pointers', 'bits-bytes', 'files', 'several-files', 'find-faults', 'counting-work', 'searching', 'recursion', 'sorting', 'strategies', 'lists', 'stacks-queues', 'hash-tables', 'search-trees', 'heaps', 'graphs', 'table', 'parsing', 'queries', 'saving', 'pages', 'index', 'query-plans', 'recovery', 'finish-database', 'lanes', 'processor-choice', 'columns', 'row-masks', 'column-totals', 'bit-packing', 'varints', 'byte-order', 'half-floats', 'first-gpu') for lesson in parse_chapter(chapter)[1]}
        lessons |= {lesson['id']: lesson for chapter in OPTIONAL_LESSONS for lesson in parse_pages(optional_paths(chapter))[1]}
        self.assertGreaterEqual(len(edits), 13)
        for edit in edits:
            code = lessons[edit['lesson']]['code']
            for old, new in edit['replace']:
                self.assertEqual(code.count(old), 1, old)
                code = code.replace(old, new)
            with self.subTest(lesson=edit['lesson'], output=edit['output']), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                sources = write_program(root, code)
                compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', *([] if 'warns' in edit else ['-Werror']), *sources, '-o', 'program'], cwd=root, capture_output=True, text=True, timeout=30)
                self.assertEqual(compiled.returncode, 0, compiled.stderr)
                # Lesson 8.7 is about a warning of GCC, and its edit keeps the line that gets it.
                self.assertIn(edit.get('warns', ''), compiled.stderr)
                executed = subprocess.run([str(root/'program')], cwd=root, capture_output=True, text=True, timeout=10)
                self.assertEqual((executed.returncode, executed.stdout.rstrip('\n')), (edit['status'], edit['output']))

    def test_chapter_tasks_are_achievable(self):
        gcc = host_compiler()
        if gcc is None:
            self.skipTest('GCC is unavailable')
        # Reference solutions; the guest test builds the same programs.
        solutions = {
            'first-program': '#include <stdio.h>\n\nint main(void) {\n    printf("Battery: 45%%\\n");\n    printf("Charging\\n");\n    return 0;\n}\n',
            'values': ('#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n'
                       '    printf("Each child gets %d biscuits.\\n", biscuits / children);\n'
                       '    printf("%d are left over.\\n", biscuits % children);\n'
                       '    printf("Exact share: %.1f\\n", (double)biscuits / children);\n    return 0;\n}\n'),
        }
        def build_and_run(root, code, strict=True):
            (root/'main.c').write_text(code)
            # The page builds without -Werror; a typed-in answer leaves the variables unused.
            flags = ['-Werror'] if strict else []
            compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', *flags, str(root/'main.c'), '-o', str(root/'program')], capture_output=True, text=True, timeout=30)
            self.assertEqual(compiled.returncode, 0, compiled.stderr)
            return subprocess.run([str(root/'program')], capture_output=True, text=True, timeout=10).stdout.rstrip('\n')

        for chapter, solution in solutions.items():
            raw, lessons = parse_chapter(chapter)
            task = lessons[-1]
            # The answer is not printed anywhere else on the page, so the task needs recall, not copying.
            # The answer that the page offers after three wrong tries is a template, which the page does not show.
            page = re.sub(r'<template data-answer .*?</template>', '', raw, flags=re.S)
            page = re.sub(r'<pre (data-target|data-variant-target hidden)>.*?</pre>', '', page, flags=re.S)
            for line in task['target'].split('\n'):
                self.assertNotIn(line, page)
            with self.subTest(chapter=chapter), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                (root/'main.c').write_text(solution)
                compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', str(root/'main.c'), '-o', str(root/'program')], capture_output=True, text=True, timeout=30)
                self.assertEqual(compiled.returncode, 0, compiled.stderr)
                executed = subprocess.run([str(root/'program')], capture_output=True, text=True, timeout=10)
                self.assertEqual(executed.stdout.rstrip('\n'), task['target'])
                variant = re.search(r'data-variant-pattern="([^"]+)" data-variant-replacement="([^"]+)"', raw)
                if variant:
                    # The page re-runs a matching program with a changed value. A correct
                    # solution passes; one that types the answers into printf does not.
                    pattern, replacement = (html.unescape(part) for part in variant.groups())
                    want = re.search(r'<pre data-variant-target hidden>(.*?)</pre>', raw, re.S).group(1)
                    self.assertEqual(build_and_run(root, re.sub(pattern, replacement, solution)), want)
                    typed = ('#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n'
                             '    printf("Each child gets 2 biscuits.\\n");\n    printf("2 are left over.\\n");\n'
                             '    printf("Exact share: 2.5\\n");\n    return 0;\n}\n')
                    self.assertEqual(build_and_run(root, typed, strict=False), task['target'])
                    self.assertNotEqual(build_and_run(root, re.sub(pattern, replacement, typed), strict=False), want)
                if task['code']:
                    (root/'main.c').write_text(task['code'])
                    compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', str(root/'main.c'), '-o', str(root/'program')], capture_output=True, text=True, timeout=30)
                    self.assertEqual(compiled.returncode, 0, compiled.stderr)

    def test_corrected_claims(self):
        first, _ = parse_chapter('first-program')
        values, lessons = parse_chapter('values')
        # GCC 12.2 in the guest names the printf line, not the next one.
        self.assertNotIn('error on the following line', first)
        self.assertIn("main.c:5:20: error: expected ';' before 'return'", first)
        # 0 - 1 is int arithmetic. Only unsigned operands wrap, and there is no UINT_MIN.
        self.assertNotIn('0 − 1 gives UINT_MAX', values)
        self.assertIn('there is no <code>UINT_MIN</code>', values)
        unsigned = lessons[4]['code']
        self.assertIn('%u', unsigned)
        for operator in ('-=', '=='):
            self.assertNotIn(operator, unsigned)

    def test_a_page_names_its_own_chapter(self):
        """The link back to the list of lessons, and the place at the top, name the chapter that the page is in."""
        for name, title in CHAPTER_TITLES.items():
            number = title.split(':')[0]
            for path in lesson_paths(name):
                with self.subTest(page=f'{name}/{path.parent.name}'):
                    text = path.read_text()
                    self.assertEqual(set(re.findall(r'Back to (Chapter \d+) lessons', text)) - {number}, set())
                    self.assertIn(f'<p class="place" id="lesson-place"><a href="../">{title}</a>', text)

    def test_inline_code_rules(self):
        """The shared guide's rules: inline code names one thing; code with a space,
        equals sign, bracket or pipe goes in a block; no sentence starts with code;
        no punctuation straight after code; at most two code spans a sentence."""
        blocks = re.compile(r'<(p|li|legend|label|caption|figcaption|td|th|summary|template|h[1-6])\b[^>]*>(.*?)</\1>', re.S)
        for chapter in LESSON_PAGES:
            raw, _ = parse_pages([*lesson_paths(chapter), *optional_paths(chapter)])
            # A step is a list item too, but it holds a whole part of the page.
            raw = re.sub(r'<pre\b.*?</pre>|<li class="step"[^>]*>', '', raw, flags=re.S)
            for tag, inner in blocks.findall(raw):
                text = re.sub(r'<input[^>]*>', '', inner).strip()
                spans = re.findall(r'<code>(.*?)</code>', text, re.S)
                alone = len(spans) == 1 and re.fullmatch(r'<code>.*?</code>', text, re.S)
                with self.subTest(chapter=chapter, text=text[:80]):
                    for span in spans:
                        if not alone:
                            self.assertIsNone(re.search(r'[ =()\[\]{}|]', span), span)
                    self.assertIsNone(re.search(r'</code>[.,;:]', text))
                    if not alone:
                        self.assertIsNone(re.search(r'(^|[.!?:]\s+)<code>', re.sub(r'^<strong>[^<]*</strong>\s*', '', text)))
                    for sentence in re.split(r'(?<=[.!?])\s+', text):
                        self.assertLessEqual(sentence.count('<code>'), 2, sentence)

    def test_program_lines_fit_a_phone(self):
        """CDG-81: from 360 px the editor fits 36 characters a line with no wrapping
        (course-parts.css; pilot-browser.cjs measures it). Every line of every example,
        faulty program and task starter keeps to that."""
        site = ROOT / 'site'
        for path in sorted(site.glob('chapters/*/*/index.html')):
            raw = path.read_text()
            programs = re.findall(r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', raw, re.S)
            programs += re.findall(r'<pre[^>]*data-fix-source[^>]*><code>(.*?)</code></pre>', raw, re.S)
            for program in programs:
                for line in html.unescape(program).split('\n'):
                    with self.subTest(page=str(path.relative_to(site)), line=line):
                        self.assertLessEqual(len(line), 36)
                        self.assertNotIn('\t', line)

    def test_one_lesson_per_page(self):
        """The owner's rule of 2026-12-21: one lesson on screen at a time, each at its own
        address. The chapter page lists its lessons with objectives and done marks. Each
        lesson shows its place and leads to the previous and next. Old #lesson-N links
        name a list item that leads to the lesson."""
        for chapter, folders in LESSON_PAGES.items():
            listing = (ROOT/'site/chapters'/chapter/'index.html').read_text()
            main = listing[listing.index('<main'):listing.index('</main>')]
            # Lesson 1.5 was Lesson 1.6. Its old anchor is kept inside its entry.
            for old, new in RENAMED_ANCHORS.get(chapter, {}).items():
                self.assertEqual(main.count(f'id="{old}"'), 1)
                self.assertIn(f'<li id="{new}" data-moved data-lesson="', main)
                self.assertIn(f'"><span id="{old}"></span><a href="{new}/">', main)
                main = main.replace(f'<span id="{old}"></span>', '')
            with self.subTest(chapter=chapter):
                self.assertNotIn('<article', main)
                self.assertNotIn('data-code', main)
                self.assertIn(f'<h1>{CHAPTER_TITLES[chapter]}</h1>', main)
                rows = re.findall(r'<li id="([^"]+)" data-moved data-lesson="([^"]+)"><a href="([^"]+)"><span class="tick" aria-hidden="true"></span>'
                                  r'<span class="n">([^<]+)</span> <span class="what"><span class="name">([^<]+)</span> <span class="objective">(.+?)</span></span>'
                                  r'<span class="state" data-state></span></a></li>', main)
                # A row shortens "Chapter 2 task: share the biscuits" to "Task" and "Share the biscuits".
                # The chapter's number is its place in the plan (CHAPTER_TITLES).
                task = f'{CHAPTER_TITLES[chapter].split(":")[0]} task: '
                items = [(anchor, href, task + name[0].lower() + name[1:] if number == 'Task' else f'{number} {name}', done, objective)
                         for anchor, done, href, number, name, objective in rows]
                self.assertEqual([href for _, href, *_ in items], [folder + '/' for folder in folders])
                self.assertEqual([anchor for anchor, *_ in items],
                                 [('chapter-task' if folder == 'task' else folder) for folder in folders])
                ids = [lesson['id'] for lesson in parse_chapter(chapter)[1]]
                self.assertEqual([done for *_, done, _ in items], ids)
                for *_, objective in items:
                    self.assertTrue(objective.endswith('.'), objective)
                self.assertIn('<p class="place"><a href="../../">Contents</a></p>', main)
            numbered = [folder for folder in folders if folder != 'task']
            # Lessons are numbered without gaps, and each folder carries its number.
            number = int(CHAPTER_TITLES[chapter].split(':')[0].removeprefix('Chapter '))
            self.assertEqual([heading.split(' ')[0] for _, _, heading, _, _ in items[:len(numbered)]],
                             [f'{number}.{i}' for i in range(1, len(numbered) + 1)])
            self.assertEqual(numbered, [f'lesson-{i}' for i in range(1, len(numbered) + 1)])
            self.assertNotIn('There is no Lesson', listing)
            for index, (path, folder, (_, _, heading, _, _)) in enumerate(zip(lesson_paths(chapter), folders, items)):
                raw = path.read_text()
                main = raw[raw.index('<main'):raw.index('</main>')]
                with self.subTest(page=f'{chapter}/{folder}'):
                    # One lesson on the page, with its own heading and address.
                    self.assertEqual(main.count('<article '), 1)
                    self.assertEqual(main.count('<h1'), 1)
                    self.assertIn(f'<h1 aria-describedby="lesson-place">{heading}</h1>', main)
                    self.assertIn(f'<title>{heading} · Chapter', raw)
                    place = 'Chapter task' if folder == 'task' else f'Lesson {numbered.index(folder) + 1} of {len(numbered)}'
                    self.assertIn(f'<p class="place" id="lesson-place"><a href="../">{CHAPTER_TITLES[chapter]}</a> <span>{place}</span></p>', main)
                    pager = re.search(r'<nav class="pager" aria-label="Previous and next">(.*?)</nav>', main).group(1)
                    previous = f'../{folders[index - 1]}/' if index else '../'
                    self.assertIn(f'<a rel="prev" href="{previous}">', pager)
                    if index + 1 < len(folders):
                        self.assertIn(f'<a rel="next" href="../{folders[index + 1]}/">', pager)
                    elif chapter == 'first-program':
                        # The Chapter 1 task leads on to Lesson 2.1.
                        self.assertIn('<a rel="next" href="../../values/lesson-1/">Next: 2.1 Basic types and their printf formats</a>', pager)
                    self.assertEqual('data-progress' in main, folder == 'task')
                    # Links to other lessons go to their pages, not to parts of a chapter page.
                    self.assertIsNone(re.search(r'href="[^"]*#(lesson-\d|chapter-task)"', raw))
        routes = (ROOT/'site/app.mjs').read_text()
        for chapter, folders in LESSON_PAGES.items():
            self.assertIn(f"'chapters/{chapter}/': [{', '.join(repr(f + '/') for f in folders)}]", routes)

    def test_old_lesson_address_leads_to_the_new_one(self):
        """Lesson 1.5's old folder holds a short page that sends the reader on,
        with and without scripts. It keeps the footer, so it shows the source too."""
        old = (ROOT/'site/chapters/first-program/lesson-6/index.html').read_text()
        new = (ROOT/'site/chapters/first-program/lesson-5/index.html').read_text()
        self.assertIn('<meta http-equiv="refresh" content="0; url=../lesson-5/">', old)
        self.assertIn('<link rel="canonical" href="../lesson-5/">', old)
        self.assertIn('<a href="../lesson-5/">1.5 What printf returns</a>', old)
        self.assertNotIn('<script type="module"', old)
        self.assertEqual(old[old.index('<footer>'):], new[new.index('<footer>'):])
        app = (ROOT/'site/app.mjs').read_text()
        self.assertIn("const RENAMED = {'chapters/first-program/lesson-6/': 'chapters/first-program/lesson-5/'};", app)
        self.assertIn('renamed: RENAMED,', app)
        # Every page in site/ is a course page or this one. The manual set's pages are fragments.
        pages = {path.relative_to('site') for path in build.pages()}
        self.assertEqual(pages, {path.relative_to(ROOT/'site') for path in all_pages()} | {Path('chapters/first-program/lesson-6/index.html')})

    def test_renamed_lesson_work_moves_once(self):
        """Work saved for Lesson 1.6 moves to Lesson 1.5's key once. If 1.5 already
        has other work, it stays in use (records carry no time), keeps a done mark
        from either, and 1.6's record is kept under a backup key. Nothing is lost
        when storage fails."""
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const {moveRenamedWork} = await import(process.argv[1]);
const OLD = 'c-foundry:pilot:first-program-6', NEW = 'c-foundry:pilot:first-program-5';
const store = (entries, {failSet = false, failGet = false} = {}) => {
  const map = new Map(Object.entries(entries));
  return {map,
    getItem(key) { if (failGet) throw Error('denied'); return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { if (failSet) throw Error('full'); map.set(key, String(value)); },
    removeItem(key) { map.delete(key); }};
};
const run = (entries, options) => { const s = store(entries, options); moveRenamedWork(s); moveRenamedWork(s); return Object.fromEntries(s.map); };
console.log(JSON.stringify({
  moved: run({[OLD]: 'old', other: 'x'}),
  kept: run({[OLD]: 'old', [NEW]: 'new'}),
  same: run({[OLD]: 'same', [NEW]: 'same'}),
  done: run({[OLD]: '{"code":"a","done":true}', [NEW]: '{"code":"b","done":false}'}),
  none: run({[NEW]: 'new'}),
  full: run({[OLD]: 'old'}, {failSet: true}),
  denied: run({[OLD]: 'old'}, {failGet: true}),
  blocked: (() => { Object.defineProperty(globalThis, 'localStorage', {get() { throw Error('blocked'); }}); moveRenamedWork(); return 'no error'; })(),
}));
'''
        url = (ROOT/'site/chapters/pilot.mjs').as_uri()
        result = subprocess.run([node, '--input-type=module', '-e', script, url], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        old, new = 'c-foundry:pilot:first-program-6', 'c-foundry:pilot:first-program-5'
        self.assertEqual(json.loads(result.stdout), {
            'moved': {new: 'old', 'other': 'x'},
            'kept': {new: 'new', old + ':kept': 'old'},
            'same': {new: 'same'},
            'done': {new: '{"code":"b","done":true}', old + ':kept': '{"code":"a","done":true}'},
            'none': {new: 'new'},
            'full': {old: 'old'},
            'denied': {old: 'old'},
            'blocked': 'no error',
        })
        self.assertIn('  moveRenamedWork();\n', (ROOT/'site/chapters/pilot.mjs').read_text())

    def test_little_to_read_before_the_question(self):
        """At most two short things stand before a lesson's question. A snippet belongs to the
        paragraph beside it."""
        for path in [path for name in LESSON_PAGES for path in lesson_paths(name) if 'data-fix-source' in path.read_text()]:
            page = path.read_text()
            before = page[page.index('</h1>'):page.index('<div class="lesson-form')]
            with self.subTest(page=path.relative_to(ROOT).as_posix()):
                self.assertLessEqual(before.count('<p>') + before.count('<ul>') + before.count('<table'), 2)

    def test_a_changed_fix_program_has_a_version(self):
        """A record with work on an earlier program of the fix step gets the new program. The
        page names the earlier programs, so an untouched one is not taken for work."""
        for path in [path for name in LESSON_PAGES for path in lesson_paths(name) if 'data-fix-source' in path.read_text()]:
            page = path.read_text()
            old = [html.unescape(text) for text in re.findall(r'<template data-old-faulty>(.*?)</template>', page, re.S)]
            version = int((re.search(r'data-fix-version="(\d+)"', page) or [0, 1])[1])
            faulty = html.unescape(re.search(r'data-fix-source><code>(.*?)</code>', page, re.S)[1]) + '\n'
            with self.subTest(page=path.relative_to(ROOT).as_posix()):
                # Every lesson says why its fix works.
                self.assertEqual(page.count('<template data-fix-pass>'), 1)
                self.assertEqual(len(old), version - 1)
                self.assertNotIn(faulty, old)

    def test_local_links_and_anchors(self):
        for page in all_pages():
            with self.subTest(page=page.relative_to(ROOT).as_posix()):
                parser = parse_links(page)
                for link in parser.links:
                    if link.startswith(('https://', 'http://', '/', 'data:', 'blob:')):
                        continue
                    if link.startswith('?manual='):
                        # Opens a page of the inline Manuals reader, optionally at an anchor.
                        query = urllib.parse.parse_qs(link[1:])
                        manual = ROOT/'site/manuals/pages'/f"{query['manual'][0]}.html"
                        self.assertTrue(manual.exists(), link)
                        if 'manual-at' in query:
                            self.assertIn(query['manual-at'][0], parse_links(manual).ids, link)
                        continue
                    target, _, fragment = link.partition('#')
                    target = target.partition('?v=')[0]
                    if not target:
                        if fragment:
                            self.assertIn(fragment, parser.ids)
                        continue
                    resolved = (page.parent/target).resolve()
                    resolved.relative_to(ROOT/'site')  # Fails for a link that leaves the site.
                    if target.endswith('/'):
                        resolved = resolved/'index.html'
                    self.assertTrue(resolved.exists(), link)
                    if fragment and resolved.suffix == '.html':
                        self.assertIn(fragment, parse_links(resolved).ids)
                # A click opens the page and anchor its data attributes name, so they must match the link.
                for tag in re.findall(r'<a\b[^>]*\bdata-manual-page=[^>]*>', page.read_text()):
                    attributes = {name: html.unescape(value) for name, value in re.findall(r'([\w-]+)="([^"]*)"', tag)}
                    query = urllib.parse.parse_qs(attributes['href'].partition('?')[2])
                    self.assertEqual(attributes['data-manual-page'], query['manual'][0], tag)
                    self.assertEqual(attributes.get('data-manual-anchor'), query.get('manual-at', [None])[0], tag)

    def test_text_contrast_ratios(self):
        css = (ROOT/'site/shell/course-parts.css').read_text() + (ROOT/'site/c-foundry.css').read_text()
        # Later rules win, as in the browser: the shared sheet, then the course's accent.
        blocks = [''.join(re.findall(pattern, css, re.S)) for pattern in
                  (r':root\s*\{(.*?)\}', r':root\[data-theme=dark\]\s*\{(.*?)\}')]
        # A device in dark mode gets the same colours as the dark theme, also without scripts.
        self.assertEqual(''.join(re.findall(r':root:not\(\[data-theme\]\)\s*\{(.*?)\}', css, re.S)), blocks[1])
        self.assertIn('--accent', blocks[1])

        def luminance(colour):
            channels = [int(colour[i:i+2], 16)/255 for i in (1, 3, 5)]
            linear = [value/12.92 if value <= 0.04045 else ((value+0.055)/1.055)**2.4 for value in channels]
            return sum(value*weight for value, weight in zip(linear, (0.2126, 0.7152, 0.0722)))

        for theme, block in zip(('light', 'dark'), blocks):
            colours = dict(re.findall(r'--([\w-]+):(#[0-9a-fA-F]{6})', block))
            for foreground, background in (('ink', 'page'), ('ink', 'paper'), ('accent', 'page'), ('accent', 'paper'), ('on-accent', 'accent'), ('muted', 'page'), ('muted', 'paper')):
                with self.subTest(theme=theme, foreground=foreground, background=background):
                    lighter, darker = sorted((luminance(colours[foreground]), luminance(colours[background])), reverse=True)
                    self.assertGreaterEqual((lighter+0.05)/(darker+0.05), 4.5)

    def test_javascript_syntax(self):
        node = shutil.which('node')
        self.assertIsNotNone(node)
        for name in ('chapters/pilot.mjs', 'chapters/messages.mjs', 'home.mjs', 'app.mjs', 'machine.mjs',
                     'router.mjs', 'entries.mjs', 'status.mjs', 'linux-line.mjs', 'theme.js'):
            result = subprocess.run([node, '--check', str(ROOT/'site'/name)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_linux_line_words(self):
        # The line above a lesson's steps: what each state of the code runner says,
        # and that Start it now is offered only while Linux is not running.
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const {linuxState} = await import(process.argv[1]);
const at = (state, job = null, more = {}) => ({state, job, reason: 'Shell words.',
  get busy() { return ['starting', 'compiling', 'running'].includes(state); }, ...more});
console.log(JSON.stringify([
  linuxState(at('stopped')),
  linuxState(at('starting', {preparing: true})),
  linuxState(at('starting', {preparing: true}), true),
  linuxState(at('starting', {preparing: false})),
  linuxState(at('running', {preparing: false})),
  linuxState(at('ready')),
  linuxState(at('starting', {preparing: true}), false, true),
  linuxState(at('stopped', null, {failed: true, reason: 'Linux could not be loaded.'})),
]));
'''
        result = subprocess.run([node, '--input-type=module', '-e', script, (ROOT/'site/linux-line.mjs').as_uri()],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        stopped, starting, slow, build, running, ready, again, failed = json.loads(result.stdout)
        self.assertEqual(again['text'], 'Linux and the C compiler are starting.')
        self.assertEqual(stopped, {'text': 'Linux starts on your first Build and run.', 'start': True})
        self.assertEqual(failed, {'text': 'Linux could not be loaded.', 'start': True})
        self.assertEqual(starting, {'text': 'Linux and the C compiler are starting. The first start can take a few minutes.', 'start': False})
        self.assertTrue(slow['text'].startswith('The network is slow.'))
        self.assertTrue(build['text'].endswith(' Then your program builds.'))
        self.assertEqual(running['text'], 'Linux is building and running your program.')
        self.assertEqual(ready, {'text': 'Linux is running, and waits for your program.', 'start': False})

    def test_linux_starts_by_itself_on_a_lesson(self):
        # Linux starts quietly when a lesson opens, unless the browser asks to save data,
        # and only once in a window (linux-line.mjs, mayStartEarly).
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const {mayStartEarly} = await import(process.argv[1]);
const open = {saveData: false, boots: 0, state: 'stopped', failed: false};
console.log(JSON.stringify({
  open: mayStartEarly(open),
  saveData: mayStartEarly({...open, saveData: true}),
  again: mayStartEarly({...open, boots: 1}),
  busy: mayStartEarly({...open, state: 'starting'}),
  failed: mayStartEarly({...open, failed: true}),
}));
'''
        result = subprocess.run([node, '--input-type=module', '-e', script, (ROOT/'site/linux-line.mjs').as_uri()],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {'open': True, 'saveData': False, 'again': False, 'busy': False, 'failed': False})
        self.assertIn('runner.start({quiet: true})', (ROOT/'site/linux-line.mjs').read_text())

    def test_long_output_is_checked_in_time(self):
        """The guest stops a program's output at 48 KB. The page checks that much output at once,
        even a long run of spaces or of newlines before the last letter, for which a pattern such
        as /[ \\t]+$/ takes time that grows with the square of the run."""
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const m = await import(process.argv[1]);
const bytes = Number(process.argv[2]);
const spec = {target: 'x', faulty: 'int main(void) {}', hints: [{phase: 'output', output: 'x$'}]};
const started = performance.now();
const values = {
  spaces: m.compareOutput(' '.repeat(bytes - 2) + 'x\\n', 'x'),
  newlines: m.compareOutput('\\n'.repeat(bytes - 2) + 'x\\n', 'x'),
  trailing: m.compareOutput('x' + ' '.repeat(bytes - 2) + '\\n', 'x'),
  hintSpaces: m.fixVerdict({compile: {status: 0, err: ''}, run: {status: 0, out: ' '.repeat(bytes - 3) + 'x\\ny\\n', err: ''}, source: 'int main(void) { }'}, spec).hint,
  hintNewlines: m.fixVerdict({compile: {status: 0, err: ''}, run: {status: 0, out: 'y' + '\\n'.repeat(bytes - 3) + 'x\\n', err: ''}, source: 'int main(void) { }'}, spec).hint,
  inputs: m.judgeInputs([{lines: [], turns: ['x'], end: true}], [{turns: [' '.repeat(bytes - 2) + 'x'], state: 'exit', status: 0, err: ''}]).pass
};
values.ms = performance.now() - started;
console.log(JSON.stringify(values));
'''
        url = (ROOT/'site/chapters/messages.mjs').as_uri()
        result = subprocess.run([node, '--input-type=module', '-e', script, url, str(GUEST_FILE_BYTES)],
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
        values = json.loads(result.stdout)
        self.assertLess(values.pop('ms'), 250)
        self.assertEqual(values, {'spaces': 'Line 1 of your output differs from the target in its spaces.',
                                  'newlines': 'Line 1 of your output differs from the target.',
                                  'trailing': 'Your output matches the target, apart from a space at the end of line 1, which the check ignores.',
                                  'hintSpaces': 0, 'hintNewlines': 0, 'inputs': False})

    def test_runner_messages(self):
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const m = await import(process.argv[1]);
console.log(JSON.stringify({
  fits: m.sizeMessage('x'.repeat(48 * 1024 - 1)),
  over: m.sizeMessage('x'.repeat(48 * 1024)),
  wide: m.sizeMessage('\u00e9'.repeat(25000)),
  three: m.exitMessage(3),
  segv: m.exitMessage(139),
  fpe: m.exitMessage(136),
  fsize: m.exitMessage(153),
  curly: m.CURLY_QUOTES.test('printf(\u201cHi\u201d);'),
  straight: m.CURLY_QUOTES.test('printf("Hi");'),
  curlyHint: m.buildHint('printf(\u201cHi\u201d);', ''),
  curlyIn: ['printf("it\u2019s");', '// it\u2019s', "char c = '\\''; /* \u201c */"].map(m.curlyQuotes),
  curlyOut: ['printf("Hi\u201d);', 'printf(\u201cHi");', 'printf("a" \u201cHi\u201d);'].map(m.curlyQuotes),
  noMain: m.buildHint('', "(.text+0x17): undefined reference to `main'"),
  noMainTinycc: m.buildHint('', "tcc: error: undefined symbol 'main'", 'tinycc'),
  noHint: m.buildHint('int main(void) { return 0 }', "main.c:1:26: error: expected ';' before '}' token"),
  limit: m.compilerLimitReached('gcc: internal compiler error: File size limit exceeded signal terminated program cc1'),
  noLimit: m.compilerLimitReached("main.c:4:22: error: expected ';' before 'return'"),
  limitOutput: m.COMPILER_LIMIT_OUTPUT,
  missing: ['sh: 4: timeout: Input/output error', "gcc: fatal error: cannot execute 'cc1': execv: Input/output error"].map(m.fileMissing),
  notMissing: ['main.c:3:2: error: #error a: Input/output error', '    3 | // a: Input/output error', ''].map(m.fileMissing),
  compilerKb: m.COMPILER_FILE_KB
}));
'''
        url = (ROOT/'site/chapters/messages.mjs').as_uri()
        result = subprocess.run([node, '--input-type=module', '-e', script, url], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        values = json.loads(result.stdout)
        # main.c plus the newline the page adds must fit in the guest's 48 KB file limit.
        self.assertEqual(values['fits'], '')
        self.assertEqual(values['over'], 'main.c is 49 KB. This page builds files up to 48 KB. Make main.c shorter, then build again.')
        self.assertTrue(values['wide'].startswith('main.c is 49 KB.'))
        self.assertEqual(values['three'], 'Program exited with status 3.')
        self.assertTrue(values['segv'].startswith('Program exited with status 139: segmentation fault'))
        self.assertTrue(values['fpe'].startswith('Program exited with status 136: arithmetic error'))
        self.assertTrue(values['fsize'].startswith('Program exited with status 153: output limit reached'))
        self.assertTrue(values['curly'])
        self.assertFalse(values['straight'])
        self.assertIn('curly quotation marks', values['curlyHint'])
        # In a comment or between straight marks they are only text.
        self.assertEqual(values['curlyIn'], [False] * 3)
        self.assertEqual(values['curlyOut'], [True] * 3)
        self.assertTrue(values['noMain'].startswith('GCC found no function called main.'))
        self.assertTrue(values['noMainTinycc'].startswith('TinyCC found no function called main.'))
        self.assertEqual(values['noHint'], '')
        # GCC reports the file limit as an internal compiler error; the page explains the limit instead.
        self.assertTrue(values['limit'])
        self.assertFalse(values['noLimit'])
        self.assertNotIn('bug', values['limitOutput'])
        # A file of Linux that did not arrive is not the learner's mistake.
        self.assertEqual(values['missing'], [True, True])
        self.assertEqual(values['notMissing'], [False] * 3)
        self.assertIn('1 MB', values['limitOutput'])
        self.assertEqual(values['compilerKb'], 1024)
        machine = (ROOT/'site/machine.mjs').read_text()
        self.assertIn("'cat > ' + sources) +\n      ' && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout", machine)
        # The editor must not cut long files short.
        for chapter in ('first-program', 'values'):
            raw, _ = parse_chapter(chapter)
            self.assertNotIn('maxlength', raw)

    def test_the_guest_gets_one_file_as_before_and_several_one_by_one(self):
        node = shutil.which('node')
        if node is None:
            self.skipTest('Node.js is unavailable')
        script = """
import {compileCommand, guestInput} from './site/machine.mjs';
const several = '#file main.c\\nint twice(int n);\\nint main(void) { return twice(0); }\\n#file twice.h\\n#file twice.c\\nint twice(int n) { return 2 * n; }';
let refused = '';
try { guestInput('#file main.c\\nint x;\\n#file ../x.c\\nint y;'); } catch (error) { refused = error.message; }
console.log(JSON.stringify({one: [compileCommand('values-1'), compileCommand('values-1', 'tinycc')], plain: guestInput('int x;'), alone: guestInput('#file ../x.c\\nint y;', false),
  several: guestInput(several), command: compileCommand('several-files-1', 'gcc', true), refused}));"""
        values = json.loads(subprocess.run([node, '--input-type=module', '-e', script], cwd=ROOT, capture_output=True, text=True, check=True, timeout=30).stdout)
        # A program of one file: main.c from standard input, exactly as before Chapter 14.
        self.assertEqual(values['one'][0], 'mkdir -p /tmp/c-foundry-pilot/values-1 && cd /tmp/c-foundry-pilot/values-1 || exit 1\n'
                         'cat > main.c && (ulimit -f 2048 2>/dev/null; timeout -s TERM -k 5 120 gcc -std=c17 -Wall -Wextra main.c -o next) && mv -f next program')
        self.assertIn(' -o next main.c -lc ', values['one'][1])
        self.assertEqual(values['plain'], {'several': False, 'text': 'int x;\n'})
        # A lesson without tabs sends a first line #file to GCC in main.c, as before Chapter 14.
        self.assertEqual(values['alone'], {'several': False, 'text': '#file ../x.c\nint y;\n'})
        # Several files: each after its #file line, ending in a line break; an empty file has no line.
        self.assertEqual(values['several'], {'several': True, 'text': '#file main.c\nint twice(int n);\nint main(void) { return twice(0); }\n'
                                             '#file twice.h\n#file twice.c\nint twice(int n) { return 2 * n; }\n'})
        self.assertIn('rm -f -- *.c *.h && awk ', values['command'])
        self.assertIn('gcc -std=c17 -Wall -Wextra *.c -o next', values['command'])
        self.assertIn('../x.c', values['refused'])
        # The guest's split, with the host's awk: every file, no #file line, no file of an earlier build.
        awk = shutil.which('awk')
        if awk:
            with tempfile.TemporaryDirectory() as folder:
                (Path(folder)/'old.c').write_text('int broken(')
                split = values['command'].split('\n')[1].split(' && (ulimit')[0]
                subprocess.run(['sh', '-c', split], cwd=folder, input=values['several']['text'], text=True, check=True)
                self.assertEqual(sorted(path.name for path in Path(folder).iterdir()), ['main.c', 'twice.c', 'twice.h'])
                self.assertEqual((Path(folder)/'twice.h').read_text(), '')
                self.assertNotIn('#file', (Path(folder)/'main.c').read_text())
                bad = subprocess.run(['sh', '-c', split], cwd=folder, input='#file ../x.c\nint y;\n', text=True)
                self.assertNotEqual(bad.returncode, 0)
                self.assertFalse((Path(folder).parent/'x.c').exists())

    def test_all_examples_compile_and_match_expected_output(self):
        """Each lesson's program gives the output its walkthrough and question rely on.
        Lesson 1.4 starts with a program that does not build, on purpose."""
        gcc = host_compiler()
        if gcc is None:
            self.skipTest('GCC is unavailable')
        steps = {item['lesson']: item for item in json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']}
        for chapter in ('first-program', 'values', 'functions', 'arrays-text', 'pointers', 'number-limits', 'heap-memory', 'structs', 'more-pointers', 'bits-bytes', 'files', 'several-files', 'find-faults', 'counting-work', 'searching', 'recursion', 'sorting', 'strategies', 'lists', 'stacks-queues', 'hash-tables', 'search-trees', 'heaps', 'graphs', 'table', 'parsing', 'queries', 'saving', 'pages', 'index', 'query-plans', 'recovery', 'finish-database', 'lanes', 'processor-choice', 'columns', 'row-masks', 'column-totals', 'bit-packing', 'varints', 'byte-order', 'half-floats', 'first-gpu'):
            _, lessons = parse_chapter(chapter)
            for lesson in lessons[:-1]:
                # A program that asks for input runs with input in tests/test_typed_input.py.
                if lesson['id'] not in steps:
                    continue
                step = steps[lesson['id']]
                with self.subTest(lesson=lesson['id']):
                    compiled, executed = host_build(gcc, lesson['code'], werror='starterWarns' not in step)
                    # Lesson 7.8 is about a warning of GCC.
                    self.assertIn(step.get('starterWarns', ''), compiled.stderr)
                    if 'starterBuildFails' in step:
                        self.assertNotEqual(compiled.returncode, 0)
                        self.assertIn(step['starterBuildFails'], compiled.stderr)
                        continue
                    self.assertEqual(compiled.returncode, 0, compiled.stderr)
                    # Lesson 4.7 starts with a program that stops itself: host_build reports the signal as the shell does.
                    self.assertEqual(executed.returncode, step.get('starterStatus', 0), executed.stderr)
                    # In the guest the shell adds the line Aborted, or Segmentation fault.
                    self.assertIn(step.get('starterError', '').removesuffix('\nAborted').replace('Segmentation fault', ''), executed.stderr)
                    self.assertEqual(executed.stdout.rstrip('\n'), step['starter'])

    def test_every_answer_works_in_the_learners_own_program(self):
        """The answer, followed as its words say in a program that a learner has changed: the
        named line of tests/fix-tries.json's programs gives way to the answer, or the new line
        goes below the named one. The words also say to keep the other lines as given, so a
        program with other lines is not counted. A task's answer replaces the learner's lines."""
        gcc = host_compiler()
        node = shutil.which('node')
        if gcc is None or node is None:
            self.skipTest('GCC or Node.js is unavailable')
        whole = r'^.*\bprintf\b.*\n'
        # The words above the answer, and the line of the learner's program that they name.
        named = {
            'first-program-1': ('The printf line should be:', whole),
            'first-program-2': ('The last two lines in the braces should be:', r'^.*\n.*\n(?=\}\s*(?![\s\S]))'),
            'first-program-3': ('The printf line should be:', whole),
            'first-program-4': ('The printf line should be:', whole),
            'first-program-5': ('The line with Welcome should be:', r'^.*Welcome.*\n'),
            'values-1': ('The printf line should be:', whole),
            'values-2': ('Add this line below the line that gives bonus the value 4:', r'(?<=^    bonus = 4;\n)'),
            'values-3': ('The line that prints the minutes should be:', r'^.*\bmin\b.*\n'),
            'values-4': ('The line that creates mean should be:', r'^.*\bmean *=.*\n'),
            'values-5': ('The printf line should be:', whole),
        }
        tries = json.loads((ROOT/'tests/fix-tries.json').read_text())['tries']
        plain = lambda text: html.unescape(re.sub(r'<[^>]+>', '', text))
        for lesson, (words, line) in named.items():
            chapter, number = lesson.rsplit('-', 1)
            raw = (ROOT/f'site/chapters/{chapter}/lesson-{number}/index.html').read_text()
            lead, answer = re.search(r'<template data-answer [^>]*><p>(.*?)</p>\n<pre[^>]*>(.*?)</pre>', raw, re.S).groups()
            self.assertEqual(plain(lead), words)
            spec = fix_spec(lesson)
            others = lambda text: re.sub(line, '', text, flags=re.M)
            followed = 0
            for item in (item for item in tries if item['lesson'] == lesson):
                source = spec['faulty']
                for old, new in item['replace']:
                    source = source.replace(old, new)
                # The learner takes a line of their own out again when it is not one of the page's.
                if len(re.findall(line, source, re.M)) != 1:
                    continue
                if lesson == 'values-2':
                    source = ''.join(row for row in source.splitlines(True) if row in spec['faulty'].splitlines(True))
                if others(source) != others(spec['faulty']):
                    continue
                followed += 1
                right = re.sub(line, lambda _: html.unescape(answer) + '\n', source, flags=re.M)
                with self.subTest(lesson=lesson, name=item['name']):
                    self.assertEqual(fix_verdict(node, gcc_result(gcc, right, spec), spec)['phase'], 'pass', right)
            self.assertGreaterEqual(followed, 3, lesson)
        # Chapter 2's task: the learner's own lines go, and the answer stands in their place.
        raw = (ROOT/'site/chapters/values/task/index.html').read_text()
        lead, answer = re.search(r'<template data-answer [^>]*><p>(.*?)</p>\n<pre[^>]*>(.*?)</pre>', raw, re.S).groups()
        self.assertEqual(lead, 'These lines replace all your lines between the opening brace and the return line:')
        target = re.search(r'<pre data-target>(.*?)</pre>', raw, re.S)[1]
        starter = html.unescape(re.search(r'<textarea [^>]*data-code[^>]*>(.*?)</textarea>', raw, re.S)[1])
        for mine in ('', '    int biscuits = 10;\n', '    int biscuits = 10;\n    int children = 4;\n    double share = biscuits / children;\n    printf("%f\\n", share);\n'):
            source = starter.replace('    return 0;', mine + '    return 0;')
            right = re.sub(r'(?<=\{\n)[\s\S]*(?=^    return 0;)', lambda _: html.unescape(answer) + '\n', source, flags=re.M)
            compiled, executed = host_build(gcc, right)
            self.assertEqual((compiled.returncode, compiled.stderr, executed.stdout), (0, '', target + '\n'))

    def test_every_answer_is_right(self):
        """The answer that a page offers after three wrong tries: put in place of the lines
        that it names, it passes the page's own check, without a warning."""
        gcc = host_compiler()
        node = shutil.which('node')
        if gcc is None or node is None:
            self.skipTest('GCC or Node.js is unavailable')
        found = 0
        for page in sorted((ROOT/'site/chapters').glob('*/*/index.html')):
            raw = page.read_text()
            fix = re.search(r'<pre class="code-block" data-fix-source><code>(.*?)</code></pre>', raw, re.S)
            task = page.parent.name in ('task', 'write')
            if not fix and not task:
                self.assertNotIn('data-answer ', raw)
                continue
            # A program that asks for input is run with input in tests/test_typed_input.py. A lesson
            # with GDB types only into GDB: its program to fix runs alone, and is checked here.
            if 'data-typed="' in raw and 'data-debugger' not in raw:
                continue
            with self.subTest(page=str(page.parent.relative_to(ROOT))):
                given = fix or re.search(r'<textarea [^>]*data-code[^>]*>(.*?)</textarea>', raw, re.S)
                lines, answer = re.fullmatch(
                    r'<p>[^<]*(?:<code>[^<]*</code>[^<]*)*:</p>\n<pre class="code-block">(?:.*?)</pre>\n<p>.*?\.</p>',
                    re.search(r'<template data-answer [^>]*>(.*?)</template>', raw, re.S)[1], re.S) and (
                    re.search(r'<template data-answer data-answer-lines="([^"]+)">', raw)[1],
                    html.unescape(re.search(r'<template data-answer [^>]*>.*?<pre[^>]*>(.*?)</pre>', raw, re.S)[1]))
                source = html.unescape(given[1]).rstrip('\n').split('\n')
                if lines == 'all':
                    first, last = 1, len(source)
                elif lines.startswith('after '):
                    last = int(lines.removeprefix('after '))
                    first = last + 1
                else:
                    first, last = [int(n) for n in (lines.split('-') * 2)[:2]]
                source[first - 1:last] = answer.split('\n')
                source = '\n'.join(source) + '\n'
                found += 1
                compiled, executed = host_build(gcc, source)
                self.assertEqual((compiled.returncode, compiled.stderr), (0, ''))
                self.assertEqual(executed.returncode, 0)
                if fix:
                    chapter, number = page.parent.parent.name, page.parent.name.removeprefix('lesson-')
                    spec = fix_spec(chapter + '-' + number)
                    self.assertEqual(fix_verdict(node, gcc_result(gcc, source, spec), spec)['phase'], 'pass')
                    continue
                target = re.search(r'<pre data-target>(.*?)</pre>', raw, re.S)[1]
                self.assertEqual(executed.stdout, target + '\n')
                variant = re.search(r'data-variant-pattern="([^"]+)" data-variant-replacement="([^"]+)"', raw)
                if variant:
                    pattern, replacement = (html.unescape(part) for part in variant.groups())
                    want = re.search(r'<pre data-variant-target hidden>(.*?)</pre>', raw, re.S)[1]
                    self.assertEqual(host_build(gcc, re.sub(pattern, replacement, source))[1].stdout, want + '\n')
        self.assertEqual(found, 266)

    def test_fix_steps(self):
        """Fix this code (CDG-81, CDG-82): every fix the approved draft lists passes the
        page's own check, every wrong attempt fails at its phase with its hint, and a
        typed-in answer fails the re-run with one value changed. Lessons 1.3 and 2.1 also
        need a program GCC builds without warnings. The builds here use the host GCC with
        the guest's flags; tests/lesson-form-real.cjs makes the same builds in the guest."""
        gcc = host_compiler()
        node = shutil.which('node')
        tcc = shutil.which('tcc')
        if gcc is None or node is None:
            self.skipTest('GCC or Node.js is unavailable')
        steps = json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']
        self.assertEqual([step['lesson'] for step in steps], [
            *('first-program-%d' % n for n in range(1, 6)), *('values-%d' % n for n in range(1, 6)), 'decisions-loops-9',
            *('functions-%d' % n for n in (1, 2, 3, 4, 5, 7)), *('arrays-text-%d' % n for n in range(1, 8)),
            *('pointers-%d' % n for n in range(1, 9)),
            *('number-limits-%d' % n for n in range(1, 8)),
            *('heap-memory-%d' % n for n in range(1, 7)),
            *('structs-%d' % n for n in range(1, 8)),
            *('more-pointers-%d' % n for n in range(1, 7)),
            *('bits-bytes-%d' % n for n in range(1, 8)),
            *('files-%d' % n for n in range(1, 8)),
            *('several-files-%d' % n for n in range(1, 7)),
            *('find-faults-%d' % n for n in range(1, 7)),
            *('counting-work-%d' % n for n in range(1, 7)),
            *('searching-%d' % n for n in range(1, 7)),
            *('recursion-%d' % n for n in range(1, 7)),
            *('sorting-%d' % n for n in range(1, 8)),
            *('strategies-%d' % n for n in range(1, 8)),
            *('lists-%d' % n for n in range(1, 8)),
            *('stacks-queues-%d' % n for n in range(1, 7)),
            *('hash-tables-%d' % n for n in range(1, 8)),
            *('search-trees-%d' % n for n in range(1, 8)),
            *('heaps-%d' % n for n in range(1, 7)),
            *('graphs-%d' % n for n in range(1, 7)),
            *('table-%d' % n for n in range(1, 7)),
            *('parsing-%d' % n for n in range(1, 7)),
            *('queries-%d' % n for n in range(1, 7)),
            *('saving-%d' % n for n in range(1, 7)),
            *('pages-%d' % n for n in range(1, 7)),
            *('index-%d' % n for n in range(1, 6)),
            *('query-plans-%d' % n for n in range(1, 6)),
            *('recovery-%d' % n for n in range(1, 7)),
            *('finish-database-%d' % n for n in range(1, 7)),
            *('lanes-%d' % n for n in range(1, 6)),
            *('processor-choice-%d' % n for n in range(1, 8)),
            *('columns-%d' % n for n in range(1, 6)),
            *('row-masks-%d' % n for n in range(1, 6)),
            *('column-totals-%d' % n for n in range(1, 6)),
            *('bit-packing-%d' % n for n in range(1, 7)),
            *('varints-%d' % n for n in range(1, 7)),
            *('byte-order-%d' % n for n in range(1, 6)),
            *('half-floats-%d' % n for n in range(1, 6)),
            *('first-gpu-%d' % n for n in range(1, 7))])
        typed = 0
        for step in steps:
            spec = fix_spec(step['lesson'])
            # The page shows the wanted output as Output shows it, not only in words.
            chapter, number = step['lesson'].rsplit('-', 1)
            self.assertIn('<p>Output should show:</p>\n<pre data-fix-target>',
                          (ROOT/'site/chapters'/chapter/('lesson-' + number)/'index.html').read_text())
            cases = [(fix, 'pass', None) for fix in step['fixes']] + \
                    [(attempt, attempt['phase'], attempt['hint']) for attempt in step['attempts']]
            self.assertTrue(step['fixes'])
            if spec['variant']:
                typed += 1
                # A typed-in answer is among the attempts wherever the page re-runs with a changed value.
                self.assertTrue({'variant-fail', 'variant-missing'} & {attempt['phase'] for attempt in step['attempts']},
                                step['lesson'])
            # The faulty program as loaded fails, and gets no hint yet.
            cases.append(({'name': 'faulty program as loaded', 'replace': []}, None, ''))
            # Lessons not marked for GCC also build with TinyCC, as the guest's TinyCC does.
            simd = 'data-needs="simd"' in (ROOT/'site/chapters'/chapter/('lesson-' + number)/'index.html').read_text()
            compilers = [gcc] + ([tcc] if tcc and not simd and step['lesson'] not in GCC_ONLY and 'gpu.h' not in spec['faulty'] else [])
            for (case, phase, hint), compiler in [(item, compiler) for item in cases for compiler in compilers]:
                source = spec['faulty']
                for old, new in case['replace']:
                    self.assertEqual(source.count(old), 1, (step['lesson'], case['name'], old))
                    source = source.replace(old, new)
                with self.subTest(lesson=step['lesson'], case=case['name'], compiler=Path(compiler).name):
                    verdict = fix_verdict(node, gcc_result(compiler, source, spec), spec)
                    if phase == 'pass':
                        self.assertEqual(verdict['phase'], 'pass', verdict)
                        # The words that the page gives this fix: its usual words, or those
                        # the fix names, for a program that is right in another way.
                        if 'pass' not in case:
                            self.assertEqual(verdict['praise'], -1, verdict)
                            continue
                        words = html.unescape(re.sub(r'<[^>]+>', '', spec['passText'][verdict['praise'] + 1]))
                        self.assertTrue(words.startswith(case['pass']), words)
                        continue
                    self.assertFalse(verdict['pass'])
                    if phase is None:
                        self.assertEqual(verdict['hint'], -1)
                        continue
                    self.assertEqual(verdict['phase'], phase, verdict)
                    # A line that never runs: the page says so before the hint (issue 148).
                    self.assertEqual(verdict.get('after'), case.get('after'), verdict)
                    if not hint:
                        # An empty hint in the list means the page's general hint.
                        self.assertEqual(verdict['hint'], -1, verdict)
                        continue
                    self.assertGreaterEqual(verdict['hint'], 0, verdict)
                    text = re.sub(r'<[^>]+>', '', spec['hintText'][verdict['hint']])
                    self.assertTrue(html.unescape(text).startswith(hint), text)
        # 1.3, 1.5, 2.1 to 2.5, 3.9, 4.1 to 4.5, 4.7, 5.7, 7.8 and 15.1 to 15.6 re-run with a changed value.
        self.assertEqual(typed, 259)

    def test_each_try_gets_the_reply_that_fits(self):
        """Programs that a tester typed into the ten fixes (tests/fix-tries.json). A hint must be
        true for the program that gets it, so each program names its reply."""
        gcc, node = host_compiler(), shutil.which('node')
        if gcc is None or node is None:
            self.skipTest('GCC or Node.js is unavailable')
        tries = json.loads((ROOT/'tests/fix-tries.json').read_text())['tries']
        self.assertEqual(len(tries), 139)
        for item in tries:
            with self.subTest(lesson=item['lesson'], name=item['name']):
                spec = fix_spec(item['lesson'])
                source = spec['faulty']
                for old, new in item['replace']:
                    self.assertEqual(source.count(old), 1, old)
                    source = source.replace(old, new)
                verdict = fix_verdict(node, gcc_result(gcc, source, spec), spec)
                text = html.unescape(re.sub(r'<[^>]+>', '', spec['hintText'][verdict['hint']])) if verdict['hint'] >= 0 else ''
                self.assertEqual(verdict['phase'], item['phase'], text)
                self.assertEqual(text[:len(item['hint'])] if item['hint'] else text, item['hint'])

    def test_the_marked_answer_is_the_right_choice(self):
        """The page marks a guess by data-answer. It names the choice whose words say that Output matches."""
        checked = 0
        for page in sorted((ROOT/'site/chapters').glob('*/lesson-*/index.html')):
            raw = page.read_text()
            right = re.findall(r'<template data-feedback="([A-C])"><strong>You chose [A-C]\. Output matches\.', raw)
            if not right:
                continue
            answer = re.search(r'data-answer="([A-C])"', raw)[1]
            with self.subTest(page=page.parent.name, chapter=page.parent.parent.name):
                self.assertEqual([answer], right)
            checked += 1
        self.assertGreater(checked, 40)

    def test_manuals_say_which_lesson_has_a_struct_first(self):
        """The dot of a struct is not the dot of a file name such as string.h."""
        shown = (ROOT/'site/manuals.mjs').read_text()
        for entry, lesson in (('struct', '10.1'), ('dot', '10.1'), ('arrow', '10.3')):
            first = re.search(r'"first": "lesson ([^"]*)"', shown[shown.index(f'"id": "{entry}"'):])[1]
            self.assertEqual(first, lesson, entry)

    def test_a_program_uses_only_what_was_shown(self):
        """A fix step or a task needs no part of C that no lesson before it, nor its own page, has shown."""
        self.assertEqual(taught.untaught(list(LESSON_PAGES)), [])

    def test_no_marker_is_left_in_the_words(self):
        # A page is written with markers such as [[a line]], which become line numbers. None may reach a reader.
        for path in sorted((ROOT/'site'/'chapters').rglob('index.html')):
            text = re.sub(r'(?s)<(textarea|pre|code|script)\b.*?</\1>|<template data-old[^>]*>.*?</template>|<[^>]*>', ' ', path.read_text())
            # book[page[1]] in the words is C: its brackets come in pairs
            pairs = text
            while re.search(r'\[[^][]*\]', pairs):
                pairs = re.sub(r'\[[^][]*\]', '', pairs)
            self.assertFalse('[[' in text or ']]' in pairs or re.search(r'&lt;&lt;\d', text), path.relative_to(ROOT).as_posix())

    def copying_the_example_does_not_pass(self, step):
        """The learner sees the example again in step 4. Neither the whole example nor any
        one of its lines, put over a line of the faulty program, passes the check: the
        learner must use the idea in a new place. One test for each lesson, made below the
        class, so that tests/run_tests.py runs the lessons side by side."""
        gcc, node = host_compiler(), shutil.which('node')
        if gcc is None or node is None:
            self.skipTest('GCC or Node.js is unavailable')
        chapter, number = step['lesson'].rsplit('-', 1)
        page = (ROOT/f'site/chapters/{chapter}/lesson-{number}/index.html').read_text()
        example = html.unescape(re.search(r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', page, re.S).group(1))
        spec = fix_spec(step['lesson'])
        lines = spec['faulty'].split('\n')
        tries = {example}
        for line in example.split('\n'):
            if line.startswith('    ') and not line.strip().startswith('//'):
                tries |= {'\n'.join([*lines[:at], line, *lines[at + 1:]]) for at, old in enumerate(lines) if old.startswith('    ')}
        for source in sorted(tries - {spec['faulty']}):
            with self.subTest(lesson=step['lesson'], source=source):
                self.assertFalse(fix_verdict(node, gcc_result(gcc, source, spec), spec)['pass'])


def copying_test(step):
    def test(self):
        self.copying_the_example_does_not_pass(step)
    test.__doc__ = f'Copying the example does not pass: lesson {step["lesson"]}.'
    return test


# test_copying_the_example_does_not_pass_<lesson>, one for each lesson with a fix step.
for _step in json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']:
    _name = 'test_copying_the_example_does_not_pass_' + re.sub(r'\W', '_', _step['lesson'])
    assert not hasattr(PilotContent, _name), _name
    setattr(PilotContent, _name, copying_test(_step))
del _step, _name

if __name__ == '__main__':
    unittest.main()
