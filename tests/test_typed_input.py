"""The check of a fix step whose program asks for input (messages.mjs).

Each case is what the runtime reports for a program: the text of every turn,
how it ended and its exit status. The page typed the lines.
"""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT/'site/chapters/typed-input/lesson-1/index.html'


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

    def test_missing_results_never_pass(self):
        self.assertFalse(self.judge(GOOD[:1])['pass'])
        self.assertFalse(self.judge([], [])['pass'])

    def test_the_page_states_a_turn_for_every_line(self):
        sets = json.loads(re.search(r'data-fix-inputs>(.*?)</script>', PAGE.read_text(), re.S).group(1))
        self.assertGreaterEqual(len(sets), 3)
        for item in sets:
            # One turn before the first line, and one after each line or the end of input.
            self.assertEqual(len(item['turns']), len(item['lines']) + 1 + bool(item.get('end')))


if __name__ == '__main__':
    unittest.main()
