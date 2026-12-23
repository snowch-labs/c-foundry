"""CONFORMANCE.json: the course's answers to the shared rules.

The course job checks the file with the shared validator. These tests hold what
the validator cannot see: that the answers are for the shared commit that the
course pins, and that CI really runs the validator of that commit.
"""
import json
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
VALIDATE = ('python3 -B .work/shared/conformance/validate.py CONFORMANCE.json '
            '--rules .work/shared/conformance/rules.json')


class Conformance(unittest.TestCase):
    def setUp(self):
        self.answers = json.loads((ROOT / 'CONFORMANCE.json').read_text())
        flow = yaml.safe_load((ROOT / '.github/workflows/verify.yml').read_text())
        self.steps = flow['jobs']['course']['steps']

    def test_answers_are_for_the_pinned_shared_commit(self):
        pin = next(step['with']['ref'] for step in self.steps if step.get('with', {}).get('path') == '.work/shared')
        self.assertEqual(self.answers['shared_revision'], pin,
                         'The shared pin moved. Answer the rules that changed again (README.md), then name the new commit')

    def test_the_course_job_runs_the_validator(self):
        checks = [step for step in self.steps if 'conformance/validate.py' in step.get('run', '')]
        self.assertEqual([step['run'] for step in checks], [VALIDATE])
        self.assertNotIn('if', checks[0])
        self.assertNotIn('continue-on-error', checks[0])


if __name__ == '__main__':
    unittest.main()
