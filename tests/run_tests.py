"""Runs every Python test, each in a process of its own, four at a time.

One slow file no longer holds up the others. Each failure prints its report, and one
failure fails the run. The slowest tests are named, so that growth is seen early.
Usage: python3 -B tests/run_tests.py [FILE...]   (test_pilot.py, for example)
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


def main(files):
    sys.path[:0] = [str(TESTS), str(TESTS.parent)]
    found = []
    for file in files or sorted(path.name for path in TESTS.glob('test_*.py')):
        own = list(names(unittest.defaultTestLoader.loadTestsFromName(Path(file).stem)))
        assert own, f'{file} holds no test'
        found += own
    # The tests of the longest files start first, the typed lessons before the others.
    found.sort(key=lambda name: (not name.startswith('test_typed_input'), not name.startswith('test_pilot')))
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(run, found))
    for name, good, _, seconds, report in results:
        if not good:
            print(f'FAIL {name} ({seconds:.0f} s)\n{report}')
    for name, _, _, seconds, _ in sorted(results, key=lambda item: -item[3])[:5]:
        print(f'{seconds:5.0f} s  {name}')
    failed = sum(not good for _, good, *_ in results)
    print(f'{len(results)} tests, {failed} failed, {sum(item[2] for item in results)} skipped')
    return bool(failed)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
