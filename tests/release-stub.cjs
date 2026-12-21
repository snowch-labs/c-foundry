// Exercise the home page and the release-mode lesson code with stub runtime
// files. No guest boots. It serves site/ as this revision has it, so it needs
// no build. CI runs it in the course job with the shared Playwright harness.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const site = path.resolve(__dirname, '..', 'site');
const releases = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
const warning = 'Use trusted code only. Keep secrets out of the guest.';
const supplement = Buffer.from('stub source supplement\n');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const info = { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar' };
// The form the release builder writes.
const releaseText = 'export const tag=' + JSON.stringify(info.tag) + ',label=' + JSON.stringify(info.label) +
  ',source=' + JSON.stringify(info.source) + ',supplement=' +
  JSON.stringify({ bytes: supplement.length, sha256: sha(supplement) }) + ';\n';

// A stub guest: gcc keeps the source, ./compass prints its puts() text.
const guest = `export function fake(log) {
  let built = '';
  return {
    ready: Promise.resolve(),
    async run(command, stdin) {
      await new Promise(resolve => setTimeout(resolve, 20));
      if (command.includes('gcc')) {
        if (!/puts\\("[^"]*"\\)/.test(stdin)) return {status: 1, out: '', err: 'main.c: error: expected'};
        built = /puts\\("([^"]*)"\\)/.exec(stdin)[1];
        return {status: 0, out: '', err: ''};
      }
      return {status: 0, out: built + '\\n', err: ''};
    },
    close() { log.closed = (log.closed || 0) + 1; },
  };
}
export function connect(vm) { return vm.guest; }`;
const stubs = {
  'linux/guest.mjs': guest,
  'linux/site/profiles.mjs': `import {fake} from '../guest.mjs';
export async function bootProfile(name, base, onError, {signal}) {
  const log = globalThis.stub ??= {};
  log.booted = (log.booted || 0) + 1;
  return {guest: fake(log), prepareCompiler: async () => {}};
}`,
  'linux/site/start.mjs': `import {fake} from '../guest.mjs';
export async function launch(signal, onError, opts) {
  const log = globalThis.stub ??= {};
  log.launched = [...(log.launched || []), opts.prepared];
  opts.notify(opts.prepared ? 'TinyCC' : 'GCC');
  return fake(log);
}`,
};
for (const name of ['eligibility', 'runtime', 'trial', 'loader', 'profile-data', 'ping', 'session'])
  stubs['linux/site/' + name + '.mjs'] = 'export {};';

let mode = { release: 404 };
let home = null;
const requests = [];
// Each supplement response sent gzip encoded.
const encoded = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  requests.push(url);
  const send = (status, type, body = '') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store',
      'Content-Length': String(Buffer.byteLength(body)) });
    res.end(body);
  };
  if (url === '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz') {
    // HEAD only: the size of the real RC.4 base source.
    res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': '790303732' });
    return res.end();
  }
  if (!url.startsWith('/c-foundry/')) return send(404, 'text/html', 'Not found');
  const name = url.slice('/c-foundry/'.length) || 'index.html';
  if (name === 'linux/release.mjs') {
    const answer = mode.release;
    if (answer === 'hang') return;
    if (answer === 'slow') return setTimeout(() => send(200, 'text/javascript', releaseText), 3000);
    if (answer === 200) return send(200, 'text/javascript', mode.body ?? releaseText);
    // GitHub Pages answers a missing file with an HTML page.
    return send(answer, 'text/html', '<!doctype html><title>Not found</title>');
  }
  if (name === 'review/source-supplement.tar') {
    if (mode.supplementType) return send(200, mode.supplementType, mode.supplement ?? supplement);
    if (!mode.gzip) return send(200, 'application/x-tar', mode.supplement ?? supplement);
    // As GitHub Pages serves a tar to browsers: gzip encoded, with the compressed length.
    const body = gzipSync(mode.supplement ?? supplement);
    encoded.push({ accept: req.headers['accept-encoding'], length: body.length });
    res.writeHead(200, { 'Content-Type': 'application/x-tar', 'Content-Encoding': 'gzip',
      'Cache-Control': 'no-store', 'Content-Length': String(body.length) });
    return res.end(body);
  }
  if (stubs[name]) return send(200, 'text/javascript', stubs[name]);
  if (name === 'index.html' && home) return send(200, 'text/html', home);
  const file = path.join(site, name);
  if (!file.startsWith(site + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
    return send(404, 'text/html', 'Not found');
  const type = name.endsWith('.mjs') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html';
  send(200, type, fs.readFileSync(file));
});

const count = (name) => requests.filter((url) => url === '/c-foundry/' + name).length;

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const root = origin + '/c-foundry/';
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const passed = [];

  async function open({ javaScriptEnabled = true } = {}) {
    const context = await browser.newContext({ javaScriptEnabled, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    // The first-start introduction has its own test (tests/document-browser.cjs).
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      // A 404 or 503 for linux/release.mjs is expected. Any other console error is not.
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text()))
        errors.push(message.text());
    });
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(origin + '/') || url.startsWith('blob:')) return route.continue();
      errors.push('Unexpected request ' + url);
      return route.abort();
    });
    requests.length = 0;
    await page.goto(root);
    return { context, page, errors };
  }
  const text = (page, selector) => page.textContent(selector);
  const settled = (page) => page.waitForFunction(() =>
    /Built and ran|Linux stopped|Fix the error/.test(document.querySelector('#status').textContent), null,
    { timeout: 40000 });
  async function build(page) {
    await page.click('#build');
    await settled(page);
    // A runtime that cannot start opens the recovery dialog. Stay on lesson closes it.
    if (await page.locator('#runtime-recovery-dialog').evaluate((dialog) => dialog.open))
      await page.click('[data-runtime-stay]');
    return { status: await text(page, '#status'), output: await text(page, '#output') };
  }
  // The header's Code runner panel: Free memory stops Linux, as Stop Linux did.
  async function free(page, action = '[data-runner-free]') {
    await page.click('#code-runner-open');
    await page.click(action);
    await page.keyboard.press('Escape');
  }
  const stub = (page) => page.evaluate(() => globalThis.stub ?? {});
  async function releaseShown(page) {
    for (const label of await page.locator('.release-label').allTextContents()) assert.equal(label, info.label);
    assert.equal(await page.getAttribute('#release-source', 'href'),
      releases + 'download/' + info.tag + '/' + info.source);
    assert.equal(await page.getAttribute('#release-page', 'href'), releases + 'tag/' + info.tag);
    assert.ok(await page.isVisible('#release-source'));
    assert.equal(await page.innerText('#release-source'), 'Complete RC.7 course source (tar)');
    assert.equal(await page.innerText('#release-page'), 'RC.7 release and offline bundle');
    // The compiler choice is configuration, so it follows Output under its own heading.
    assert.ok(await page.isVisible('details:has(#prepared) > summary'));
    assert.equal(await page.innerText('details:has(#prepared) > summary'), 'Compiler choice');
    assert.equal(await page.getAttribute('#prepared', 'autocomplete'), 'off');
    assert.ok(await page.evaluate(() => {
      const output = document.querySelector('#output');
      return [...document.querySelectorAll('#prepared, #compiler, #release-source, #source-and-licences, [href="review/index.html"]')]
        .every((node) => output.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
    for (const href of ['review/source-supplement.tar', 'review/index.html'])
      assert.ok(await page.locator(`a[href="${href}"]`).isVisible(), href);
    assert.equal(await page.locator('[data-plain]').first().isVisible(), false);
    // The block names the RC.4 guest in every mode, and the release's additions with its links.
    assert.equal(await footer(page), 'Code runs in Browser Linux v0.1.0-rc.4');
    assert.equal(await page.innerText('#release-sources p:first-of-type'),
      'The RC.7 guest adds a session helper and TinyCC to this guest.');
  }
  // One Source and licences block in the footer, with a short link to it beside the controls.
  async function notices(page) {
    const block = page.locator('footer #source-and-licences');
    assert.ok(await block.getByText(warning).isVisible());
    assert.ok(await page.locator('.controls a[href="#source-and-licences"]').isVisible());
    assert.ok(await page.locator('header a[href="#source-and-licences"]').isVisible());
    assert.equal(await page.innerText('#source'), 'RC.4 base source (gzip, 790 MB)');
    // The block points to the notices for the exact runtime, and names 216e43d5 as the RC.4 base.
    assert.ok(await block.locator('a[href="linux/site/index.html"]').isVisible());
    assert.ok(await block.getByText('RC.4 base build and interface source').isVisible());
  }
  const footer = async (page) => (await page.innerText('#source-and-licences p:nth-of-type(2)')).split(', the shared v64 c-dev guest')[0];
  async function choose(page) {
    await page.click('details:has(#prepared) > summary');
    await page.check('#prepared');
  }

  try {
    // Without scripts the page is the same in both modes: the warning and every notice link show.
    for (const release of [404, 200]) {
      mode = { release };
      const { context, page } = await open({ javaScriptEnabled: false });
      await notices(page);
      assert.equal(await page.isVisible('#prepared'), false);
      // True on the plain site and on a release, whose guest is built on RC.4.
      assert.equal(await footer(page), 'Code runs in Browser Linux v0.1.0-rc.4');
      await context.close();
    }
    passed.push('scripts off');

    // 404: the GCC lesson. Build checks once more, and only once.
    {
      mode = { release: 404 };
      const { context, page, errors } = await open();
      await page.waitForSelector('#build:enabled');
      await notices(page);
      assert.equal(await page.isVisible('#prepared'), false);
      assert.equal(await page.isVisible('#release-source'), false);
      assert.ok(await page.locator('[data-plain]').first().isVisible());
      assert.deepEqual(await build(page), { status: 'Built and ran the current source.', output: 'North' });
      assert.equal((await stub(page)).booted, 1);
      assert.equal((await stub(page)).launched, undefined);
      assert.equal(count('linux/release.mjs'), 2);
      await free(page);
      await build(page);
      assert.equal(count('linux/release.mjs'), 2);
      assert.equal(count('review/source-supplement.tar'), 0);
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('404 is the GCC lesson');

    // A 404 while a deployment is under way: the re-check on Build finds the release.
    {
      mode = { release: 404 };
      const { context, page, errors } = await open();
      await page.waitForSelector('#build:enabled');
      mode = { release: 200 };
      assert.equal((await build(page)).output, 'North');
      await releaseShown(page);
      assert.equal(await text(page, '#compiler'), 'GCC');
      // GCC on a release is the same Linux the chapters use, so it boots the shared
      // c-dev profile, as launch() did without the snapshot, and the chapters reuse it.
      assert.equal((await stub(page)).booted, 1);
      assert.equal((await stub(page)).launched, undefined);
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('404 then release on Build');

    // 200: GCC by default, TinyCC after the supplement checks out. Stop resets the controls.
    // GitHub Pages sends the tar gzip encoded, so its Content-Length is not the file size.
    for (const [prepared, gzip] of [[false, false], [true, false], [true, true]]) {
      mode = { release: 200, gzip };
      encoded.length = 0;
      const { context, page, errors } = await open();
      await page.locator('details:has(#prepared)').waitFor({ state: 'visible' });
      await notices(page);
      await releaseShown(page);
      assert.equal(await page.isChecked('#prepared'), false);
      if (prepared) await choose(page);
      assert.deepEqual(await build(page), { status: 'Built and ran the current source.', output: 'North' });
      assert.equal(await text(page, '#compiler'), prepared ? 'TinyCC' : 'GCC');
      assert.ok(await page.isDisabled('#prepared'));
      assert.deepEqual((await stub(page)).launched, prepared ? [true] : undefined);
      assert.equal((await stub(page)).booted, prepared ? undefined : 1);
      assert.equal(count('review/source-supplement.tar'), prepared ? 1 : 0);
      if (gzip) {
        assert.equal(encoded.length, 1);
        assert.match(encoded[0].accept ?? '', /\bgzip\b/);
        assert.notEqual(encoded[0].length, supplement.length);
      } else assert.equal(encoded.length, 0);
      await page.fill('#code', (await page.inputValue('#code')).replace('North', 'South'));
      assert.equal((await build(page)).output, 'South');
      await free(page);
      assert.equal(await text(page, '#compiler'), 'Stopped');
      assert.ok(await page.isEnabled('#prepared'));
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('release with GCC and TinyCC, plain and gzip encoded');

    // A supplement that does not match its pin stops Linux, with or without gzip encoding.
    {
      mode = { release: 200 };
      const { context, page, errors } = await open();
      await page.locator('details:has(#prepared)').waitFor({ state: 'visible' });
      await choose(page);
      for (const gzip of [false, true]) {
        // A body of the wrong decoded size.
        mode = { release: 200, gzip, supplement: Buffer.from('changed source supplement') };
        assert.equal((await build(page)).output, 'RC.7 source unavailable.');
        // The right decoded size with the wrong digest.
        mode = { release: 200, gzip, supplement: Buffer.from('x'.repeat(supplement.length)) };
        assert.equal((await build(page)).output, 'RC.7 source mismatch.');
      }
      // An HTML page in place of the tar, even with the pinned bytes.
      mode = { release: 200, supplementType: 'text/html' };
      assert.equal((await build(page)).output, 'RC.7 source unavailable.');
      assert.equal((await stub(page)).launched, undefined);
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('supplement checks');

    // A failed start after a real result keeps that result, marked as older, and says why in the status line.
    // Leaving and coming back keeps the prediction and the last output, marked as from an earlier visit.
    {
      mode = { release: 200 };
      const { context, page, errors } = await open();
      await page.locator('details:has(#prepared)').waitFor({ state: 'visible' });
      await page.check('[value=South]');
      assert.equal((await build(page)).output, 'North');
      await free(page);
      await choose(page);
      mode = { release: 200, supplement: Buffer.from('changed source supplement') };
      assert.deepEqual(await build(page), {
        status: 'Linux stopped. RC.7 source unavailable. Your text and output are still here. Choose Build and run to retry.',
        output: 'North' });
      assert.equal(await text(page, '#earlier'), 'Linux has stopped since this output. Choose Build and run to update it.');
      mode = { release: 200 };
      await page.reload();
      await page.waitForSelector('#build:enabled');
      assert.equal(await text(page, '#output'), 'North');
      assert.equal(await text(page, '#earlier'), 'This output is from an earlier visit. Choose Build and run to update it.');
      assert.ok(await page.isChecked('[value=South]'));
      assert.ok(await page.isDisabled('#run'));
      page.once('dialog', (dialog) => dialog.accept());
      await page.click('#reset');
      assert.equal(await text(page, '#output'), 'Waiting for your first build.');
      assert.equal(await page.isChecked('[value=South]'), false);
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('kept output and prediction');

    // 5xx, a hang and invalid modules are errors. The next Build tries again.
    for (const [fault, message] of [
      [{ release: 503 }, 'Release details unavailable (HTTP 503). Choose Build and run to retry.'],
      [{ release: 'hang' }, 'Could not check for release details. Check your connection, then choose Build and run again.'],
      [{ release: 200, body: 'export const tag = 1;' }, 'Release details are not valid. Report this to the course maintainers.'],
      [{ release: 200, body: 'not javascript {' }, 'Release details are not valid. Report this to the course maintainers.'],
      [{ release: 200, body: releaseText.replace('"RC.7"', '"<img src=x onerror=alert(1)>' + 'x'.repeat(40) + '"') },
        'Release details are not valid. Report this to the course maintainers.'],
    ]) {
      mode = fault;
      const { context, page, errors } = await open();
      await page.waitForSelector('#build:enabled');
      const failed = await build(page);
      assert.deepEqual(failed, { status: 'Linux stopped. Your text is still here. Choose Build and run to retry.',
        output: message }, JSON.stringify(fault));
      assert.equal(await page.isVisible('#prepared'), false);
      for (const label of await page.locator('.release-label').allTextContents()) assert.equal(label, '');
      assert.equal((await stub(page)).booted, undefined);
      await notices(page);
      mode = { release: 200 };
      assert.equal((await build(page)).output, 'North');
      await releaseShown(page);
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('5xx, hang and invalid module');

    // Stop while the release check is still running, then Build.
    {
      mode = { release: 'slow' };
      const { context, page, errors } = await open();
      await page.waitForSelector('#build:enabled');
      await page.click('#build');
      await page.waitForFunction(() => document.querySelector('#status').textContent === 'Checking for release details…');
      // Stop run in the header's Code runner panel cancels the start.
      await free(page, '[data-runner-stop]');
      assert.equal(await text(page, '#status'), 'Build stopped and Linux stopped. Your code and earlier results are kept.');
      assert.ok(await page.isEnabled('#build'));
      assert.equal((await build(page)).output, 'North');
      await releaseShown(page);
      assert.equal(await text(page, '#compiler'), 'GCC');
      assert.equal((await stub(page)).launched, undefined);
      assert.equal((await stub(page)).booted, 1);
      assert.equal((await stub(page)).closed, undefined);
      assert.deepEqual(errors, []);
      await context.close();
    }
    passed.push('Stop then Build');

    // An older copy of the home page without the release controls, with this lesson code.
    home = fs.readFileSync(path.join(site, 'index.html'), 'utf8').split('\n')
      .filter((line) => !/id="(prepared|compiler|release-source)"/.test(line)).join('\n');
    assert.ok(!home.includes('id="release-page"'));
    for (const release of [404, 200]) {
      mode = { release };
      const { context, page, errors } = await open();
      await page.waitForSelector('#build:enabled');
      const result = await build(page);
      assert.deepEqual(result, release === 404 ?
        { status: 'Built and ran the current source.', output: 'North' } :
        { status: 'Linux stopped. Your text is still here. Choose Build and run to retry.',
          output: 'This page is out of date. Reload the page.' });
      assert.deepEqual(errors, []);
      await context.close();
    }
    home = null;
    passed.push('older cached home page');
    console.log(JSON.stringify({ passed }));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
