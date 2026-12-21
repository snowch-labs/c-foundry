// SPIKE. Chapter 1 on the pinned runtime, through its frame, in headless
// Chrome, with the release's own bytes served by serve.cjs.
//
// Scenario "main" (the default):
//  1. Lesson 1.1, first Build and run with GCC: start (warm snapshot
//     restore), then the build.
//  2. A second Build and run with GCC.
//  3. A build with TinyCC.
//  4. Next to Lesson 1.2: the same frame and the same Linux, no new start.
//     Build there with TinyCC, then with GCC.
//  5. Save the runtime for offline use from a click in the course page,
//     refuse every runtime request, reload, and build Lesson 1.1 from the
//     saved copy. The course's own pages stay online: the spike has no
//     course worker.
//  6. A save sent with no recent learner action is refused.
// Scenario "tinycc-first": a fresh browser, TinyCC chosen, then the first
//   Build and run.
// Scenario "slow-10", "slow-20", "slow-40": runtime files served at that
//   many Mbit/s in all; a fresh browser and the first GCC Build and run.
// Scenario "no-snapshot": the snapshot file answers 404, so the frame boots
//   normally. GCC builds; TinyCC is refused with a message.
//
// Usage: node measure.cjs RUNTIME_ROOT [PORT] [SCENARIO...]
// Set CHROMIUM and NODE_PATH (Playwright). Prints one JSON report.
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const {chromium} = require('playwright');
const {serve} = require('./serve.cjs');

const LESSON = '/c-foundry/chapters/first-program/lesson-1/';
const A11 = '.pilot-lesson[data-lesson="first-program-1"]';
const A12 = '.pilot-lesson[data-lesson="first-program-2"]';

const free = (port) => new Promise((resolve) => {
  const socket = net.connect(port, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(false); });
  socket.once('error', () => resolve(true));
});

// Click Build and run and wait for a final status. Records the runtime bytes
// served before the start finished and after it.
async function buildAndWait(page, article, state) {
  const lesson = page.locator(article);
  const before = Date.now(), bytes = state.runtimeBytes;
  const starts = await page.evaluate(() => globalThis.__runtimeSpike?.starts.length ?? 0);
  await lesson.locator('[data-build]').click();
  let startBytes = null;
  for (;;) {
    const done = await page.evaluate(([selector, starts]) => ({
      status: /^(Built and ran|Ran the last|Build failed|Linux stopped|Linux could not|Program exited|Compilation timed out)/
        .test(document.querySelector(selector + ' [data-status]')?.textContent ?? ''),
      started: (globalThis.__runtimeSpike?.starts.length ?? 0) > starts,
    }), [article, starts]);
    if (done.started && startBytes === null) startBytes = state.runtimeBytes - bytes;
    if (done.status) break;
    if (Date.now() - before > 600000) throw Error('No result after 10 minutes');
    await page.waitForTimeout(50);
  }
  const result = {wallMs: Date.now() - before, status: await lesson.locator('[data-status]').textContent(),
    output: (await lesson.locator('[data-output]').textContent()).slice(0, 300)};
  if (startBytes !== null) result.runtimeBytes = {start: startBytes, afterStart: state.runtimeBytes - bytes - startBytes};
  else result.runtimeBytes = state.runtimeBytes - bytes;
  return result;
}

async function open(browser, origin, {tinycc = false} = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((tinycc) => {
    try {
      localStorage.setItem('c-foundry:code-runner-intro:1', '1');
      if (tinycc && !sessionStorage.getItem('spike-set')) {
        localStorage.setItem('c-foundry:compiler', 'tinycc');
        sessionStorage.setItem('spike-set', '1');
      }
    } catch {}
  }, tinycc);
  await page.goto(origin + LESSON);
  await page.locator(A11 + ' [data-compiler]').waitFor();
  return {context, page, errors};
}

const timings = (page) => page.evaluate(() => globalThis.__runtimeSpike);

async function mainScenario(browser, origin, state) {
  const steps = {};
  const {context, page, errors} = await open(browser, origin);
  assert.equal(await page.locator(A11 + ' [data-compiler]').isChecked(), false, 'GCC is the default');
  steps.firstGcc = await buildAndWait(page, A11, state);
  assert.match(steps.firstGcc.output, /Hello, C!/);
  steps.secondGcc = await buildAndWait(page, A11, state);
  steps.thirdGcc = await buildAndWait(page, A11, state);
  await page.locator(A11 + ' [data-compiler]').check();
  steps.tinycc = await buildAndWait(page, A11, state);
  assert.match(steps.tinycc.output, /Hello, C!/);
  steps.secondTinycc = await buildAndWait(page, A11, state);

  // Mark the frame's window, then follow Next. The router swaps the page in place.
  await page.evaluate(() => { document.querySelector('iframe.runtime-frame').contentWindow.spikeMark = 'kept'; });
  await page.locator('a[rel="next"]').first().click();
  await page.locator(A12 + ' [data-build]').waitFor();
  steps.next = await page.evaluate(() => ({
    address: location.pathname,
    frames: document.querySelectorAll('iframe.runtime-frame').length,
    sameFrame: document.querySelector('iframe.runtime-frame')?.contentWindow.spikeMark === 'kept',
    tinyccChecked: document.querySelector('[data-compiler]')?.checked,
  }));
  assert.equal(steps.next.sameFrame, true, 'The frame survives Next');
  steps.afterNextTinycc = await buildAndWait(page, A12, state);
  await page.locator(A12 + ' [data-compiler]').uncheck();
  steps.afterNextGcc = await buildAndWait(page, A12, state);
  steps.timings = await timings(page);
  assert.equal(steps.timings.starts.length, 1, 'One start for the whole visit');

  // The course's own save control, as a click in the course page.
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.id = 'spike-save';
    button.textContent = 'Save Linux for offline use';
    button.addEventListener('click', () => {
      globalThis.__spikeSave = (async () => {
        const {runtimeFrame} = await import('/c-foundry/frame-client.mjs');
        const frame = document.querySelector('iframe.runtime-frame');
        const t0 = performance.now();
        const result = await runtimeFrame(frame.src.replace(/frame\.html$/, '')).call('save', {}, () => {});
        return {ms: Math.round(performance.now() - t0), ...result};
      })().catch((e) => ({error: e.message, code: e.code}));
    });
    document.body.append(button);
  });
  let bytes = state.runtimeBytes;
  await page.locator('#spike-save').click();
  steps.save = await (await page.waitForFunction(() => globalThis.__spikeSave, null, {timeout: 900000})).jsonValue();
  steps.save.runtimeBytes = state.runtimeBytes - bytes;
  assert.equal(steps.save.complete, true);

  // No learner action: page.evaluate counts as one in Chrome, so send the
  // save from a timer after the activation has expired.
  await page.evaluate(() => setTimeout(async () => {
    const {runtimeFrame} = await import('/c-foundry/frame-client.mjs');
    const frame = document.querySelector('iframe.runtime-frame');
    runtimeFrame(frame.src.replace(/frame\.html$/, '')).call('save')
      .then(() => { globalThis.__late = 'saved'; }, (e) => { globalThis.__late = e.code; });
  }, 7000));
  steps.saveWithoutAction = await (await page.waitForFunction(() => globalThis.__late, null, {timeout: 600000})).jsonValue();

  // Refuse every runtime request, reload, and build from the saved copy.
  state.runtimeOnline = false;
  const refused = state.refused;
  await page.goto(origin + LESSON);
  await page.locator(A11 + ' [data-compiler]').uncheck();
  steps.savedGcc = await buildAndWait(page, A11, state);
  steps.savedGcc.refusedRuntimeRequests = state.refused - refused;
  assert.match(steps.savedGcc.output, /Hello, C!/);
  steps.savedSecondGcc = await buildAndWait(page, A11, state);
  steps.savedTimings = await timings(page);
  state.runtimeOnline = true;
  steps.errors = errors;
  await context.close();
  return steps;
}

async function tinyccFirst(browser, origin, state) {
  const {context, page, errors} = await open(browser, origin, {tinycc: true});
  assert.equal(await page.locator(A11 + ' [data-compiler]').isChecked(), true);
  const steps = {first: await buildAndWait(page, A11, state)};
  assert.match(steps.first.output, /Hello, C!/);
  steps.second = await buildAndWait(page, A11, state);
  steps.timings = await timings(page);
  steps.errors = errors;
  await context.close();
  return steps;
}

async function noSnapshot(browser, origin, state) {
  state.missing.add('/runtime-linux/v0.2.0-rc.1/prepared.gz');
  try {
    const {context, page, errors} = await open(browser, origin);
    const steps = {firstGcc: await buildAndWait(page, A11, state)};
    assert.match(steps.firstGcc.output, /Hello, C!/);
    steps.secondGcc = await buildAndWait(page, A11, state);
    await page.locator(A11 + ' [data-compiler]').check();
    steps.tinycc = await buildAndWait(page, A11, state);
    steps.timings = await timings(page);
    steps.errors = errors;
    await context.close();
    return steps;
  } finally {
    state.missing.clear();
  }
}

// slow-N: runtime files at N Mbit/s in all, GCC first build.
async function slow(browser, origin, state, mbit) {
  state.rate = mbit * 1e6 / 8;
  try {
    const {context, page, errors} = await open(browser, origin);
    const steps = {mbit, firstGcc: await buildAndWait(page, A11, state)};
    steps.timings = await timings(page);
    steps.errors = errors;
    await context.close();
    return steps;
  } finally {
    state.rate = 0;
  }
}

const SCENARIOS = {main: mainScenario, 'tinycc-first': tinyccFirst, 'no-snapshot': noSnapshot};
for (const mbit of [10, 20, 40]) SCENARIOS['slow-' + mbit] = (b, o, s) => slow(b, o, s, mbit);

async function main() {
  const [root, portText = '8156', ...chosen] = process.argv.slice(2);
  const port = Number(portText);
  assert.ok(root, 'Usage: node measure.cjs RUNTIME_ROOT [PORT] [SCENARIO...]');
  assert.ok(await free(port), `Port ${port} is in use. Pass another port.`);
  const {server, state, origin} = await serve(path.resolve(root), port);
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM, args: ['--no-sandbox']});
  const report = {origin, browser: browser.version(), scenarios: {}};
  try {
    for (const name of chosen.length ? chosen : ['main']) {
      assert.ok(SCENARIOS[name], 'Unknown scenario ' + name);
      report.scenarios[name] = await SCENARIOS[name](browser, origin, state);
    }
    report.passed = true;
  } finally {
    await browser.close();
    server.close();
    console.log(JSON.stringify(report, null, 2));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
