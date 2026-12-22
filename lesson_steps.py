#!/usr/bin/env python3
"""Turn a lesson from the long form into steps (site/chapters/steps.mjs).

    python3 lesson_steps.py first-program/lesson-1 values/lesson-5
    python3 lesson_steps.py --all

It moves the parts of each page into four steps and writes the page back. It
stops, and changes nothing, when a page does not have the parts it expects. It
prints the sentences that need a person to read them. After it, run the pins
(README.md) and the tests. Lesson 1.2 was the first one in steps. Remove this
file when no lesson is left in the long form.
"""
import re
import sys
from pathlib import Path

CHAPTERS = Path(__file__).resolve().parent / 'site/chapters'

# What to do in "Run it". One plain sentence or two for each lesson, before the
# button. Each names the part of Output that the question was about.
RUN = {
    'first-program/lesson-1': 'Choose Build and run. Then look at Output: it is what line 4 printed.',
    'first-program/lesson-2': 'Choose Build and run. Then read every line of Output.',
    'first-program/lesson-3': 'Choose Build and run. Then read every line of Output.',
    'first-program/lesson-4': 'Choose Build and run. Then read the first message in Output, and find its line number.',
    'first-program/lesson-5': 'Choose Build and run. Then read the number after count= in Output.',
    'values/lesson-1': 'Choose Build and run. Then compare each line of Output with the line that printed it.',
    'values/lesson-2': 'Choose Build and run. Then read every line of Output.',
    'values/lesson-3': 'Choose Build and run. Then read every line of Output.',
    'values/lesson-4': 'Choose Build and run. Then read every line of Output.',
    'values/lesson-5': 'Choose Build and run. Then read the first line of Output.',
}

# What to do in the last step. The goal before it says what the program should print.
HOW = '<p class="step-how">Change <code>main.c</code> and then choose Build and run.</p>\n'

# Words that can point at a place that has moved, or at the wrong kind of step.
LOOK = r'(?i)\bwalkthrough\b|\bstep [0-9]|\bTry it, |\bthe buttons\b|\bon the (?:left|right)\b|\bFix this code\b|\bRun last build\b|\bbuild again\b'


class Page(str):
    """The text of a page's form. Each part must be there exactly once."""

    def part(self, start, end):
        if self.count(start) != 1:
            raise ValueError(f'{start!r} is there {self.count(start)} times')
        at = self.index(start)
        return Page(self[at:self.index(end, at) + len(end)])

    def swap(self, pattern, new, count=1):
        text, found = re.subn(pattern, lambda match: match.expand(new) if '\\' in new else new, self, flags=re.S)
        if found != count:
            raise ValueError(f'{pattern!r} matches {found} times, not {count}')
        return Page(text)


def step(number, name, title, *parts):
    return (f'<li class="step" data-step="{name}">\n<h2 class="step-title" id="step-{number}">{title}</h2>\n'
            f'<div class="step-body">\n{"".join(parts)}</div>\n</li>\n')


def convert(text, run):
    """The page in steps. The words of the lesson stay as they are."""
    if '<ol class="steps">' in text:
        return text
    form = Page(text).part('<div class="lesson-form">\n', '\n</div>\n<template data-old-starter>'
                           if '<template data-old-starter>' in text else '\n</div>\n</article>')
    form = Page(form[:form.rindex('</div>') + len('</div>\n')])

    code = form.part('<div class="lesson-card lesson-code">', '</p>\n</div>\n')
    code = code.swap(r'<p class="lesson-step">.*?</p>\n', '')
    code = code.swap(r'<p class="pilot-position"', '<p class="edit-note" data-storage role="status"></p>\n<p class="pilot-position"')

    guess = form.part('<details class="lesson-card lesson-predict"', '</details>\n')
    feedback = guess.part('<div class="lesson-feedback"', '</div>\n')
    question = guess.part('<span class="lesson-question"', '</span>')
    guess = guess.swap(r'<details class="lesson-card lesson-predict"([^>]*) open>\n<summary>.*?</summary>', r'<div class="lesson-predict"\1>' + '\n<!--question-->')
    guess = Page(guess.replace('<!--question-->', f'<p>{question}</p>'))
    guess = guess.swap(r'<p class="lesson-skip".*?</p>\n', '').swap(r'</details>', '</div>')
    guess = Page(guess.replace(feedback, '<p class="lesson-result" data-predict-result></p>\n'))

    at, end = form.index('<div class="lesson-card lesson-run">'), form.index('<details class="lesson-card lesson-explain"')
    card = Page(form[at:end]).swap(r'<button type="button" data-run disabled>.*?</button>', '')
    card = card.swap(r'<h2 (class="pilot-output-heading".*?)</h2>', r'<h3 \1</h3>').swap(r'<p data-storage></p>\n', '')

    why = form.part('<details class="lesson-card lesson-explain"', '</details>\n<section')
    why = Page(why[:-len('<section')]).swap(r'^<details.*?</summary>\n', '<div class="lesson-explain" data-explain>\n').swap(r'</details>', '</div>')
    trial = ''
    if '<h3>Try it (optional)</h3>' in why:
        trial = why.part('<h3>Try it (optional)</h3>\n', '<h3>Watch for</h3>')[:-len('<h3>Watch for</h3>')]
        why = Page(why.replace(trial, ''))
        trial = Page(trial).swap(r'<h3>Try it \(optional\)</h3>\n', '<details class="lesson-try" open>\n<summary>Try it (optional)</summary>\n')
        trial = trial.swap(r'These steps are optional\. The lesson is done when you fix the program in Fix this code\.',
                           'These changes are optional. The lesson is done when you fix the program in step 4.') + '</details>\n'

    fix = form.part('<section class="lesson-card lesson-fix"', '</section>\n')
    fix = fix.swap(r'<section class="lesson-card lesson-fix" (id="[^"]+") data-fix(.*?) aria-labelledby="[^"]+"([^>]*)>\n'
                   r'<p class="lesson-step">.*?</p>\n<h2.*?</h2>\n', r'<section class="lesson-fix" \1 data-fix\2\3 aria-label="Fix this code">' + '\n')
    fix = fix.swap(r'<div class="controls"><button type="button" class="pilot-primary" data-fix-load>.*?</div>\n', '')
    fix = fix.swap(r'(<p data-fix-goal>.*?</p>\n)', r'\1' + HOW)
    done = form.part('<div class="lesson-done"', '</a></div>\n')

    steps = ('<div class="lesson-form is-steps">\n<ol class="steps">\n'
             + step(1, 'read', 'Read the program and guess', code, guess)
             + step(2, 'run', 'Run it', f'<p>{run}</p>\n', card)
             + step(3, 'why', 'What happened', feedback, why, trial)
             + step(4, 'fix', 'Fix a program and check it', fix, done)
             + '</ol>\n<p class="visually-hidden" data-announce role="status"></p>\n</div>\n')
    # Nothing is lost: every hint, choice, listing and link of the old form is there once.
    for tag in ('template', 'label', 'pre', 'li', 'p class="pilot-takeaway"', 'table', 'a href'):
        before, after = form.count('<' + tag), steps.count('<' + tag)
        if after - before != {'li': 4}.get(tag, 0):
            raise ValueError(f'<{tag}> is there {after} times, and was there {before} times')
    return text.replace(form, steps)


def main(names):
    every = [f'{chapter}/lesson-{n}' for chapter in ('first-program', 'values') for n in range(1, 6)]
    names = every if names == ['--all'] else names
    if not names or set(names) - set(every):
        sys.exit(__doc__)
    pages = {}
    for name in names:
        path = CHAPTERS / name / 'index.html'
        try:
            pages[path] = convert(path.read_text(), RUN[name])
        except ValueError as problem:
            sys.exit(f'{name}: {problem}. Nothing was changed.')
    for path, text in pages.items():
        path.write_text(text)
        name = path.parent.relative_to(CHAPTERS).as_posix()
        print(f'{name}: in steps')
        article = text[text.index('<h1'):text.index('</article>')]
        for line in re.split(r'(?<=[.?!]) |</?(?:p|li|h\d|summary|section|label)\b[^>]*>|\n', article):
            if re.search(LOOK, line) and 'when you fix the program in step 4' not in line:
                print(f'  read this again: {re.sub("<[^>]+>", "", line).strip()}')


if __name__ == '__main__':
    main(sys.argv[1:])
