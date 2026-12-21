// Run against the live site after a pipeline release is deployed. The
// release workflow (release.yml) runs it from the release revision after each
// deployment and in its weekly check. ROOT names another copy of the site,
// such as a local server, for testing. It reads the tag from linux/release.mjs
// and the source file's size and SHA-256 from release.json, which the
// deployment writes (release.py).
const assert = require('node:assert/strict');
const root = process.env.ROOT || 'https://snowch-labs.github.io/c-foundry/';
const releases = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
const base = '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz';

// linux/release.mjs in the exact form experiments/rc6/static/build.cjs writes.
// The file is parsed, never run, so this check runs no code from the site.
const RELEASE = /^export const tag="(v0\.1\.0-rc\.([1-9]\d{0,3}))",label="RC\.\2",source="([a-z0-9][a-z0-9.-]*\.tar)",supplement=\{"bytes":([1-9]\d{0,15}),"sha256":"([0-9a-f]{64})"\};\n$/;

function parse(text) {
  const match = RELEASE.exec(text);
  assert.ok(match, 'linux/release.mjs is not in the form the release builder writes');
  const bytes = Number(match[4]);
  assert.ok(Number.isSafeInteger(bytes), 'Supplement size is too large');
  return { tag: match[1], label: 'RC.' + match[2], source: match[3], supplement: { bytes, sha256: match[5] } };
}

async function text(name) {
  const response = await fetch(root + name, { cache: 'no-store', redirect: 'error' });
  assert.equal(response.status, 200, name);
  return response.text();
}

// The deployment's marker names the release and its source file's size and SHA-256.
function deployed(text, info) {
  const marker = JSON.parse(text);
  const file = marker?.assets?.source;
  assert.equal(marker?.tag, info.tag, 'release.json names another release');
  assert.equal(file?.name, info.source, 'release.json names another source file');
  assert.ok(Number.isSafeInteger(file.size) && file.size > 0, 'Unexpected source size');
  assert.match(file.sha256, /^[0-9a-f]{64}$/, 'Unexpected source SHA-256');
  return { bytes: file.size, sha256: file.sha256 };
}

// Every lesson page, and the page at Lesson 1.5's old address, shows the release's source files in static HTML, each with
// its size in bytes and its SHA-256, and the release page. With scripts off the
// page is exactly what the deployment wrote; with scripts on nothing hides it.
async function sources(browser, info, source) {
  // The home page, each chapter's list of lessons and each lesson's own page.
  const pages = [['', '']];
  for (const [chapter, lessons] of [['first-program', ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task']],
    ['values', ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task']]]) {
    pages.push(['chapters/' + chapter + '/', '../../']);
    for (const lesson of lessons) pages.push(['chapters/' + chapter + '/' + lesson + '/', '../../../']);
  }
  // Lesson 1.5's old address (lesson-6/) is a short page that moves on to
  // lesson-5/. Its static HTML has the same filled-in source block.
  const moved = 'chapters/first-program/lesson-6/';
  const html = await text(moved);
  assert.ok(!html.includes('data-release hidden'), 'Release source element not filled on ' + moved);
  for (const [href, file] of [[releases + 'download/' + info.tag + '/' + info.source, source],
    ['../../../review/source-supplement.tar', info.supplement]]) {
    const at = html.indexOf(`href="${href}"`);
    assert.ok(at > 0, href + ' missing on ' + moved);
    const row = html.slice(at, html.indexOf('</li>', at));
    assert.ok(row.includes(file.bytes.toLocaleString('en-US') + ' bytes'), 'No size beside ' + href + ' on ' + moved);
    assert.ok(row.includes(file.sha256), 'No SHA-256 beside ' + href + ' on ' + moved);
  }
  assert.ok(html.includes(`href="${releases}tag/${info.tag}"`), 'No release page on ' + moved);
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({ javaScriptEnabled, serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      await page.route('**/linux/site/**', (route) => route.abort());
      await page.goto(root + moved);
      await page.waitForURL(root + 'chapters/first-program/lesson-5/');
      await page.close();
      for (const [path, up] of pages) {
        const page = await context.newPage();
        // Linux never starts here: the block must not depend on it.
        await page.route('**/linux/site/**', (route) => route.abort());
        await page.goto(root + path);
        const where = (path || 'home') + (javaScriptEnabled ? '' : ' without scripts');
        const block = page.locator('footer #source-and-licences #release-sources');
        assert.ok(await block.isVisible(), 'Release source links hidden on ' + where);
        for (const [href, file] of [[releases + 'download/' + info.tag + '/' + info.source, source],
          [up + 'review/source-supplement.tar', info.supplement]]) {
          const link = block.locator(`a[href="${href}"]`);
          assert.ok(await link.isVisible(), href + ' hidden on ' + where);
          const row = (await link.locator('xpath=ancestor::li[1]').innerText()).replace(/\s+/g, ' ');
          assert.ok(row.includes(file.bytes.toLocaleString('en-US') + ' bytes'), 'No size beside ' + href + ' on ' + where);
          assert.ok(row.includes('SHA-256 ' + file.sha256), 'No SHA-256 beside ' + href + ' on ' + where);
        }
        assert.ok(await block.locator(`a[href="${releases}tag/${info.tag}"]`).isVisible(), 'No release page on ' + where);
        await page.close();
      }
    } finally {
      await context.close();
    }
  }
}

async function main() {
  const { chromium } = require('playwright');
  // The tag comes from the release module, as the lesson reads it.
  const info = parse(await text('linux/release.mjs'));
  const source = releases + 'download/' + info.tag + '/' + info.source;
  assert.ok((await text('linux/site/index.html')).includes(source), 'Notices page lacks ' + source);
  const file = deployed(await text('release.json'), info);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    await sources(browser, info, file);
    console.log(JSON.stringify({ tag: info.tag, sources: 'every page', passed: true }));
    for (const prepared of [false, true]) {
      const page = await browser.newPage({ serviceWorkers: 'block' });
      // The first-start introduction has its own test (tests/document-browser.cjs).
      await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
      page.setDefaultTimeout(180000);
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(root);
      // The script sets these links once the release module loads.
      await page.locator(`#release-source[href="${source}"]`).waitFor({ state: 'visible' });
      // One Source and licences block, with links to it in the header and beside the controls.
      const block = page.locator('footer #source-and-licences');
      assert.ok(await block.getByText('Use trusted code only. Keep secrets out of the guest.').isVisible());
      assert.ok(await block.locator('a[href="linux/site/index.html"]').isVisible());
      for (const place of ['header', '.controls'])
        assert.ok(await page.locator(place + ' a[href="#source-and-licences"]').isVisible(), place);
      assert.ok(!(await page.isChecked('#prepared')));
      const links = new Set();
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        links.add(await page.evaluate(() => document.activeElement.getAttribute('href')));
      }
      for (const href of ['linux/site/index.html', 'review/index.html', 'review/source-supplement.tar', base,
        source, releases + 'tag/' + info.tag, 'linux/site/terms.html'])
        assert.ok(links.has(href), href);
      if (prepared) {
        // The compiler choice sits in a closed "Compiler choice" disclosure.
        await page.click('details:has(#prepared) > summary');
        await page.check('#prepared');
      }
      await page.click('#build');
      await page.waitForSelector('#build:enabled');
      assert.equal(await page.textContent('#output'), 'North');
      assert.equal(await page.textContent('#compiler'), prepared ? 'TinyCC' : 'GCC');
      assert.deepEqual(errors, []);
      // The header's Code runner panel frees Linux's memory (it replaced Stop Linux).
      await page.click('#code-runner-open');
      await page.click('[data-runner-free]');
      await page.close();
      console.log(JSON.stringify({ tag: info.tag, prepared, passed: true }));
    }
  } finally {
    await browser.close();
  }
}

module.exports = { parse, deployed, RELEASE };

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
