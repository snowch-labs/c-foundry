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
  assert.equal(build.release(JSON.stringify({ ...manifest, tag: 'v0.1.0-rc.12' })).label, 'RC.12');
  const cases = [
    [null, /not an object/],
    [[manifest], /not an object/],
    [{ ...manifest, course: { repository: 'snowch-labs/other' } }, /Not a C Foundry release/],
    [{ ...manifest, tag: ['v0.1.0-rc.7'] }, /tag is not a string/],
    [{ ...manifest, tag: 'v0.1.0-rc.7"' }, /Unexpected release tag/],
    [{ ...manifest, tag: 'latest' }, /Unexpected release tag/],
    // Labels must name one release: other series, leading zeros and RC.4 to RC.6 are refused.
    [{ ...manifest, tag: 'v0.2.0-rc.7' }, /Unexpected release tag/],
    [{ ...manifest, tag: 'v1.1.0-rc.7' }, /Unexpected release tag/],
    [{ ...manifest, tag: 'v0.1.0-rc.07' }, /Unexpected release tag/],
    [{ ...manifest, tag: 'v0.1.0-rc.6' }, /Unexpected release tag/],
    [{ ...manifest, tag: 'v0.1.0-rc.4' }, /Unexpected release tag/],
    [{ ...manifest, assets: { source: ['c-foundry-source.tar'] } }, /Source file name is not a string/],
    [{ ...manifest, assets: {} }, /Source file name is not a string/],
    [{ ...manifest, assets: { source: '../source.tar' } }, /Unexpected source file name/],
  ];
  for (const [bad, message] of cases)
    assert.throws(() => build.release(JSON.stringify(bad)), message, JSON.stringify(bad));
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
    // The v0.1 assembly ships only course revisions from before the runtime switch.
    // fixtures/pre-switch holds the home page and its lesson module from the last one.
    const site = path.join(here, 'fixtures/pre-switch/');
    const html = fs.readFileSync(site + 'index.html', 'utf8');
    const notice = Buffer.from('<h1>Runtime</h1>');
    const shipped = (files, name) => files.get(name).toString();
    const base = new Map([
      ['/c-foundry/index.html', Buffer.from(html)],
      [lesson, fs.readFileSync(site + 'lesson.mjs')],
      [prefix + 'index.html', notice],
      [prefix + 'SHA256SUMS', Buffer.from(sha(notice) + '  index.html\n')],
      [prefix + 'install.mjs', Buffer.from('capture only')],
      ['/blank', Buffer.from('capture only')],
    ]);
    const reviewed = new Map([['index.html', sha(html)], ['chapters/first-program/lesson.mjs', sha(base.get(lesson))]]);
    const info = { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar' };
    const input = { files: base, prefix, lesson, image: {} };
    const { files } = build.assemble(input, info, reviewed);
    assert.equal(files.get('/c-foundry/linux/release.mjs').toString(),
      'export const tag="v0.1.0-rc.7",label="RC.7",source="c-foundry-source.tar",supplement=' +
      JSON.stringify({ bytes: 10, sha256: sha('supplement') }) + ';\n');
    assert.equal(shipped(files, '/c-foundry/review/source-supplement.tar'), 'supplement');
    assert.ok(!files.has('/c-foundry/review/rc6-source.tar'));
    // C Foundry and shared both need the versioned source URL in the notices page.
    assert.ok(shipped(files, prefix + 'index.html').includes(
      'https://github.com/snowch-labs/course-and-lab-shared/releases/download/v0.1.0-rc.7/c-foundry-source.tar'));
    assert.ok(shipped(files, prefix + 'index.html').includes('download/v0.1.0-rc.7/c-foundry-source.tar">Complete RC.7'));
    assert.ok(!files.has('/blank') && !files.has(prefix + 'install.mjs'));
    // The home page ships as reviewed, apart from its release source element, which now
    // links the bundle's own source with size and SHA-256.
    const home = shipped(files, '/c-foundry/index.html');
    const start = html.indexOf(build.SOURCES), end = html.indexOf('</div>', start) + '</div>'.length;
    assert.ok(start > 0 && home.startsWith(html.slice(0, start)) && home.endsWith(html.slice(end)));
    const filled = home.slice(start, home.length - (html.length - end));
    assert.ok(filled.startsWith('<div id="release-sources">\n') && !filled.includes('hidden'));
    assert.ok(filled.includes('<a href="review/source-supplement.tar" download><span class="release-label">RC.7</span>' +
      ' source supplement (tar)</a>, in this offline copy, 10 bytes. SHA-256 <code>' + sha('supplement') + '</code>'));
    assert.ok(filled.includes('href="https://github.com/snowch-labs/course-and-lab-shared/releases/tag/v0.1.0-rc.7"'));
    // Hooks are checked on the bytes that ship, with the reviewed pins changed to match.
    const page = (text) => {
      const changed = new Map(base).set('/c-foundry/index.html', Buffer.from(text));
      return () => build.assemble({ ...input, files: changed }, info, new Map(reviewed).set('index.html', sha(text)));
    };
    for (const hook of [' id="release-page"', 'href="linux/site/index.html"', 'Use trusted code only',
      'Keep secrets out of the guest', 'href="review/source-supplement.tar" download'])
      assert.throws(page(html.replaceAll(hook, '')), new RegExp('lacks ' + hook.trim().replace(/[.]/g, '\\.')));
    const code = (text, message) => {
      const changed = new Map(base).set(lesson, Buffer.from(text));
      assert.throws(() => build.assemble({ ...input, files: changed }, info,
        new Map(reviewed).set('chapters/first-program/lesson.mjs', sha(text))), message);
    };
    const original = base.get(lesson).toString();
    code('no release module', /does not load linux\/release.mjs/);
    code(original.replace("'./review/source-supplement.tar'", "'./review/rc6-source.tar'"), /does not check the supplement/);
    // The notices page must keep the versioned source link.
    const broken = new Map(base).set(prefix + 'index.html', Buffer.from('<p>no heading</p>'))
      .set(prefix + 'SHA256SUMS', Buffer.from(sha('<p>no heading</p>') + '  index.html\n'));
    assert.throws(() => build.assemble({ ...input, files: broken }, info, reviewed));
    const extra = new Map(base).set('/c-foundry/notes.html', Buffer.from('x'));
    assert.throws(() => build.assemble({ ...input, files: extra }, info, reviewed), /Unreviewed course file/);
    // The course after the switch builds through the pinned runtime. Its home page
    // has no snapshot checkbox and its lesson does not load linux/release.mjs.
    const now = path.join(here, '../../site/');
    const current = new Map(base).set('/c-foundry/index.html', fs.readFileSync(now + 'index.html'))
      .set(lesson, fs.readFileSync(now + 'chapters/first-program/lesson.mjs'));
    const pinsNow = new Map([['index.html', sha(current.get('/c-foundry/index.html'))], ['chapters/first-program/lesson.mjs', sha(current.get(lesson))]]);
    assert.throws(() => build.assemble({ ...input, files: current }, info, pinsNow), /Lesson page lacks id="prepared"/);
  } finally {
    process.env = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the offline fill changes only the release source element of every lesson page', () => {
  const info = { tag: 'v0.1.0-rc.12', label: 'RC.12', source: 'c-foundry-source.tar' };
  const supplement = { bytes: 2181120, sha256: 'a'.repeat(64) };
  const page = (up) => Buffer.from('<main>x</main><footer>' + build.SOURCES +
    '<p><a href="' + up + 'review/source-supplement.tar">s</a></p></div><p>after</p></footer>');
  const files = new Map([['/c-foundry/index.html', page('')],
    ['/c-foundry/chapters/one/lesson-2/index.html', page('../../../')],
    ['/c-foundry/course.css', Buffer.from('css')]]);
  const reviewed = new Map([...files].map(([key, data]) => [key.slice('/c-foundry/'.length), sha(data)]));
  build.fillOffline(files, info, supplement, reviewed);
  const deep = files.get('/c-foundry/chapters/one/lesson-2/index.html').toString();
  assert.ok(deep.startsWith('<main>x</main><footer><div id="release-sources">\n') && deep.endsWith('</div><p>after</p></footer>'));
  assert.ok(deep.includes('href="../../../review/source-supplement.tar" download'));
  assert.ok(deep.includes('2,181,120 bytes (2.2 MB). SHA-256 <code>' + 'a'.repeat(64) + '</code>'));
  assert.ok(deep.includes('href="../../../review/index.html"'));
  assert.ok(files.get('/c-foundry/index.html').toString().includes('href="review/source-supplement.tar" download'));
  assert.equal(files.get('/c-foundry/course.css').toString(), 'css');
  for (const bad of ['<main>no element</main>', build.SOURCES + '</div>' + build.SOURCES + '</div>',
    build.SOURCES + '<div>nested</div></div>']) {
    const one = new Map([['/c-foundry/index.html', Buffer.from(bad)]]);
    assert.throws(() => build.fillOffline(one, info, supplement, new Map([['index.html', sha(bad)]])),
      /No single release source element in index.html/);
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
