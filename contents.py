"""Write the home page's contents from plan.json and the chapter pages.

The home page (site/index.html) lists every part and chapter in plan.json, in
order, one row for each chapter. A chapter with pages in site/chapters/ is a
link; its lessons are on the chapter page. Their titles and addresses come from
there, and stand here as data for home.mjs. Any other chapter is plain text,
marked Planned. Parts with no chapter to read yet share one closed row. A part with "optional": true is marked Optional,
and the main course ends before the first of these. Run this after changing
plan.json or a chapter's lessons:

    python3 -B contents.py          # rewrite <main> in site/index.html
    python3 -B contents.py --check  # fail if site/index.html is out of date

Then update course.sha256 and pages.sha256 as for any change to site/. The build copies
site/ byte for byte, so the result is committed, not made at build time.
"""
from html import escape
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import sys

SITE = Path('site')
HOME = SITE/'index.html'
# The home page of all courses shows this number.
COUNTS = SITE/'course.json'
START = '<main class="home-main" data-course-contents>'
END = '</main>'
# Every chapter in order, by part, with one line on what the learner can do after it.
PLAN = Path(__file__).parent/'plan.json'
HEADING = 'Learn C by running it'
LEAD = ('A hands-on course in C. Every lesson has a short program that you run, '
        'change and run again, here in your browser.')
# Where the course goes, while it is not all there.
END_PRODUCT = 'You will build your own database in C, step by step. It keeps its data in a file, finds rows fast, and answers questions on a GPU.'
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


def read_plan(path=PLAN):
    """The parts, each with its chapters. A chapter's number is its place in the plan."""
    parts, folders, optional = json.loads(path.read_text())['parts'], set(), False
    for part in parts:
        require(part['title'] and part['summary'] and part['chapters'], 'A part without a title, summary or chapters')
        require(part.get('optional', False) or not optional, f'The part {part["title"]} is not optional, but a part before it is')
        optional = part.setdefault('optional', False)
        for chapter in part['chapters']:
            folder = chapter['folder']
            require(re.fullmatch(r'[a-z]+(-[a-z]+)*', folder) and folder not in folders, f'Unusable or repeated folder {folder} in the plan')
            require(chapter['title'] and chapter['summary'], f'No title or summary for {folder} in the plan')
            folders.add(folder)
            chapter['number'] = len(folders)
    return parts


def chapters(site=SITE, plan=None):
    """Every chapter that has pages, in course order. Each must be in the plan."""
    planned = {chapter['folder']: chapter for part in plan or read_plan() for chapter in part['chapters']}
    found = []
    for page in sorted((site/'chapters').glob('*/index.html')):
        folder = page.parent.name
        parsed = ChapterPage(page.read_text())
        match = re.fullmatch(r'Chapter (\d+): (.+)', parsed.title or '')
        require(match, f'No "Chapter N: title" heading in {page}')
        require(folder in planned, f'Chapter {folder} is not in plan.json')
        require((int(match[1]), match[2]) == (planned[folder]['number'], planned[folder]['title']),
                f'{page} is "{parsed.title}", but plan.json has Chapter {planned[folder]["number"]}: {planned[folder]["title"]}')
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
                      'summary': planned[folder]['summary'], 'lessons': lessons})
    found.sort(key=lambda chapter: chapter['number'])
    require([c['number'] for c in found] == list(range(1, len(found) + 1)), 'Chapters are not numbered 1 to N')
    return found


def many(count, word):
    return f'{count} {word}' + 's' * (count != 1)


def live_html(chapter):
    """A chapter with pages: one row that leads to its page, where the lessons are."""
    lessons = sum(lesson['number'] != 'Task' for lesson in chapter['lessons'])
    return (f'<li><a href="chapters/{chapter["folder"]}/" data-chapter="{chapter["folder"]}">'
            f'<span class="home-n"><span class="visually-hidden">Chapter </span>{chapter["number"]}</span> '
            f'<span class="home-name">{escape(chapter["title"])}</span> '
            f'<span class="home-state" data-state>{many(lessons, "lesson")}</span></a></li>')


def planned_html(chapter):
    """A chapter without pages: plain text, with the word Planned in it."""
    return (f'<li><span class="home-n"><span class="visually-hidden">Chapter </span>{chapter["number"]}</span> '
            f'<span class="home-name">{escape(chapter["title"])}</span> <span class="home-state">Planned</span></li>')


def coming_html(number, part):
    """A part with nothing to read yet: one line. Opened, it says what each chapter gives."""
    out = ['<details class="home-coming">', f'<summary><span class="home-n"><span class="visually-hidden">Part </span>{number}</span> '
           f'<span class="home-name">{escape(part["title"])}</span></summary>', f'<p class="home-summary">{escape(part["summary"])}</p>', '<ul>']
    out += [f'<li><strong>{escape(chapter["title"])}</strong> <span>{escape(chapter["summary"])}</span></li>' for chapter in part['chapters']]
    return out + ['</ul>', '</details>']


def part_html(number, part, live, opened, level=3):
    """A part of the course. The first one with a live chapter is open."""
    ready = sum(chapter['folder'] in live for chapter in part['chapters'])
    planned = len(part['chapters']) - ready
    count = many(ready, 'chapter') + ' ready' + (f', {planned} planned' if planned else '') if ready else many(planned, 'planned chapter')
    return [f'<details class="home-part"{" open" if opened else ""}>',
            f'<summary><span class="home-eyebrow">Part {number}{" · Optional" if part["optional"] else ""}</span>',
            f'<h{level}>{escape(part["title"])}</h{level}>', f'<span class="home-summary">{escape(part["summary"])}</span>',
            f'<span class="home-small">{count}</span></summary>', '<ul class="home-chapters">',
            *(live_html(live[chapter['folder']]) if chapter['folder'] in live else planned_html(chapter) for chapter in part['chapters']),
            '</ul>', '</details>']


def parts_html(plan, live):
    """Every part. Two or more with nothing to read yet share one closed row at the end."""
    numbered = list(enumerate(plan, 1))
    later = [(number, part) for number, part in numbered if not any(chapter['folder'] in live for chapter in part['chapters'])]
    together = later if len(later) > 1 else []
    first = next(number for number, part in numbered if (number, part) not in later)
    out = [line for number, part in numbered if (number, part) not in together
           for line in part_html(number, part, live, number == first)]
    if together:
        out += ['<section class="home-later" aria-labelledby="home-later-title">', '<h3 id="home-later-title">Still to come</h3>', f'<p>{escape(END_PRODUCT)}</p>']
        out += [line for number, part in together if not part['optional'] for line in coming_html(number, part)]
        extra = [item for item in together if item[1]['optional']]
        if extra:
            out += ['<p class="home-eyebrow">Optional</p>'] + [line for number, part in extra for line in coming_html(number, part)]
        out += ['</section>']
    return out


def data_html(found):
    """The lessons in course order: home.mjs needs them for the card and the counts."""
    data = [{'folder': chapter['folder'], 'number': chapter['number'], 'title': chapter['title'],
             'lessons': [{'id': lesson['id'], 'href': lesson['href'], 'text': lesson['text']} for lesson in chapter['lessons']]}
            for chapter in found]
    return ('<script type="application/json" data-course>' +
            json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') + '</script>')


def main_html(found, plan=None):
    """The home page's <main>: the scripts-off page is the one a new visitor sees."""
    plan = plan or read_plan()
    live = {chapter['folder']: chapter for chapter in found}
    lessons = [lesson for chapter in found for lesson in chapter['lessons']]
    first, total = lessons[0], len(lessons)
    tasks = sum(lesson['number'] == 'Task' for lesson in lessons)
    waiting = [chapter['number'] for part in plan for chapter in part['chapters'] if chapter['folder'] not in live]
    later = f' data-planned="Chapter {waiting[0]}"' if waiting else ''
    out = [START, '<div class="home-intro">', f'<h1>{escape(HEADING)}</h1>', f'<p class="lead">{escape(LEAD)}</p>',
           '<ul class="home-facts">' + ''.join(f'<li>{escape(fact)}</li>' for fact in FACTS) +
           f'<li>{total - tasks} short lessons and {tasks} tasks so far</li></ul>', '</div>',
           # home.mjs changes this card for a returning learner. Without scripts it starts the course.
           f'<section class="home-next" aria-labelledby="home-next-label"{later}>',
           '<div class="home-next-where">',
           '<p class="home-eyebrow" id="home-next-label" data-next-label>Start</p>',
           f'<p class="home-next-title" data-next-title>{escape(first["text"])}</p>',
           '<div class="home-meter" data-next-meter hidden><span></span></div>',
           '<p class="home-small" data-next-progress>Your progress is kept in this browser.</p>',
           '</div>',
           f'<a class="home-button" href="{first["href"]}" aria-label="Start: {escape(first["text"])}" data-next-link>Start</a>',
           '</section>',
           '<h2 class="home-contents-title" id="contents">Contents</h2>']
    out += parts_html(plan, live) + [data_html(found)]
    out += ['<p class="home-all"><a href="/">All courses</a></p>', END]
    return '\n'.join(out)


def render(text, found):
    start, end = text.find(START), text.find(END)
    require(text.count(START) == 1 and text.count(END) == 1 and start < end, 'site/index.html has no single home <main>')
    return text[:start] + main_html(found) + text[end + len(END):]


def counts(found, plan=None):
    total = sum(len(part['chapters']) for part in plan or read_plan())
    return json.dumps({'chapters': {'ready': len(found), 'planned': total - len(found)}}) + '\n'


if __name__ == '__main__':
    current = HOME.read_text()
    wanted, numbers = render(current, chapters()), counts(chapters())
    old = COUNTS.read_text() if COUNTS.is_file() else ''
    if sys.argv[1:] == ['--check']:
        require((current, old) == (wanted, numbers), 'site/index.html or site/course.json is out of date. Run python3 -B contents.py')
    elif sys.argv[1:]:
        raise SystemExit('Use contents.py [--check]')
    else:
        for path, was, now in ((HOME, current, wanted), (COUNTS, old, numbers)):
            if was != now:
                path.write_text(now)
                print('Updated', path)
