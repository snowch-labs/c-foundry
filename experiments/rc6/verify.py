"""Check that the recorded campaigns are complete, including fault trials."""
from collections import Counter
import json
from pathlib import Path

ROOT = Path(__file__).parent / 'results'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(name, blocks, modes, captures, checks):
    lines = (ROOT / (name + '.jsonl')).read_text().splitlines()
    data = [json.loads(line) for line in lines]
    require({r['block'] for r in data} == set(range(1, blocks + 1)), name)
    for block in range(1, blocks + 1):
        rows = [r for r in data if r['block'] == block]
        expected = modes.split()
        if name == 'desktop' and block % 2:
            expected.append('live')
        if block == blocks:
            expected.extend(checks.split())
        where = f'{name} block {block}'
        require(Counter(r['capture'] for r in rows if 'capture' in r)
                == Counter(captures.split()), where + ' captures')
        require(Counter(r['mode'] for r in rows if 'mode' in r)
                == Counter(expected), where + ' trials')
        for r in rows:
            require(r.get('network') == ('limited' if name.startswith('limited') else None), where)
            require('error' not in r, where + ' failed trial')
            if 'capture' in r:
                require(0 < r['gzip'] <= 32 * 1024**2 and 0 < r['raw'] <= 64 * 1024**2, where)
                continue
            kind = r['mode']
            require(0 < r['first'] <= r['nav'] and r['repeat'] > 0 and r['bytes'] > 0, where)
            marks = r['marks']
            if kind in ('broken', 'badkey'):
                require('fallback' in marks and 'restored' not in marks and r['packs'] == 5, where)
            elif kind in ('rc4', 'live', 'tinyboot'):
                require(not marks and r['packs'] == (1 if kind == 'tinyboot' else 5), where)
            else:
                require(0 < marks['loaded'] <= marks['fresh'] <= marks['restored'] <= r['first'], where)
                require('fallback' not in marks and 'gcc-fallback' not in marks, where)
                require(r['packs'] == (4 if kind in ('cold', 'warm', 'eager') else 0), where)
    print(name, len(data), 'records verified')


if __name__ == '__main__':
    verify('desktop', 5, 'rc4 tinyboot cold warm packed tiny primed eager' + ' staged raw' * 4,
           'cold warm tiny primed staged', 'check broken badkey')
    verify('limited', 3, 'rc4 staged raw', 'staged', '')
    verify('stdin', 3, 'rc4 staged stdin', 'staged', 'stdincheck')
    verify('limited-stdin', 3, 'rc4 staged stdin', 'staged', 'stdincheck')
