// Run against the live site after a pipeline release is deployed. The
// release workflow (release.yml) runs it from the release revision after each
// deployment and in its weekly check. ROOT names another copy of the site,
// such as a local server, for testing. It reads the tag from linux/release.mjs.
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

async function main() {
  const { chromium } = require('playwright');
  // The tag comes from the release module, as the lesson reads it.
  const info = parse(await text('linux/release.mjs'));
  const source = releases + 'download/' + info.tag + '/' + info.source;
  assert.ok((await text('linux/site/index.html')).includes(source), 'Notices page lacks ' + source);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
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

module.exports = { parse, RELEASE };

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
