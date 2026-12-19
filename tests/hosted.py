"""Check anonymous access to the reviewed Pages inventory."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
import time
from urllib.parse import quote

ROOT = 'https://snowch-labs.github.io/c-foundry/'


def check(row):
    expected, name = row.split('  ', 1)
    for delay in (0, 3, 12):
        time.sleep(delay)
        result = subprocess.run(['curl', '-qfsS', '--max-time', '90', '--max-filesize',
                                 '100000000', '-w', '%{http_code}', ROOT+quote(name)],
                                stdout=subprocess.PIPE)
        body, code = result.stdout[:-3], result.stdout[-3:]
        if result.returncode == 0 and code == b'200' and sha256(body).hexdigest() == expected:
            return
    raise ValueError('Unavailable or changed Pages file '+name)


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    import rc6_release
    rc6_release.build.require(rc6_release.current() == 'rc4', 'The live site is not RC.4 or its plain build')
    rows = rc6_release.rc4_inventory(Path('.work/SHA256SUMS').read_text(),
                                     rc6_release.home()).splitlines()
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(check, rows))
    print('Verified', len(rows), 'hosted files')
