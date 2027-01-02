"""Lessons whose program asks for input: the judging of a check (messages.mjs), and
each lesson's program, fixes and wrong attempts (typed-steps.json).

A result is what the runtime's check reports for a program: the text of every
turn, how it ended and its exit status. The page typed the lines. Here the host
GCC builds the programs, and typed() stands in for the runtime.
"""
import html
import json
import os
import pty
import re
import resource
import select
import shutil
import subprocess
import tempfile
import termios
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from program_files import compiler, write_program
from test_pilot import fix_verdict

# No core dumps from the programs under test: the check needs none. A crash that hands
# its core to a collector (a core_pattern that is a pipe, as on some CI machines) may
# sleep while the core is written, and typed() would take it for a program waiting to
# read. The limit 1, not 0, also stops a core sent to a pipe. A hard limit of 0 stays.
if resource.getrlimit(resource.RLIMIT_CORE)[1] != 0:
    resource.setrlimit(resource.RLIMIT_CORE, (1, 1))

ROOT = Path(__file__).resolve().parent.parent


def javascript(body, value):
    script = ("import * as m from './site/chapters/messages.mjs';"
              "const input = JSON.parse((await import('node:fs')).readFileSync(0, 'utf8'));"
              f"console.log(JSON.stringify({body}));")
    reply = subprocess.run([shutil.which('node'), '--input-type=module', '-e', script], cwd=ROOT, capture_output=True,
                           text=True, input=json.dumps(value), timeout=30)
    if reply.returncode:
        raise AssertionError(reply.stderr)
    return json.loads(reply.stdout)


SETS = [{'lines': ['4'], 'turns': ['Tickets: ', 'You have 4.\n']},
        {'lines': ['two', '2'], 'turns': ['Tickets: ', 'Again: ', 'You have 2.\n']}]


def result(*turns, state='exit', status=0, err=''):
    return {'turns': list(turns), 'state': state, 'status': status, 'err': err}


GOOD = [result('Tickets: ', 'You have 4.\n'), result('Tickets: ', 'Again: ', 'You have 2.\n')]


class InputVerdict(unittest.TestCase):
    def judge(self, results, sets=SETS):
        return javascript('m.judgeInputs(input.sets, input.results)', {'sets': sets, 'results': results})

    def test_every_set_must_match(self):
        self.assertEqual(self.judge(GOOD), {'pass': True, 'passed': [True, True], 'first': -1})
        # Spaces at the ends of lines and one last newline are not compared.
        self.assertTrue(self.judge([result('Tickets:', 'You have 4.'), GOOD[1]])['pass'])

    def test_each_way_to_fail(self):
        cases = {
            'output': (result('Tickets: ', 'Again: ', 'You have 3.\n'), 2),
            'early': (result('Tickets: ', 'You have 0.\n'), 1),
            'more': (result('Tickets: ', 'Again: ', 'Again: ', state='wait', status=None), 2),
            'time': (result('Tickets: ', '', state='time', status=None), 1),
            'flood': (result('Tickets: ', 'Again: ' * 900, state='output', status=None), 1),
            'status': (result('Tickets: ', '', status=139), 1),
        }
        for phase, (bad, turn) in cases.items():
            with self.subTest(phase=phase):
                verdict = self.judge([GOOD[0], bad])
                self.assertEqual(verdict, {'pass': False, 'passed': [True, False], 'first': 1, 'phase': phase, 'turn': turn})

    def test_a_wrong_question_or_an_extra_one_is_refused(self):
        self.assertEqual(self.judge([result('Tickets? ', 'You have 4.\n'), GOOD[1]])['turn'], 0)
        # The right words, one turn late: together the text would look the same.
        late = result('Tickets: ', '', 'Again: You have 2.\n')
        self.assertEqual(self.judge([GOOD[0], late])['phase'], 'output')
        self.assertFalse(self.judge([GOOD[0], result('Tickets: ', 'Again: Again: ', 'You have 2.\n')])['pass'])

    def test_error_output_is_refused(self):
        self.assertFalse(self.judge([GOOD[0], {**GOOD[1], 'err': 'oops\n'}])['pass'])

    def test_a_set_that_was_not_run_never_passes(self):
        loop = result('Tickets: ', '', state='time', status=None)
        verdict = self.judge([loop, {'turns': [''], 'state': 'skip', 'status': 0, 'err': ''}])
        self.assertEqual((verdict['pass'], verdict['passed'], verdict['first']), (False, [False, None], 0))

    def test_the_words_for_a_pass(self):
        words = [javascript('m.typedSets(input)', [{'lines': lines} for lines in sets]) for sets in ([['4'], ['6'], ['1']], [['40', '12'], ['31']],
            [[str(n) for n in range(12, -1, -1)], ['7', '0']])]
        self.assertEqual(words, [f'The page typed {typed}, and your program was right each time.' for typed in ('4, 6 and 1', '40, 12; then 31', '12, 11, 10 and so on to 0; then 7, 0')])

    def test_the_words_for_a_wrong_output(self):
        shown = [(('Tickets: ', 'You have 5.\n'), 1, 'The page typed 4, and your program printed “You have 5.”, not “You have 4.”.'),
                 (('', 'You have 4.\n'), 0, 'Before the page typed anything, your program printed nothing, and should print “Tickets:”.'),
                 (('Tickets: ', ''), 1, 'The page typed 4, and your program printed nothing, and should print “You have 4.”.'),
                 # Two lines, or a difference that the page would not show.
                 (('Tickets: ', 'You\nhave 4.\n'), 1, 'The page typed 4, and your program printed something else.'),
                 (('Tickets: ', 'You  have 4.\n'), 1, 'The page typed 4, and your program printed something else.')]
        for turns, turn, words in shown:
            self.assertEqual(javascript("m.inputFailure(input.set, input.result, {phase: 'output', turn: input.turn})",
                                        {'set': SETS[0], 'result': result(*turns), 'turn': turn}), words)

    def test_missing_results_never_pass(self):
        self.assertFalse(self.judge(GOOD[:1])['pass'])
        self.assertFalse(self.judge([], [])['pass'])


def page(lesson):
    chapter, number = lesson.rsplit('-', 1)
    return (ROOT/f"site/chapters/{chapter}/{number if number in ('task', 'write') else 'lesson-' + number}/index.html").read_text()


def fix_spec(text):
    """What pilot.mjs's fixSpec reads from the page, for a program that asks."""
    return check_spec(re.search(r'<section class="lesson-fix".*?</section>', text, re.S).group(0), 'fix',
                      r'data-fix-source><code>(.*?)</code>', '\n')


def task_spec(text):
    """What pilot.mjs's taskOf reads from the page of a chapter task that asks."""
    return check_spec(text, 'task', r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', '')


def dialogue(text, name):
    """The lines typed and the turns of a dialogue that a page shows."""
    shown = html.unescape(re.search(name + r'>(.*?)</pre>', text, re.S).group(1))
    return (re.findall(r'<b class="program-typed">(.*?)</b>', shown),
            [turn.lstrip('\n') if at else turn for at, turn in enumerate(re.split(r'<b class="program-typed">.*?</b>', shown))])


def check_spec(section, kind, faulty, end):
    names = {'error': 'error', 'output': 'output', 'warning': 'warning', 'source': 'source', 'code': 'code', 'turn': 'turn', 'sourceNot': 'source-not'}
    hints, words = [], []
    for attrs, inner in re.findall(rf'<template data-{kind}-hint ([^>]*)>(.*?)</template>', section, re.S):
        attrs = {name: html.unescape(value) for name, value in re.findall(r'([a-z-]+)="([^"]*)"', attrs)}
        hints.append({'phase': attrs['data-phase'], **{key: attrs['data-when-' + name] for key, name in names.items() if 'data-when-' + name in attrs}})
        words.append(html.unescape(re.sub(r'<[^>]+>', '', inner)))
    return {'faulty': html.unescape(re.search(faulty, section, re.S).group(1)) + end,
            'inputs': json.loads(re.search(rf'data-{kind}-inputs>(.*?)</script>', section, re.S).group(1)),
            'noWarnings': 'data-fix-no-warnings' in section, 'hints': hints}, words


def typed(program, lines):
    """Types each line when the program waits, as the runtime's check does: it
    waits when it sleeps and prints nothing for a moment. The terminal has no echo."""
    ours, theirs = pty.openpty()
    settings = termios.tcgetattr(theirs)
    settings[1] &= ~termios.ONLCR
    settings[3] &= ~termios.ECHO
    termios.tcsetattr(theirs, termios.TCSANOW, settings)
    # In the program's own folder, as in the guest: a program may write files there.
    child = subprocess.Popen([program], stdin=theirs, stdout=theirs, stderr=theirs, cwd=Path(program).parent)
    os.close(theirs)
    turns, left, quiet, end = [''], list(lines), 0, time.time() + 30
    try:
        while time.time() < end:
            # An endless loop is told by the time it computes, so a busy machine does not matter.
            stat = Path(f'/proc/{child.pid}/stat').read_text().rsplit(')', 1)[1].split()
            if int(stat[11]) + int(stat[12]) > os.sysconf('SC_CLK_TCK'):
                break
            if select.select([ours], [], [], .05)[0]:
                try:
                    turns[-1] += os.read(ours, 4096).decode()
                    if len(turns[-1]) > 48 * 1024:
                        return {'turns': turns, 'state': 'output', 'status': 0, 'err': ''}
                except OSError:
                    status = child.wait(5)
                    return {'turns': turns, 'state': 'exit', 'status': 128 - status if status < 0 else status, 'err': ''}
                quiet = 0
                continue
            quiet = quiet + 1 if stat[0] == 'S' else 0
            if quiet < 4:
                continue
            if not left:
                return {'turns': turns, 'state': 'wait', 'status': 0, 'err': ''}
            os.write(ours, (left.pop(0) + '\n').encode())
            turns.append('')
            quiet = 0
        return {'turns': turns, 'state': 'time', 'status': 0, 'err': ''}
    finally:
        child.kill()
        child.wait()
        os.close(ours)


def typed_sets(program, sets):
    """One run for each set. After one that ran out of time the runtime skips the rest."""
    results = []
    for item in sets:
        skip = bool(results) and results[-1]['state'] in ('time', 'skip')
        results.append({'turns': [''], 'state': 'skip', 'status': 0, 'err': ''} if skip else typed(program, item['lines']))
    return results


def checked(source, sets):
    """A build with the guest's flags, and the check's result for each set of lines."""
    with tempfile.TemporaryDirectory() as folder:
        sources = write_program(folder, source)
        built = subprocess.run([compiler(), '-std=c17', '-Wall', '-Wextra', *sources, '-o', 'program'], cwd=folder,
                               env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True, timeout=30)
        return {'compile': {'status': built.returncode, 'err': built.stderr}, 'source': source,
                'warnings': '' if built.returncode else built.stderr.rstrip(),
                'results': [] if built.returncode else typed_sets(folder + '/program', sets)}


CASES = json.loads((ROOT/'tests/typed-steps.json').read_text())
# The optional pages ("writes") work like a chapter's task.
LESSONS, TASKS = CASES['lessons'], CASES['tasks'] + CASES['writes']


@unittest.skipUnless(shutil.which('gcc') and shutil.which('node'), 'GCC or Node.js is unavailable')
class TypedLessons(unittest.TestCase):
    def verdict(self, source, spec):
        return fix_verdict(shutil.which('node'), checked(source, spec['inputs']), spec)

    def verdicts(self, sources, spec):
        """Most of the time goes to waiting for the programs, so several run at once."""
        with ThreadPoolExecutor(8) as pool:
            return list(pool.map(lambda source: self.verdict(source, spec), sources))

    def test_every_typed_lesson_is_listed(self):
        found = [path.read_text() for path in sorted((ROOT/'site/chapters').glob('*/*/index.html'))]
        self.assertEqual([re.search(r'data-lesson="([^"]+)"', text).group(1) for text in found if 'data-fix-inputs' in text],
                         sorted(item['lesson'] for item in LESSONS))
        self.assertEqual([re.search(r'data-lesson="([^"]+)"', text).group(1) for text in found if 'data-task-inputs' in text],
                         sorted(item['lesson'] for item in TASKS))
        for text in found:
            # The page types into the program, so its page has the terminal, Stop program and the letters.
            asks = 'data-fix-inputs' in text or 'data-task-inputs' in text
            # A lesson with GDB: the learner types GDB's commands, and the page types nothing.
            debugger = bool(re.search(r'<article [^>]*data-debugger', text))
            self.assertEqual(asks or debugger, bool(re.search(r'<article [^>]*data-typed="', text)))
            self.assertEqual(asks or debugger, 'data-stop hidden' in text)
            # A phone shows its number keyboard exactly where every line to type is a number.
            if asks:
                sets = json.loads(re.search(r'<script type="application/json" data-(?:fix|task)-inputs>(.*?)</script>', text, re.S).group(1))
                numbers = all(re.fullmatch(r'-?\d+', line) for item in sets for line in item['lines'])
                self.assertIn(f'data-typed="{"number" if numbers else "text"}"', text)

    def test_the_page_states_a_turn_for_every_line(self):
        for spec, _ in [fix_spec(page(item['lesson'])) for item in LESSONS] + [task_spec(page(item['lesson'])) for item in TASKS]:
            self.assertGreaterEqual(len(spec['inputs']), 3)
            for item in spec['inputs']:
                # One turn before the first line, and one after each line or the end of input.
                self.assertEqual(len(item['turns']), len(item['lines']) + 1 + bool(item.get('end')))

    def test_examples(self):
        for lesson in LESSONS:
            source = html.unescape(re.search(r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', page(lesson['lesson']), re.S).group(1))
            result = checked(source, lesson['example'])
            self.assertEqual(result['warnings'], '')
            for item, shown in zip(lesson['example'], result['results'], strict=True):
                with self.subTest(lesson=lesson['lesson'], lines=item['lines']):
                    self.assertEqual((shown['state'], shown['status'], ''.join(shown['turns'])), ('exit', 0, item['out']))

    def test_the_faulty_program_as_given(self):
        """Empty lines and spaces leave the program as given, so its general hint stays."""
        for lesson in LESSONS:
            spec, _ = fix_spec(page(lesson['lesson']))
            text = spec['faulty']
            same = [text, text + '\n\n', text.rstrip(), text.replace('\n', '\r\n'), text.replace(';\n', ';\n\n'), re.sub('(?m)^ +', '', text),
                    text.replace(' < ', '<').replace(' = ', '  =  '), text.replace('#include <stdio.h>', '#include  <stdio.h> ')]
            # Without its line break the #include line takes in what follows, and the build fails.
            other = [text.replace('stdio.h>\n\n', 'stdio.h>'), text + '// a note\n', text + '/* a note\n', text.replace('int main', 'intmain'), text.replace('return 0', 'return 1'), text.replace('%d', '%d ', 1),
                     re.sub(r'printf\("(\w+) ?', r'printf("\1  ', text, count=1), text.replace(' = ', ' = = ', 1), text.replace(';', ';;', 1)]
            other = [source for source in other if source != text]
            self.assertEqual(javascript('input.map(item => m.asGiven(...item))', [[source, spec] for source in same + other]),
                             [True] * len(same) + [False] * len(other), lesson['lesson'])

    def test_fixes_and_attempts(self):
        for lesson in LESSONS:
            spec, words = fix_spec(page(lesson['lesson']))
            # The page shows the wanted output, and it is what the page checks first.
            lines, turns = dialogue(page(lesson['lesson']), 'data-fix-shown')
            self.assertEqual((lines, turns), (spec['inputs'][0]['lines'], [turn.rstrip('\n') for turn in spec['inputs'][0]['turns']]))
            verdict = self.verdict(spec['faulty'], spec)
            self.assertEqual((verdict['pass'], verdict['hint']), (False, -1))
            cases, sources = [*lesson['fixes'], *lesson['attempts']], []
            for case in cases:
                source = spec['faulty']
                for old, new in case['replace']:
                    self.assertEqual(source.count(old), 1, case['name'])
                    source = source.replace(old, new)
                sources.append(source)
            for case, verdict in zip(cases, self.verdicts(sources, spec), strict=True):
                with self.subTest(lesson=lesson['lesson'], case=case['name']):
                    self.assertEqual(verdict['phase'], case.get('phase', 'pass'))
                    if case.get('hint'):
                        self.assertTrue(verdict['hint'] >= 0 and words[verdict['hint']].startswith(case['hint']), verdict)
                    else:
                        self.assertEqual(verdict['hint'], -1)

    def check_task(self, task):
        """A chapter task or an optional page: one test for each, made below the class,
        so that tests/run_tests.py runs them side by side."""
        text = page(task['lesson'])
        spec, words = task_spec(text)
        self.assertEqual(self.verdict(spec['faulty'], spec)['hint'], -1)
        for source in task['solutions']:
            self.assertEqual(checked(source, [])['warnings'], '')
        for verdict in self.verdicts(task['solutions'], spec):
            self.assertTrue(verdict['pass'])
        # The dialogue on the page is one that a right program has.
        lines, turns = dialogue(text, 'data-task-shown')
        self.assertEqual([turn.rstrip('\n') for turn in checked(task['solutions'][0], [{'lines': lines}])['results'][0]['turns']], turns)
        sources = []
        for case in task['attempts']:
            source = task['solutions'][0]
            for old, new in case['replace']:
                self.assertIn(old, source, case['name'])
                source = source.replace(old, new)
            sources.append(source)
        for case, verdict in zip(task['attempts'], self.verdicts(sources, spec), strict=True):
            with self.subTest(task=task['lesson'], case=case['name']):
                self.assertEqual((verdict['pass'], verdict['phase'], verdict.get('after')), (False, case['phase'], case.get('after')))
                hint = words[verdict['hint']] if verdict['hint'] >= 0 else ''
                self.assertTrue(hint.startswith(case['hint']) if case['hint'] else not hint, hint)

    def test_every_answer_is_right(self):
        """The answer that a page offers after three wrong tries: put in place of the lines
        that it names, it passes the page's own check, without a warning."""
        items = [*LESSONS, *TASKS]
        found = [self.answered(item) for item in items]
        # Most of the time goes to waiting for the programs, so several run at once.
        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(lambda pair: checked(pair[0], pair[1]['inputs']), found))
        for item, (_, spec), result in zip(items, found, results, strict=True):
            with self.subTest(lesson=item['lesson']):
                self.assertEqual(result['warnings'], '')
                self.assertTrue(fix_verdict(shutil.which('node'), result, spec)['pass'])

    def answered(self, item):
        """The program with the page's answer in it, and what the page checks."""
        text = page(item['lesson'])
        spec, _ = (fix_spec if item in LESSONS else task_spec)(text)
        # The answer of a program of several files names each file above its text (Chapter 14's optional page).
        named = re.findall(r'<p>([\w-]+\.[ch]):</p>\n<pre class="code-block">(.*?)</pre>', re.search(r'<template data-answer[^>]*>(.*?)</template>', text, re.S)[1], re.S)
        if named:
            return ''.join(f'#file {name}\n{html.unescape(code)}\n' for name, code in named), spec
        # One part, or several for an answer that changes several files (the task of Chapter 35):
        # data-answer-lines has the lines of each, and each stands under a line that ends with a colon.
        (lines, body), = re.findall(r'<template data-answer data-answer-lines="([\d,-]+)">((?:<p>[^\n]*:</p>\n<pre class="code-block">[^<]*</pre>\n)+)'
                                    r'<p>[^\n]*\.</p></template>', text)
        places = [[int(line) for line in (part.split('-') * 2)[:2]] for part in lines.split(',')]
        answers = re.findall(r'<pre class="code-block">([^<]*)</pre>', body)
        source = spec['faulty'].split('\n')
        # From the last part to the first, so that each place still counts the given lines.
        for (first, last), answer in sorted(zip(places, answers, strict=True), reverse=True):
            source[first - 1:last] = html.unescape(answer).split('\n')
        return '\n'.join(source), spec

    def test_copying_the_example_does_not_pass(self):
        """As in test_pilot.py: the whole example, and each of its lines over each line of the program."""
        for lesson in LESSONS:
            text = page(lesson['lesson'])
            example = html.unescape(re.search(r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', text, re.S).group(1))
            spec, _ = fix_spec(text)
            lines, tries = spec['faulty'].split('\n'), {example}
            for line in example.split('\n'):
                if line.startswith('    '):
                    tries |= {'\n'.join([*lines[:at], line, *lines[at + 1:]]) for at, old in enumerate(lines) if old.startswith('    ')}
            tries = sorted(tries - {spec['faulty']})
            for source, verdict in zip(tries, self.verdicts(tries, spec), strict=True):
                with self.subTest(lesson=lesson['lesson'], source=source):
                    self.assertFalse(verdict['pass'])



@unittest.skipUnless(shutil.which('gcc'), 'GCC is unavailable')
class DamagedFile(unittest.TestCase):
    """The database of the tasks from Chapter 34 on, started with a club.db that is not right.
    The page's own lines cannot do this, as every set of them begins with a new table."""
    def test_begin_and_commit_are_refused_until_a_file_is_open(self):
        databases = [task for task in TASKS if 'name[0] ==' in task['solutions'][0] and 'int begin(struct club *c)' in task['solutions'][0]]
        self.assertEqual([task['lesson'] for task in databases], [name + '-task' for name in (
            'recovery', 'finish-database', 'lanes', 'processor-choice', 'columns', 'row-masks', 'column-totals',
            'bit-packing', 'varints', 'byte-order', 'half-floats')])
        for task in databases:
            with self.subTest(task['lesson']), tempfile.TemporaryDirectory() as folder:
                sources = write_program(folder, task['solutions'][0])
                subprocess.run([compiler(), '-std=c17', '-Wall', '-Wextra', '-Werror', *sources, '-o', 'program'], cwd=folder, check=True, timeout=60)
                (Path(folder)/'club.db').write_bytes(b'CLUB\x02\0\0\0\x01\0\0\0damaged')

                def said(*lines):
                    ran = subprocess.run(['./program'], cwd=folder, input='\n'.join(lines) + '\n', capture_output=True, text=True, timeout=10)
                    self.assertEqual((ran.returncode, ran.stderr), (0, ''))
                    return ran.stdout.split('> ')
                self.assertEqual(said('begin', 'commit', 'undo', 'add 1 Ana 34', 'new club', 'begin', 'add 1 Ana 34', 'commit', 'end'),
                                 ['club.db is not right\n', *['refused\n'] * 3, 'failed\n', *['ok\n'] * 4, ''])
                # The row is there at the next start, and no notes went to a file without a name.
                self.assertEqual(said('find 1', 'end')[1].split('\n')[0], '1 Ana 34')
                self.assertFalse((Path(folder)/'.log').exists())

    def test_rows_that_overlap_are_refused(self):
        """A club.db made by hand: 12 pages, each with 29 slots that all lead to one row. Every row lies inside its page
        and the check byte is right, but 348 rows would write past the index (Chapters 32 on). No byte may be in two rows."""
        def club(page):
            whole = bytes([12, 0, 0, 0]) + page * 12
            check = 0
            for byte in whole:
                check ^= byte
            return b'CLUB\x02\0\0\0' + whole + bytes([check])
        row = bytes([7, 0, 30, ord('A')])
        same = bytes([29, 60]) + bytes([60, 4]) * 29 + row
        # Two rows that share one byte, the last of the first and the first of the second
        touch = bytes([2, 57, 57, 4, 60, 4]) + bytes(51) + bytes([1, 0, 30]) + row
        # The same two rows side by side: a right file
        apart = bytes([2, 56, 56, 4, 60, 4]) + bytes(50) + bytes([1, 0, 30, ord('B')]) + row
        databases = [task for task in TASKS if 'static int fits(struct page *p)' in task['solutions'][0]]
        self.assertEqual([task['lesson'] for task in databases], [name + '-task' for name in (
            'pages', 'index', 'query-plans', 'recovery', 'finish-database', 'lanes', 'processor-choice', 'columns', 'row-masks',
            'column-totals', 'bit-packing', 'varints', 'byte-order', 'half-floats')])
        for task in databases:
            with self.subTest(task['lesson']), tempfile.TemporaryDirectory() as folder:
                sources = write_program(folder, task['solutions'][0])
                subprocess.run([compiler(), '-std=c17', '-Wall', '-Wextra', '-Werror', *sources, '-o', 'program'], cwd=folder, check=True, timeout=60)
                for name, page, right in (('same', same, False), ('touch', touch, False), ('apart', apart, True)):
                    (Path(folder)/'club.db').write_bytes(club(page))
                    ran = subprocess.run(['./program'], cwd=folder, input='end\n', capture_output=True, text=True, timeout=10)
                    self.assertEqual((name, ran.returncode, ran.stdout), (name, 0, '> ' if right else 'club.db is not right\n> '))


def task_test(task):
    def test(self):
        self.check_task(task)
    test.__doc__ = f'The task or optional page of {task["lesson"]}.'
    return test


# test_task_<lesson>, one for each chapter task and optional page.
for _task in TASKS:
    _name = 'test_task_' + re.sub(r'\W', '_', _task['lesson'])
    assert not hasattr(TypedLessons, _name), _name
    setattr(TypedLessons, _name, task_test(_task))
del _task, _name

if __name__ == '__main__':
    unittest.main()
