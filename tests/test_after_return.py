"""A line that never runs does not meet a rule (CDG-196, issue 148).

For every page with a check that needs a line (a source rule or a changed-value
re-run): every lesson's Fix this code step, every chapter task and every Write it
yourself page. Each right program and each program as given is changed in two ways,
one line at a time: the line is taken out, or it is moved below the last return of
its function, where it never runs. Where the page's own check (fixVerdict in
site/chapters/messages.mjs) refuses the program without the line, it must refuse the
moved one too. The check sees a run that went right, so no program is built: a
moved line changes no output, and this test is about what the page reads in the source.
"""
import html
import json
from pathlib import Path
import re
import shutil
import subprocess
import unittest

from test_pilot import fix_spec as lesson_spec
from test_typed_input import fix_spec as typed_spec, task_spec, page

ROOT = Path(__file__).resolve().parent.parent
FIX = json.loads((ROOT/'tests/fix-steps.json').read_text())['lessons']
TYPED = json.loads((ROOT/'tests/typed-steps.json').read_text())

# The page's check for a run that went right: what the runner would report, with the
# re-run missing where its lines are not in the program (site/machine.mjs), or stand
# only where they never run, where the page sends no re-run (variantRequest in pilot.mjs).
SCRIPT = r'''
import {fixVerdict, unreachedVariant} from './site/chapters/messages.mjs';
const cases = JSON.parse((await import('node:fs')).readFileSync(0, 'utf8'));
const found = (pattern, source) => new RegExp(pattern).test(source);
console.log(JSON.stringify(cases.map(({spec, source}) => {
  const ok = {compile: {status: 0, err: ''}, source, warnings: ''};
  if (spec.inputs)
    return !fixVerdict({...ok, results: spec.inputs.map(set => ({turns: set.turns, state: 'exit', status: 0, err: ''}))}, spec).pass;
  const {variant} = spec;
  const missing = variant && (!found(variant.pattern, source) || variant.also && !found(variant.also.pattern, source) ||
    unreachedVariant(variant, source));
  return !fixVerdict({...ok, run: {status: 0, out: spec.target + '\n', err: ''},
    variant: variant && (missing ? {missing: true} : {compile: {status: 0, err: ''}, run: {status: 0, out: variant.target + '\n', err: ''}})}, spec).pass;
})));
'''


def refused(cases, piece=2000):
    """In pieces: Node reads each as one text, and that has a largest length."""
    found = []
    for start in range(0, len(cases), piece):
        reply = subprocess.run([shutil.which('node'), '--input-type=module', '-e', SCRIPT], cwd=ROOT, capture_output=True,
                               text=True, input=json.dumps(cases[start:start + piece]), timeout=120)
        if reply.returncode:
            raise AssertionError(reply.stderr)
        found += json.loads(reply.stdout)
    return found


def edited(source, replace):
    for old, new in replace:
        source = source.replace(old, new)
    return source


def target_spec(text):
    """A chapter task or Write it yourself page without typed input: its target, and its re-run if it has one."""
    attr = lambda name: html.unescape(re.search(rf'<article [^>]*{name}="([^"]*)"', text)[1])
    pre = lambda name: html.unescape(re.search(rf'<pre {name}[^>]*>(.*?)</pre>', text, re.S)[1])
    variant = None
    if 'data-variant-pattern=' in text:
        variant = {'pattern': attr('data-variant-pattern'), 'replacement': attr('data-variant-replacement'),
                   'also': None, 'target': pre('data-variant-target')}
    return {'target': pre('data-target'), 'variant': variant, 'hints': [],
            'faulty': html.unescape(re.search(r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>', text, re.S)[1])}


def answer(text, spec):
    """The answer the page offers: the whole program, or lines put in place of the given ones."""
    lines, code = re.search(r'<template data-answer data-answer-lines="([\d-]+|all)">.*?<pre class="code-block">(.*?)</pre>',
                            text, re.S).groups()
    code = html.unescape(code)
    if lines == 'all':
        return code + '\n'
    source = spec['faulty'].split('\n')
    first, last = [int(line) for line in (lines.split('-') * 2)[:2]]
    source[first - 1:last] = code.split('\n')
    return '\n'.join(source)


def pages():
    """Every page with a check, its spec and its programs: the program as given and the right ones."""
    for step in FIX:
        spec = lesson_spec(step['lesson'])
        yield step['lesson'], spec, [spec['faulty'], *(edited(spec['faulty'], fix['replace']) for fix in step['fixes'])]
    for step in TYPED['lessons']:
        spec, _ = typed_spec(page(step['lesson']))
        yield step['lesson'], spec, [spec['faulty'], *(edited(spec['faulty'], fix['replace']) for fix in step['fixes'])]
    for task in TYPED['tasks'] + TYPED['writes']:
        spec, _ = task_spec(page(task['lesson']))
        yield task['lesson'], spec, [spec['faulty'], *task['solutions']]
    for path in sorted((ROOT/'site/chapters').glob('*/*/index.html')):
        text = path.read_text()
        if path.parent.name in ('task', 'write') and 'data-task-inputs' not in text:
            spec = target_spec(text)
            yield f'{path.parent.parent.name}-{path.parent.name}', spec, [spec['faulty'], answer(text, spec)]


def code_depths(source):
    """The brace depth at the start of each line, outside comments and quotes."""
    depth, depths = 0, []
    plain = re.sub(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'', lambda m: re.sub(r'[^\n]', ' ', m[0]), source, flags=re.S)
    for line in plain.split('\n'):
        depths.append(depth)
        depth += line.count('{') - line.count('}')
    return depths


def moves(source):
    """Each line that is one whole statement in a function, and the program with that line
    taken out and with it moved below the last return of its function."""
    lines, depths = source.split('\n'), code_depths(source)
    for at, line in enumerate(lines):
        # A whole statement: one line, after the end of another (or a brace or a label).
        before = next((item.strip() for item in reversed(lines[:at]) if item.strip()), '')
        if depths[at] < 1 or not line.strip().endswith(';') or not before.endswith((';', '{', '}', ':')) or \
                re.match(r'\s*(return|for|if|while|else|do|switch)\b|\s*[}#]', line):
            continue
        # The function: from the line that opens it at depth 0 to the line that closes it.
        start = max(i for i in range(at + 1) if depths[i] == 0)
        end = next((i for i in range(at + 1, len(lines)) if depths[i] == 0), len(lines))
        returns = [i for i in range(start + 1, end) if depths[i] == 1 and re.match(r'\s*return\b[^;]*;\s*$', lines[i])]
        if not returns or returns[-1] < at:
            continue
        without = lines[:at] + lines[at + 1:]
        place = returns[-1]
        moved = without[:place] + [line] + without[place:]
        yield at + 1, line.strip(), '\n'.join(without), '\n'.join(moved)


def survivors():
    """The moves that the page passes although it refuses the program without the line."""
    cases, names = [], []
    for name, spec, programs in pages():
        for index, program in enumerate(programs):
            for number, line, without, moved in moves(program):
                cases += [{'spec': spec, 'source': without}, {'spec': spec, 'source': moved}]
                names.append((name, 'as given' if index == 0 else f'right program {index}', number, line))
    verdicts = refused(cases)
    return [found for found, gone, after in zip(names, verdicts[::2], verdicts[1::2], strict=True) if gone and not after]


@unittest.skipUnless(shutil.which('node'), 'Node.js is unavailable')
class AfterReturn(unittest.TestCase):
    def test_a_line_after_return_counts_as_no_line(self):
        found = survivors()
        self.assertEqual(found, [], '\n'.join(f'{name} ({kind}), line {number}: {line}' for name, kind, number, line in found))

    def test_the_sweep_reaches_every_page_with_a_check(self):
        """Every lesson, task and Write it yourself page is in the sweep, and the projects have no such check."""
        names = {name for name, _, _ in pages()}
        for path in (ROOT/'site/chapters').glob('*/*/index.html'):
            text = path.read_text()
            if 'data-fix' in text or path.parent.name in ('task', 'write'):
                self.assertIn(re.search(r'data-lesson="([^"]+)"', text)[1], names, path)
        for path in (ROOT/'site/projects').glob('*/index.html'):
            self.assertNotRegex(path.read_text(), r'data-phase="source"|data-variant-pattern')

    def test_the_page_says_why(self):
        """The unfixed program of functions 7 with its failing check moved below return 0: the
        page sends no re-run, and its check names the return before the hint."""
        spec = lesson_spec('functions-7')
        source = spec['faulty'].replace('    assert(boxes(12) == 2);\n', '').replace('    return 0;\n}', '    return 0;\n    assert(boxes(12) == 2);\n}')
        script = ("import {fixVerdict, unreachedVariant, neverRuns} from './site/chapters/messages.mjs';"
                  "const {spec, source} = JSON.parse((await import('node:fs')).readFileSync(0, 'utf8'));"
                  "const ok = {status: 0, err: ''};"
                  "const verdict = fixVerdict({compile: ok, run: {...ok, out: spec.target + '\\n'}, variant: {missing: true}, source}, spec);"
                  "console.log(JSON.stringify([verdict.phase, verdict.after, unreachedVariant(spec.variant, source), neverRuns(verdict.after)]));")
        reply = subprocess.run([shutil.which('node'), '--input-type=module', '-e', script], cwd=ROOT, capture_output=True,
                               text=True, input=json.dumps({'spec': spec, 'source': source}), timeout=30, check=True)
        self.assertEqual(json.loads(reply.stdout), ['variant-missing', 'return', {'word': 'return'},
                                                    'A line after return never runs, so the page does not count it.'])

    def test_what_runs(self):
        """The part of a program that runs: an early return in braces or under an if ends
        nothing after them; a label lets the program in again."""
        script = ("import {deadCode} from './site/chapters/messages.mjs';"
                  "const input = JSON.parse((await import('node:fs')).readFileSync(0, 'utf8'));"
                  "console.log(JSON.stringify(input.map(source => deadCode(source))));")
        programs = [
            'int main(void) {\n    if (p == NULL) {\n        return 1;\n    }\n    free(p);\n    return 0;\n}\n',
            'int main(void) {\n    if (p == NULL) return 1;\n    free(p);\n    return 0;\n}\n',
            'int main(void) {\n    return 0;\n    free(p);\n}\n',
            'int f(int x) {\n    switch (x) {\n    case 1:\n        return 2;\n        x++;\n    case 2:\n        x--;\n    }\n    exit(0);\n    puts("}");\n}\n',
            'void f(void) {\n    for (;;) {\n        break;\n        g();\n    }\n    h();\n}\n',
            '#file a.c\nint f(void) { return 1; } // a note\n#file b.c\nint g(void) { return 2; }\n',
            # The : of a ?: is not a label, so exit after it ends nothing.
            'int main(void) {\n    a != NULL ? (void)0 : exit(1);\n    free(a);\n    return 0;\n}\n',
            # goto can jump to a label in braces nested in a dead part.
            'int main(void) {\n    goto done;\n    g();\n    {\n    done:\n        free(a);\n    }\n    return 0;\n}\n',
        ]
        reply = subprocess.run([shutil.which('node'), '--input-type=module', '-e', script], cwd=ROOT, capture_output=True,
                               text=True, input=json.dumps(programs), timeout=30, check=True)
        found = [(item['live'], item['word']) for item in json.loads(reply.stdout)]
        blank = lambda text, part: text.replace(part, ' ' * len(part))
        self.assertEqual(found, [
            (programs[0], ''), (programs[1], ''), (blank(programs[2], 'free(p);'), 'return'),
            (blank(blank(programs[3], 'x++;'), 'puts("}");'), 'return'),
            (blank(programs[4], 'g();'), 'break'), (programs[5], ''), (programs[6], ''),
            (programs[7].replace('g();\n    {', '    \n     '), 'goto')])


if __name__ == '__main__':
    unittest.main()
