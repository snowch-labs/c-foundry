"""tests/run_tests.py: the shards of the Python tests, and the check that each test ran once."""
import json
import unittest
from pathlib import Path

import yaml

import run_tests

ROOT = Path(__file__).resolve().parent.parent


def record(index, total, names):
    return ''.join(f'{line}\n' for line in [f'shard {index}/{total}', *names])


class Shards(unittest.TestCase):
    def setUp(self):
        self.tests = run_tests.found()
        self.durations = json.loads(run_tests.DURATIONS.read_text())
        # The recorded times; a made-up spread, slow and fast at random; and no times at all.
        spread = {name: 1 + (7 * at) % 600 for at, name in enumerate(self.tests)}
        self.cases = {'recorded': self.durations, 'spread': spread, 'none': {}}

    def test_the_shards_hold_every_test_once(self):
        for case, durations in self.cases.items():
            for total in range(1, 9):
                with self.subTest(case=case, total=total):
                    shards = [run_tests.shard(self.tests, index, total, durations) for index in range(1, total + 1)]
                    together = [name for part in shards for name in part]
                    self.assertEqual(sorted(together), sorted(self.tests))
                    self.assertEqual(len(together), len(set(together)))
                    records = [record(index, total, [f'{name}\t1.0' for name in part]) for index, part in enumerate(shards, 1)]
                    self.assertEqual(run_tests.checked(records, self.tests), [])

    def test_the_shards_share_the_time_evenly(self):
        """No shard expects more time than another by more than its slowest test, so a new
        chapter's tests, counted as the slowest until timed, spread over the shards too."""
        for case, durations in self.cases.items():
            expected = run_tests.estimates(self.tests, durations)
            for total in range(1, 9):
                with self.subTest(case=case, total=total):
                    sums = [sum(expected[name] for name in part) for part in run_tests.shards(self.tests, total, durations)]
                    self.assertLessEqual(max(sums) - min(sums), max(expected.values()))
                    # The slowest test starts first.
                    for part in run_tests.shards(self.tests, total, durations):
                        self.assertEqual([expected[name] for name in part], sorted((expected[name] for name in part), reverse=True))

    def test_a_test_with_no_time_counts_as_the_slowest(self):
        self.assertEqual(run_tests.estimates(['a', 'b', 'c', 'd'], {'a': 10, 'b': 30, 'c': 20, 'gone': 999}),
                         {'a': 10, 'b': 30, 'c': 20, 'd': 30})
        self.assertEqual(run_tests.estimates(['a', 'b'], {}), {'a': 1, 'b': 1})

    def test_the_times_come_from_the_records(self):
        self.assertEqual(run_tests.times([record(1, 2, ['b.B.test_2\t12.6', 'a.A.test_1\t0.2']), record(2, 2, ['c.C.test_3\t300.0'])]),
                         {'a.A.test_1': 1, 'b.B.test_2': 13, 'c.C.test_3': 300})
        self.assertEqual(list(self.durations), sorted(self.durations))
        self.assertTrue(all(isinstance(seconds, int) and seconds >= 1 for seconds in self.durations.values()))

    def test_there_is_no_shard_beyond_the_count(self):
        for index, total in ((0, 4), (5, 4)):
            with self.subTest(index=index, total=total), self.assertRaises(AssertionError):
                run_tests.shard(self.tests, index, total, {})


class Checked(unittest.TestCase):
    tests = ['a.A.test_1', 'a.A.test_2', 'b.B.test_3']

    def test_every_fault_is_named(self):
        for records, wrong in (
                ([record(1, 2, ['a.A.test_1']), record(2, 2, ['b.B.test_3'])], ['Never ran: a.A.test_2']),
                ([record(1, 2, self.tests), record(2, 2, ['a.A.test_2'])], ['Ran in 1/2, 2/2: a.A.test_2']),
                ([record(1, 1, [*self.tests, 'c.C.test_4'])], ['Not a test: c.C.test_4']),
                ([record(1, 2, self.tests)], ['Shards of 2 that reported: [1]']),
                ([record(1, 2, self.tests), record(1, 2, [])], ['Shards of 2 that reported: [1, 1]']),
                ([record(1, 1, self.tests), record(2, 2, [])], ['The records name 2 shard counts, not one: [1, 2]',
                                                                       'Shards of 2 that reported: [2]']),
                ([], ['The records name 0 shard counts, not one: []', 'Never ran: a.A.test_1', 'Never ran: a.A.test_2', 'Never ran: b.B.test_3']),
                (['a.A.test_1\n' + record(1, 1, self.tests)], ["Not a record: 'a.A.test_1'", 'The records name 0 shard counts, not one: []',
                                                               'Never ran: a.A.test_1', 'Never ran: a.A.test_2', 'Never ran: b.B.test_3'])):
            with self.subTest(records=records):
                self.assertEqual(run_tests.checked(records, self.tests), wrong)


class Workflow(unittest.TestCase):
    def setUp(self):
        self.jobs = yaml.safe_load((ROOT / '.github/workflows/verify.yml').read_text())['jobs']

    def test_each_shard_runs_its_part_and_records_it(self):
        job = self.jobs['tests']
        shards = job['strategy']['matrix']['shard']
        self.assertEqual(shards, list(range(1, len(shards) + 1)))
        self.assertIs(job['strategy']['fail-fast'], False)
        run = next(step for step in job['steps'] if 'tests/run_tests.py' in step.get('run', ''))
        # The count is the matrix's own, so a shard added to the list needs no other change.
        self.assertEqual(run['env'], {'SHARD': '${{ matrix.shard }}/${{ strategy.job-total }}'})
        self.assertEqual(run['run'].splitlines()[0], 'python3 -B build.py preflight')
        self.assertEqual(run['run'].splitlines()[-1],
                         'python3 -B tests/run_tests.py --shard "$SHARD" --record ".work/ran/shard-${SHARD%/*}.txt"')
        upload = job['steps'][-1]
        self.assertEqual((upload['with']['name'], upload['with']['path']), ('tests-ran-${{ matrix.shard }}', '.work/ran'))
        # No other job runs the Python tests.
        self.assertEqual([name for name, other in self.jobs.items() for step in other.get('steps', [])
                          if 'run_tests.py' in step.get('run', '') and not {'--check-ran', '--durations'} & set(step['run'].split())], ['tests'])

    def test_the_records_of_every_shard_are_checked(self):
        job = self.jobs['tests-ran']
        self.assertEqual(job['needs'], 'tests')
        download = job['steps'][1]['with']
        self.assertEqual(download, {'pattern': 'tests-ran-*', 'merge-multiple': True, 'path': '.work/ran'})
        self.assertEqual(job['steps'][2]['run'], 'python3 -B tests/run_tests.py --check-ran .work/ran/*.txt')
        self.assertEqual(job['steps'][3]['run'], 'python3 -B tests/run_tests.py --durations .work/durations.json .work/ran/*.txt')
        self.assertEqual((job['steps'][4]['with']['name'], job['steps'][4]['with']['path']), ('durations', '.work/durations.json'))
        self.assertIn('tests', self.jobs['course']['needs'])
        self.assertIn('tests-ran', self.jobs['course']['needs'])


if __name__ == '__main__':
    unittest.main()
