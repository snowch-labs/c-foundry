// Read only the sealed tree. Fault injection uses a separate disposable copy.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright');
const [dir, pin] = process.argv.slice(2);
assert.match(dir, /^\/dev\/shm\/rc6-private-[a-zA-Z0-9]+$/);
assert.equal(fs.realpathSync(dir), dir);
assert.equal(fs.statSync(dir).mode & 0o077, 0);
const root = path.join(dir, 'web');
const inventory = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8');
assert.equal(createHash('sha256').update(inventory).digest('hex'), pin);
const entries = new Map(
  inventory
    .trimEnd()
    .split('\n')
    .map((line) => [line.slice(66), line.slice(0, 64)]),
);
const supplement = 'c-foundry/review/source-supplement.tar';
const warning = 'Use trusted code only. Keep secrets out of the guest.';
// Simulated server faults by file name: an HTTP status, or 'hang' for no answer.
const faults = new Map();
const marker = 'c-foundry/linux/release.mjs';
let release;
const state = 'c-foundry/linux/site/prepared.gz';
const source = 'course-and-lab-shared/linux/complete-corresponding-source.tar.gz';
const mime = {
  '.html': 'text/html',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.gz': 'application/gzip',
};
// The first-start introduction has its own test in the course
// (tests/document-browser.cjs). Here each page starts with it acknowledged.
async function fresh(browser) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
  return page;
}
// The compiler choice sits in a closed "Compiler choice" disclosure.
async function choose(page) {
  if (!(await page.locator('details:has(#prepared)').evaluate((node) => node.open)))
    await page.click('details:has(#prepared) > summary');
  await page.check('#prepared');
}
// Build or Run, then the result. A start failure opens the recovery dialog;
// Stay on lesson closes it, as a learner would.
async function press(page, id = 'build') {
  await page.click('#' + id);
  await page.waitForSelector('#build:enabled');
  if (await page.locator('#runtime-recovery-dialog').evaluate((dialog) => dialog.open))
    await page.click('[data-runtime-stay]');
  return page.textContent('#output');
}
// The header's Code runner panel frees Linux's memory (it replaced Stop Linux).
async function free(page) {
  await page.click('#code-runner-open');
  await page.click('[data-runner-free]');
  await page.keyboard.press('Escape');
}
function verifyTree() {
  const names = fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => {
      assert.ok(item.isFile() || item.isDirectory());
      return item.isFile();
    })
    .map((item) => path.relative(root, path.join(item.parentPath, item.name)))
    .sort();
  assert.deepEqual(names, [...entries.keys()]);
}
async function serve(folder, task) {
  let origin;
  const server = http.createServer((req, res) => {
    if (
      req.headers.host !== new URL(origin).host ||
      req.headers['sec-fetch-site'] === 'cross-site' ||
      !['GET', 'HEAD'].includes(req.method)
    )
      return res.writeHead(403).end();
    const name = req.url === '/c-foundry/' ? 'c-foundry/index.html' : req.url.slice(1);
    const file = path.join(folder, name);
    const fault = faults.get(name);
    if (fault === 'hang') return;
    if (fault) return res.writeHead(fault).end();
    if (!entries.has(name) || !fs.existsSync(file)) return res.writeHead(404).end();
    // GitHub Pages sends the tar gzip encoded to browsers, with the compressed length.
    if (name === supplement && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      const body = gzipSync(fs.readFileSync(file));
      res.writeHead(200, {
        'Content-Length': body.length,
        'Content-Encoding': 'gzip',
        'Cache-Control': 'no-store',
        'Content-Type': 'application/x-tar',
      });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    res.writeHead(200, {
      'Content-Length': fs.statSync(file).size,
      'Cache-Control': 'no-store',
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  try {
    await task(origin);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
async function readback(origin) {
  for (const [name, digest] of entries) {
    const response = await fetch(origin + '/' + name, { redirect: 'error' });
    assert.equal(response.status, 200, name);
    const hash = createHash('sha256');
    for await (const chunk of response.body) hash.update(chunk);
    assert.equal(hash.digest('hex'), digest, name);
  }
  console.log(JSON.stringify({ readback: entries.size, sha256: pin }));
}
async function lesson(origin, mode) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  });
  try {
    const page = await fresh(browser);
    page.setDefaultTimeout(90000);
    const requests = [],
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requests.push(new URL(r.url()).pathname.slice(1)));
    await page.goto(origin + '/c-foundry/');
    const added = page.locator('a[download][href="review/source-supplement.tar"]');
    await added.waitFor({state:'visible'});
    assert.equal(await added.evaluate(a => a.href), origin + '/' + supplement);
    assert.equal(await page.locator('#source').evaluate(a => a.href), origin + '/' + source);
    assert.ok(!requests.some(x => x.includes('/linux/site/')));
    // The bundle's pages carry their source links as static HTML (see offline()).
    assert.equal(await page.locator('#release-sources').isVisible(), true);
    assert.equal(await page.locator('#source').innerText(), 'RC.4 base source (gzip, 790 MB)');
    await statics(page);
    const opt = page.locator('#prepared');
    assert.equal(await opt.isChecked(), false);
    if (mode !== 'gcc') await choose(page);
    const click = (id) => press(page, id);
    if (['no-source', 'no-extra', 'bad-extra'].includes(mode)) {
      assert.match(await click(), /source (unavailable|mismatch)/i);
      assert.ok(!requests.includes(state));
      assert.ok(!requests.some((x) => x.includes('/linux/site/')));
    } else {
      assert.equal(await click(), 'North');
      const fast = mode === 'restore';
      assert.equal(await page.textContent('#compiler'), fast ? 'TinyCC' : 'GCC');
      assert.equal(requests.includes(supplement), mode !== 'gcc');
      assert.equal(requests.includes(state), mode !== 'gcc');
      assert.equal(await opt.isDisabled(), true);
      const marks = await page.evaluate(() => performance.getEntriesByType('mark').map((m) => m.name));
      assert.equal(marks.includes('restored'), fast);
      assert.equal(marks.includes('fallback'), mode === 'corrupt');
      if (fast) {
        assert.ok(!requests.some((x) => x.includes('/packs/')));
        const starter = await page.inputValue('#code');
        await page.fill('#code', starter.replace('North', 'South'));
        assert.equal(await click('run'), 'North');
        assert.equal(await click(), 'South');
        assert.equal(await page.textContent('#compiler'), 'TinyCC');
        await page.fill('#code', starter.replace('"North"', '__FILE__'));
        assert.equal(await click(), 'main.c');
        assert.equal(await page.textContent('#compiler'), 'GCC');
        await page.fill('#code', starter.replace('return 0;', 'return ( ;'));
        assert.match(await click(), /error:/);
        assert.equal(await click('run'), 'main.c');
        await page.fill('#code', starter.replace('North', 'East'));
        assert.equal(await click(), 'East');
        await free(page);
        assert.equal(await opt.isDisabled(), false);
        await page.reload();
        assert.match(await page.inputValue('#code'), /East/);
        page.once('dialog', (dialog) => dialog.accept());
        await page.click('#reset');
        assert.equal(await page.inputValue('#code'), starter);
      }
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ mode, passed: true, requests: requests.length }));
  } finally {
    await browser.close();
  }
}
// Exercise browser origin checks without sending trial bytes to an external site.
// Every HTTP request is fulfilled from the sealed tree or refused.
async function hostedTrial() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  const approved = 'https://snowch-labs.github.io';
  try {
    for (const mode of ['hosted', 'changed-pin', 'other-host']) {
      const origin = mode === 'other-host' ? 'https://other.invalid' : approved;
      const page = await fresh(browser);
      page.setDefaultTimeout(90000);
      const requests = [];
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        const name = url.pathname === '/c-foundry/' ? 'c-foundry/index.html' : url.pathname.slice(1);
        if (url.origin !== origin || !entries.has(name) || !['GET', 'HEAD'].includes(req.method()))
          return route.abort();
        requests.push(name);
        const file = path.join(root, name);
        const headers = {
          'content-type': mime[path.extname(file)] || 'application/octet-stream',
          'content-length': String(fs.statSync(file).size),
        };
        return route.fulfill({headers, ...(req.method() === 'HEAD' ? {body:''} : {path:file})});
      });
      await page.goto(origin + '/c-foundry/');
      // The script shows the compiler choice once the release module loads. Wait for it.
      await page.locator('details:has(#prepared)').waitFor({state: 'visible'});
      if (mode === 'changed-pin') {
        await page.evaluate(async () => {
          const {spec} = await import('./linux/site/trial.mjs');
          spec.sha256 = '0'.repeat(64);
        });
      }
      await choose(page);
      const output = await press(page);
      assert.equal(requests.includes(state), mode === 'hosted');
      if (mode === 'other-host') {
        assert.match(output, /approved site/);
        assert.ok(!requests.includes(source));
      } else {
        assert.equal(output, 'North');
        assert.equal(await page.textContent('#compiler'), mode === 'hosted' ? 'TinyCC' : 'GCC');
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(JSON.stringify({mode, simulatedHTTPS:true, passed:true}));
    }
  } finally {
    await browser.close();
  }
}

// The page's one Source and licences block holds the warning and the notices
// link, visible in both modes. Links to it sit in the header beside Code
// runner and beside the lesson's controls.
async function statics(page) {
  const block = page.locator('footer #source-and-licences');
  assert.equal(await block.getByText(warning, {exact: false}).isVisible(), true);
  assert.equal(await block.locator('a[href="linux/site/index.html"]').isVisible(), true);
  for (const place of ['header', '.controls']) {
    const link = page.locator(place + ' a[href="#source-and-licences"]');
    assert.equal(await link.innerText(), 'Source and licences');
    assert.equal(await link.isVisible(), true);
  }
}

// A release module that fails to load is an error, not the plain lesson. Build retries it.
async function flaky(origin) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const [fault, message] of [[503, /Release details unavailable \(HTTP 503\)/],
      ['hang', /Could not check for release details/]]) {
      const page = await fresh(browser);
      page.setDefaultTimeout(90000);
      const requests = [];
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => requests.push(new URL(r.url()).pathname.slice(1)));
      faults.set(marker, fault);
      await page.goto(origin + '/c-foundry/');
      await statics(page);
      assert.match(await press(page), message);
      assert.ok(!requests.some((x) => x.includes('/linux/site/') || x === supplement));
      assert.equal(await page.locator('#prepared').isVisible(), false);
      faults.delete(marker);
      assert.equal(await press(page), 'North');
      assert.equal(await page.textContent('#compiler'), 'GCC');
      assert.equal(await page.locator('#release-sources').isVisible(), true);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(JSON.stringify({ mode: 'release-module-' + fault, passed: true }));
    }
  } finally {
    faults.clear();
    await browser.close();
  }
}

// Without the release module the page is the plain GCC lesson and loads no RC.6 files.
async function plain(origin) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    const page = await fresh(browser);
    page.setDefaultTimeout(90000);
    const requests = [];
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requests.push(new URL(r.url()).pathname.slice(1)));
    await page.goto(origin + '/c-foundry/');
    await page.waitForSelector('#build:enabled');
    await page.click('#build');
    await page.waitForFunction(() => /Built and ran|Linux stopped/.test(document.querySelector('#status').textContent));
    assert.equal(await page.textContent('#output'), 'North');
    assert.ok(requests.includes(marker));
    assert.equal(await page.locator('#prepared').isVisible(), false);
    // The bundle's source links are static HTML, so they show without the module too.
    assert.equal(await page.locator('#release-sources').isVisible(), true);
    assert.equal(await page.locator('#source').innerText(), 'RC.4 base source (gzip, 790 MB)');
    await statics(page);
    assert.ok(!requests.some((x) => x === state || x.endsWith('/trial.mjs') || x.startsWith('c-foundry/review/')));
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ mode: 'no-release', passed: true, requests: requests.length }));
  } finally {
    await browser.close();
  }
}

// Every lesson page of the bundle shows, without scripts or network, links to
// the source files the bundle carries, each with its size and SHA-256 as they
// are served here, and the release page for when online.
async function offline(origin) {
  const pages = [...entries.keys()].filter((name) => /^c-foundry\/(?!linux\/|review\/).*\.html$/.test(name));
  assert.ok(pages.length > 1 && pages.includes('c-foundry/index.html'));
  const files = [[supplement, release.supplement], [source, null]];
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
    // Nothing leaves this copy: any other origin fails the check.
    const outside = [];
    await context.route('**/*', async (route) => {
      const url = route.request().url();
      if (!url.startsWith(origin + '/')) {
        outside.push(url);
        return route.abort();
      }
      if (!url.endsWith('.html')) return route.continue();
      // A moved lesson's page forwards to its new address at once. Check its own block.
      const response = await route.fetch();
      const body = (await response.text()).replace(/<meta http-equiv="refresh"[^>]*>/, '');
      return route.fulfill({ response, body });
    });
    for (const name of pages) {
      const page = await context.newPage();
      await page.goto(origin + '/' + name);
      const block = page.locator('footer #source-and-licences #release-sources');
      assert.equal(await block.isVisible(), true, 'Release source links hidden on ' + name);
      for (const [file, built] of files) {
        const bytes = fs.statSync(path.join(root, file)).size;
        const digest = entries.get(file);
        if (built) assert.deepEqual(built, { bytes, sha256: digest }, 'release.mjs differs from ' + file);
        // Every link to the file, not only the first, is visible with the file's size and SHA-256.
        const hrefs = await page.locator('#source-and-licences a').evaluateAll((all) => all.map((a) => a.href));
        const indexes = hrefs.flatMap((href, index) => (href === origin + '/' + file ? [index] : []));
        assert.ok(indexes.length > 0, 'No link to ' + file + ' on ' + name);
        for (const index of indexes) {
          const link = page.locator('#source-and-licences a').nth(index);
          assert.equal(await link.isVisible(), true, file + ' hidden on ' + name);
          assert.equal(await link.locator('xpath=ancestor::li[1]').count(), 1, file + ' outside a list item on ' + name);
          const row = (await link.locator('xpath=ancestor::li[1]').innerText()).replace(/\s+/g, ' ');
          assert.ok(row.includes(bytes.toLocaleString('en-US') + ' bytes'), 'No size beside ' + file + ' on ' + name);
          assert.ok(row.includes('SHA-256 ' + digest), 'No SHA-256 beside ' + file + ' on ' + name);
          const codes = await link.locator('xpath=ancestor::li[1]//code').allInnerTexts();
          assert.deepEqual(codes, [digest], 'Another SHA-256 beside ' + file + ' on ' + name);
        }
      }
      const tag = 'https://github.com/snowch-labs/course-and-lab-shared/releases/tag/' + release.tag;
      assert.equal(await block.locator(`a[href="${tag}"]`).isVisible(), true, 'No release page on ' + name);
      // The element holds only the course's markup and links, and the block goes on after it.
      const allowed = [origin + '/' + supplement, origin + '/c-foundry/review/index.html', tag];
      const inside = await block.evaluate((element) => [...element.querySelectorAll('*')].map((node) => [node.tagName, node.href || '']));
      for (const [tagName, href] of inside) {
        assert.ok(['P', 'UL', 'LI', 'SPAN', 'CODE', 'A'].includes(tagName), tagName + ' in the release source element on ' + name);
        assert.ok(tagName !== 'A' || allowed.includes(href), 'Unexpected link ' + href + ' on ' + name);
      }
      const licences = page.locator('#source-and-licences > #release-sources + p.source-links a[href$="LICENSE.txt"]');
      assert.equal(await licences.first().isVisible(), true, 'Course licence links hidden on ' + name);
      // No page scrolls sideways on a narrow screen. A long code line scrolls in its own box.
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(wider <= 0, name + ' scrolls sideways by ' + wider + ' px at ' + width + ' px');
      }
      await page.close();
    }
    assert.deepEqual(outside, []);
    await context.close();
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify({ offline: pages.length, passed: true }));
}

async function main() {
  verifyTree();
  release = await import(require('node:url').pathToFileURL(path.join(root, marker)));
  await serve(root, async (origin) => {
    await readback(origin);
    await offline(origin);
    await lesson(origin, 'restore');
    await lesson(origin, 'gcc');
    const { isolation } = require(
      path.resolve(process.env.SHARED, 'platform/experiments/rc6/isolation.cjs'),
    );
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    });
    try {
      const page = await browser.newPage();
      await page.goto(origin + '/c-foundry/');
      console.log(JSON.stringify({ isolation: await page.evaluate(isolation, './linux/site/') }));
    } finally {
      await browser.close();
    }
  });
  await hostedTrial();
  const tmp = fs.mkdtempSync(path.join(dir, 'faults-'));
  try {
    fs.cpSync(root, tmp, { recursive: true, filter: from => from !== path.join(root,source) });
    // Only unlink this second name when simulating the absent mirror.
    fs.linkSync(path.join(root,source), path.join(tmp,source));
    const file = path.join(tmp, state);
    const body = fs.readFileSync(file);
    body[0] ^= 1;
    fs.writeFileSync(file, body);
    await serve(tmp, async (origin) => {
      await lesson(origin, 'corrupt');
      await flaky(origin);
      fs.renameSync(path.join(tmp, marker), path.join(tmp, marker + '.off'));
      await plain(origin);
      fs.renameSync(path.join(tmp, marker + '.off'), path.join(tmp, marker));
      const extra = path.join(tmp, supplement);
      const data = fs.readFileSync(extra);
      data[0] ^= 1;
      fs.writeFileSync(extra, data);
      await lesson(origin, 'bad-extra');
      fs.unlinkSync(extra);
      await lesson(origin, 'no-extra');
      fs.unlinkSync(path.join(tmp, source));
      await lesson(origin, 'no-source');
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  verifyTree();
  await serve(root, readback);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
