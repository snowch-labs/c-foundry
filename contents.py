"""Write the home page's contents from plan.json and the chapter pages.

The home page (site/index.html) lists every part and chapter in plan.json, in
order, one row for each chapter. A chapter with pages in site/chapters/ is a
link; its lessons are on the chapter page. Their titles and addresses come from
there, and stand here as data for home.mjs. Any other chapter is plain text,
marked Planned. A part may end with an optional project: a link to its page in
site/projects/, or, while plan.json says "planned": true, a plain row:
Optional project, Planned. Projects count for themselves and not towards the
course. Every part is in the same list, in the same form, so the page shows the whole course.
The parts with "optional": true stand last, under Optional. Run this after changing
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
LEAD = ('Start with your first program, and go on until you have built your own database. '
        'In every lesson you run a short program, change it and run it again, here in your browser.')
# The question of a new learner, and the page that answers it (site/how-it-works/).
HOW = ('how-it-works/', 'How can a browser run real C programs?')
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
        elif tag == 'ol' and 'lessons' in (attrs.get('class') or '').split():
            self.in_list = True
        elif self.in_list and tag == 'li':
            # An optional row counts for itself, and not towards the course.
            self.in_list = 'data-optional' not in attrs
            if self.in_list:
                self.lessons.append({'id': attrs.get('data-lesson')})
        elif self.in_list and tag == 'a':
            require(self.lessons and 'href' not in self.lessons[-1], 'A row with no lesson, or with two links')
            self.lessons[-1]['href'] = attrs.get('href')
        elif self.in_list and tag == 'span' and attrs.get('class') in ('n', 'name'):
            self.into, self.text = attrs['class'], []

    def handle_endtag(self, tag):
        if self.into == 'title' and tag == 'h1':
            self.title, self.into = ' '.join(''.join(self.text).split()), None
        elif self.into in ('n', 'name') and tag == 'span':
            self.lessons[-1][self.into] = ' '.join(''.join(self.text).split())
            self.into = None
        elif tag == 'ol':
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
        project = part.get('project')
        if project is not None:
            # A planned project has no page yet, so no folder, id or title (issue 105).
            require((project.keys() == {'planned'} and project['planned'] is True) or
                    (sorted(project) == ['folder', 'id', 'title'] and all(project.values())),
                    f'The project of {part["title"]} needs a folder, id and title, or only "planned": true')
            project.setdefault('planned', False)
        for chapter in part['chapters']:
            folder = chapter['folder']
            require(re.fullmatch(r'[a-z]+(-[a-z]+)*', folder) and folder not in folders, f'Unusable or repeated folder {folder} in the plan')
            require(chapter['title'] and chapter['summary'], f'No title or summary for {folder} in the plan')
            folders.add(folder)
            chapter['number'] = len(folders)
    return parts


def projects(plan=None):
    """The projects that have pages, each with its part, in course order."""
    return [(part, part['project']) for part in plan or read_plan() if part.get('project') and not part['project']['planned']]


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
            href, number, title = lesson.get('href'), lesson.get('n'), lesson.get('name')
            require(re.fullmatch(r'[a-z0-9-]+/', href or '') and (page.parent/href/'index.html').is_file(),
                    f'Unexpected lesson link {href} in {page}')
            require(lesson.get('id'), f'No data-lesson for {href} in {page}')
            # The lesson's own heading is its full name, and the row has to agree with it.
            text = ChapterPage((page.parent/href/'index.html').read_text()).title or ''
            task = re.fullmatch(r'Chapter (\d+) task: (.+)', text)
            wanted = ('Task', task[2][0].upper() + task[2][1:]) if task and task[1] == match[1] else tuple(text.split(' ', 1))
            require((number, title) == wanted, f'The row "{number} {title}" in {page} leads to "{text}"')
            lessons.append({'href': f'chapters/{folder}/{href}', 'id': lesson['id'],
                            'number': number, 'title': title, 'text': text})
        require(lessons, f'No lessons listed in {page}')
        found.append({'number': int(match[1]), 'title': match[2], 'folder': folder,
                      'summary': planned[folder]['summary'], 'lessons': lessons})
    found.sort(key=lambda chapter: chapter['number'])
    # Each chapter has the number of its place in the plan. A chapter may be written before
    # planned chapters in front of it: the home page lists those as Planned.
    require(found and found[0]['number'] == 1, 'Chapter 1 has no pages')
    return found


def live_html(chapter):
    """A chapter with pages: one row that leads to its page, where the lessons are."""
    return (f'<li><a href="chapters/{chapter["folder"]}/" data-chapter="{chapter["folder"]}">'
            f'<span class="n"><span class="visually-hidden">Chapter </span>{chapter["number"]}</span> '
            f'<span class="what">{escape(chapter["title"])}</span> '
            f'<span class="state" data-state></span></a></li>')


def planned_html(chapter):
    """A chapter without pages: the same row as plain text, marked Planned."""
    return (f'<li><span class="home-planned"><span class="n"><span class="visually-hidden">Chapter </span>{chapter["number"]}</span> '
            f'<span class="what">{escape(chapter["title"])}</span> <span class="state">Planned</span></span></li>')


def project_html(project):
    """The optional project at the end of a part: a row that leads to it. A planned
    project is plain text, as a planned chapter is, and nothing counts it."""
    if project and project['planned']:
        return ['<li><span class="home-planned"><span class="n"></span> <span class="what">Optional project</span> '
                '<span class="state">Planned</span></span></li>']
    return [] if not project else [
        f'<li><a href="projects/{project["folder"]}/" data-project="{project["id"]}"><span class="n"></span> '
        f'<span class="what">Project: {escape(project["title"][0].lower() + project["title"][1:])}</span> '
        f'<span class="state" data-state>Optional</span></a></li>']


def part_html(number, part, live, opened):
    """A part of the course: one line. Opened, it has a row for each chapter."""
    return [f'<details class="home-part"{" open" if opened else ""}>',
            f'<summary><span><span class="home-label">Part {number}</span> <h3>{escape(part["title"])}</h3></span></summary>',
            f'<p class="home-small">{escape(part["summary"])}</p>', '<ol class="home-rows">',
            *(live_html(live[chapter['folder']]) if chapter['folder'] in live else planned_html(chapter) for chapter in part['chapters']),
            *project_html(part.get('project')), '</ol>', '</details>']


def parts_html(plan, live):
    """Every part in the same form, as the finished course has them. The first is open."""
    out, extra = [], False
    for number, part in enumerate(plan, 1):
        if part['optional'] and not extra:
            out.append('<p class="home-label home-extra">Optional</p>')
            extra = True
        out += part_html(number, part, live, number == 1)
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
    first = lessons[0]
    waiting = [chapter['number'] for part in plan for chapter in part['chapters'] if chapter['folder'] not in live]
    later = f' data-planned="Chapter {waiting[0]}"' if waiting else ''
    out = [START, f'<h1>{escape(HEADING)}</h1>', f'<p class="lead">{escape(LEAD)}</p>',
           f'<p class="how-link"><a href="{HOW[0]}">{escape(HOW[1])}</a></p>',
           '<ul class="home-facts">' + ''.join(f'<li>{escape(fact)}</li>' for fact in FACTS) + '</ul>',
           # home.mjs changes this card for a returning learner. Without scripts it starts the course.
           f'<section class="home-next" aria-labelledby="home-next-label"{later}>',
           '<div>',
           '<p class="home-label" id="home-next-label" data-next-label>Start</p>',
           f'<p class="home-next-title" data-next-title>{escape(first["text"])}</p>',
           '<div class="home-meter" data-next-meter hidden><span></span></div>',
           '<p class="home-small" data-next-progress>Your progress is kept in this browser.</p>',
           '</div>',
           f'<a class="button primary" href="{first["href"]}" aria-label="Start: {escape(first["text"])}" data-next-link>Start</a>',
           '</section>',
           '<h2 id="contents">Contents</h2>']
    out += parts_html(plan, live) + [data_html(found)]
    out += ['<p class="place"><a href="/">All courses</a></p>', END]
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
