// The guest build ships reviewed lessons unchanged and runs only on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const build = require('./static/build.cjs');
const sha = (data) => createHash('sha256').update(data).digest('hex');

test('the shared manifest names the release', () => {
  const manifest = {
    tag: 'v0.1.0-rc.7',
    course: { repository: 'snowch-labs/c-foundry', revision: '0'.repeat(40) },
    assets: { source: 'c-foundry-source.tar', offline: 'c-foundry-offline.tar' },
  };
  assert.deepEqual(build.release(JSON.stringify(manifest)),
    { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar' });
  for (const bad of [
    null,
    { ...manifest, tag: 'v0.1.0-rc.7"' },
    { ...manifest, tag: 'latest' },
    { ...manifest, course: { repository: 'snowch-labs/other' } },
    { ...manifest, assets: { source: '../source.tar' } },
  ])
    assert.throws(() => build.release(JSON.stringify(bad)));
});

test('reviewed lesson files ship unchanged and nothing else is added beside them', () => {
  const page = Buffer.from('page');
  const reviewed = new Map([['index.html', sha(page)]]);
  const files = new Map([
    ['/c-foundry/index.html', page],
    ['/c-foundry/linux/release.mjs', Buffer.from('module')],
    ['/c-foundry/review/index.html', Buffer.from('notices')],
  ]);
  build.checkCourse(files, reviewed);
  const variant = (key, value) => {
    const copy = new Map(files);
    if (value) copy.set(key, value);
    else copy.delete(key);
    return copy;
  };
  assert.throws(() => build.checkCourse(variant('/c-foundry/index.html', Buffer.from('x')), reviewed),
    /Changed lesson file index.html/);
  assert.throws(() => build.checkCourse(variant('/c-foundry/index.html'), reviewed), /Missing lesson/);
  assert.throws(() => build.checkCourse(variant('/c-foundry/notes.html', page), reviewed), /Unreviewed/);
  assert.throws(() => build.checkCourse(variant('/blank', page), reviewed), /Outside/);
});

test('assembly adds the release module and keeps the reviewed lesson', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'assemble-'));
  const saved = { ...process.env };
  try {
    const put = (name, data, mode) => {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), data, { mode });
    };
    put('shared/platform/experiments/rc6/static.cjs',
      'module.exports.stage = (files, prefix) => { files.set(prefix + "prepared.gz", Buffer.from("state"));' +
      ' return { descriptor: { sha256: "0" }, disks: {} }; };\n');
    put('bin/python3', '#!/bin/sh\nprintf supplement\n', 0o755);
    put('tools/src/debian/copyright', 'tinycc');
    put('tools/musl-1.2.3/COPYRIGHT', 'musl');
    Object.assign(process.env, { SHARED: path.join(root, 'shared'), TCC: path.join(root, 'tools/src'),
      PATH: path.join(root, 'bin') + path.delimiter + process.env.PATH });
    const prefix = '/c-foundry/linux/site/';
    const lesson = '/c-foundry/chapters/first-program/lesson.mjs';
    const site = path.join(here, '../../site/');
    const html = fs.readFileSync(site + 'index.html', 'utf8');
    const notice = Buffer.from('<h1>Runtime</h1>');
    const base = new Map([
      ['/c-foundry/index.html', Buffer.from(html)],
      [lesson, fs.readFileSync(site + 'chapters/first-program/lesson.mjs')],
      [prefix + 'index.html', notice],
      [prefix + 'SHA256SUMS', Buffer.from(sha(notice) + '  index.html\n')],
      [prefix + 'install.mjs', Buffer.from('capture only')],
      ['/blank', Buffer.from('capture only')],
    ]);
    const reviewed = new Map([['index.html', sha(html)], ['chapters/first-program/lesson.mjs', sha(base.get(lesson))]]);
    const info = { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar' };
    const input = { files: base, prefix, lesson, html, image: {} };
    const { files } = build.assemble(input, info, reviewed);
    assert.equal(files.get('/c-foundry/linux/release.mjs').toString(),
      'export const tag="v0.1.0-rc.7",label="RC.7",source="c-foundry-source.tar",supplement=' +
      JSON.stringify({ bytes: 10, sha256: sha('supplement') }) + ';\n');
    assert.equal(files.get('/c-foundry/review/rc6-source.tar').toString(), 'supplement');
    assert.ok(files.get(prefix + 'index.html').includes('download/v0.1.0-rc.7/c-foundry-source.tar">Complete RC.7'));
    assert.ok(!files.has('/blank') && !files.has(prefix + 'install.mjs'));
    assert.throws(() => build.assemble({ ...input, html: html.replace(' id="release-page"', '') }, info, reviewed),
      /lacks id="release-page"/);
    const old = new Map(base).set(lesson, Buffer.from('no release module'));
    assert.throws(() => build.assemble({ ...input, files: old }, info,
      new Map(reviewed).set('chapters/first-program/lesson.mjs', sha('no release module'))));
    const extra = new Map(base).set('/c-foundry/notes.html', Buffer.from('x'));
    assert.throws(() => build.assemble({ ...input, files: extra }, info, reviewed), /Unreviewed course file/);
  } finally {
    process.env = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Run bench.cjs with stand-ins for the browser, the shared fixture and build.py.
function bench({ lesson = 'reviewed lesson', sealed = 0 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-pins-'));
  try {
    const put = (name, data) => {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), data);
    };
    put('modules/playwright/index.js', 'module.exports = { chromium: {} };\n');
    put('shared/platform/experiments/rc6/fixture.cjs',
      'module.exports = { fixture: () => ({ modules: new Map(), seal() {} }),' +
      ' complete() {}, auditDisks: () => ({}) };\n');
    put('helper', 'helper');
    const site = {
      'index.html': 'page',
      'chapters/first-program/lesson.mjs': lesson,
      'linux/site/profiles.mjs': 'profiles',
      'linux/site/c-dev.json': '{}',
      'linux/site/libv86.mjs': 'v86',
      'linux/site/v86.wasm': 'wasm',
    };
    for (const [name, data] of Object.entries(site)) put('course/.work/web/c-foundry/' + name, data);
    put('course/.work/SHA256SUMS',
      Object.entries(site).map(([name, data]) => sha(data) + '  ' + name + '\n').join(''));
    put('course/course.sha256', sha('page') + '  index.html\n' +
      sha('reviewed lesson') + '  chapters/first-program/lesson.mjs\n');
    put('course/build.py', `import sys\nsys.exit(${sealed} if sys.argv[1:] == ['sealed'] else 9)\n`);
    return spawnSync(process.execPath, [path.join(here, 'bench.cjs')], {
      cwd: path.join(root, 'course'),
      encoding: 'utf8',
      env: { ...process.env, NODE_PATH: path.join(root, 'modules'), SHARED: path.join(root, 'shared'),
        HELPER: path.join(root, 'helper') },
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('the benchmark runs only on the reviewed and sealed course', () => {
  const good = bench();
  assert.equal(good.status, 0, good.stderr);
  const changed = bench({ lesson: 'edited lesson' });
  assert.notEqual(changed.status, 0);
  assert.match(changed.stderr, /Unreviewed lesson/);
  const unsealed = bench({ sealed: 1 });
  assert.notEqual(unsealed.status, 0);
  assert.match(unsealed.stderr, /build\.py sealed/);
});
