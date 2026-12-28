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
const os = require('node:os');
const path = require('node:path');
const playwright = require('playwright');
// CI runs Chrome. BROWSER=firefox or webkit runs Playwright's own build of that engine.
const ENGINE = process.env.BROWSER || 'chromium';

const REPO = path.resolve(__dirname, '..');
const SITE = path.join(REPO, 'site');
const PIN = JSON.parse(fs.readFileSync(path.join(REPO, 'runtime.json'), 'utf8')).runtimes[0];
const RUNTIME_PATH = new URL(PIN.runtime_url).pathname;
const VERSION = RUNTIME_PATH.split('/').at(-2);
// The SHA256SUMS asset of the pinned release (runtime-linux-v0.2.0-rc.5).
const SUMS_SHA256 = 'f571de22ee8c15d92f1b34a10425299220fb022b68d1f72a0bd3aeb12f3ffc2c';
const TYPES = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml'};
const L11 = 'article[data-lesson="first-program-1"]';
const L12 = 'article[data-lesson="first-program-2"]';
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function checkRelease(root) {
  const sums = fs.readFileSync(path.join(root, 'SHA256SUMS'));
  assert.equal(PIN.tag, 'runtime-linux-v0.2.0-rc.5', 'update SUMS_SHA256 with the pin');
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
  const state = {online: true, runtimeOnline: true, runtimeBytes: 0, refused: 0, status: {state: 'hosted'}, missing: new Set(), slow: null, asked: []};
  // The pin, with runtime_url moved to this origin.
  const localPin = () => {
    const pin = JSON.parse(fs.readFileSync(path.join(REPO, 'runtime.json'), 'utf8'));
    pin.runtimes[0].runtime_url = `http://127.0.0.1:${server.address().port}${RUNTIME_PATH}`;
    return Buffer.from(JSON.stringify(pin));
  };
  const server = http.createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    const runtime = name.startsWith('/runtime-linux/');
    if (!state.online) return req.socket.destroy();
    if (runtime && !state.runtimeOnline) { state.refused++; return req.socket.destroy(); }
    if (state.missing.has(name)) return res.writeHead(404).end();
    if (runtime) state.asked.push(name);
    if (runtime && state.slow && name.endsWith(state.slow)) await new Promise(resolve => setTimeout(resolve, 5000));
    let body, file;
    if (name === '/c-foundry/runtime.json') {
      body = localPin();
      file = name;
    } else if (name === '/c-foundry/course-files.json') {
      // The list of the course's files, with the pin as it is served here.
      const list = JSON.parse(fs.readFileSync(path.join(site, 'course-files.json'), 'utf8')), pin = localPin();
      const row = list.files.find(item => item.path === 'runtime.json');
      list.bytes += pin.length - row.bytes;
      Object.assign(row, {bytes: pin.length, sha256: sha256(pin)});
      body = Buffer.from(JSON.stringify(list));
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
  await page.waitForFunction(selector => /^(Built and ran|Built with TinyCC|Build failed|The build failed|Linux stopped|Linux could not|Program exited|Compilation timed out|TinyCC is not available|This version of Linux)/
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
// The course-wide compiler, as the learner chooses it: in Settings.
async function choose(page, compiler) {
  await page.click('#app-status-open');
  await page.check(`#settings-compiler input[value="${compiler}"]`);
  await page.click('[data-status-close]');
}
const chosen = page => page.locator('#settings-compiler input:checked').getAttribute('value');
const outcome = page => page.evaluate(() => window.cFoundryCodeRunner.outcome);
async function runner(page, selector) {
  if (!await page.locator('#code-runner-dialog').evaluate(node => node.matches(':popover-open'))) await page.click('#code-runner-open');
  await page.locator(selector).click();
}
// Settings, and in it the part on Linux, which asks for nothing until its button is pressed.
async function openLinux(page) {
  await page.click('#app-status-open');
  await page.locator('#runtime-look').click();
}
const frameCount = page => page.locator('iframe.lab-runtime-frame').count();

async function main() {
  const [root, reportFile] = process.argv.slice(2);
  if (!root) throw Error('Usage: node tests/runtime-browser.cjs RUNTIME_ROOT [REPORT.json]');
  const report = {pin: PIN.tag, checkedFiles: checkRelease(path.resolve(root))};
  const {server, state, origin} = await serve(path.resolve(root));
  const browser = await playwright[ENGINE].launch(
    ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'}
      // Firefox asks the learner whether the site may keep data, and a save waits for the answer. Nobody can press it here.
      : ENGINE === 'firefox' ? {firefoxUserPrefs: {'dom.storageManager.prompt.testing': true, 'dom.storageManager.prompt.testing.allow': true}} : {});
  report.browser = browser.version();
  try {
    // A new learner opens Settings before any start. That sends no request to the
    // runtime. Its button fetches no Linux: only
    // the frame's page, its scripts, and the lists of files and of versions.
    // This is the first visit, because the runtime keeps its notices after a visit.
    const reader = await browser.newContext();
    // The browser asks to save data, so the lesson does not start Linux by itself (linux-line.mjs).
    await reader.addInitScript(() => Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}}));
    const looker = await reader.newPage();
    await looker.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await looker.locator('#app-status-open:enabled').waitFor();
    await looker.click('#app-status-open');
    await looker.locator('#runtime-look').waitFor();
    await looker.waitForTimeout(2000);
    assert.deepEqual(state.asked, [], 'opening Settings asks for nothing');
    await looker.click('#runtime-look');
    await looker.waitForFunction(() => /not saved/.test(document.querySelector('#runtime-offline-status')?.textContent ?? ''));
    await looker.waitForTimeout(5000);
    report.settingsOnly = {files: state.asked.map(name => name.slice(name.lastIndexOf('/') + 1)), bytes: state.runtimeBytes};
    assert.deepEqual([...new Set(report.settingsOnly.files)].sort(), ['frame.html', 'frame.mjs', 'offline-manifest.json', 'status.json', 'sw.js'], 'Settings downloads no Linux');
    await reader.close();

    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });

    // The home page is the course's contents. It starts nothing; its Start link leads to 1.1.
    await page.goto(origin + '/c-foundry/');
    await page.locator('[data-next-link]').waitFor();
    assert.equal(await frameCount(page), 0, 'the home page opens no frame');
    assert.equal(await page.getAttribute('[data-next-link]', 'href'), 'chapters/first-program/lesson-1/');
    let started;

    // Lesson 1.1 in a new document: its first build starts Linux in a new frame.
    await page.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await page.locator('#app-status-open:enabled').waitFor();
    assert.equal(await chosen(page), 'gcc', 'GCC is the default');
    // Every build seems to take 9 seconds longer, so that three are slow in a row.
    await page.evaluate(() => {
      const now = performance.now.bind(performance);
      let extra = 0;
      performance.now = () => now() + (extra += 9000);
    });
    // Files that an older version left here from visits. Nobody saved them.
    await page.evaluate(async () => { await (await caches.open('runtime ' + location.origin + '/runtime-linux/v0.2.0-rc.2/')).put('/x', new Response('old')); });
    report.firstGcc = await build(page, L11);
    assert.match(report.firstGcc.output, /Hello, C!/);
    assert.equal(await frameCount(page), 1);
    report.secondGcc = await build(page, L11);
    assert.equal(await outcome(page), 'done');
    await page.waitForFunction(async () => !(await caches.keys()).some(name => name.includes('v0.2.0-rc.2')), null, {timeout: 30_000});
    assert.equal(await page.locator('.slow-build-offer').count(), 0);
    report.thirdGcc = await build(page, L11);
    // The offer comes after the hint under Output. Switch makes the choice.
    await page.locator('.slow-build-offer').waitFor();
    assert.match(await page.textContent(L11 + ' [data-hint] + .slow-build-offer'), /^Builds are slow on this device\./);
    await page.locator('.slow-build-offer button.primary').click();
    assert.equal(await chosen(page), 'tinycc');
    assert.equal(await page.evaluate(() => localStorage.getItem('c-foundry:compiler')), 'tinycc');
    report.tinycc = await build(page, L11);
    assert.match(report.tinycc.output, /Hello, C!/);
    assert.match(report.tinycc.status, /^Built with TinyCC and ran/);
    report.secondTinycc = await build(page, L11);
    // A new learner gets no offer to save Linux in a lesson.
    await page.waitForTimeout(3000);
    const offer = page.locator(L11 + ' .runtime-offer:not(.slow-build-offer)');
    assert.equal(await offer.count(), 0);

    // Next: the same frame window, no new start, the setting kept.
    await page.evaluate(() => { document.querySelector('iframe.lab-runtime-frame').contentWindow.kept = true; });
    const runtimeBytes = state.runtimeBytes;
    await page.locator('a[rel="next"]').first().click();
    await page.locator(L12 + ' [data-build]').waitFor();
    report.next = await page.evaluate(() => ({address: location.pathname,
      frames: document.querySelectorAll('iframe.lab-runtime-frame').length,
      sameFrame: document.querySelector('iframe.lab-runtime-frame')?.contentWindow.kept === true,
      tinycc: document.querySelector('#settings-compiler input:checked')?.value}));
    assert.equal(report.next.sameFrame, true, 'the frame survives Next');
    assert.equal(report.next.tinycc, 'tinycc', 'the choice is for every lesson');
    report.nextTinycc = await build(page, L12);
    await choose(page, 'gcc');
    report.nextGcc = await build(page, L12);
    report.nextRuntimeBytes = state.runtimeBytes - runtimeBytes;

    // Free memory, then the next build restores again in the same frame.
    await runner(page, '[data-runner-free]');
    await page.waitForFunction(() => /memory is free/.test(document.querySelector('[data-runner-status]').textContent));
    await page.keyboard.press('Escape');
    // The runtime kept the files it fetched, so this start needs no network.
    state.runtimeOnline = false;
    report.afterFree = await build(page, L12);
    assert.match(report.afterFree.output, /First\nSecond/);
    state.runtimeOnline = true;
    assert.equal(await frameCount(page), 1);
    // Stop during a run stops Linux; the next build starts it again.
    await page.locator(L12 + ' [data-code]').fill('#include <unistd.h>\nint main(void) { sleep(25); return 0; }');
    await page.locator(L12 + ' [data-build]').click();
    await page.waitForFunction(s => /^Running/.test(document.querySelector(s).textContent), L12 + ' [data-status]', {timeout: 120_000});
    started = Date.now();
    await runner(page, '[data-runner-stop]');
    await page.waitForFunction(s => /stopped/i.test(document.querySelector(s).textContent), L12 + ' [data-status]');
    report.stopRun = {ms: Date.now() - started, status: await page.textContent(L12 + ' [data-status]')};
    assert.equal(await outcome(page), 'stopped');
    await page.keyboard.press('Escape');
    await page.locator(L12 + ' [data-code]').evaluate(code => {
      code.value = code.defaultValue;
      code.dispatchEvent(new Event('input'));
    });
    report.afterStop = await build(page, L12);
    assert.match(report.afterStop.output, /First\nSecond/);

    // Save the course from Settings, with the header busy. tests/offline-browser.cjs then goes through the lessons.
    await openLinux(page);
    await page.waitForFunction(() => /not saved/.test(document.querySelector('#runtime-offline-status')?.textContent ?? ''));
    started = Date.now();
    await page.click('#runtime-save');
    await page.waitForSelector('#app-status-open .lab-header-badge[data-badge="busy"]', {state: 'attached'});
    await page.waitForFunction(() => /^Every lesson and Linux are saved|could not be saved|no room|Saving stopped|has changed since/.test(
      document.querySelector('#runtime-offline-status').textContent), null, {timeout: 900_000}).catch(async error => {
      throw Error(`${error.message} Settings says: ${await page.textContent('#runtime-offline-status')}`);
    });
    report.save = {ms: Date.now() - started, status: await page.textContent('#runtime-offline-status'),
      storage: await page.textContent('#runtime-storage')};
    assert.match(report.save.status, /^Every lesson and Linux are saved on this device/);
    assert.equal(await page.locator('#runtime-save').isVisible(), false);
    assert.equal(await frameCount(page), 1, 'the save had its own frame');
    await page.click('[data-status-close]');

    // Every runtime request refused: start from the saved copy.
    if (ENGINE === 'chromium') {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.clearBrowserCache');
    }
    state.runtimeOnline = false;
    const refused = state.refused;
    await page.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await choose(page, 'gcc');
    report.savedGcc = await build(page, L11);
    report.savedGcc.refused = state.refused - refused;
    assert.match(report.savedGcc.output, /Hello, C!/);
    await choose(page, 'tinycc');
    report.savedTinycc = await build(page, L11);
    state.runtimeOnline = true;

    // Remove, after its warning.
    await openLinux(page);
    await page.waitForSelector('#runtime-remove:not([hidden])');
    await page.click('#runtime-remove');
    report.removeWarning = await page.textContent('#runtime-remove-confirmation p');
    await page.click('#runtime-confirm-remove');
    await page.waitForFunction(() => /was removed/.test(document.querySelector('#runtime-offline-status').textContent));
    await page.click('[data-status-close]');
    await choose(page, 'gcc');
    report.pageErrors = errors;
    assert.deepEqual(errors, []);

    // A device where the warm snapshot cannot restore (here it answers 404):
    // Linux boots normally, with GCC only. TinyCC says why, not compiler output.
    const slow = await browser.newContext();
    const other = await slow.newPage();
    // Only in the page: Linux's frames share its storage, and one that loads later would undo the choice of GCC.
    await other.addInitScript(() => { if (window !== top) return; try {
      localStorage.setItem('c-foundry:code-runner-intro:2', '1');
      localStorage.setItem('c-foundry:compiler', 'tinycc');
    } catch {} });
    state.missing.add(RUNTIME_PATH + 'prepared.gz');
    await other.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await other.locator('#app-status-open:enabled').waitFor();
    report.noSnapshotTinycc = await build(other, L11);
    assert.match(report.noSnapshotTinycc.status, /^TinyCC is not available: Linux started without its fast start/);
    assert.match(report.noSnapshotTinycc.status, /Choose GCC in Settings/);
    assert.equal(await outcome(other), 'no-compiler');
    // The choices in Settings stay still while its Linux part loads, so a quick tap on a choice does not miss.
    const moved = await other.evaluate(async () => {
      const top = () => document.querySelector('#settings-compiler input[value=gcc]').getBoundingClientRect().top;
      document.getElementById('app-status-open').click();
      const first = top();
      // The panel settles just after it opens, sooner than anyone can press the next button.
      await new Promise(resolve => setTimeout(resolve, 300));
      document.getElementById('runtime-look').click();
      while (!/saved/.test(document.querySelector('#runtime-offline-status')?.textContent ?? '')) await new Promise(requestAnimationFrame);
      await new Promise(resolve => setTimeout(resolve, 500));
      const by = top() - first;
      document.querySelector('[data-status-close]').click();
      return by;
    });
    assert.ok(Math.abs(moved) < 1, `the compiler choice moved by ${moved} px`);
    await choose(other, 'gcc');
    report.noSnapshotGcc = await build(other, L11);
    assert.match(report.noSnapshotGcc.output, /Hello, C!/, report.noSnapshotGcc.status);
    state.missing.clear();
    await slow.close();

    // An older version that the learner saved: the first finished program brings one offer
    // of the new one, with its size and source link. It makes way for the offer of
    // TinyCC after three slow builds, and comes back. Not now ends it for good.
    const later = await browser.newContext();
    const third = await later.newPage();
    await third.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
    await third.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
    await third.evaluate(async () => {
      const base = location.origin + '/runtime-linux/v0.2.0-rc.1/';
      await (await caches.open('runtime ' + base)).put(base + 'index.html', new Response('old'));
      localStorage.setItem('c-foundry:runtime:saved', JSON.stringify({version: 'v0.2.0-rc.1', label: 'runtime-linux v0.2.0-rc.1'}));
      const now = performance.now.bind(performance);
      let extra = 0;
      window.slower = 9000;
      performance.now = () => now() + (extra += window.slower);
    });
    // Stop while Linux starts, then build at once. runtime-linux v0.2.0-rc.3 ends
    // the first start, so the second asks for the start file again. No late stop
    // reaches the second start: this build and the next ones keep its Linux.
    state.slow = '/prepared.gz';
    state.asked.length = 0;
    await third.locator(L11 + ' [data-build]').click();
    while (!state.asked.some(name => name.endsWith(state.slow))) await third.waitForTimeout(50);
    await third.evaluate(() => window.cFoundryCodeRunner.release());
    report.stopInStart = await build(third, L11);
    assert.match(report.stopInStart.output, /Hello, C!/, report.stopInStart.status);
    assert.equal(state.asked.filter(name => name.endsWith(state.slow)).length, 2, 'the first start ended');
    assert.equal(await frameCount(third), 1);
    state.slow = null;
    const update = third.locator(L11 + ' [data-hint] + .runtime-offer:not(.slow-build-offer)');
    await update.waitFor();
    await build(third, L11);
    assert.equal(await update.count(), 1);
    await build(third, L11);
    await third.locator('.slow-build-offer[data-state=open]').waitFor();
    assert.equal(await update.count(), 0, 'one offer at a time');
    await third.locator('.slow-build-offer button:not(.primary)').click();
    await build(third, L11);
    await update.waitFor();
    report.offer = await update.textContent();
    assert.match(report.offer, /^This course now uses a newer version of Linux than the one on this device\. Save the new version\? About \d+ MB more\. The old version is then removed\./);
    assert.equal(await third.evaluate(() => caches.has('runtime ' + location.origin + '/runtime-linux/v0.2.0-rc.1/')), true, 'a saved copy stays');
    assert.equal(await update.locator('[data-source-link]').count(), 1);
    await update.locator('[data-offer-later]').click();
    assert.match(await update.textContent(), /^Nothing was saved\. You can save this course in Settings\.$/);
    await later.close();

    // The browser blocks storage for the site: Linux works, and only saving does not.
    if (ENGINE === 'chromium') {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'c-foundry-blocked-'));
      fs.mkdirSync(path.join(profile, 'Default'));
      fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({profile: {default_content_setting_values: {cookies: 2}}}));
      const blocked = await playwright.chromium.launchPersistentContext(profile, {executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
      try {
        const fifth = blocked.pages()[0];
        await fifth.goto(origin + '/c-foundry/chapters/first-program/lesson-1/');
        await fifth.locator('#app-status-open:enabled').waitFor();
        assert.equal(await fifth.evaluate(() => { try { return Boolean(localStorage); } catch { return false; } }), false);
        await openStep(fifth, L11, 'run');
        report.blocked = await build(fifth, L11);
        assert.match(report.blocked.output, /Hello, C!/, report.blocked.status);
        await fifth.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
        await openLinux(fifth);
        await fifth.waitForFunction(() => /^Your browser blocks storage for this site, so Linux cannot be saved\. It still works/
          .test(document.querySelector('#runtime-offline-status')?.textContent ?? ''));
        assert.equal(await fifth.locator('#runtime-save').isVisible(), false);
      } finally {
        await blocked.close();
        fs.rmSync(profile, {recursive: true, force: true});
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  const text = JSON.stringify(report, null, 2) + '\n';
  if (reportFile) fs.writeFileSync(reportFile, text);
  process.stdout.write(text);
}

// tests/compiler-compare.cjs reuses the release check, the server and build().
module.exports = {checkRelease, serve, build, choose, openStep};
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
