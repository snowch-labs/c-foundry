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
CHAPTERS = ['first-program', 'values', 'decisions-loops']
TOTAL = 6 + 6 + 9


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

    def test_the_page_lists_chapters_and_has_the_lessons_as_data(self):
        home = (ROOT/'site/index.html').read_text()
        main = home[home.index(contents.START):home.index(contents.END)]
        data = json.loads(re.search(r'<script type="application/json" data-course>([^<]*)</script>', main).group(1))
        self.assertEqual([chapter['folder'] for chapter in data], CHAPTERS)
        lessons = [(lesson['id'], lesson['href']) for chapter in data for lesson in chapter['lessons']]
        expected = []
        for chapter in CHAPTERS:
            listing = (ROOT/'site/chapters'/chapter/'index.html').read_text()
            for href, lesson in re.findall(r'<a href="([^"]+)">[^<]*</a><span class="pilot-done" data-done="([^"]+)"', listing):
                expected.append((lesson, f'chapters/{chapter}/{href}'))
        self.assertEqual(lessons, expected)
        self.assertEqual(len(lessons), TOTAL)
        for lesson in (lesson for chapter in data for lesson in chapter['lessons']):
            with self.subTest(lesson=lesson['id']):
                page = (ROOT/'site'/lesson['href']/'index.html').read_text()
                self.assertEqual(unescape(re.search(r'<h1[^>]*>(.*?)</h1>', page).group(1)), lesson['text'])
        # Only the card leads to a lesson. One row leads to each chapter, and says how many lessons it has.
        self.assertEqual(re.findall(r'<a [^>]*href="(chapters/[^"]+/[^"]+/)"', main), ['chapters/first-program/lesson-1/'])
        self.assertEqual(re.findall(r'data-chapter="([^"]+)">.*?<span class="home-state" data-state>([^<]+)</span></a></li>', main),
                         [('first-program', '5 lessons'), ('values', '5 lessons'), ('decisions-loops', '8 lessons')])
        self.assertIn('<li>18 short lessons and 3 tasks so far</li>', main)
        # Without scripts the card starts the course at Lesson 1.1.
        self.assertIn('<a class="home-button" href="chapters/first-program/lesson-1/" aria-label="Start: 1.1 Run your first C program" '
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
        shown = re.findall(r'<li><span class="home-n"><span class="visually-hidden">Chapter </span>(\d+)</span> '
                           r'<span class="home-name">([^<]+)</span> <span class="home-state">Planned</span></li>', main)
        waiting = [chapter for chapter in planned if chapter['folder'] not in pages]
        self.assertEqual(shown, [(str(chapter['number']), escape(chapter['title'])) for chapter in waiting])
        # The parts with nothing to read yet are together, in one closed row at the end.
        later = [part for part in plan if not any(chapter['folder'] in pages for chapter in part['chapters'])]
        self.assertEqual(re.findall(r'<h3>([^<]+)</h3>', main), [escape(part['title']) for part in plan if part not in later] + ['Planned parts'])
        self.assertEqual(re.findall(r'<h4>([^<]+)</h4>', main), [escape(part['title']) for part in later])
        self.assertIn(f'>{len(later)} parts with {sum(len(part["chapters"]) for part in later)} chapters. The plan can change.<', main)
        # The first part with a live chapter is open.
        self.assertEqual(main.count('<details class="home-part" open>'), 1)
        self.assertEqual(main.count('<details class="home-part'), len(plan) + 1)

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
        text = page(part('Main', *live, 'pointers'), part('More', 'atomics', optional=True))
        # One part with nothing to read yet stands by itself.
        self.assertNotIn('Planned parts', text)
        self.assertIn('<span class="home-eyebrow">Part 2 · Optional</span>', text)
        self.assertIn(f'>{len(live)} chapters ready, 1 planned<', text)
        self.assertIn('>1 planned chapter<', text)
        # Two of them share a row.
        self.assertIn('>2 parts with 3 chapters. The plan can change.<', page(part('Main', *live), part('Next', 'pointers'), part('More', 'atomics', 'threads', optional=True)))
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
