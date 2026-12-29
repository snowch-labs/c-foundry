// The course without a connection, with the real worker, the real Linux and a
// server that destroys every connection. A learner saves the course in Settings
// on one lesson. Then a lesson that this browser never opened opens in a new
// tab, a program builds and runs there, and the way to the next lesson works.
// Usage: node tests/offline-browser.cjs RUNTIME_ROOT   (BROWSER=firefox or webkit)
const assert = require('node:assert/strict');
const path = require('node:path');
const playwright = require('playwright');
const {checkRelease, serve, build, openStep} = require('./runtime-browser.cjs');

const ENGINE = process.env.BROWSER || 'chromium';
const SHOTS = process.env.SHOTS;
const says = (page, pattern, timeout = 60_000) => page.waitForFunction(source =>
  new RegExp(source).test(document.querySelector('#runtime-offline-status')?.textContent ?? ''), pattern.source, {timeout});

// Throws an error that says what the offline panel says, with the wait's own error as its cause.
async function failWithPanel(page, what, error) {
  // A page that has crashed cannot be read: then say so.
  const panel = await page.evaluate(() => ['#runtime-offline-status', '#runtime-size', '#runtime-save-note', '#runtime-retry']
    .map(name => { const node = document.querySelector(name); return `${name}: ${node?.hidden ? '(hidden) ' : ''}${node?.textContent ?? '(none)'}`; }))
    .catch(problem => { throw new Error(`${what} The page could not be read: ${problem.message}`, {cause: error}); });
  throw new Error(`${what} The panel says:\n  ` + panel.join('\n  '), {cause: error});
}

async function main() {
  const root = path.resolve(process.argv[2] ?? '');
  checkRelease(root);
  const {server, state, origin} = await serve(root);
  const course = origin + '/c-foundry/';
  const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'}
    : ENGINE === 'firefox' ? {firefoxUserPrefs: {'dom.storageManager.prompt.testing': true, 'dom.storageManager.prompt.testing.allow': true}} : {});
  const report = {};
  try {
    const context = await browser.newContext({viewport: {width: 390, height: 844}});
    const errors = [];
    context.on('page', page => page.on('pageerror', error => {
      // WebKit reports a request that failed here too, also one that the course handles.
      if (!/access control checks/.test(error)) errors.push(String(error));
    }));
    // A learner who has saved nothing: the connection ends in the middle of a lesson.
    // A lesson read before opens in place, and another one leaves the page as it is.
    const reader = await browser.newContext({viewport: {width: 390, height: 844}}), read = await reader.newPage();
    const first = course + 'chapters/values/';
    const chapterDone = async () => { await read.locator('#app-status-open:enabled').waitFor(); await read.waitForFunction(() => window.cFoundryOfflineReady); };
    await read.goto(first + 'lesson-2/');
    await chapterDone();
    await read.goto(first + 'lesson-1/');
    await chapterDone();
    await read.locator('[data-code]').focus();
    await read.keyboard.type('// mine');
    await read.evaluate(() => { window.mark = 'same'; });
    state.online = false;
    server.closeAllConnections();
    await read.locator('.pager a[rel=next]').click();
    await read.waitForSelector('article[data-lesson="values-2"]');
    await read.locator('.pager a[rel=next]').click();
    await read.locator('[data-not-loaded]').waitFor();
    assert.match(await read.textContent('[data-not-loaded]'), /Your work is still here\. Check your connection/);
    assert.equal(await read.evaluate(() => window.mark), 'same');
    assert.equal(read.url(), first + 'lesson-2/');
    await read.goto(first + 'lesson-3/');
    assert.equal(await read.textContent('h1'), 'This page is not on this device');
    state.online = true;
    await reader.close();
    const page = await context.newPage();
    const shot = async (tab, name) => { if (SHOTS) await tab.screenshot({path: path.join(SHOTS, name + '.png')}); };
    await page.goto(course + 'chapters/first-program/lesson-1/');
    await page.locator('#app-status-open:enabled').click();
    await page.locator('#runtime-look').waitFor();
    assert.equal(await page.textContent('#runtime-look'), 'Save this course');
    await shot(page, 'settings-1');
    await page.click('#runtime-look');
    // When the panel does not get there, say what it says, so that a failure names its cause (issue 147).
    // The shared shell may wait up to 60 s for the size of the lessons on a slow machine (shared issue 138).
    await says(page, /^This course is not saved on this device\./, 75_000)
      .catch(error => failWithPanel(page, 'The panel did not say that the course is not saved.', error));
    await page.locator('#runtime-save:enabled').waitFor({timeout: 75_000})
      .catch(error => failWithPanel(page, 'Save did not turn on.', error));
    report.size = await page.textContent('#runtime-size');
    await shot(page, 'settings-2');
    const began = Date.now();
    await page.click('#runtime-save');
    await page.waitForTimeout(1500);
    await shot(page, 'settings-3');
    await says(page, /^Every lesson and Linux are saved on this device, and every file was checked\.$/, 600_000);
    report.savedMs = Date.now() - began;
    assert.equal(await page.getAttribute('#app-status-open', 'data-runtime-state'), 'saved');
    await shot(page, 'settings-4');
    await page.close();

    state.online = false;
    server.closeAllConnections();
    const other = await context.newPage();
    // Every page of the course, from its own list, each as a new load.
    await other.goto(course);
    const pages = await other.evaluate(async () => {
      const names = (await caches.keys()).filter(name => name.includes(':lessons-'));
      const cache = await caches.open(names[0]);
      const found = (await cache.keys()).map(request => request.url).filter(url => url.endsWith('/index.html'));
      // A page that moved sends the browser on, so its check waits for the page it leads to.
      return Promise.all(found.map(async url => ({url, moved: /http-equiv="refresh"/.test(await (await cache.match(url)).text())})));
    });
    assert.ok(pages.length > 40, String(pages.length));
    for (const {url, moved} of pages) {
      const address = url.replace(/index\.html$/, '');
      const answer = await other.goto(address);
      assert.equal(answer.status(), 200, url);
      if (moved) await other.waitForURL(now => now.href !== address, {waitUntil: 'load'});
      await other.locator('main h1').first().waitFor({state: 'attached', timeout: 10_000});
    }
    report.pages = pages.length;
    const lesson = 'article[data-lesson="pointers-1"]';
    await other.goto(course + 'chapters/pointers/lesson-1/');
    await other.locator('#app-status-open:enabled').waitFor();
    await openStep(other, lesson, 'run');
    report.offline = await build(other, lesson);
    assert.match(report.offline.status, /^Built and ran/, report.offline.output);
    await other.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
    await shot(other, 'offline-run');
    // A link to another lesson changes the page in place, and Linux stays.
    await other.locator('a[href$="lesson-2/"]:visible').first().click();
    await other.waitForSelector('article[data-lesson="pointers-2"]');
    assert.equal(await other.evaluate(() => Boolean(window.cFoundryCodeRunner)), true);
    await other.click('#app-status-open');
    await says(other, /^This course is saved on this device\.$/);
    await shot(other, 'settings-5');
    assert.deepEqual(errors, []);
    console.log('PASS offline', JSON.stringify(report));
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
