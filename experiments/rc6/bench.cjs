const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { fixture, complete, auditDisks } = require(
  path.resolve(process.env.SHARED, 'platform/experiments/rc6/fixture.cjs'),
);
const web = '.work/web/';
const prefix = '/c-foundry/linux/site/';
const lesson = '/c-foundry/chapters/first-program/lesson.mjs';
const original = fs.readFileSync(web + lesson, 'utf8');
const sha = (x) => createHash('sha256').update(x).digest('hex');
// Run against exactly the reviewed course. The pins live in course.sha256 and
// build.py, and the guest has no git, so check the sealed site without it.
const reviewed = fs.readFileSync('course.sha256', 'utf8').split('\n');
assert.ok(reviewed.includes(sha(original) + '  chapters/first-program/lesson.mjs'), 'Unreviewed lesson');
require('node:child_process').execFileSync('python3', ['-B', 'build.py', 'sealed'], {
  stdio: ['ignore', 2, 2],
});
const { modules, seal } = fixture(
  fs.readFileSync(web + prefix + 'profiles.mjs'),
  fs.readFileSync(process.env.HELPER),
);
modules.set('start.mjs', fs.readFileSync(path.join(__dirname, 'start.mjs')));
modules.set('eligibility.mjs', fs.readFileSync(path.join(__dirname, 'eligibility.mjs')));
modules.set('install.mjs', fs.readFileSync(path.join(__dirname, 'install.mjs')));
const files = new Map();
const html = fs.readFileSync(web + 'c-foundry/index.html', 'utf8');
let block = 0;
const compressed = new Map();
for (const name of ['libv86.mjs', 'v86.wasm']) {
  const file = prefix + name;
  compressed.set(file, require('node:zlib').gzipSync(fs.readFileSync(web + file)));
}
let compress = false;
const record = (row) =>
  console.log(
    JSON.stringify({
      block,
      network: process.env.NETWORK === 'limited' ? 'limited' : undefined,
      ...row,
    }),
  );
for (const row of fs.readFileSync('.work/SHA256SUMS', 'utf8').trimEnd().split('\n')) {
  const [pin, name] = row.split('  ');
  const file = '/c-foundry/' + name;
  const data = fs.readFileSync(web + file);
  assert.equal(sha(data), pin);
  files.set(file, data);
}
const published = new Set(files.keys());
complete(files, prefix);
const disks = auditDisks(files, prefix, JSON.parse(files.get(prefix + 'c-dev.json')));
const missing = new Set([...files.keys()].filter((name) => !published.has(name)));
const head = '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz';
const state = new Map();
const adapter =
  original.slice(0, original.indexOf('  const {bootProfile}')) +
  "  const {launch}=await import('../../linux/site/start.mjs');\n  owner.guest=await launch(signal,error=>fail(owner,error));\n  signal.throwIfAborted();\n}\n" +
  original.slice(original.indexOf('// Keep source'));
// Keep the lesson's source gate. Request the known module graph together after it passes.
const batch = adapter.replace(
  "await import('../../linux/site/start.mjs')",
  "await Promise.all(['start','eligibility','runtime','trial','loader','profile-data','ping','session','profiles']" +
    ".map(name => import('../../linux/site/'+name+'.mjs'))).then(([start]) => start)",
);
assert.notEqual(batch, adapter);
let base;
async function browserRun(task) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    headless: true,
  });
  const timer = setTimeout(() => browser.close(), 90000);
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.on('pageerror', (e) => console.error(e.message));
    return await task(page);
  } finally {
    clearTimeout(timer);
    await browser.close();
  }
}
async function prepare(mode) {
  const before = performance.now();
  const data = await browserRun(async (page) => {
    await page.goto(base + 'blank');
    return page.evaluate(
      async ({ kind, tool, stagePin }) => {
        const { capture } = await import('./c-foundry/linux/site/runtime.mjs');
        return capture(
          './c-foundry/linux/site/',
          async (vm, guest) => {
            if (tool) {
              const { install } = await import('./c-foundry/linux/site/install.mjs');
              const { tinyCommand, tinyLibraries } = await import(
                './c-foundry/linux/site/eligibility.mjs'
              );
              await install(vm, tool);
              if (kind === 'tiny') return;
              const r = await guest.run(
                tinyCommand + ' -vv -o /tmp/check -' + tinyLibraries + ' && rm /tmp/check',
                '#include <stdio.h>\nint main(void){puts("preparation");return 0;}\n',
              );
              const trace = r.out + r.err;
              if (
                r.status ||
                r.expired ||
                /libtcc1/.test(trace) ||
                !trace.includes('libc.so.6') ||
                !trace.includes('/tmp/tiny/include/stdio.h') ||
                !trace.includes('crtn.o')
              )
                throw Error(JSON.stringify(r));
            }
            if (kind === 'warm') {
              await vm.prepareCompiler();
              const r = await guest.run(
                'gcc -x c -o /tmp/check - && rm /tmp/check',
                '#include <stdio.h>\nint main(void){puts("preparation");return 0;}\n',
              );
              if (r.status) throw Error(r.err);
            }
          },
          stagePin,
        );
      },
      {
        kind: mode,
        stagePin: mode === 'staged' ? sha(modules.get('session')) : null,
        tool: ['tiny', 'primed', 'staged'].includes(mode)
          ? require('./compiler.cjs').tiny(process.env.TCC)
          : null,
      },
    );
  });
  const sealed = seal(data);
  record({
    capture: mode,
    ms: Math.round(performance.now() - before),
    raw: sealed.spec.raw,
    gzip: sealed.spec.bytes,
  });
  state.set(mode, sealed);
}
async function trial(mode) {
  const ping = ['ping', 'batch', 'batchcheck'].includes(mode);
  const lessonCode =
    mode === 'rc4' || mode === 'live' ? original : mode.startsWith('batch') ? batch : adapter;
  compress =
    (mode === 'rc4' && process.env.RC4_GZIP === '1') ||
    ping ||
    ['compact', 'combined', 'corrupt'].includes(mode);
  const parallel = ping || ['parallel', 'combined', 'corrupt'].includes(mode);
  const key =
    {
      eager: 'primed',
      raw: 'staged',
      stdin: 'staged',
      parallel: 'staged',
      compact: 'staged',
      combined: 'staged',
      ping: 'staged',
      batch: 'staged',
      batchcheck: 'staged',
      corrupt: 'staged',
      stdincheck: 'staged',
      broken: 'staged',
      badkey: 'staged',
      check: 'staged',
      packed: 'warm',
    }[mode] || mode;
  const image = state.get(key);
  if (!['rc4', 'live', 'tinyboot'].includes(mode)) assert.ok(image, 'Capture ' + key + ' first');
  const options = {
    tiny: ['tiny', 'primed', 'staged'].includes(key),
    eager: ['eager', 'cold', 'warm'].includes(mode),
  };
  if (mode !== 'rc4' && (parallel || compress || mode === 'stdin' || mode === 'stdincheck'))
    options.stdin = true;
  if (mode === 'tinyboot') {
    const tool = Buffer.from(JSON.stringify(require('./compiler.cjs').tiny(process.env.TCC)));
    files.set(prefix + 'tools.json', tool);
    options.install = sha(tool);
    options.tiny = true;
  }
  let spec = null;
  if (image) {
    const raw = mode === 'raw';
    const body = raw ? image.raw : image.body;
    spec = {
      ...image.spec,
      staged: key === 'staged',
      encoding: raw ? 'raw' : 'gzip',
      sha256: sha(body),
      bytes: body.length,
    };
    if (ping) spec.ping = true;
    if (parallel) spec.parallel = true;
    if (mode === 'badkey') spec.machine += '-wrong';
    files.delete(prefix + 'prepared.gz');
    files.delete(prefix + 'prepared.bin');
    const served = Buffer.from(body);
    if (mode === 'broken' || mode === 'corrupt') served[0] ^= 1;
    files.set(prefix + (raw ? 'prepared.bin' : 'prepared.gz'), served);
  }
  files.set(
    '/c-foundry/index.html',
    Buffer.from(
      options.tiny
        ? html
            .replace('GCC compiles', 'TinyCC or GCC compiles')
            .replace('Code runs in a guest', 'This private test uses TinyCC with GCC fallback. Code runs in a guest')
        : html,
    ),
  );
  files.set(lesson, Buffer.from(lessonCode));
  files.set(
    prefix + 'trial.mjs',
    Buffer.from(
      'export const spec=' + JSON.stringify(spec) + ',options=' + JSON.stringify(options) + ';',
    ),
  );
  await browserRun(async (page) => {
    if (process.env.NETWORK === 'limited') {
      assert.notEqual(mode, 'live');
      const session = await page.context().newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 40,
        downloadThroughput: 12500000,
        uploadThroughput: 2500000,
      });
    }
    page.setDefaultTimeout(45000);
    const response = page.waitForResponse((r) => r.url().endsWith(lesson));
    await page.goto(mode === 'live' ? 'https://snowch-labs.github.io/c-foundry/' : base + 'c-foundry/');
    assert.equal(sha(await (await response).body()), sha(lessonCode));
    await page.waitForSelector('#build:enabled');
    const click = () =>
      page.evaluate(async () => {
        const button = document.querySelector('#build');
        const t = performance.now();
        if (button.disabled) throw Error('Build disabled');
        button.click();
        while (button.disabled) await new Promise((r) => setTimeout(r, 10));
        return [
          Math.round(performance.now() - t),
          document.querySelector('#output').textContent,
          Math.round(t),
        ];
      });
    const [first, out, at] = await click();
    const stats = await page.evaluate(() => ({
      nav: Math.round(performance.now()),
      bytes: performance.getEntriesByType('resource').reduce((n, e) => n + e.encodedBodySize, 0),
      packs: performance.getEntriesByType('resource').filter((e) => e.name.includes('/packs/')).length,
      marks: Object.fromEntries(
        performance.getEntriesByType('mark').map((e) => [e.name, Math.round(e.startTime)]),
      ),
    }));
    if (parallel || compress) {
      stats.transfer = await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter((e) => /\/(prepared\.gz|libv86\.mjs|v86\.wasm)$/.test(e.name))
          .map((e) => [
            e.name.split('/').pop(),
            Math.round(e.startTime),
            Math.round(e.responseEnd),
            e.encodedBodySize,
          ]),
      );
    }
    assert.equal(out, 'North');
    if (image)
      assert.ok(
        stats.marks[['broken', 'badkey', 'corrupt'].includes(mode) ? 'fallback' : 'restored'],
        JSON.stringify(stats),
      );
    if (options.tiny && !stats.marks.fallback) assert.ok(!stats.marks['gcc-fallback']);
    for (const name in stats.marks) stats.marks[name] -= at;
    await page.fill('#code', (await page.inputValue('#code')).replace('North', 'South'));
    const [repeat, out2] = await click();
    assert.equal(out2, 'South');
    if (['check', 'stdincheck', 'batchcheck'].includes(mode)) {
      await page.fill('#code', '#include <stdio.h>\nint main( {');
      const [, err] = await click();
      assert.match(err, /error:/);
      await page.click('#run');
      await page.waitForFunction(() => document.querySelector('#output').textContent === 'South');
      await page.fill('#code', 'int main(void) { return 7; }');
      await click();
      assert.match(await page.textContent('#status'), /status 7/);
      assert.ok(await page.evaluate(() => performance.getEntriesByName('gcc-fallback').length > 0));
    }
    if (process.env.COMPAT === '1') {
      assert.ok(['rc4', 'batch'].includes(mode));
      const reads = await page.evaluate(() =>
        performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname),
      );
      const required = [...new Set(reads.filter((name) => missing.has(name)))].sort();
      stats.delivery = {
        disks,
        omitted: missing.size,
        omittedBytes: [...missing].reduce((sum, name) => sum + files.get(name).length, 0),
        required: required.map((name) => name.slice(prefix.length)),
      };
      const starter = await page.inputValue('#code');
      const edit = async (source) => {
        await page.fill('#code', source);
        const [elapsed, output] = await click();
        return { elapsed, output };
      };
      const west = await edit(starter.replace('South', 'West'));
      assert.equal(await page.evaluate(() => performance.getEntriesByName('gcc-fallback').length), 0);
      assert.equal(west.output, 'West');
      const file = await edit(starter.replace('"South"', '__FILE__'));
      assert.equal(file.output, 'main.c');
      const fallback = await page.evaluate(() => performance.getEntriesByName('gcc-fallback').length);
      assert.equal(fallback, mode === 'batch' ? 1 : 0);
      const warning = await edit(starter.replace('puts(', 'int unused; puts('));
      assert.match(warning.output, /warning:.*unused/);
      assert.ok(warning.output.endsWith('South'));
      const invalid = await edit(starter.replace('return 0;', 'return ( ;'));
      assert.match(invalid.output, /error:/);
      await page.click('#run');
      await page.waitForFunction(() => document.querySelector('#output').textContent === 'South');
      const fixed = await edit(starter.replace('South', 'East'));
      assert.equal(fixed.output, 'East');
      stats.compat = { west: west.elapsed, file: file.elapsed, fallback, fixed: fixed.elapsed };
    }
    record({ mode, first, repeat, ...stats });
  });
}
async function main() {
  for (const [name, data] of modules) files.set(prefix + name, data);
  files.set('/blank', Buffer.from('<!doctype html>'));
  const server = http.createServer((req, res) => {
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.writeHead(403).end();
    if (req.headers.host !== new URL(base).host) return res.writeHead(403).end();
    const url = req.url === '/c-foundry/' ? '/c-foundry/index.html' : req.url;
    if (url === head) {
      res.writeHead(200, {
        'Content-Type': 'application/gzip',
        'Content-Length': fs.statSync(web + head).size,
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(web + head).pipe(res);
    }
    const gzip = compress && compressed.has(url) && /\bgzip\b/.test(req.headers['accept-encoding']);
    const data = gzip ? compressed.get(url) : files.get(url);
    if (gzip) res.setHeader('Content-Encoding', 'gzip');
    if (!data) return res.writeHead(404).end();
    res.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Length': data.length,
      'Content-Type': url.endsWith('.mjs')
        ? 'text/javascript'
        : url.endsWith('.css')
          ? 'text/css'
          : url.endsWith('.html') || url === '/blank'
            ? 'text/html'
            : 'application/octet-stream',
    });
    res.end(data);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    for (const arg of process.argv.slice(2)) {
      if (arg === 'block') {
        block++;
        compress = false;
        state.clear();
        for (const name of ['prepared.gz', 'prepared.bin', 'tools.json', 'trial.mjs'])
          files.delete(prefix + name);
        continue;
      }
      if (arg === 'static') {
        assert.deepEqual(process.argv.slice(2), ['+staged', 'static']);
        await new Promise((resolve) => server.close(resolve));
        require('./static/build.cjs')({
          files,
          prefix,
          lesson,
          head,
          image: state.get('staged'),
        });
        return;
      }
      if (arg.startsWith('+')) await prepare(arg.slice(1));
      else {
        try {
          await trial(arg);
        } catch (e) {
          record({ mode: arg, error: e.message.slice(0, 240) });
          process.exitCode = 1;
        }
      }
    }
  } finally {
    if (server.listening) server.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
