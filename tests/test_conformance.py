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
        self.flow = flow
        self.job = flow['jobs']['inputs']
        self.steps = self.job['steps']

    def test_answers_are_for_the_pinned_shared_commit(self):
        pins = {step['with']['ref'] for job in self.flow['jobs'].values() for step in job.get('steps', [])
                if step.get('with', {}).get('path') == '.work/shared'}
        # The licence check (LC-27) runs shared's workflow at the same commit.
        pins |= {job['uses'].rpartition('@')[2] for job in self.flow['jobs'].values()
                 if job.get('uses', '').startswith('snowch-labs/course-and-lab-shared/')}
        self.assertEqual({self.answers['shared_revision']}, pins,
                         'The shared pin moved. Answer the rules that changed again (README.md), then name the new commit')

    def test_the_inputs_job_runs_the_validator(self):
        checks = [step for step in self.steps if 'conformance/validate.py' in step.get('run', '')]
        self.assertEqual([step['run'] for step in checks], [VALIDATE])
        self.assertNotIn('if', checks[0])
        self.assertNotIn('continue-on-error', checks[0])
        # The check `course` needs this job to pass (tests/test_browser_parts.py).
        self.assertNotIn('if', self.job)
        self.assertNotIn('continue-on-error', self.job)

    def test_the_profile_is_the_one_that_was_reviewed(self):
        # A condition set to false hides the rules that depend on it.
        held = {name for name, value in self.answers['profile'].items() if value}
        self.assertEqual(held, {'managed-environment', 'browser-guest', 'snapshot', 'multi-document', 'offline-copy', 'tool-references',
                                'teaches-tool', 'migration', 'pinned-runtime', 'typed-input', 'several-files',
                                'part-projects', 'write-it-yourself', 'ships-references'})


if __name__ == '__main__':
    unittest.main()
