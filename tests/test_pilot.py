import html
import json
import os
import re
import resource
import shutil
import subprocess
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

import build

ROOT = Path(__file__).resolve().parents[1]
# Lessons whose text depends on GCC's own messages. tests/compiler-compare.cjs
# builds every lesson's code and Try it edits with both compilers in the guest.
GCC_ONLY = {
    'first-program-3': 'this lesson uses GCC for its warnings',
    'first-program-4': 'this lesson teaches GCC’s messages',
    'values-1': 'this lesson uses GCC for its warnings',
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
        if tag == 'article' and 'pilot-lesson' in classes:
            self.current = {'id': values['data-lesson'], 'code': '', 'target': '', 'question': '', 'choices': [],
                            'guess': False, 'answer': None, 'feedback': [], 'takeaway': '', 'order': [], 'quiz': False}
            self.lessons.append(self.current)
        elif self.current is not None:
            if (tag in ('div', 'section', 'fieldset', 'details') and not {'bar', 'controls'} & set(classes)) or \
                    (tag == 'p' and 'pilot-takeaway' in classes):
                self.current['order'].append(' '.join([tag, *classes]))
            if 'data-expected' in values or 'data-prediction' in values or 'pilot-quiz' in classes:
                self.current['quiz'] = True
            if tag == 'textarea' and 'data-code' in values:
                self.start('code')
            elif tag == 'pre' and 'data-target' in values:
                self.start('target')
            elif tag == 'span' and 'lesson-question' in classes:
                self.start('question')
            elif tag == 'template' and 'data-feedback' in values:
                self.current['feedback'].append(values['data-feedback'])
            elif tag == 'p' and 'pilot-takeaway' in classes:
                self.start('takeaway')
            elif tag == 'details' and 'data-predict' in values:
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
    'decisions-loops': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'functions': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
    'arrays-text': ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'lesson-6', 'task'],
}
# Old addresses of renamed lessons: Lesson 1.5 was Lesson 1.6 until 2026-12-21.
RENAMED_ANCHORS = {'first-program': {'lesson-6': 'lesson-5'}}
CHAPTER_TITLES = {'first-program': 'Chapter 1: Your first C program', 'values': 'Chapter 2: Values, types, and expressions',
                  'decisions-loops': 'Chapter 3: Decisions and loops', 'functions': 'Chapter 4: Functions',
                  'arrays-text': 'Chapter 5: Arrays and text'}


# Solutions and wrong programs for the chapter tasks from Chapter 3 on.
TASKS = json.loads((ROOT/'tests/task-programs.json').read_text())['tasks']


def lesson_paths(name):
    return [ROOT/'site/chapters'/name/folder/'index.html' for folder in LESSON_PAGES[name]]


def all_pages():
    pages = [ROOT/'site/index.html']
    for name in LESSON_PAGES:
        pages += [ROOT/'site/chapters'/name/'index.html', *lesson_paths(name)]
    return pages


def parse_chapter(name):
    """A chapter's lesson pages, in order, as one text, and their lessons."""
    raw = ''.join(path.read_text() for path in lesson_paths(name))
    parser = PilotParser()
    parser.feed(raw)
    return raw, parser.lessons


def host_build(gcc, source, werror=False, limit=10):
    """Builds and runs a program with the host GCC, or TinyCC, and the guest's flags.
    A program that does not end gets status 124, and one that prints too much gets
    153, as in the guest."""
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        (root/'main.c').write_text(source)
        flags = ['-Wall'] if Path(gcc).name == 'tcc' else ['-std=c17', '-Wall', '-Wextra'] + (['-Werror'] if werror else [])
        # Plain quotes and a bare file name, as GCC prints them in the guest.
        compiled = subprocess.run([gcc, *flags, 'main.c', '-o', 'program'], cwd=root, env={**os.environ, 'LC_ALL': 'C'},
                                  capture_output=True, text=True, timeout=30)
        if compiled.returncode:
            return compiled, None
        # Output goes to a file of at most 48 KB, as in the guest.
        with open(root/'out', 'w') as out:
            try:
                executed = subprocess.run([str(root/'program')], stdout=out, stderr=subprocess.PIPE, text=True, timeout=limit,
                                          preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (48*1024, 48*1024)))
            except subprocess.TimeoutExpired as stopped:
                executed = subprocess.CompletedProcess(stopped.cmd, 124, '', '')
        executed.stdout = (root/'out').read_text(errors='replace')
        # A program stopped by a signal gets 128 plus the signal's number, as in the guest.
        if executed.returncode < 0:
            executed.returncode = 128 - executed.returncode
        return compiled, executed


class FixParser(HTMLParser):
    """Reads a lesson page's Fix this code section as pilot.mjs's fixSpec does."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.spec = {'hints': [], 'hintText': [], 'variant': None, 'noWarnings': False}
        self.capture = None
        self.buffer = []
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if 'data-fix' in values:
            self.spec['noWarnings'] = 'data-fix-no-warnings' in values
            if 'data-fix-variant-pattern' in values:
                self.spec['variant'] = {'pattern': values['data-fix-variant-pattern'],
                                        'replacement': values['data-fix-variant-replacement'], 'also': None, 'more': []}
                if 'data-fix-variant-also-pattern' in values:
                    self.spec['variant']['also'] = {'pattern': values['data-fix-variant-also-pattern'],
                                                    'replacement': values['data-fix-variant-also-replacement']}
        if 'data-more-variant' in values:
            self.spec['variant']['more'].append({'pattern': values['data-pattern'], 'replacement': values['data-replacement']})
        for name in ('data-fix-source', 'data-fix-target', 'data-fix-variant-target', 'data-more-variant'):
            if name in values:
                self.capture, self.buffer, self.tag = name, [], tag
        if tag == 'template' and 'data-fix-hint' in values:
            self.spec['hints'].append({'phase': values['data-phase'], **{
                key: values['data-when-' + name] for key, name in (('error', 'error'), ('output', 'output'),
                    ('warning', 'warning'), ('source', 'source'), ('code', 'code'), ('sourceNot', 'source-not')) if 'data-when-' + name in values}})
            self.capture, self.buffer, self.tag = 'hint', [], 'template'
        elif self.capture == 'hint':
            self.buffer.append(self.get_starttag_text())

    def handle_data(self, data):
        if self.capture:
            self.buffer.append(data if self.capture != 'hint' else html.escape(data, quote=False))

    def handle_endtag(self, tag):
        if self.capture and tag == self.tag:
            text = ''.join(self.buffer)
            if self.capture == 'hint':
                self.spec['hintText'].append(text)
            elif self.capture == 'data-fix-source':
                self.spec['faulty'] = text + '\n'
            elif self.capture == 'data-fix-target':
                self.spec['target'] = text
            elif self.capture == 'data-more-variant':
                self.spec['variant']['more'][-1]['target'] = text
            else:
                self.spec['variant']['target'] = text
            self.capture = None
        elif self.capture == 'hint':
            self.buffer.append('</%s>' % tag)


def fix_spec(lesson):
    chapter, number = lesson.rsplit('-', 1)
    parser = FixParser()
    parser.feed((ROOT/'site/chapters'/chapter/('lesson-' + number)/'index.html').read_text())
    return parser.spec


def gcc_result(gcc, source, spec):
    """What the runner reports for a build of the source: the build, the run and,
    when the output matches, the re-runs with a value changed, in order up to the
    first that goes wrong (site/machine.mjs)."""
    def outcome(text):
        compiled, executed = host_build(gcc, text, limit=2)
        compile = {'status': compiled.returncode, 'err': compiled.stderr}
        run = executed and {'status': executed.returncode, 'out': executed.stdout}
        return compile, run
    compile, run = outcome(source)
    result = {'compile': compile, 'run': run, 'warnings': compile['err'].rstrip() if not compile['status'] else '',
              'source': source}
    variant = spec['variant']
    if variant and run and not run['status'] and \
            run['out'].rstrip('\n').split('\n') == spec['target'].rstrip('\n').split('\n'):
        for index, rerun in enumerate([variant, *variant['more']]):
            # A second change, made by the page before the runner makes the first (pilot.mjs).
            also = rerun.get('also') and re.compile(rerun['also']['pattern'])
            pattern = re.compile(rerun['pattern'])
            if not pattern.search(source) or (also and not also.search(source)):
                result['variant'] = {'missing': True, 'index': index}
                break
            copy = also.sub(lambda _: rerun['also']['replacement'], source) if also else source
            changed, changed_run = outcome(pattern.sub(lambda _: rerun['replacement'], copy) + '\n')
            result['variant'] = {'compile': changed, 'run': changed_run, 'index': index}
            if not changed_run or changed_run['status'] or \
                    changed_run['out'].rstrip('\n').split('\n') != rerun['target'].split('\n'):
                break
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
            'values': ['values-1', 'values-2', 'values-3', 'values-4', 'values-5', 'values-task'],
            **{chapter: [chapter + '-' + folder.replace('lesson-', '') for folder in folders]
               for chapter, folders in LESSON_PAGES.items() if chapter not in ('first-program', 'values')},
        }
        # Chapters 1 and 2: the answers the approved draft gives (docs/lesson-form-draft.md).
        expected_answers = {'first-program': ['C', 'No', 'C', 'B', '4'], 'values': ['B', 'B', 'C', 'B', 'C'],
                            'decisions-loops': ['C', 'C', 'B', 'C', 'C', 'C'],
                            'functions': ['B', 'B', 'B', 'B', 'B', 'C'], 'arrays-text': ['B', 'C', 'C', 'B', 'B', 'B']}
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
                self.assertIn('<script type="module" src="../../../app.mjs"></script>', raw)
                self.assertNotIn('Write your prediction before running.', raw)
                # CDG-76 to CDG-86: no end-of-lesson quiz, no typed prediction and no
                # Expected output block. The fix step marks a lesson done.
                self.assertNotIn('Check answer', raw)
                # The page code finds a lesson's Output and build hint by these attributes, one each.
                for name in ('data-output', 'data-hint', 'data-status', 'data-code'):
                    self.assertEqual(len(re.findall(r'\s' + name + r'[\s>=]', raw)), len(ids), name)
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
                        self.assertTrue(lesson['takeaway'].startswith('Takeaway:'))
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

    def test_one_source_block_per_page(self):
        """Shared rules HC-35, HC-36, SD-1, RRC-2 and RRC-10 (source link placement of
        2026-12-20, collapsed on 2026-12-21, contract decision 47): each page has one
        Source and licences block in its footer, one line and closed by default, with the
        runtime name and version, each source file with size and SHA-256, the release page
        and reporting. The header links to it beside Code runner. The two warnings sit just
        before Build and run, or near the start of main on a page without one (RRC-17).
        Lessons carry only a short backend line beside Output (CDG-36). CDG-49 and CDG-51:
        nothing else sits between an editor and its Output. runtime_pin.py html checks the
        runtime's part byte for byte, and the disclosure."""
        runtime = json.loads((ROOT/'runtime.json').read_text())['runtimes'][0]
        release = 'https://github.com/' + runtime['repository'] + '/releases/'
        warnings = '<p class="safety-note">Use trusted code only. Keep secrets out of the guest.</p>\n'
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
                # The warnings once per page, in main; the runtime's version, in the block.
                self.assertEqual(raw.count('Use trusted code only'), 1)
                self.assertEqual(raw.count('Keep secrets out of the guest'), 1)
                main = raw[raw.index('<main'):raw.index('</main>')]
                self.assertIn(warnings, main)
                if '<div class="controls">' in main:
                    self.assertRegex(main, re.escape(warnings) + ' *<div class="controls">')
                else:
                    self.assertRegex(main, r'</h1>\n(<p class="lead">.*</p>\n)?' + re.escape(warnings))
                self.assertIn(f'<div class="runtime-sources" data-runtime="{runtime["tag"]}">', block)
                for link in (release + 'download/' + runtime['tag'] + '/complete-corresponding-source.tar.gz',
                             release + 'tag/' + runtime['tag'], runtime['runtime_url'] + 'index.html',
                             prefix + 'LICENSE.txt', prefix + 'shell/header-controls.LICENSE.txt', '#report-a-concern',
                             'https://github.com/snowch-labs/course-and-lab-shared/tree/' + build.REV):
                    self.assertIn(link + '"', block)
                # The v0.1 runtime's folder is not part of the course any more.
                self.assertNotRegex(raw, r'href="[^"]*linux/site/|href="(\.\./)*linux/|v0\.1\.0-rc')
                # No source links in the reading path.
                for admin in ('complete-corresponding-source', 'releases/tag', 'pilot-runtime-links',
                              'runtime-status', 'Stop Linux'):
                    self.assertNotIn(admin, main)
                # The header link to the block follows Code runner, which the app adds first.
                header = raw[raw.index('<header'):raw.index('</header>')]
                self.assertIn('<div class="header-actions"><a class="header-source-link" href="#source-and-licences" '
                              'data-source-link>Source and licences</a></div>', header)
        # One block, the same on every page apart from relative links, so a page change keeps it.
        self.assertEqual(len(footers), 1)
        for chapter in LESSON_PAGES:
            raw, _ = parse_chapter(chapter)
            # A lesson's editor and its Output sit together in one column (CDG-49, CDG-51).
            # In a lesson the question comes between them in the page, and the
            # layout puts it in the other column on wide screens.
            editors = re.split(r'<div class="(?:pilot-editor|lesson-card lesson-code)">', raw)[1:]
            self.assertEqual(len(editors), raw.count('data-build'))
            self.assertEqual(len(editors), len(LESSON_PAGES[chapter]))
            articles = re.findall(r'<article class="pilot-lesson" id="[^"]+" data-lesson="([^"]+)"( data-timeout="10")?( data-compiler="gcc")?[ >]', raw)
            self.assertEqual(len(articles), len(editors))
            for index, editor in enumerate(editors):
                lesson, _, fixed = articles[index]
                with self.subTest(chapter=chapter, editor=index):
                    between = editor[editor.index('</textarea>'):editor.index('data-output')]
                    # The one checkbox there is the course-wide compiler setting, beside Build and run.
                    # A lesson whose text depends on GCC's own messages builds with GCC, and says why.
                    self.assertEqual(between.count('checkbox'), 1)
                    self.assertEqual(bool(fixed), lesson in GCC_ONLY)
                    box = ('<label class="compiler-choice"><input type="checkbox" data-compiler autocomplete="off" disabled> '
                           'Build with TinyCC <small>(' + GCC_ONLY[lesson] + ')</small></label></div>' if fixed else
                           '<label class="compiler-choice"><input type="checkbox" data-compiler autocomplete="off"> '
                           'Build with TinyCC <small>(faster builds, fewer warnings)</small></label></div>')
                    self.assertIn(box, between)
                    for admin in ('<a ', 'pilot-runtime', 'Stop Linux'):
                        self.assertNotIn(admin, between)
                    after = editor[editor.index('data-output'):]
                    builds = 'GCC 12.2 builds' if fixed else 'GCC 12.2, or TinyCC when chosen, builds'
                    self.assertIn('<p class="pilot-runtime">' + builds + ' your code and runs it on Linux in this browser.</p>', after)
                    # The backend line ends the editor: no row of links follows it.
                    line = after[after.index('<p class="pilot-runtime">'):]
                    self.assertTrue(line.split('</p>', 1)[1].startswith('\n</div>'))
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
        example and fix drafts, the last output and completion, under the keys the drafts
        already use. A saved typed prediction or quiz answer is not written back."""
        pilot = (ROOT/'site/chapters/pilot.mjs').read_text()
        self.assertIn("key: 'c-foundry:pilot:' + article.dataset.lesson", pilot)
        self.assertIn('return {form:2, mode:lesson.mode, code:lesson.example, fix:lesson.fix, choice:lesson.choice, '
                      'marked:lesson.marked,\n      output:lesson.saved, done:lesson.done};', pilot)
        self.assertIn('return {code:lesson.code.value, output:lesson.saved, done:lesson.done};', pilot)
        self.assertNotIn('quiz:lesson', pilot)
        self.assertNotIn('prediction:lesson', pilot)
        # The home page reads the same records for its done marks and keeps none of its own.
        home = (ROOT/'site/home.mjs').read_text()
        self.assertIn("const PREFIX = 'c-foundry:pilot:';", home)
        self.assertNotIn('setItem', home)

    def test_try_it_edits(self):
        gcc = shutil.which('gcc')
        if gcc is None:
            self.skipTest('GCC is unavailable')
        # Edits the Try it steps ask for. tests/pilot-real-browser.cjs builds the same
        # edits in the guest with GCC 12.2; this check uses the host GCC.
        edits = json.loads((ROOT/'tests/try-it-edits.json').read_text())['edits']
        lessons = {lesson['id']: lesson for chapter in LESSON_PAGES for lesson in parse_chapter(chapter)[1]}
        self.assertGreaterEqual(len(edits), 13)
        for edit in edits:
            code = lessons[edit['lesson']]['code']
            for old, new in edit['replace']:
                self.assertEqual(code.count(old), 1, old)
                code = code.replace(old, new)
            with self.subTest(lesson=edit['lesson'], output=edit['output']), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                (root/'main.c').write_text(code)
                compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', str(root/'main.c'), '-o', str(root/'program')], capture_output=True, text=True, timeout=30)
                self.assertEqual(compiled.returncode, 0, compiled.stderr)
                executed = subprocess.run([str(root/'program')], capture_output=True, text=True, timeout=10)
                self.assertEqual((executed.returncode, executed.stdout.rstrip('\n')), (edit['status'], edit['output']))

    def test_chapter_tasks_are_achievable(self):
        gcc = shutil.which('gcc')
        if gcc is None:
            self.skipTest('GCC is unavailable')
        # Reference solutions; the guest test builds the same programs.
        solutions = {
            'first-program': '#include <stdio.h>\n\nint main(void) {\n    printf("Battery: 45%%\\n");\n    printf("Charging\\n");\n    return 0;\n}\n',
            'values': ('#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n'
                       '    printf("Each child gets %d biscuits.\\n", biscuits / children);\n'
                       '    printf("%d are left over.\\n", biscuits % children);\n'
                       '    printf("Exact share: %.1f\\n", (double)biscuits / children);\n    return 0;\n}\n'),
            **{chapter: task['solutions'][0] for chapter, task in TASKS.items()},
        }
        self.assertEqual(list(solutions), list(LESSON_PAGES))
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
            page = re.sub(r'<pre (class="pilot-snippet pilot-target" data-target|data-variant-target hidden|data-more-variant[^>]* hidden)>.*?</pre>', '', raw, flags=re.S)
            # A line that is only a number cannot be told from any other number, so
            # for a target of such lines the whole target is looked for.
            wanted = task['target'].split('\n')
            for line in [task['target']] if all(re.fullmatch(r'-?\d+', line) for line in wanted) else wanted:
                self.assertNotIn(line, page)
            with self.subTest(chapter=chapter), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                (root/'main.c').write_text(solution)
                compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', str(root/'main.c'), '-o', str(root/'program')], capture_output=True, text=True, timeout=30)
                self.assertEqual(compiled.returncode, 0, compiled.stderr)
                executed = subprocess.run([str(root/'program')], capture_output=True, text=True, timeout=10)
                self.assertEqual(executed.stdout.rstrip('\n'), task['target'])
                variant = re.search(r'data-variant-pattern="([^"]+)" data-variant-replacement="([^"]+)"', raw)
                if chapter in TASKS:
                    # Every re-run, on each solution and each wrong program (tests/task-programs.json).
                    self.check_task(chapter, gcc)
                elif variant:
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

    def check_task(self, chapter, gcc):
        page = (ROOT/'site/chapters'/chapter/'task/index.html').read_text()
        target = html.unescape(re.search(r'<pre class="pilot-snippet pilot-target" data-target>(.*?)</pre>', page, re.S).group(1))
        first = re.search(r'data-variant-pattern="([^"]+)" data-variant-replacement="([^"]+)"', page).groups()
        want = re.search(r'<pre data-variant-target hidden>(.*?)</pre>', page, re.S).group(1)
        runs = [(*first, want), *re.findall(r'<pre data-more-variant data-pattern="([^"]+)" data-replacement="([^"]+)"[^>]*>(.*?)</pre>', page, re.S)]
        runs = [tuple(html.unescape(part) for part in run) for run in runs]
        self.assertGreaterEqual(len(TASKS[chapter]['solutions']), 3)
        self.assertGreaterEqual(len(TASKS[chapter]['wrong']), 3)
        compilers = [gcc] + ([shutil.which('tcc')] if shutil.which('tcc') else [])
        def passes(source, compiler):
            out = lambda text: (lambda built, ran: ran.stdout.rstrip('\n') if ran and not ran.returncode else None)(*host_build(compiler, text, limit=2))
            return out(source) == target and all(re.search(pattern, source) and out(re.sub(pattern, lambda _: replacement, source)) == want
                                                 for pattern, replacement, want in runs)
        for compiler in compilers:
            for source in TASKS[chapter]['solutions']:
                self.assertTrue(passes(source, compiler), source)
            for source in TASKS[chapter]['wrong']:
                self.assertFalse(passes(source, compiler), source)

    def test_corrected_claims(self):
        first, _ = parse_chapter('first-program')
        values, lessons = parse_chapter('values')
        # GCC 12.2 in the guest names the printf line, not the next one.
        self.assertNotIn('error on the following line', first)
        self.assertIn("main.c:4:22: error: expected ';' before 'return'", first)
        # 0 - 1 is int arithmetic. Only unsigned operands wrap, and there is no UINT_MIN.
        self.assertNotIn('0 − 1 gives UINT_MAX', values)
        self.assertIn('there is no <code>UINT_MIN</code>', values)
        unsigned = lessons[4]['code']
        self.assertIn('%u', unsigned)
        for operator in ('-=', '=='):
            self.assertNotIn(operator, unsigned)

    def test_inline_code_rules(self):
        """The shared guide's rules: inline code names one thing; code with a space,
        equals sign, bracket or pipe goes in a block; no sentence starts with code;
        no punctuation straight after code; at most two code spans a sentence."""
        blocks = re.compile(r'<(p|li|legend|label|caption|td|th|summary|template|h[1-6])\b[^>]*>(.*?)</\1>', re.S)
        for chapter in LESSON_PAGES:
            raw, _ = parse_chapter(chapter)
            raw = re.sub(r'<pre\b.*?</pre>', '', raw, flags=re.S)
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
        (course.css; pilot-browser.cjs measures it). Every line of every example,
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
                self.assertIn(f'<li id="{new}" data-moved><span id="{old}"></span><a href="{new}/">', main)
                main = main.replace(f'<span id="{old}"></span>', '')
            with self.subTest(chapter=chapter):
                self.assertNotIn('<article', main)
                self.assertNotIn('data-code', main)
                self.assertIn(f'<h1>{CHAPTER_TITLES[chapter]}</h1>', main)
                items = re.findall(r'<li id="([^"]+)" data-moved><a href="([^"]+)">([^<]+)</a>'
                                   r'<span class="pilot-done" data-done="([^"]+)" hidden> · done</span><p>(.+?)</p></li>', main)
                self.assertEqual([href for _, href, *_ in items], [folder + '/' for folder in folders])
                self.assertEqual([anchor for anchor, *_ in items],
                                 [('chapter-task' if folder == 'task' else folder) for folder in folders])
                ids = [lesson['id'] for lesson in parse_chapter(chapter)[1]]
                self.assertEqual([done for *_, done, _ in items], ids)
                for *_, objective in items:
                    self.assertTrue(objective.endswith('.'), objective)
                self.assertIn(f'data-progress data-lessons="{" ".join(ids)}"', main)
                self.assertIn(f'<p class="pilot-start"><a href="{folders[0]}/">', main)
            numbered = [folder for folder in folders if folder != 'task']
            # Lessons are numbered without gaps, and each folder carries its number.
            number = list(LESSON_PAGES).index(chapter) + 1
            self.assertEqual([heading.split(' ')[0] for _, _, heading, _, _ in items[:len(numbered)]],
                             [f'{number}.{i}' for i in range(1, len(numbered) + 1)])
            self.assertEqual(numbered, [f'lesson-{i}' for i in range(1, len(numbered) + 1)])
            self.assertNotIn('There is no Lesson', listing)
            for index, (path, folder, (_, _, heading, _, _)) in enumerate(zip(lesson_paths(chapter), folders, items)):
                raw = path.read_text()
                main = raw[raw.index('<main'):raw.index('</main>')]
                with self.subTest(page=f'{chapter}/{folder}'):
                    # One lesson on the page, with its own heading and address.
                    self.assertEqual(main.count('<article class="pilot-lesson"'), 1)
                    self.assertEqual(main.count('<h1'), 1)
                    self.assertIn(f'<h1 aria-describedby="lesson-place">{heading}</h1>', main)
                    self.assertIn(f'<title>{heading} · Chapter', raw)
                    place = 'Chapter task' if folder == 'task' else f'Lesson {numbered.index(folder) + 1} of {len(numbered)}'
                    # The dot stays with the chapter link, so a wrapped line never starts with it.
                    self.assertIn(f'<p class="lesson-place" id="lesson-place"><span><a href="../">{CHAPTER_TITLES[chapter]}</a> ·</span> <span>{place}</span></p>', main)
                    pager = re.search(r'<nav class="lesson-pager" aria-label="Previous and next">(.*?)</nav>', main).group(1)
                    previous = f'../{folders[index - 1]}/' if index else '../'
                    self.assertIn(f'<a rel="prev" href="{previous}">', pager)
                    if index + 1 < len(folders):
                        self.assertIn(f'<a rel="next" href="../{folders[index + 1]}/">', pager)
                    elif chapter != list(LESSON_PAGES)[-1]:
                        # A chapter's task leads on to the next chapter's first lesson, with its list beside it.
                        following = list(LESSON_PAGES)[list(LESSON_PAGES).index(chapter) + 1]
                        first = (ROOT/'site/chapters'/following/'lesson-1/index.html').read_text()
                        name = re.search(r'<h1[^>]*>(.*?)</h1>', first).group(1)
                        self.assertIn(f'<a href="../../{following}/"><span>Next chapter</span> {CHAPTER_TITLES[following]}</a>'
                                      f'<a rel="next" href="../../{following}/lesson-1/"><span>Next lesson</span> {name}</a>', pager)
                        self.assertIn('data-finished="You have finished Chapter %d."' % (list(LESSON_PAGES).index(chapter) + 1), main)
                    else:
                        self.assertIn('<a href="../"><span>Back to</span> Chapter', pager)
                        self.assertIn(', the last chapter in this version."', main)
                    self.assertEqual('data-progress' in main, folder == 'task')
                    self.assertIn('aria-current="true">', raw[raw.index('<nav class="pilot-nav"'):raw.index('<main')])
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
        # Every page in site/ is a course page or this one.
        pages = {path.relative_to(ROOT/'site') for path in (ROOT/'site').rglob('*.html')}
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

    def test_local_links_and_anchors(self):
        for page in all_pages():
            with self.subTest(page=page.relative_to(ROOT).as_posix()):
                parser = parse_links(page)
                for link in parser.links:
                    if link.startswith(('https://', 'http://', '/', 'data:', 'blob:')):
                        continue
                    target, _, fragment = link.partition('#')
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

    def test_text_contrast_ratios(self):
        css = (ROOT/'site/course.css').read_text()
        blocks = re.findall(r':root(?:\[data-theme=dark\])?\s*\{(.*?)\}', css, re.S)
        self.assertEqual(len(blocks), 2)
        # Without scripts, a dark device gets the same colours as the Theme button's dark theme.
        fallback = re.findall(r':root:not\(\[data-theme\]\)\s*\{(.*?)\}', css, re.S)
        self.assertEqual(fallback, [blocks[1]])

        def luminance(colour):
            channels = [int(colour[i:i+2], 16)/255 for i in (1, 3, 5)]
            linear = [value/12.92 if value <= 0.04045 else ((value+0.055)/1.055)**2.4 for value in channels]
            return sum(value*weight for value, weight in zip(linear, (0.2126, 0.7152, 0.0722)))

        for theme, block in zip(('light', 'dark'), blocks):
            colours = dict(re.findall(r'--([\w-]+):(#[0-9a-fA-F]{6})', block))
            for foreground, background in (('ink', 'bg'), ('ink', 'card'), ('accent', 'bg'), ('accent', 'card'), ('card', 'accent'), ('muted', 'bg'), ('muted', 'card')):
                with self.subTest(theme=theme, foreground=foreground, background=background):
                    lighter, darker = sorted((luminance(colours[foreground]), luminance(colours[background])), reverse=True)
                    self.assertGreaterEqual((lighter+0.05)/(darker+0.05), 4.5)

    def test_javascript_syntax(self):
        node = shutil.which('node')
        self.assertIsNotNone(node)
        for name in ('chapters/pilot.mjs', 'chapters/messages.mjs', 'home.mjs', 'app.mjs', 'machine.mjs',
                     'router.mjs', 'status.mjs', 'theme.js'):
            result = subprocess.run([node, '--check', str(ROOT/'site'/name)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)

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
  noMain: m.buildHint('', "(.text+0x17): undefined reference to `main'"),
  noMainTinycc: m.buildHint('', "tcc: error: undefined symbol 'main'", 'tinycc'),
  noHint: m.buildHint('int main(void) { return 0 }', "main.c:1:26: error: expected ';' before '}' token"),
  limit: m.compilerLimitReached('gcc: internal compiler error: File size limit exceeded signal terminated program cc1'),
  noLimit: m.compilerLimitReached("main.c:4:22: error: expected ';' before 'return'"),
  limitOutput: m.COMPILER_LIMIT_OUTPUT,
  compilerKb: m.COMPILER_FILE_KB
}));
'''
        url = (ROOT/'site/chapters/messages.mjs').as_uri()
        result = subprocess.run([node, '--input-type=module', '-e', script, url], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        values = json.loads(result.stdout)
        # main.c plus the newline the page adds must fit in the guest's 48 KB file limit.
        self.assertEqual(values['fits'], '')
        self.assertEqual(values['over'], 'main.c is 49 KB. This page builds files up to 48 KB. Make it shorter, then build again.')
        self.assertTrue(values['wide'].startswith('main.c is 49 KB.'))
        self.assertEqual(values['three'], 'Program exited with status 3.')
        self.assertTrue(values['segv'].startswith('Program exited with status 139: segmentation fault'))
        self.assertTrue(values['fpe'].startswith('Program exited with status 136: arithmetic error'))
        self.assertTrue(values['fsize'].startswith('Program exited with status 153: output limit reached'))
        self.assertTrue(values['curly'])
        self.assertFalse(values['straight'])
        self.assertIn('curly quotation marks', values['curlyHint'])
        self.assertTrue(values['noMain'].startswith('GCC found no function called main.'))
        self.assertTrue(values['noMainTinycc'].startswith('TinyCC found no function called main.'))
        self.assertEqual(values['noHint'], '')
        # GCC reports the file limit as an internal compiler error; the page explains the limit instead.
        self.assertTrue(values['limit'])
        self.assertFalse(values['noLimit'])
        self.assertNotIn('bug', values['limitOutput'])
        self.assertIn('1 MB', values['limitOutput'])
        self.assertEqual(values['compilerKb'], 1024)
        machine = (ROOT/'site/machine.mjs').read_text()
        self.assertIn("'cat > main.c && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout", machine)
        # The editor must not cut long files short.
        for chapter in LESSON_PAGES:
            raw, _ = parse_chapter(chapter)
            self.assertNotIn('maxlength', raw)

    def test_all_examples_compile_and_match_expected_output(self):
        """Each lesson's program gives the output its walkthrough and question rely on.
        Lesson 1.4 starts with a program that does not build, on purpose."""
        gcc = shutil.which('gcc')
        if gcc is None:
            self.skipTest('GCC is unavailable')
        steps = {item['lesson']: item for item in json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']}
        for chapter in LESSON_PAGES:
            _, lessons = parse_chapter(chapter)
            for lesson in lessons[:-1]:
                step = steps[lesson['id']]
                with self.subTest(lesson=lesson['id']):
                    compiled, executed = host_build(gcc, lesson['code'], werror=True)
                    if 'starterBuildFails' in step:
                        self.assertNotEqual(compiled.returncode, 0)
                        self.assertIn(step['starterBuildFails'], compiled.stderr)
                        continue
                    self.assertEqual(compiled.returncode, 0, compiled.stderr)
                    self.assertEqual(executed.returncode, step.get('starterStatus', 0), executed.stderr)
                    self.assertEqual(executed.stdout.rstrip('\n'), step['starter'])
                    self.assertIn(step.get('starterError', ''), executed.stderr)

    def test_fix_steps(self):
        """Fix this code (CDG-81, CDG-82): every fix listed in tests/fix-steps.json passes the
        page's own check, every wrong attempt fails at its phase with its hint, and a
        typed-in answer fails a re-run with one value changed. From Chapter 3 on, each
        lesson lists at least three different fixes and three wrong ones. Lessons 1.3 and 2.1 also
        need a program GCC builds without warnings. The builds here use the host GCC with
        the guest's flags; tests/lesson-form-real.cjs makes the same builds in the guest."""
        gcc = shutil.which('gcc')
        node = shutil.which('node')
        tcc = shutil.which('tcc')
        if gcc is None or node is None:
            self.skipTest('GCC or Node.js is unavailable')
        steps = json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']
        self.assertEqual([step['lesson'] for step in steps], [
            f"{chapter}-{folder.replace('lesson-', '')}" for chapter, folders in LESSON_PAGES.items() for folder in folders[:-1]])
        typed = 0
        for step in steps:
            spec = fix_spec(step['lesson'])
            cases = [(fix, 'pass', None) for fix in step['fixes']] + \
                    [(attempt, attempt['phase'], attempt['hint']) for attempt in step['attempts']]
            self.assertTrue(step['fixes'])
            if not step['lesson'].startswith(('first-program-', 'values-')):
                self.assertGreaterEqual(len(step['fixes']), 3, step['lesson'])
                self.assertGreaterEqual(len(step['attempts']), 3, step['lesson'])
                self.assertTrue(spec['variant'], step['lesson'])
            if spec['variant']:
                typed += 1
                # A typed-in answer is among the attempts wherever the page re-runs with a changed value.
                self.assertTrue({'variant-fail', 'variant-missing'} & {attempt['phase'] for attempt in step['attempts']},
                                step['lesson'])
            # The faulty program as loaded fails, and gets no hint yet.
            cases.append(({'name': 'faulty program as loaded', 'replace': []}, None, ''))
            # Lessons not marked for GCC also build with TinyCC, as the guest's TinyCC does.
            compilers = [gcc] + ([tcc] if tcc and step['lesson'] not in GCC_ONLY else [])
            for (case, phase, hint), compiler in [(item, compiler) for item in cases for compiler in compilers]:
                source = spec['faulty']
                for old, new in case['replace']:
                    self.assertEqual(source.count(old), 1, (step['lesson'], case['name'], old))
                    source = source.replace(old, new)
                with self.subTest(lesson=step['lesson'], case=case['name'], compiler=Path(compiler).name):
                    verdict = fix_verdict(node, gcc_result(compiler, source, spec), spec)
                    if phase == 'pass':
                        self.assertEqual(verdict['phase'], 'pass', verdict)
                        continue
                    self.assertFalse(verdict['pass'])
                    if phase is None:
                        self.assertEqual(verdict['hint'], -1)
                        continue
                    self.assertEqual(verdict['phase'], phase, verdict)
                    if not hint:
                        # An empty hint in the list means the page's general hint.
                        self.assertEqual(verdict['hint'], -1, verdict)
                        continue
                    self.assertGreaterEqual(verdict['hint'], 0, verdict)
                    text = re.sub(r'<[^>]+>', '', spec['hintText'][verdict['hint']])
                    self.assertTrue(html.unescape(text).startswith(hint), text)
        # 1.3, 1.5, 2.1, 2.2, 2.3, 2.4 and 2.5 re-run with a changed value, and every lesson after them.
        self.assertEqual(typed, 7 + sum(len(folders) - 1 for chapter, folders in LESSON_PAGES.items()
                                        if chapter not in ('first-program', 'values')))

    def test_source_rules_read_strings_or_code(self):
        """A rule about code never fires on a comment or on text in quotes, and the rule
        about one & or one | leaves &&, ||, an address and a compound assignment alone."""
        node = shutil.which('node')
        self.assertIsNotNone(node)
        page = (ROOT/'site/chapters/decisions-loops/lesson-3/index.html').read_text()
        rule = html.unescape(re.search(r'data-when-code="([^"]+)"', page).group(1))
        spec = {'target': 'x', 'hints': [{'phase': 'source', 'source': 'never in a string'}, {'phase': 'source', 'code': rule}]}
        base = {'compile': {'status': 0, 'err': ''}, 'run': {'status': 0, 'out': 'x\n'}}
        body = 'int main(void) {\n    if (%s) {\n        printf("x\\n");\n    }\n}\n'
        for refused in ('a >= 9 & a < 17', 'a >= 9& a < 17', '(a >= 9) & (a < 17)', 'a >= 9 &\n a < 17', 'a < 9 | a >= 17', 'b[0]|b[1]',
                        'a >= 9 /* and */ & a < 17', "c == 'x' & a < 17"):
            with self.subTest(refused=refused):
                self.assertEqual(fix_verdict(node, {**base, 'source': body % refused}, spec), {'phase': 'source', 'pass': False, 'hint': 1})
        for accepted in ('a >= 9 && a < 17', 'a >= 9&&a < 17', 'a >= 9 &&\n a < 17', 'a < 9 || a >= 17', '!(a < 9||a >= 17)', "c == '&' && a", "c == '|'",
                         'a // one & or one |\n && b', 'a /* a & b | c */ && b', 'read(&a) && b', 'puts("a & b | c") && b', 'puts("\\" & ") && b',
                         '(a &= b)', '(a |= b)'):
            with self.subTest(accepted=accepted):
                self.assertEqual(fix_verdict(node, {**base, 'source': body % accepted}, spec)['phase'], 'pass')

    def test_reruns_run_in_order_and_all_count(self):
        """A step with several changed-value re-runs passes only when the last one was made
        and printed its own target. The page's verdict cannot pass on the first alone."""
        node = shutil.which('node')
        self.assertIsNotNone(node)
        more = [{'pattern': 'b', 'target': 'third'}]
        spec = {'target': 'first', 'hints': [], 'variant': {'pattern': 'a', 'target': 'second', 'more': more}}
        ran = lambda out, status=0: {'compile': {'status': 0, 'err': ''}, 'run': {'status': status, 'out': out + '\n'}}
        base = {**ran('first'), 'source': 'x'}
        for variant, phase in (({**ran('third'), 'index': 1}, 'pass'), ({**ran('second'), 'index': 0}, 'variant-missing'),
                               ({**ran('second'), 'index': 1}, 'variant-fail'), ({**ran('third'), 'index': 0}, 'variant-fail'),
                               ({**ran('third', 124), 'index': 1}, 'variant-fail'), ({'missing': True, 'index': 1}, 'variant-missing'),
                               (ran('third'), 'variant-fail'), (None, 'variant-missing')):
            with self.subTest(variant=variant):
                self.assertEqual(fix_verdict(node, {**base, 'variant': variant}, spec)['phase'], phase)
        single = {**spec, 'variant': {'pattern': 'a', 'target': 'second'}}
        self.assertEqual(fix_verdict(node, {**base, 'variant': ran('second')}, single)['phase'], 'pass')


if __name__ == '__main__':
    unittest.main()
