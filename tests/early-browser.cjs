// The early start of Linux (site/early.mjs) on the pinned runtime: when it starts
// and when not, that it downloads nothing, stays quiet, and makes way at once.
// It starts its own server on a free port, to see what the browser really asks for.
// Usage: node tests/early-browser.cjs RUNTIME_ROOT [COURSE_DIR]
// TIMES=5 only measures: a build chosen 0, 3, 8 and 20 seconds after the page opens.
const playwright = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {checkRelease, serve} = require('./runtime-browser.cjs');
(async () => {
  const release = path.resolve(process.argv[2]);
  checkRelease(release);
  // The early start says nothing on the page about why it stays away. In this copy it
  // tells the console. (A route of Playwright's would go around the runtime's worker.)
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'early-'));
  fs.cpSync(path.resolve(process.argv[3] ?? path.join(__dirname, '../.work/web/c-foundry')), copy, {recursive: true});
  const early = path.join(copy, 'early.mjs'), code = fs.readFileSync(early, 'utf8');
  assert.ok(code.includes('report = () => {}') && code.includes('} catch { /*'));
  fs.writeFileSync(early, code.replace('report = () => {}', 'report = (...all) => console.debug("early", ...all)')
    .replace('} catch { /*', '} catch (error) { report("error", String(error)); /*'));
  const site = await serve(release, {site: copy});
  const root = site.origin + '/c-foundry/';
  const browser = await playwright[process.env.BROWSER || 'chromium'].launch({executablePath: process.env.CHROMIUM, headless: true});
  const INTRO = 'c-foundry:code-runner-intro:2', LESSON = root + 'chapters/first-program/lesson-1/';
  const version = '/runtime-linux/v', heard = [];
  // A learner whose files are saved, by one start and build as on a first visit.
  const learner = async ({saved = true, before} = {}) => {
    const context = await browser.newContext({viewport: {width: 1000, height: 800}, reducedMotion: 'reduce'});
    context.on('console', message => { if (message.text().startsWith('early ')) heard.push(message.text().slice(6)); });
    if (saved) {
      await context.addInitScript(key => { try { localStorage.setItem(key, '1'); } catch { /* about:blank */ } }, INTRO);
      const page = await open(context);
      await build(page);
      // The worker keeps the files after the build.
      const whole = () => page.evaluate(async () => {
        const app = document.querySelector('script[type=module]').src;
        const {runtime_url} = (await (await fetch(new URL('runtime.json', app))).json()).runtimes[0];
        const {savedFiles} = await import(new URL('early.mjs', app).href);
        return Boolean(await savedFiles(runtime_url));
      });
      for (let tries = 0; !await whole(); tries += 1) {
        assert.ok(tries < 120, 'the worker keeps the files');
        await seconds(1);
      }
      await page.close();
    }
    if (before) await context.addInitScript(before);
    return context;
  };
  const open = async (context, address = LESSON) => {
    const page = await context.newPage();
    page.errors = [];
    page.on('pageerror', error => page.errors.push(error.message));
    await page.goto(address);
    await page.waitForFunction(() => window.cFoundryCodeRunner && document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
    return page;
  };
  const reason = page => page.evaluate(() => cFoundryCodeRunner.reason);
  const state = page => page.evaluate(() => [cFoundryCodeRunner.state, cFoundryCodeRunner.boots, cFoundryCodeRunner.availability].join());
  const saying = (page, words, timeout = 60000) => page.waitForFunction(words => cFoundryCodeRunner.reason.includes(words), words, {timeout, polling: 50})
    .catch(async error => { throw Error(`"${words}" was not said. ${await state(page)}: ${await reason(page)}; heard: ${heard.splice(0).join(', ')}`, {cause: error}); });
  const build = async page => {
    if (await page.locator('[data-step=run] .step-title button[aria-expanded=false]').count()) await page.locator('[data-step=run] .step-title button').click();
    return page.evaluate(() => new Promise((resolve, reject) => {
      const status = document.querySelector('[data-status]'), start = performance.now();
      const look = () => {
        if (/^Built and ran/.test(status.textContent)) { watch.disconnect(); resolve(Math.round(performance.now() - start)); }
        else if (/^(Linux|Build|This version) .*(could not|cannot|stopped|did not|withdrawn)/.test(status.textContent)) { watch.disconnect(); reject(Error(status.textContent)); }
      };
      const watch = new MutationObserver(look);
      watch.observe(status, {childList: true, subtree: true, characterData: true});
      document.querySelector('[data-build]').click();
    }));
  };
  const quiet = async page => {
    assert.equal(await page.locator('dialog[open]').count(), 0, 'no dialog');
    assert.equal(await page.textContent('[data-status]'), '');
    assert.deepEqual(page.errors, []);
  };
  const seconds = ms => new Promise(resolve => setTimeout(resolve, ms * 1000));
  try {
    if (process.env.TIMES) {
      const context = await learner();
      for (let i = 0; i < Number(process.env.TIMES); i += 1) for (const early of [false, true]) for (const after of [0, 3, 8, 20]) {
        if (!early && after) continue;
        const page = await context.newPage();
        // Without the lock's service the early start stays away, as in an old browser.
        if (!early) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', {value: undefined}));
        await page.goto(LESSON);
        await page.waitForFunction(() => window.cFoundryCodeRunner && document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
        await seconds(after);
        const said = await reason(page), took = await build(page), next = await build(page);
        console.log(JSON.stringify({early, after, took, next, said: said.slice(0, 40), load: os.loadavg()[0].toFixed(1)}));
        await page.close();
      }
      return;
    }
    // A first visit: no file is saved and the introduction was not read. Nothing starts or loads.
    {
      const context = await learner({saved: false}), asked = [];
      context.on('request', request => { if (request.url().includes(version)) asked.push(request.url()); });
      for (const read of [false, true]) {
        if (read) await context.addInitScript(key => { try { localStorage.setItem(key, '1'); } catch { /* about:blank */ } }, INTRO);
        const page = await open(context);
        await seconds(3);
        assert.equal(await state(page), 'stopped,0,neutral');
        assert.deepEqual(asked, []);
        await quiet(page);
        await page.close();
      }
      await context.close();
    }
    const context = await learner();
    // A later visit: it starts, builds its own program and says so. The lesson does not change.
    {
      site.state.asked.length = 0;
      const page = await open(context), before = await page.evaluate(() => JSON.stringify(localStorage));
      await saying(page, 'starting early');
      assert.match(await state(page), /^starting,1,busy$/);
      await saying(page, 'tiny program');
      assert.match(await state(page), /^ready,1,ready$/);
      await quiet(page);
      await page.click('#code-runner-open');
      assert.match(await page.textContent('[data-runner-status]'), /^Linux is ready\. It builds a tiny program of its own/);
      assert.equal(await page.textContent('[data-runner-time]'), 'No completed run');
      await page.keyboard.press('Escape');
      await saying(page, 'Linux and the C compiler are ready.', 120000);
      await quiet(page);
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), before);
      // Of the runtime only the status file came from the network.
      // The browser may also look for a new version of the runtime's worker.
      const files = new Set(site.state.asked.map(name => name.split('/').at(-1)));
      files.delete('sw.js');
      assert.deepEqual([...files], ['status.json']);
      // Its folder is gone, and the learner's has only the learner's build.
      await build(page);
      assert.equal(await page.textContent('[data-output]'), 'Hello, C!');
      const frame = page.frames().find(item => item.url().includes(version));
      assert.ok(frame);
      assert.match(await state(page), /^ready,1,ready$/, 'the same Linux');
      // The next lesson has the same Linux and no second early start.
      await page.evaluate(() => document.querySelector('a[href*="lesson-2"]').click());
      await page.waitForURL(/lesson-2/);
      await seconds(1);
      assert.match(await state(page), /^ready,1,ready$/);
      assert.deepEqual(page.errors, []);
      await page.close();
    }
    // The learner builds at once, in the start, and in the tiny build.
    for (const [name, wait] of [['at once', async () => {}], ['in the start', page => saying(page, 'starting early')], ['in the tiny build', async page => { await saying(page, 'tiny program'); await seconds(1); }]]) {
      const page = await open(context);
      await wait(page);
      const took = await build(page);
      assert.equal(await page.textContent('[data-output]'), 'Hello, C!', name);
      assert.match(await state(page), /^ready,1,ready$/, name);
      assert.doesNotMatch(await reason(page), /tiny/);
      assert.deepEqual(page.errors, []);
      console.log(`${name}: ${took} ms`);
      await page.close();
    }
    // Two tabs: only one starts early. The other one starts Linux for its own build.
    {
      const one = await open(context);
      await saying(one, 'starting early');
      const two = await open(context);
      await seconds(3);
      assert.equal(await state(two), 'stopped,0,neutral');
      await quiet(two);
      await build(two);
      assert.match(await state(two), /^ready,1,/);
      await one.close();
      // Tab two holds Linux, so a third one does not start early either.
      const three = await open(context);
      await seconds(3);
      assert.equal(await state(three), 'stopped,0,neutral');
      await two.close();
      await three.close();
    }
    // A page left at once, and one that a start is stopped on.
    {
      const page = await open(context);
      await saying(page, 'starting early');
      await page.goto('about:blank');
      await page.goto(LESSON);
      await page.waitForFunction(() => window.cFoundryCodeRunner);
      await saying(page, 'starting early');
      await page.click('#code-runner-open');
      await page.click('[data-runner-stop]');
      await seconds(3);
      assert.match(await state(page), /^stopped,1,neutral$/);
      await quiet(page);
      await page.close();
    }
    // A file that went missing: not downloaded, no dialog, and the learner's build works.
    {
      const page = await open(context);
      await saying(page, 'starting early');
      await page.close();
      const other = await context.newPage();
      await other.addInitScript(() => {
        // The list says that all is there, but one file is not.
        const match = Cache.prototype.match;
        let seen = 0;
        Cache.prototype.match = function (request, ...rest) {
          const gone = String(request?.url ?? request).endsWith('/prepared.gz') && window === top && seen++ > 0;
          return gone ? Promise.resolve(undefined) : match.call(this, request, ...rest);
        };
      });
      await other.goto(LESSON);
      await other.waitForFunction(() => window.cFoundryCodeRunner?.boots === 1);
      await other.waitForFunction(() => cFoundryCodeRunner.state === 'stopped');
      await seconds(2);
      assert.match(await state(other), /^stopped,1,neutral$/);
      assert.match(await reason(other), /^Linux starts on your first Build and run/);
      other.errors = [];
      await quiet(other);
      await build(other);
      await other.close();
    }
    // A version that was withdrawn does not start, and says so only when the learner builds.
    {
      site.state.status = {state: 'withdrawn', withdrawn: true, notice: 'This version was withdrawn.'};
      const page = await open(context);
      await page.waitForFunction(() => window.cFoundryCodeRunner.boots === 1);
      await page.waitForFunction(() => cFoundryCodeRunner.state === 'stopped', null, {timeout: 60000});
      await seconds(1);
      assert.match(await state(page), /^stopped,1,neutral$/);
      await quiet(page);
      await assert.rejects(build(page), /withdrawn/);
      site.state.status = {state: 'hosted'};
      await page.close();
    }
    // Without a connection to the runtime it starts all the same.
    {
      site.state.runtimeOnline = false;
      const page = await open(context);
      await saying(page, 'tiny program', 60000);
      site.state.runtimeOnline = true;
      await page.close();
    }
    await context.close();
    // Data saving and a low battery, as the browser tells them.
    for (const [name, script] of [
      ['data saving', () => Object.defineProperty(Navigator.prototype, 'connection', {value: {saveData: true}})],
      ['a low battery', () => { Navigator.prototype.getBattery = async () => ({level: 0.15, charging: false}); }],
    ]) {
      const spared = await learner({before: script}), page = await open(spared);
      await seconds(3);
      assert.equal(await state(page), 'stopped,0,neutral', name);
      await quiet(page);
      await spared.close();
    }
    console.log('PASS early start: not on a first visit, with data saving or a low battery, or beside another tab; no download, no dialog, and the learner first');
  } finally {
    await browser.close();
    site.server.close();
    fs.rmSync(copy, {recursive: true});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
