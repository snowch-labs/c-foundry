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
            if name == 'limited-compat':
                delivery = r['delivery']
                require(delivery['disks'] == {
                    'count': 934,
                    'sha256': '20ba61bb7bff916f61583bb45565711d731f3f44cb5596bfb36b2d2ddda580b6',
                }, where + ' disk inventory')
                require(delivery['omitted'] == 140 and delivery['omittedBytes'] == 36487168, where)
                require(bool(delivery['required']) == (kind == 'batch'), where + ' fixture reads')
                require(r['compat']['fallback'] == int(kind == 'batch'), where + ' GCC handoff')
                require(all(r['compat'][k] > 0 for k in ('west', 'file', 'fixed')), where)
            if name in ('limited-gzip', 'limited-compat') and kind == 'rc4':
                files = {file: size for file, _, _, size in r['transfer']}
                require(set(files) == {'libv86.mjs', 'v86.wasm'}, where + ' RC.4 files')
                require(all(0 < size < 1000000 for size in files.values()), where + ' RC.4 gzip')
            if name in ('limited-transfer', 'limited-probe', 'limited-gzip', 'limited-compat') and kind not in (
                    'rc4', 'stdin', 'corrupt'):
                files = {file: (start, end, size) for file, start, end, size in r['transfer']}
                start, end, _ = files['prepared.gz']
                for asset in ('libv86.mjs', 'v86.wasm'):
                    first, last, size = files[asset]
                    overlap = max(first, start) < min(last, end)
                    require(overlap == (kind != 'compact'), where + ' overlap')
                    require((0 < size < 1000000) == (kind != 'parallel'), where + ' compression')
            if kind in ('broken', 'badkey', 'corrupt'):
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

    verify('limited-transfer', 3, 'rc4 stdin parallel compact combined', 'staged', 'corrupt')
    verify('limited-probe', 3, 'rc4 combined ping batch', 'staged', 'batchcheck')
    verify('limited-gzip', 3, 'rc4 compact combined batch', 'staged', '')
    verify('limited-compat', 2, 'rc4 batch', 'staged', '')
