"""Runs every Python test, each in a process of its own, four at a time.

One slow file no longer holds up the others. Each failure prints its report, and one
failure fails the run. The slowest tests are named, so that growth is seen early.
Usage: python3 -B tests/run_tests.py [FILE...]   (test_pilot.py, for example)

CI runs the tests in shards on separate machines (.github/workflows/verify.yml):

    python3 -B tests/run_tests.py --shard 2/4 --record FILE   # the second quarter; FILE names what ran
    python3 -B tests/run_tests.py --check-ran FILE...        # the records: every test ran exactly once

A shard takes every Nth test of the run order, so the many slow lessons spread evenly
over the shards, and a new chapter's tests do too.
"""
import os
import re
import subprocess
import sys
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

TESTS = Path(__file__).resolve().parent
ENV = {**os.environ, 'PYTHONPATH': os.pathsep.join([str(TESTS), str(TESTS.parent)])}


def names(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from names(item)
        else:
            yield item.id()


def run(name):
    start = time.monotonic()
    done = subprocess.run([sys.executable, '-B', '-m', 'unittest', name], cwd=TESTS.parent, env=ENV, capture_output=True, text=True)
    # A name that finds no test counts as a failure too.
    good = done.returncode == 0 and re.search(r'^Ran 1 test ', done.stderr, re.M)
    return name, good, 'skipped=' in done.stderr, time.monotonic() - start, done.stdout + done.stderr


def found(files=()):
    """Every test of the files (all test_*.py by default), in the order they start."""
    sys.path[:0] = [str(TESTS), str(TESTS.parent)]
    tests = []
    for file in files or sorted(path.name for path in TESTS.glob('test_*.py')):
        own = list(names(unittest.defaultTestLoader.loadTestsFromName(Path(file).stem)))
        assert own, f'{file} holds no test'
        tests += own
    # The tests of the longest files start first, the typed lessons before the others.
    tests.sort(key=lambda name: (not name.startswith('test_typed_input'), not name.startswith('test_pilot')))
    return tests


def shard(tests, index, total):
    """Shard `index` of `total`, counted from 1: every `total`th test, from the `index`th."""
    assert 1 <= index <= total, f'No shard {index} of {total}'
    return tests[index - 1::total]


def checked(records, tests):
    """What is wrong with the records of the shards: one record from each shard 1..N of
    one N, and every test in exactly one of them."""
    wrong, seen, shards = [], {}, {}
    for text in records:
        head, *ran = text.splitlines()
        match = re.fullmatch(r'shard (\d+)/(\d+)', head)
        if not match:
            wrong.append(f'Not a record: {head!r}')
            continue
        index, total = int(match[1]), int(match[2])
        shards.setdefault(total, []).append(index)
        for name in ran:
            seen.setdefault(name, []).append(f'{index}/{total}')
    if len(shards) != 1:
        wrong.append(f'The records name {len(shards)} shard counts, not one: {sorted(shards)}')
    for total, indexes in shards.items():
        if sorted(indexes) != list(range(1, total + 1)):
            wrong.append(f'Shards of {total} that reported: {sorted(indexes)}')
    wrong += [f'Never ran: {name}' for name in tests if name not in seen]
    wrong += [f'Ran in {", ".join(where)}: {name}' for name, where in seen.items() if len(where) > 1]
    wrong += [f'Not a test: {name}' for name in seen if name not in set(tests)]
    return wrong


def main(args):
    if args[:1] == ['--check-ran']:
        tests = found()
        wrong = checked([Path(path).read_text() for path in args[1:]], tests)
        print('\n'.join(wrong) or f'Each of the {len(tests)} tests ran exactly once, in {len(args) - 1} shards.')
        return bool(wrong)
    part, record = None, None
    while args[:1] in (['--shard'], ['--record']):
        if args[0] == '--shard':
            part = [int(number) for number in re.fullmatch(r'(\d+)/(\d+)', args[1]).groups()]
        else:
            record = Path(args[1])
        args = args[2:]
    tests = found(args)
    if part:
        tests = shard(tests, *part)
        print(f'Shard {part[0]} of {part[1]}: {len(tests)} tests')
    start = time.monotonic()
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(run, tests))
    for name, good, _, seconds, report in results:
        if not good:
            print(f'FAIL {name} ({seconds:.0f} s)\n{report}')
    for name, _, _, seconds, _ in sorted(results, key=lambda item: -item[3])[:5]:
        print(f'{seconds:5.0f} s  {name}')
    failed = sum(not good for _, good, *_ in results)
    print(f'{len(results)} tests, {failed} failed, {sum(item[2] for item in results)} skipped, {time.monotonic() - start:.0f} s')
    if record:
        record.parent.mkdir(parents=True, exist_ok=True)
        record.write_text(''.join(f'{line}\n' for line in [f'shard {part[0]}/{part[1]}' if part else 'shard 1/1', *(item[0] for item in results)]))
    return bool(failed)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
