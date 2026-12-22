import html
import json
import re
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
            self.current = {'id': values['data-lesson'], 'code': '', 'expected': '', 'target': '', 'prediction': '',
                            'choices': 0, 'answer': None, 'feedback': [], 'takeaway': '', 'order': []}
            self.lessons.append(self.current)
        elif self.current is not None:
            if (tag in ('div', 'section', 'fieldset', 'details') and not {'bar', 'controls'} & set(classes)) or \
                    (tag == 'p' and 'pilot-takeaway' in classes):
                self.current['order'].append(' '.join([tag, *classes]))
            if tag == 'textarea' and 'data-code' in values:
                self.start('code')
            elif tag == 'pre' and 'data-expected' in values:
                self.start('expected')
            elif tag == 'pre' and 'data-target' in values:
                self.start('target')
            elif tag == 'label' and values.get('for', '').startswith('prediction-'):
                self.start('prediction')
            elif tag == 'template' and 'data-feedback' in values:
                self.start('feedback')
            elif tag == 'p' and 'pilot-takeaway' in classes:
                self.start('takeaway')
            elif tag == 'fieldset' and 'pilot-quiz' in classes:
                self.current['answer'] = int(values['data-answer'])
            elif tag == 'input' and values.get('type') == 'radio':
                self.current['choices'] += 1

    def start(self, name):
        self.capture = name
        self.buffer = []

    def handle_data(self, data):
        if self.capture:
            self.buffer.append(data)

    def handle_endtag(self, tag):
        if self.current is None:
            return
        ends = {'code': 'textarea', 'expected': 'pre', 'target': 'pre', 'prediction': 'label',
                'feedback': 'template', 'takeaway': 'p'}
        if self.capture and ends[self.capture] == tag:
            text = ''.join(self.buffer)
            if self.capture == 'feedback':
                self.current['feedback'].append(text)
            else:
                self.current[self.capture] = text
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
}
# Old addresses of renamed lessons: Lesson 1.5 was Lesson 1.6 until 2026-12-21.
RENAMED_ANCHORS = {'first-program': {'lesson-6': 'lesson-5'}}
CHAPTER_TITLES = {'first-program': 'Chapter 1: Your first C program', 'values': 'Chapter 2: Values, types, and expressions'}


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


class PilotContent(unittest.TestCase):
    def test_structure_links_and_quizzes(self):
        expected = {
            'first-program': ['first-program-1', 'first-program-2', 'first-program-3', 'first-program-4', 'first-program-5', 'first-program-task'],
            'values': ['values-1', 'values-2', 'values-3', 'values-4', 'values-5', 'values-task']
        }
        # Spread the correct answers across positions.
        expected_answers = {'first-program': [2, 1, 0, 3, 1], 'values': [2, 1, 3, 0, 2]}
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
                for lesson in lessons:
                    with self.subTest(lesson=lesson['id']):
                        self.assertIn('int main', lesson['code'])
                        self.assertTrue(lesson['expected'])
                        # A specific question, answered by running the example.
                        self.assertTrue(lesson['prediction'].strip().endswith('?'), lesson['prediction'])
                        # Three or four options, each with its own feedback.
                        self.assertIn(lesson['choices'], (3, 4))
                        self.assertEqual(len(lesson['feedback']), lesson['choices'])
                        for index, text in enumerate(lesson['feedback']):
                            self.assertTrue(text.startswith('Correct.' if index == lesson['answer'] else 'Not quite.'), text)
                        self.assertTrue(lesson['takeaway'].startswith('Takeaway:'))
                        # Try it comes straight after the editor and its output.
                        order = lesson['order']
                        self.assertEqual(order[order.index('div pilot-editor') + 1], 'section pilot-try')
                        self.assertEqual(order[-1], 'p pilot-takeaway')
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
        for chapter in ('first-program', 'values'):
            raw, _ = parse_chapter(chapter)
            editors = raw.split('<div class="pilot-editor">')[1:]
            self.assertEqual(len(editors), raw.count('data-build'))
            self.assertEqual(len(editors), 6)
            articles = re.findall(r'<article class="pilot-lesson" id="[^"]+" data-lesson="([^"]+)"( data-compiler="gcc")?[ >]', raw)
            self.assertEqual(len(articles), len(editors))
            for index, editor in enumerate(editors):
                lesson, fixed = articles[index]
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
        self.assertNotIn('Stop Linux</button>', home)
        between = home[home.index('</textarea>'):home.index('<h2>Output</h2>')]
        # Only the warnings, the controls, a short link to the block and the status line.
        for admin in ('checkbox', 'review/', 'release-source', 'id="compiler"'):
            self.assertNotIn(admin, between)
        self.assertEqual(re.findall(r'<a [^>]*>', between), ['<a href="#source-and-licences" data-source-link>'])
        after = home[home.index('<h2>Output</h2>'):home.index('</section>')]
        # The home lesson builds with GCC in the runtime's frame. The old
        # release-only TinyCC snapshot choice is gone (migration step 5).
        self.assertIn('<p>GCC 12.2 builds your code and runs it on Linux in this browser.</p>', after)
        for gone in ('id="prepared"', 'Compiler choice', 'id="compiler"', 'data-plain'):
            self.assertNotIn(gone, after)

    def test_saved_work_uses_the_draft_keys(self):
        """SE-7, SE-25 and CDG-33: the course, not Linux, keeps the quiz answer, the last
        output and completion, under the keys the drafts already use."""
        pilot = (ROOT/'site/chapters/pilot.mjs').read_text()
        self.assertIn("key: 'c-foundry:pilot:' + article.dataset.lesson", pilot)
        self.assertIn('output:lesson.saved, quiz:lesson.quiz, done:lesson.done', pilot)
        home = (ROOT/'site/chapters/first-program/lesson.mjs').read_text()
        self.assertIn("const draft = 'c-foundry:first-program:1';", home)
        self.assertIn("const work = draft + ':work';", home)
        # The home reset asks first, as the chapter reset does.
        self.assertIn("!confirm('Reset the example and clear its saved draft?')", home)

    def test_try_it_edits(self):
        gcc = shutil.which('gcc')
        if gcc is None:
            self.skipTest('GCC is unavailable')
        # Edits the Try it steps ask for. tests/pilot-real-browser.cjs builds the same
        # edits in the guest with GCC 12.2; this check uses the host GCC.
        edits = json.loads((ROOT/'tests/try-it-edits.json').read_text())['edits']
        lessons = {lesson['id']: lesson for chapter in ('first-program', 'values') for lesson in parse_chapter(chapter)[1]}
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
            page = re.sub(r'<pre (class="pilot-snippet pilot-target" data-target|data-variant-target hidden)>.*?</pre>', '', raw, flags=re.S)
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
        for chapter in ('first-program', 'values'):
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
                    elif chapter == 'first-program':
                        # The Chapter 1 task leads on to Lesson 2.1, with Chapter 2's list beside it.
                        self.assertIn('<a href="../../values/"><span>Next chapter</span> Chapter 2: Values, types, and expressions</a>'
                                      '<a rel="next" href="../../values/lesson-1/"><span>Next lesson</span> 2.1 Basic types and their printf formats</a>', pager)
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
                    relative = resolved.relative_to(ROOT/'site').as_posix()
                    # The runtime assembler adds linux/. A shared release adds review/. See RELEASE.md.
                    if relative.startswith(('linux/', 'review/')):
                        continue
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
        for name in ('chapters/pilot.mjs', 'chapters/messages.mjs', 'chapters/first-program/lesson.mjs', 'app.mjs', 'machine.mjs',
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
        for chapter in ('first-program', 'values'):
            raw, _ = parse_chapter(chapter)
            self.assertNotIn('maxlength', raw)

    def test_all_examples_compile_and_match_expected_output(self):
        gcc = shutil.which('gcc')
        if gcc is None:
            self.skipTest('GCC is unavailable')
        for chapter in ('first-program', 'values'):
            _, lessons = parse_chapter(chapter)
            for lesson in lessons[:-1]:
                with self.subTest(lesson=lesson['id']), tempfile.TemporaryDirectory() as temp:
                    root = Path(temp)
                    source = root/'main.c'
                    executable = root/'program'
                    source.write_text(lesson['code'])
                    compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', str(source), '-o', str(executable)], capture_output=True, text=True, timeout=30)
                    self.assertEqual(compiled.returncode, 0, compiled.stderr)
                    executed = subprocess.run([str(executable)], capture_output=True, text=True, timeout=10)
                    self.assertEqual(executed.returncode, 0, executed.stderr)
                    self.assertEqual(executed.stdout.rstrip('\n'), lesson['expected'].rstrip('\n'))


if __name__ == '__main__':
    unittest.main()
