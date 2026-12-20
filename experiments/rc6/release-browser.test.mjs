// The live release check parses linux/release.mjs. It never runs it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { parse } = require('../../tests/release-browser.cjs');
const digest = 'a'.repeat(64);

// The same expression experiments/rc6/static/build.cjs uses.
const write = (info, supplement) =>
  'export const tag=' + JSON.stringify(info.tag) + ',label=' + JSON.stringify(info.label) +
  ',source=' + JSON.stringify(info.source) + ',supplement=' + JSON.stringify(supplement) + ';\n';
const good = write({ tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar' },
  { bytes: 10, sha256: digest });

test('the release builder still writes release.mjs with this expression', () => {
  const builder = readFileSync(new URL('static/build.cjs', import.meta.url), 'utf8');
  assert.ok(builder.includes(
    "'export const tag=' + JSON.stringify(info.tag) + ',label=' + JSON.stringify(info.label) +\n" +
    "        ',source=' + JSON.stringify(info.source) + ',supplement=' + JSON.stringify(supplement) + ';\\n',"));
});

test('a file in the builder form is read without running it', () => {
  assert.deepEqual(parse(good), { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar',
    supplement: { bytes: 10, sha256: digest } });
  assert.deepEqual(parse(write({ tag: 'v0.1.0-rc.1234', label: 'RC.1234', source: 'a.tar' },
    { bytes: 9007199254740991, sha256: digest })).supplement.bytes, 9007199254740991);
});

test('anything else is refused', () => {
  const info = { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar' };
  const extra = { bytes: 10, sha256: digest };
  for (const text of [
    '',
    good.trimEnd(),
    good + '\n',
    good.replace('\n', '\r\n'),
    ' ' + good,
    good.replace(';\n', ';alert(1);\n'),
    good + 'alert(1);\n',
    good.replace('export const tag=', 'export const tag = '),
    good.replace('export const', 'export let'),
    write({ ...info, label: 'RC.8' }, extra),
    write({ ...info, label: 'RC.07' }, extra),
    write({ ...info, label: '<b>RC.7</b>' }, extra),
    write({ ...info, tag: 'v0.1.0-rc.07', label: 'RC.07' }, extra),
    write({ ...info, tag: 'v0.2.0-rc.7' }, extra),
    write({ ...info, tag: 'v0.1.0-rc.12345', label: 'RC.12345' }, extra),
    write({ ...info, source: '../c-foundry-source.tar' }, extra),
    write({ ...info, source: 'C-foundry-source.tar' }, extra),
    write({ ...info, source: 'c-foundry-source.tar.gz' }, extra),
    write({ ...info, source: 'c-foundry/source.tar' }, extra),
    write(info, { bytes: 0, sha256: digest }),
    write(info, { bytes: '10', sha256: digest }),
    write(info, { bytes: 9007199254740993, sha256: digest }),
    write(info, { bytes: 10, sha256: digest.toUpperCase() }),
    write(info, { bytes: 10, sha256: digest.slice(1) }),
    write(info, { sha256: digest, bytes: 10 }),
    write(info, { bytes: 10, sha256: digest, more: 1 }),
    good.replace('"bytes":10', '"bytes":010'),
    good.replace('"bytes":10', '"bytes":1e1'),
  ]) assert.throws(() => parse(text), /not in the form|too large/, JSON.stringify(text));
});
