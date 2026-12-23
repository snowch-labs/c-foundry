"""The home page: its contents come from plan.json and the chapter pages, and its
card and done marks follow the work each lesson keeps in this browser."""
from html import escape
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
CHAPTERS = ['first-program', 'values', 'decisions-loops', 'functions']
TOTAL = 6 + 6 + 9 + 8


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

    def test_every_lesson_page_is_listed_in_order(self):
        home = (ROOT/'site/index.html').read_text()
        main = home[home.index(contents.START):home.index(contents.END)]
        links = re.findall(r'<li data-lesson="([^"]+)">.*?<a href="([^"]+)">', main)
        expected = []
        for chapter in CHAPTERS:
            listing = (ROOT/'site/chapters'/chapter/'index.html').read_text()
            for href, lesson in re.findall(r'<a href="([^"]+)">[^<]*</a><span class="pilot-done" data-done="([^"]+)"', listing):
                expected.append((lesson, f'chapters/{chapter}/{href}'))
        self.assertEqual(links, expected)
        self.assertEqual(len(links), TOTAL)
        for lesson, href in links:
            with self.subTest(lesson=lesson):
                page = (ROOT/'site'/href/'index.html').read_text()
                title = re.search(r'<h1[^>]*>(.*?)</h1>', page).group(1)
                # The home entry shows the number, or Task, then the lesson's own title.
                entry = re.search(rf'<li data-lesson="{lesson}">.*?</li>', main).group(0)
                number, name = re.search(r'<span class="home-n">([^<]+)</span> ([^<]+)</a>', entry).groups()
                if number == 'Task':
                    self.assertRegex(title, r'^Chapter \d task: ' + re.escape(name[0].lower() + name[1:]) + '$')
                else:
                    self.assertEqual(title, f'{number} {name}')
        self.assertIn('<li>25 short lessons and 4 tasks so far</li>', main)
        # Without scripts the card starts the course at Lesson 1.1.
        self.assertIn('<a class="home-button" href="chapters/first-program/lesson-1/" aria-label="Start: 1.1 Run your first C program" '
                      'data-next-link>Start</a>', main)
        for chapter in CHAPTERS:
            self.assertIn(f'<a href="chapters/{chapter}/">', main)
        # No marks in the page itself: home.mjs adds them from saved work.
        self.assertNotIn('is-done', main)
        self.assertEqual(main.count('data-state hidden'), TOTAL)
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
        linked = re.findall(r'<a href="chapters/([^/"]+)/">', main)
        self.assertEqual(linked, [chapter['folder'] for chapter in planned if chapter['folder'] in pages])
        shown = re.findall(r'<li><span class="home-n"><span class="visually-hidden">Chapter </span>(\d+)</span> <div>'
                           r'<p class="home-planned-title"><strong>([^<]+)</strong> <span class="home-tag">Planned</span></p>', main)
        waiting = [chapter for chapter in planned if chapter['folder'] not in pages]
        self.assertEqual(shown, [(str(chapter['number']), escape(chapter['title'])) for chapter in waiting])
        for part in re.findall(r'<ul class="home-planned">.*?</ul>', main, re.S):
            self.assertNotRegex(part, r'<a\b|<button|tabindex|href|data-lesson|role=')
        self.assertEqual(re.findall(r'<h3>([^<]+)</h3>', main), [escape(part['title']) for part in plan])
        # The first part with a live chapter is open.
        self.assertEqual(main.count('<details class="home-part" open>'), 1)
        self.assertEqual(main.count('<details class="home-part'), len(plan))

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
        last = len(live) + 1
        self.assertIn(f'Chapters 1 to {last} are the main course. You can leave out every part marked “Optional”.', text)
        self.assertIn('<span class="home-eyebrow">Part 2 · Optional</span>', text)
        self.assertIn(f'>{len(live)} chapters ready, 1 planned<', text)
        self.assertIn('>1 planned chapter<', text)
        # With every chapter live there is nothing to explain and nothing marked.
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
