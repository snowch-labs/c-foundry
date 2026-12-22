"""The home page: its contents come from the chapter pages, and its card and
done marks follow the work each lesson keeps in this browser."""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

import contents

ROOT = Path(__file__).resolve().parents[1]
# The chapters in course order, and the lessons and tasks in all of them.
CHAPTERS = ['first-program', 'values', 'decisions-loops', 'functions', 'arrays-text']
TOTAL = 6 + 6 + 7 + 7 + 7


class HomeContents(unittest.TestCase):
    def test_contents_match_the_chapter_pages(self):
        """contents.py writes <main> from the chapter pages, so no title is typed twice."""
        home = (ROOT/'site/index.html').read_text()
        self.assertEqual(contents.render(home, contents.chapters(ROOT/'site')), home,
                         'Run python3 -B contents.py')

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
        self.assertIn(f'<li>{TOTAL} short lessons so far</li>', main)
        # Without scripts the card starts the course at Lesson 1.1.
        self.assertIn('<a class="home-button" href="chapters/first-program/lesson-1/" aria-label="Start: 1.1 Run your first C program" '
                      'data-next-link>Start</a>', main)
        for chapter in CHAPTERS:
            self.assertIn(f'<a href="chapters/{chapter}/">', main)
        self.assertIn(f'<p class="home-eyebrow">Chapter {len(CHAPTERS) + 1}</p>\n<h3 id="chapter-next">Coming next</h3>', main)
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
