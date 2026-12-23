#!/usr/bin/env python3
"""Turn a lesson from the long form into steps (site/chapters/steps.mjs).

    python3 lesson_steps.py arrays/lesson-1 "Choose Build and run. Then read the last line of Output."

The second part is what to do in "Run the program": one plain sentence or two, which say
where in Output the answer to the question is. It must not give the answer.

It moves the parts of the page into four steps and writes the page back. It
stops, and changes nothing, when the page does not have the parts it expects. It
prints the sentences that need a person to read them. After it, run the pins
(README.md) and the tests. Every lesson of chapters 1 and 2 is in steps. Lessons
that are still in the long form, as in an open pull request, need this once.
Remove this file after that, with tests/long-form-lesson.html.
"""
import re
import sys
from pathlib import Path

CHAPTERS = Path(__file__).resolve().parent / 'site/chapters'

# What to do in the last step. The goal before it says what the program should print.
HOW = '<p class="step-how">Change <code>main.c</code> and then choose Build and run.</p>\n'

# Words that can point at a place that has moved, or at the wrong kind of step.
LOOK = r'(?i)\bwalkthrough\b|\bstep [0-9]|\bTry it, |\bthe buttons\b|\bon the (?:left|right)\b|\bFix this code\b|\bbuild again\b'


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
    card = Page(form[at:end])
    card = card.swap(r'<h2 (class="pilot-output-heading".*?)</h2>', r'<h3 \1</h3>').swap(r'<p data-storage></p>\n', '')

    why = form.part('<details class="lesson-card lesson-explain"', '</details>\n<section')
    why = Page(why[:-len('<section')]).swap(r'^<details.*?</summary>\n', '<div class="lesson-explain" data-explain>\n').swap(r'</details>', '</div>')
    trial = ''
    if '<h3>Try it (optional)</h3>' in why:
        trial = why.part('<h3>Try it (optional)</h3>\n', '<h3>Watch for</h3>')[:-len('<h3>Watch for</h3>')]
        why = Page(why.replace(trial, ''))
        trial = Page(trial).swap(r'<h3>Try it \(optional\)</h3>\n', '<details class="lesson-try" open>\n<summary>Try it (optional)</summary>\n')
        trial = trial.swap(r'These steps are optional\. The lesson is done when you fix the program in Fix this code\.',
                           'The changes below are optional. The lesson is done when you fix the program in step 4.') + '</details>\n'

    fix = form.part('<section class="lesson-card lesson-fix"', '</section>\n')
    fix = fix.swap(r'<section class="lesson-card lesson-fix" (id="[^"]+") data-fix(.*?) aria-labelledby="[^"]+"([^>]*)>\n'
                   r'<p class="lesson-step">.*?</p>\n<h2.*?</h2>\n', r'<section class="lesson-fix" \1 data-fix\2\3 aria-label="Fix this code">' + '\n')
    fix = fix.swap(r'<div class="controls"><button type="button" class="pilot-primary" data-fix-load>.*?</div>\n', '')
    fix = fix.swap(r'(<p data-fix-goal>.*?</p>\n)', r'\1' + HOW)
    done = form.part('<div class="lesson-done"', '</a></div>\n')

    steps = ('<div class="lesson-form is-steps">\n<ol class="steps">\n'
             + step(1, 'read', 'Read the program and guess', code, guess)
             + step(2, 'run', 'Run the program', f'<p>{run}</p>\n', card)
             + step(3, 'why', 'What happened', feedback, why, trial)
             + step(4, 'fix', 'Fix a program and check it', fix, done)
             + '</ol>\n<p class="visually-hidden" data-announce role="status"></p>\n</div>\n')
    # Nothing is lost: every hint, choice, listing and link of the old form is there once.
    for tag in ('template', 'label', 'pre', 'li', 'p class="pilot-takeaway"', 'table', 'a href'):
        before, after = form.count('<' + tag), steps.count('<' + tag)
        if after - before != {'li': 4}.get(tag, 0):
            raise ValueError(f'<{tag}> is there {after} times, and was there {before} times')
    return text.replace(form, steps)


def main(args):
    if len(args) != 2 or not (CHAPTERS / args[0] / 'index.html').is_file():
        sys.exit(__doc__)
    name, run = args
    path = CHAPTERS / name / 'index.html'
    try:
        text = convert(path.read_text(), run)
    except ValueError as problem:
        sys.exit(f'{name}: {problem}. Nothing was changed.')
    path.write_text(text)
    print(f'{name}: in steps')
    article = text[text.index('<h1'):text.index('</article>')]
    for line in re.split(r'(?<=[.?!]) |</?(?:p|li|h\d|summary|section|label)\b[^>]*>|\n', article):
        if re.search(LOOK, line) and 'when you fix the program in step 4' not in line:
            print(f'  read this again: {re.sub("<[^>]+>", "", line).strip()}')


if __name__ == '__main__':
    main(sys.argv[1:])
