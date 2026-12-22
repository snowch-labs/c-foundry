"""Write the home page's contents from the chapter pages.

The home page (site/index.html) lists every chapter and lesson. The titles
and addresses come from each chapter page's list of lessons, so they are
never typed twice. Run this after changing a chapter's lessons:

    python3 -B contents.py          # rewrite <main> in site/index.html
    python3 -B contents.py --check  # fail if site/index.html is out of date

Then update course.sha256 and pages.sha256 as for any change to site/. The build copies
site/ byte for byte, so the result is committed, not made at build time.
"""
from html import escape
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

SITE = Path('site')
HOME = SITE/'index.html'
START = '<main class="home-main" data-course-contents>'
END = '</main>'
# One line per chapter for the home page. A new chapter needs one here.
SUMMARIES = {
    'first-program': 'Run a program, read its output and fix its first errors.',
    'values': 'Store numbers and characters, and predict what arithmetic gives.',
    'decisions-loops': 'Choose which lines run, repeat them, and keep a running total.',
    'functions': 'Write your own functions, use what they return, and check them.',
    'arrays-text': 'Keep lists of values, search them, and see how C stores text.',
}
HEADING = 'Learn C by running it'
LEAD = ('A hands-on course in C. Every lesson has a short program that you run, '
        'change and run again, here in your browser.')
# The two warnings, near the start of a page without Build and run (runtime_pin.py, check 5).
WARNINGS = 'Use trusted code only. Keep secrets out of the guest.'
FACTS = ('New to C? Start here', 'Nothing to install', 'No sign-up')


def require(condition, message):
    if not condition:
        raise ValueError(message)


class ChapterPage(HTMLParser):
    """The chapter's h1 and its list of lessons: link, title and saved-work id."""

    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.title, self.lessons = None, []
        self.into = None
        self.in_list = False
        self.feed(text)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'h1' and self.title is None:
            self.into, self.text = 'title', []
        elif tag == 'nav' and 'pilot-contents' in (attrs.get('class') or '').split():
            self.in_list = True
        elif self.in_list and tag == 'a' and self.into is None:
            self.into, self.text, self.href = 'lesson', [], attrs.get('href')
        elif self.in_list and tag == 'span' and 'data-done' in attrs:
            require(self.lessons and 'id' not in self.lessons[-1], 'Done mark without a lesson')
            self.lessons[-1]['id'] = attrs['data-done']

    def handle_endtag(self, tag):
        if self.into == 'title' and tag == 'h1':
            self.title, self.into = ' '.join(''.join(self.text).split()), None
        elif self.into == 'lesson' and tag == 'a':
            self.lessons.append({'href': self.href, 'text': ' '.join(''.join(self.text).split())})
            self.into = None
        elif tag == 'nav':
            self.in_list = False

    def handle_data(self, data):
        if self.into:
            self.text.append(data)


def chapters(site=SITE):
    """Every chapter in course order, from its own page."""
    found = []
    for page in sorted((site/'chapters').glob('*/index.html')):
        folder = page.parent.name
        parsed = ChapterPage(page.read_text())
        match = re.fullmatch(r'Chapter (\d+): (.+)', parsed.title or '')
        require(match, f'No "Chapter N: title" heading in {page}')
        require(folder in SUMMARIES, f'No home page summary for chapter {folder} in contents.py')
        lessons = []
        for lesson in parsed.lessons:
            href, text = lesson['href'], lesson['text']
            require(re.fullmatch(r'[a-z0-9-]+/', href or '') and (page.parent/href/'index.html').is_file(),
                    f'Unexpected lesson link {href} in {page}')
            require(lesson.get('id'), f'No data-done for {href} in {page}')
            numbered = re.fullmatch(r'(\d+\.\d+) (.+)', text)
            task = re.fullmatch(r'Chapter (\d+) task: (.+)', text)
            require(numbered or (task and task[1] == match[1]), f'Unexpected lesson title {text} in {page}')
            number, title = (numbered[1], numbered[2]) if numbered else ('Task', task[2][0].upper() + task[2][1:])
            lessons.append({'href': f'chapters/{folder}/{href}', 'id': lesson['id'],
                            'number': number, 'title': title, 'text': text})
        require(lessons, f'No lessons listed in {page}')
        found.append({'number': int(match[1]), 'title': match[2], 'folder': folder,
                      'summary': SUMMARIES[folder], 'lessons': lessons})
    found.sort(key=lambda chapter: chapter['number'])
    require([c['number'] for c in found] == list(range(1, len(found) + 1)), 'Chapters are not numbered 1 to N')
    return found


def main_html(found):
    """The home page's <main>: the scripts-off page is the one a new visitor sees."""
    lessons = [lesson for chapter in found for lesson in chapter['lessons']]
    first, total = lessons[0], len(lessons)
    out = [START, '<div class="home-intro">', f'<h1>{escape(HEADING)}</h1>', f'<p class="lead">{escape(LEAD)}</p>',
           f'<p class="safety-note">{escape(WARNINGS)}</p>',
           '<ul class="home-facts">' + ''.join(f'<li>{escape(fact)}</li>' for fact in FACTS) +
           f'<li>{total} short lessons so far</li></ul>', '</div>',
           # home.mjs changes this card for a returning learner. Without scripts it starts the course.
           f'<section class="home-next" aria-labelledby="home-next-label" data-total="{total}">',
           '<div class="home-next-where">',
           '<p class="home-eyebrow" id="home-next-label" data-next-label>Start</p>',
           f'<p class="home-next-title" data-next-title>{escape(first["text"])}</p>',
           '<div class="home-meter" data-next-meter hidden><span></span></div>',
           '<p class="home-small" data-next-progress>Your progress is kept in this browser.</p>',
           '</div>',
           f'<a class="home-button" href="{first["href"]}" aria-label="Start: {escape(first["text"])}" data-next-link>Start</a>',
           '</section>',
           '<h2 class="home-contents-title" id="contents">Contents</h2>',
           '<div class="home-chapters">']
    for chapter in found:
        label = f'chapter-{chapter["folder"]}'
        out += [f'<section class="home-chapter" aria-labelledby="{label}">',
                f'<p class="home-eyebrow">Chapter {chapter["number"]}</p>',
                f'<h3 id="{label}"><a href="chapters/{chapter["folder"]}/">{escape(chapter["title"])}</a></h3>',
                f'<p class="home-summary">{escape(chapter["summary"])}</p>',
                '<ol class="home-lessons">']
        for lesson in chapter['lessons']:
            out.append(f'<li data-lesson="{lesson["id"]}"><span class="home-tick" aria-hidden="true">✓</span>'
                       f'<a href="{lesson["href"]}"><span class="home-n">{escape(lesson["number"])}</span> '
                       f'{escape(lesson["title"])}</a><span class="home-state" data-state hidden></span></li>')
        out += ['</ol>', '</section>']
    out += [f'<section class="home-chapter home-soon" aria-labelledby="chapter-next">',
            f'<p class="home-eyebrow">Chapter {len(found) + 1}</p>',
            '<h3 id="chapter-next">Coming next</h3>',
            '<p class="home-summary">More chapters are on the way.</p>',
            '</section>', '</div>', END]
    return '\n'.join(out)


def render(text, found):
    start, end = text.find(START), text.find(END)
    require(text.count(START) == 1 and text.count(END) == 1 and start < end, 'site/index.html has no single home <main>')
    return text[:start] + main_html(found) + text[end + len(END):]


if __name__ == '__main__':
    current = HOME.read_text()
    wanted = render(current, chapters())
    if sys.argv[1:] == ['--check']:
        require(current == wanted, 'site/index.html contents are out of date. Run python3 -B contents.py')
    elif sys.argv[1:]:
        raise SystemExit('Use contents.py [--check]')
    elif current != wanted:
        HOME.write_text(wanted)
        print('Updated', HOME)
