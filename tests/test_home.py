"""The home page: its contents come from plan.json and the chapter pages, and its
card and counts follow the work each lesson keeps in this browser."""
from html import escape, unescape
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import contents

ROOT = Path(__file__).resolve().parents[1]
# The chapters in course order, and the lessons and tasks in all of them.
CHAPTERS = ['first-program', 'values', 'decisions-loops', 'functions', 'arrays-text', 'lines-text', 'pointers', 'number-limits', 'heap-memory', 'structs', 'more-pointers', 'bits-bytes', 'files', 'several-files', 'find-faults', 'counting-work', 'searching', 'recursion', 'sorting', 'strategies', 'lists', 'stacks-queues', 'hash-tables', 'search-trees', 'heaps', 'graphs', 'table', 'parsing', 'queries', 'saving', 'pages', 'index', 'query-plans', 'recovery', 'finish-database', 'lanes', 'processor-choice', 'columns', 'row-masks', 'column-totals', 'bit-packing', 'varints', 'byte-order', 'half-floats', 'first-gpu']
TOTAL = 6 + 6 + 10 + 8 + 8 + 8 + 9 + 8 + 7 + 8 + 7 + 8 + 8 + 7 + 7 + 7 + 7 + 7 + 8 + 8 + 8 + 7 + 8 + 8 + 7 + 7 + 7 + 7 + 7 + 7 + 7 + 7 + 6 + 6 + 7 + 7 + 6 + 7 + 6 + 6 + 6 + 7 + 7 + 6 + 6


class HomeContents(unittest.TestCase):
    def test_contents_match_the_chapter_pages(self):
        """contents.py writes <main> from the chapter pages, so no title is typed twice."""
        home = (ROOT/'site/index.html').read_text()
        self.assertEqual(contents.render(home, contents.chapters(ROOT/'site')), home,
                         'Run python3 -B contents.py')
        # The home page of all courses reads the number of chapters from this file, and is linked here.
        self.assertEqual((ROOT/'site/course.json').read_text(), contents.counts(contents.chapters(ROOT/'site')),
                         'Run python3 -B contents.py')
        self.assertIn('<a href="/">All courses</a></p>\n</main>', home)

    def test_a_title_names_the_processor_extension_that_the_lesson_uses(self):
        """In the chapters on SIMD and on compact columns. The name is that of the flag that the program asks the processor for;
        SSE2 needs no question, as every 64-bit processor has it. The two BMI2 instructions are named as well."""
        named = 0
        for chapter in CHAPTERS[CHAPTERS.index('lanes'):CHAPTERS.index('half-floats') + 1]:
            for path in sorted((ROOT/'site/chapters'/chapter).glob('lesson-*/index.html')):
                page = path.read_text()
                title = unescape(re.search(r'<h1[^>]*>(.*?)</h1>', page).group(1))
                example = unescape(re.search(r'<textarea[^>]*>(.*?)</textarea>', page, re.S).group(1))
                flag = re.search(r'target\("([\w.]+)"', example)
                with self.subTest(title):
                    name = None
                    if flag:
                        self.assertRegex(example, r'__builtin_cpu_supports\(\s*"%s"\)' % re.escape(flag[1]))
                        bits = re.search(r'\b_(pdep|pext)_u', example)
                        name = (flag[1] + (' ' + bits[1] if bits else '')).upper()
                    elif re.search(r'\b_mm_\w+\(', example):
                        # The program of 37.5 has a version for ARM beside it, which #if leaves out here.
                        name = 'SSE2 and NEON' if 'arm_neon.h' in example else 'SSE2'
                    found = re.search(r' \(((?:SSE|SSSE|AVX|BMI|LZCNT|MOVBE|F16C)[^)]*)\)$', title)
                    self.assertEqual(found and found[1], name)
                    named += name is not None
        self.assertEqual(named, 26)

    def test_the_page_lists_chapters_and_has_the_lessons_as_data(self):
        home = (ROOT/'site/index.html').read_text()
        main = home[home.index(contents.START):home.index(contents.END)]
        data = json.loads(re.search(r'<script type="application/json" data-course>([^<]*)</script>', main).group(1))
        self.assertEqual([chapter['folder'] for chapter in data], CHAPTERS)
        lessons = [(lesson['id'], lesson['href']) for chapter in data for lesson in chapter['lessons']]
        expected = []
        for chapter in CHAPTERS:
            listing = (ROOT/'site/chapters'/chapter/'index.html').read_text()
            for lesson, href in re.findall(r'<li id="[^"]+" data-moved data-lesson="([^"]+)">(?:<span id="[^"]+"></span>)?<a href="([^"]+)">', listing):
                expected.append((lesson, f'chapters/{chapter}/{href}'))
        self.assertEqual(lessons, expected)
        self.assertEqual(len(lessons), TOTAL)
        for lesson in (lesson for chapter in data for lesson in chapter['lessons']):
            with self.subTest(lesson=lesson['id']):
                page = (ROOT/'site'/lesson['href']/'index.html').read_text()
                self.assertEqual(unescape(re.search(r'<h1[^>]*>(.*?)</h1>', page).group(1)), lesson['text'])
        # Only the card leads to a lesson. One row leads to each chapter. home.mjs says how much of it is done.
        self.assertEqual(re.findall(r'<a [^>]*href="(chapters/[^"]+/[^"]+/)"', main), ['chapters/first-program/lesson-1/'])
        self.assertEqual(re.findall(r'data-chapter="([^"]+)">.*?<span class="state" data-state>([^<]*)</span></a></li>', main),
                         [(chapter, '') for chapter in CHAPTERS])
        # Without scripts the card starts the course at Lesson 1.1.
        self.assertIn('<a class="button primary" href="chapters/first-program/lesson-1/" aria-label="Start: 1.1 Run your first C program" '
                      'data-next-link>Start</a>', main)
        # Nothing is done in the page itself: home.mjs counts saved work.
        self.assertNotIn('is-done', main)
        # CDG-71: the page says where progress is kept.
        self.assertIn('<p class="home-small" data-next-progress>Your progress is kept in this browser.</p>', main)

    def test_generator_refuses_a_chapter_it_cannot_read(self):
        with self.assertRaisesRegex(ValueError, 'no single home <main>'):
            contents.render('<main>', contents.chapters(ROOT/'site'))
        found = contents.chapters(ROOT/'site')
        self.assertEqual([chapter['folder'] for chapter in found], CHAPTERS)
        self.assertEqual([lesson['number'] for lesson in found[1]['lessons']], ['2.1', '2.2', '2.3', '2.4', '2.5', 'Task'])

    def test_the_plan_is_the_contents(self):
        """Every chapter of the plan is on the page in order, and is a link only if its pages exist."""
        home = (ROOT/'site/index.html').read_text()
        main = home[home.index(contents.START):home.index(contents.END)]
        plan = contents.read_plan()
        planned = [chapter for part in plan for chapter in part['chapters']]
        pages = {page.parent.name for page in (ROOT/'site/chapters').glob('*/index.html')}
        self.assertLessEqual(pages, {chapter['folder'] for chapter in planned}, 'A live chapter is not in plan.json')
        linked = re.findall(r'<li><a href="chapters/([^/"]+)/" data-chapter="', main)
        self.assertEqual(linked, [chapter['folder'] for chapter in planned if chapter['folder'] in pages])
        shown = re.findall(r'<li><span class="home-planned"><span class="n"><span class="visually-hidden">Chapter </span>(\d+)</span> '
                           r'<span class="what">([^<]+)</span> <span class="state">Planned</span></span></li>', main)
        waiting = [chapter for chapter in planned if chapter['folder'] not in pages]
        self.assertEqual(shown, [(str(chapter['number']), escape(chapter['title'])) for chapter in waiting])
        # A planned project is a plain row too, last in its part, with no link and nothing that counts it.
        self.assertEqual(main.count('<span class="what">Optional project</span> <span class="state">Planned</span>'),
                         sum(bool(part.get('project', {}).get('planned')) for part in plan))
        # Every part is in one list and has the same form, whether its chapters are ready or not.
        self.assertEqual(re.findall(r'<summary><span><span class="home-label">Part (\d+)</span> <h3>([^<]+)</h3></span></summary>\n'
                                    r'<p class="home-small">([^<]+)</p>\n<ol class="home-rows">', main),
                         [(str(number), escape(part['title']), escape(part['summary'])) for number, part in enumerate(plan, 1)])
        # The optional parts stand last, under one word.
        before, after = main.split('<p class="home-label home-extra">Optional</p>')
        self.assertEqual([text.count('<details') for text in (before, after)],
                         [sum(not part['optional'] for part in plan), sum(part['optional'] for part in plan)])
        # The first part with a live chapter is open.
        self.assertEqual(main.count('<details class="home-part" open>'), 1)
        self.assertEqual(main.count('<details class="home-part'), len(plan))

    def test_the_question_of_a_new_learner(self):
        home = (ROOT/'site/index.html').read_text()
        folder, question = contents.HOW
        # Right under the description, and its words are the title of the page behind it.
        self.assertIn(f'</p>\n<p class="how-link"><a href="{folder}">{question}</a></p>\n<ul class="home-facts">', home)
        page = (ROOT/'site'/folder/'index.html').read_text()
        self.assertIn(f'<h1>{question}</h1>', page)
        for words in ('What is real', 'What is different', 'What makes this possible in a browser?', 'Where your work is kept'):
            self.assertIn(f'<h2>{words}</h2>', page)
        self.assertIn('have no part in this course', page)
        # Every machine names a chapter of the plan, and says Planned until that chapter has pages.
        machines = re.findall(r'<div class="how-machine" data-from="([^"]+)">\n<p class="how-name"><strong>[^<]+</strong>( <span class="how-planned">Planned</span>)?</p>', page)
        self.assertEqual(len(machines), page.count('class="how-machine"'))
        chapters = [chapter['folder'] for part in contents.read_plan() for chapter in part['chapters']]
        for folder, planned in machines:
            self.assertIn(folder, chapters)
            self.assertEqual(bool(planned), not (ROOT/'site/chapters'/folder).is_dir(), folder)

    def test_the_plan_alone_changes_the_page(self):
        found = contents.chapters(ROOT/'site')
        def part(title, *folders, **more):
            return {'title': title, 'summary': 'One line.', **more,
                    'chapters': [{'folder': folder, 'title': 'A title', 'summary': 'One line.'} for folder in folders]}
        def page(*parts):
            with tempfile.TemporaryDirectory() as folder:
                path = Path(folder)/'plan.json'
                path.write_text(json.dumps({'parts': list(parts)}))
                return contents.main_html(found, contents.read_plan(path))
        live = [chapter['folder'] for chapter in found]
        text = page(part('Main', *live, 'not-yet'), part('More', 'atomics', optional=True))
        self.assertEqual(text.count('>Planned<'), 2)
        self.assertEqual(text.count('>Optional<'), 1)
        # A planned project is one more Planned row, and adds no link and no project to count.
        text = page(part('Main', *live, project={'planned': True}))
        self.assertEqual(text.count('>Planned<'), 1)
        self.assertNotIn('data-project', text)
        # With every chapter live nothing is marked.
        text = page(part('Main', *live))
        self.assertNotIn('lanned', text)
        self.assertNotIn('ptional', text)
        # A later part with live chapters is closed: home.mjs opens it for a learner who is there.
        text = page(part('One', *live[:1]), part('Two', *live[1:]))
        self.assertEqual(re.findall(r'<details class="home-part"( open)?>', text), [' open', ''])
        for wrong, parts in (
            ('repeated folder', [part('Main', 'pointers', 'pointers')]),
            ('is not optional', [part('More', 'atomics', optional=True), part('Main', 'pointers')]),
        ):
            with self.assertRaisesRegex(ValueError, wrong):
                page(*parts)
        with self.assertRaisesRegex(ValueError, 'is not in plan.json'):
            contents.chapters(ROOT/'site', [part('Main', 'pointers')])
        plan = contents.read_plan()
        plan[0]['chapters'][0]['number'] = 9
        with self.assertRaisesRegex(ValueError, 'but plan.json has Chapter 9'):
            contents.chapters(ROOT/'site', plan)

    def test_where_to_continue(self):
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const {plan} = await import(process.argv[1]);
const none = null, open = {done: false}, done = {done: true};
const n = Array(12).fill(none);
const at = (changes) => n.map((record, index) => changes[index] ?? record);
console.log(JSON.stringify({
  fresh: plan(n),
  first: plan(at({0: open})),
  twoDone: plan(at({0: done, 1: done})),
  skipped: plan(at({0: done, 2: done, 3: open})),
  lastDone: plan(at({0: done, 11: done})),
  all: plan(Array(12).fill(done)),
  junk: plan(at({0: {done: 'yes'}})),
}));
'''
        url = (ROOT/'site/home.mjs').as_uri()
        result = subprocess.run([node, '--input-type=module', '-e', script, url], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        values = json.loads(result.stdout)
        self.assertEqual(values['fresh'], {'state': 'start', 'next': 0, 'count': 0})
        # Work saved but no check passed yet: still Start (CDG-69).
        self.assertEqual(values['first'], {'state': 'start', 'next': 0, 'count': 0})
        self.assertEqual(values['twoDone'], {'state': 'continue', 'next': 2, 'count': 2})
        # Continue leads to the first lesson in course order that is not done.
        self.assertEqual(values['skipped'], {'state': 'continue', 'next': 1, 'count': 2})
        self.assertEqual(values['lastDone'], {'state': 'continue', 'next': 1, 'count': 2})
        self.assertEqual(values['all'], {'state': 'finished', 'next': None, 'count': 12})
        self.assertEqual(values['junk'], {'state': 'start', 'next': 0, 'count': 0})

if __name__ == '__main__':
    unittest.main()
