"""Summarise fresh-browser trials. Keep failures in hit-rate denominators."""
import json
from statistics import median
import sys

rows = [json.loads(line) for line in open(sys.argv[1]) if line.strip()]
modes = ['live', 'rc4', 'tinyboot', 'cold', 'warm', 'packed', 'tiny', 'primed', 'eager', 'staged', 'raw', 'stdin',
         'parallel', 'compact', 'combined', 'ping', 'batch']
groups = {key: [row for row in rows if row.get('mode') == key] for key in modes}


def metric(items, field='first'):
    return median(r[field] for r in items if 'error' not in r)


ref = metric(groups['rc4'])
print('| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |')
print('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for mode, group in groups.items():
    ok = [r for r in group if 'error' not in r]
    if not ok:
        if group:
            print(f'| {mode} | 0/{len(group)} |')
        continue
    times = [r['first'] for r in ok]
    saved = '—' if mode == 'live' else f'{1-median(times)/ref:+.1%}'
    print(f'| {mode} | {len(ok)}/{len(group)} | {median(times)/1000:.2f} | '
          f'{min(times)/1000:.2f}–{max(times)/1000:.2f} | {saved} | '
          f'{sum(t < 5000 for t in times)}/{len(group)} | {metric(ok,"nav")/1000:.2f} | '
          f'{sum(r["nav"] < 5000 for r in ok)}/{len(group)} | '
          f'{metric(ok,"repeat")/1000:.3f} | {sum(r["repeat"] < 500 for r in ok)}/{len(group)} | '
          f'{metric(ok,"bytes")/1e6:.2f} |')

print('\nMatched blocks compare the median in each block. Positive values mean less waiting.\n')
print('| From | To | Median saved (s) | Faster blocks |')
print('|---|---|---:|---:|')
for a,b in [('rc4','tinyboot'), ('rc4','cold'), ('cold','warm'), ('warm','packed'),
            ('tinyboot','tiny'), ('tiny','primed'), ('eager','primed'), ('primed','staged'),
            ('staged','raw'), ('rc4','staged'), ('rc4','raw'), ('staged','stdin'), ('rc4','stdin'),
            ('stdin','parallel'), ('stdin','compact'), ('compact','combined'),
            ('parallel','combined'), ('stdin','combined'), ('combined','ping'),
            ('ping','batch'), ('combined','batch'), ('compact','batch'), ('rc4','batch')]:
    pairs = []
    for block in sorted(set(r['block'] for r in rows)):
        x,y = [[r for r in groups[k] if r['block']==block and 'error' not in r] for k in (a,b)]
        if x and y:
            pairs.append(metric(x)-metric(y))
    if pairs:
        print(f'| {a} | {b} | {median(pairs)/1000:+.3f} | {sum(d>0 for d in pairs)}/{len(pairs)} |')

for name in ('cold','warm','tiny','primed','staged'):
    captures = [item for item in rows if item.get('capture')==name]
    if captures:
        print(f'\n{name} preparation · {len(captures)} captures, {metric(captures,"ms")/1000:.2f} s median, '
              f'{metric(captures,"raw")/1e6:.2f} MB raw, {metric(captures,"gzip")/1e6:.2f} MB gzip.')
for row in rows:
    if 'error' in row:
        print(f"\nFailure · block {row['block']}, {row['mode']} · {row['error']}")
