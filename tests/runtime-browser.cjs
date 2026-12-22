// The course on the real pinned runtime, through its frame, in headless
// Chrome. It serves site/ at /c-foundry/ and the release's version folder at
// /runtime-linux/<version>/ on one 127.0.0.1 origin, as GitHub Pages serves
// them on one origin. runtime.json is served with runtime_url moved to this
// origin, path unchanged. It needs the release's unpacked offline archive
// (the version folder is 303 MB). CI downloads it and runs this from
// tests/check-browser.sh.
//
// Before it starts, it checks every file of the version folder against the
// archive's SHA256SUMS, and that file against the release's published digest.
//
// Usage: CHROMIUM=... node tests/runtime-browser.cjs RUNTIME_ROOT [REPORT.json]
//   RUNTIME_ROOT holds SHA256SUMS and runtime-linux/<version>/.
// Needs the playwright package (NODE_PATH). Prints one JSON report.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright');

const REPO = path.resolve(__dirname, '..');
const SITE = path.join(REPO, 'site');
const PIN = JSON.parse(fs.readFileSync(path.join(REPO, 'runtime.json'), 'utf8')).runtimes[0];
const RUNTIME_PATH = new URL(PIN.runtime_url).pathname;
const VERSION = RUNTIME_PATH.split('/').at(-2);
// The SHA256SUMS asset of the pinned release (runtime-linux-v0.2.0-rc.1).
const SUMS_SHA256 = '12873290dd0247b23503826975e2b0ff72e34b5f19874ea53a013d7d9fcd3f60';
const TYPES = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml'};
const L11 = '.pilot-lesson[data-lesson="first-program-1"]';
const L12 = '.pilot-lesson[data-lesson="first-program-2"]';
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function checkRelease(root) {
  const sums = fs.readFileSync(path.join(root, 'SHA256SUMS'));
  assert.equal(PIN.tag, 'runtime-linux-v0.2.0-rc.1', 'update SUMS_SHA256 with the pin');
  assert.equal(sha256(sums), SUMS_SHA256, 'SHA256SUMS is the release asset');
  let count = 0;
  for (const line of sums.toString().trim().split('\n')) {
    const [digest, name] = line.split(/\s+/);
    if (!name.startsWith('runtime-linux/' + VERSION + '/')) continue;
    assert.equal(sha256(fs.readFileSync(path.join(root, name))), digest, name);
    count++;
  }
  return count;
}

// site: the course folder served at /c-foundry/ (site/, or a built
// .work/web/c-foundry). port 0 picks a free port.
function serve(root, {site = SITE, port = 0} = {}) {
  const versionRoot = path.join(root, 'runtime-linux', VERSION);
  const state = {runtimeOnline: true, runtimeBytes: 0, refused: 0, status: {state: 'hosted'}, missing: new Set()};
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    const runtime = name.startsWith('/runtime-linux/');
    if (runtime && !state.runtimeOnline) { state.refused++; return req.socket.destroy(); }
    if (state.missing.has(name)) return res.writeHead(404).end();
    let body, file;
    if (name === '/c-foundry/runtime.json') {
      const pin = JSON.parse(fs.readFileSync(path.join(REPO, 'runtime.json'), 'utf8'));
      pin.runtimes[0].runtime_url = `http://127.0.0.1:${server.address().port}${RUNTIME_PATH}`;
      body = Buffer.from(JSON.stringify(pin));
      file = name;
    } else if (name === '/runtime-linux/status.json') {
      body = Buffer.from(JSON.stringify({runtime: 'runtime-linux', versions: {[VERSION]: state.status}}));
      file = name;
    } else {
      const base = runtime ? versionRoot : site;
      const rel = runtime ? name.slice(RUNTIME_PATH.length) : name.slice('/c-foundry/'.length);
      if (runtime ? !name.startsWith(RUNTIME_PATH) : !name.startsWith('/c-foundry/')) return res.writeHead(404).end();
      file = path.join(base, rel);
      if (path.relative(base, file).startsWith('..')) return res.writeHead(404).end();
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
        if (!name.endsWith('/')) return res.writeHead(301, {Location: name + '/'}).end();
        file = path.join(file, 'index.html');
      }
      if (!fs.existsSync(file)) return res.writeHead(404).end();
      body = fs.readFileSync(file);
    }
    if (runtime) state.runtimeBytes += body.length;
    res.writeHead(200, {'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Content-Length': body.length, 'Cache-Control': runtime ? 'max-age=600' : 'no-cache'});
    res.end(body);
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () =>
    resolve({server, state, origin: `http://127.0.0.1:${server.address().port}`})));
}

// Click Build and run on a lesson and wait for its final status.
async function build(page, lesson) {
  const status = lesson + ' [data-status]';
  const before = Date.now();
  await page.locator(lesson + ' [data-build]').click();
  // In steps, a checked fix has its result in its step, and the status line is empty.
  await page.waitForFunction(selector => /^(Built and ran|Ran the last|Build failed|Linux stopped|Linux could not|Program exited|Compilation timed out|TinyCC is not available|This version of Linux)/
    .test(document.querySelector(selector)?.textContent ?? '') || (document.querySelector('.steps') && document.querySelector(selector)?.textContent === '' &&
      document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false'), status, {timeout: 600_000});
  return {ms: Date.now() - before, status: await page.textContent(status),
    output: (await page.textContent(lesson + ' [data-output]')).slice(0, 200)};
}
// In a lesson in steps, open a step with its program in sight, as a learner does
// on a phone. In the long form everything is on the page, so there is nothing to do.
async function openStep(page, lesson, name) {
  const title = page.locator(`${lesson} [data-step=${name}] .step-title button`);
  if (!await title.count()) return false;
  if (await title.getAttribute('aria-expanded') !== 'true') await title.click();
  await page.locator(`${lesson} [data-step=${name}] .step-body:not([hidden])`).waitFor();
  const listing = page.locator(`${lesson} [data-step=${name}] .step-more:has(.lesson-code):not([open]) > summary`);
  if (await listing.isVisible()) await listing.click();
  // The page does not take a second tap for a moment after a step opens.
  await page.waitForTimeout(400);
  return true;
}
async function runner(page, selector) {
  if (!await page.locator('#code-runner-dialog').evaluate(node => node.matches(':popover-open'))) await page.click('#code-runner-open');
  await page.locator(selector).click();
}
const frameCount = page => page.locator('iframe.lab-runtime-frame').count();

async function main() {
  const [root, reportFile] = process.argv.slice(2);
  if (!root) throw Error('Usage: node tests/runtime-browser.cjs RUNTIME_ROOT [REPORT.json]');
  const report = {pin: PIN.tag, checkedFiles: checkRelease(path.resolve(root))};
  const {server, state, origin} = await serve(path.resolve(root));
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
  report.browser = browser.version();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });

    // The home page is the course's contents. It starts nothing; its Start link leads to 1.1.
    await page.goto(origin + '/c-foundry/');
    await page.locator('[data-next-link]').waitFor();
    assert.equal(await frameCount(page), 0, 'the home page opens no frame');
    assert.equal(await page.getAttribute('[data-next-link]', 'href'), 'chapters/first-program/lesson-1/');
    let started;

    // Lesson 1.1 in a new document: its first build starts Linux in a new frame.
    await page.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await page.locator(L11 + ' [data-compiler]').waitFor();
    assert.equal(await page.locator(L11 + ' [data-compiler]').isChecked(), false, 'GCC is the default');
    report.firstGcc = await build(page, L11);
    assert.match(report.firstGcc.output, /Hello, C!/);
    assert.equal(await frameCount(page), 1);
    report.secondGcc = await build(page, L11);
    report.thirdGcc = await build(page, L11);
    await page.locator(L11 + ' [data-compiler]').check();
    assert.equal(await page.evaluate(() => localStorage.getItem('c-foundry:compiler')), 'tinycc');
    report.tinycc = await build(page, L11);
    assert.match(report.tinycc.output, /Hello, C!/);
    report.secondTinycc = await build(page, L11);

    // Next: the same frame window, no new start, the setting kept.
    await page.evaluate(() => { document.querySelector('iframe.lab-runtime-frame').contentWindow.kept = true; });
    const runtimeBytes = state.runtimeBytes;
    await page.locator('a[rel="next"]').first().click();
    await page.locator(L12 + ' [data-build]').waitFor();
    report.next = await page.evaluate(() => ({address: location.pathname,
      frames: document.querySelectorAll('iframe.lab-runtime-frame').length,
      sameFrame: document.querySelector('iframe.lab-runtime-frame')?.contentWindow.kept === true,
      tinycc: document.querySelector('[data-compiler]')?.checked}));
    assert.equal(report.next.sameFrame, true, 'the frame survives Next');
    report.nextTinycc = await build(page, L12);
    await page.locator(L12 + ' [data-compiler]').uncheck();
    report.nextGcc = await build(page, L12);
    report.nextRuntimeBytes = state.runtimeBytes - runtimeBytes;

    // Free memory, then the next build restores again in the same frame.
    await runner(page, '[data-runner-free]');
    await page.waitForFunction(() => /memory is free/.test(document.querySelector('[data-runner-status]').textContent));
    await page.keyboard.press('Escape');
    report.afterFree = await build(page, L12);
    assert.equal(await frameCount(page), 1);
    // Stop during a run stops Linux; the next build starts it again.
    await page.locator(L12 + ' [data-code]').fill('#include <unistd.h>\nint main(void) { sleep(25); return 0; }');
    await page.locator(L12 + ' [data-build]').click();
    await page.waitForFunction(s => /^Running/.test(document.querySelector(s).textContent), L12 + ' [data-status]', {timeout: 120_000});
    started = Date.now();
    await runner(page, '[data-runner-stop]');
    await page.waitForFunction(s => /stopped/i.test(document.querySelector(s).textContent), L12 + ' [data-status]');
    report.stopRun = {ms: Date.now() - started, status: await page.textContent(L12 + ' [data-status]')};
    await page.keyboard.press('Escape');
    await page.locator(L12 + ' [data-code]').evaluate(code => {
      code.value = code.defaultValue;
      code.dispatchEvent(new Event('input'));
    });
    report.afterStop = await build(page, L12);
    assert.match(report.afterStop.output, /First\nSecond/);

    // Save for offline use from App status, with the header busy.
    await page.click('#app-status-open');
    await page.waitForFunction(() => /not saved/.test(document.querySelector('#runtime-offline-status')?.textContent ?? ''));
    started = Date.now();
    await page.click('#runtime-save');
    await page.waitForSelector('#app-status-open .lab-header-badge[data-badge="busy"]', {state: 'attached'});
    await page.waitForFunction(() => /every file was checked|could not be saved|no room/.test(
      document.querySelector('#runtime-offline-status').textContent), null, {timeout: 1_800_000});
    report.save = {ms: Date.now() - started, status: await page.textContent('#runtime-offline-status'),
      storage: await page.textContent('#runtime-storage')};
    assert.match(report.save.status, /every file was checked/);
    await page.click('[data-status-close]');

    // Every runtime request refused: start from the saved copy.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.clearBrowserCache');
    state.runtimeOnline = false;
    const refused = state.refused;
    await page.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await page.locator(L11 + ' [data-compiler]').uncheck();
    report.savedGcc = await build(page, L11);
    report.savedGcc.refused = state.refused - refused;
    assert.match(report.savedGcc.output, /Hello, C!/);
    await page.locator(L11 + ' [data-compiler]').check();
    report.savedTinycc = await build(page, L11);
    state.runtimeOnline = true;

    // Remove, after its warning.
    await page.click('#app-status-open');
    await page.waitForSelector('#runtime-remove:not([hidden])');
    await page.click('#runtime-remove');
    report.removeWarning = await page.textContent('#runtime-remove-confirmation p');
    await page.click('#runtime-confirm-remove');
    await page.waitForFunction(() => /was removed/.test(document.querySelector('#runtime-offline-status').textContent));
    await page.click('[data-status-close]');
    await page.locator(L11 + ' [data-compiler]').uncheck();
    report.pageErrors = errors;
    assert.deepEqual(errors, []);

    // A device where the warm snapshot cannot restore (here it answers 404):
    // Linux boots normally, with GCC only. TinyCC says why, not compiler output.
    const slow = await browser.newContext();
    const other = await slow.newPage();
    await other.addInitScript(() => { try {
      localStorage.setItem('c-foundry:code-runner-intro:1', '1');
      localStorage.setItem('c-foundry:compiler', 'tinycc');
    } catch {} });
    state.missing.add(RUNTIME_PATH + 'prepared.gz');
    await other.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await other.locator(L11 + ' [data-compiler]').waitFor();
    report.noSnapshotTinycc = await build(other, L11);
    assert.match(report.noSnapshotTinycc.status, /^TinyCC is not available: Linux started without its fast start/);
    await other.locator(L11 + ' [data-compiler]').uncheck();
    report.noSnapshotGcc = await build(other, L11);
    assert.match(report.noSnapshotGcc.output, /Hello, C!/);
    state.missing.clear();
    await slow.close();
  } finally {
    await browser.close();
    server.close();
  }
  const text = JSON.stringify(report, null, 2) + '\n';
  if (reportFile) fs.writeFileSync(reportFile, text);
  process.stdout.write(text);
}

// tests/compiler-compare.cjs reuses the release check, the server and build().
module.exports = {checkRelease, serve, build, openStep};
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
