// Run against the live site after a pipeline release is deployed. Nothing runs
// it automatically yet. ROOT names another copy of the site, such as a local
// server, for testing. It reads the tag from linux/release.mjs.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const root = process.env.ROOT || 'https://snowch-labs.github.io/c-foundry/';
const releases = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
const base = '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz';

async function text(name) {
  const response = await fetch(root + name, { cache: 'no-store', redirect: 'error' });
  assert.equal(response.status, 200, name);
  return response.text();
}

(async () => {
  // The tag comes from the release module, as the lesson reads it.
  const info = await import('data:text/javascript,' + encodeURIComponent(await text('linux/release.mjs')));
  const source = releases + 'download/' + info.tag + '/' + info.source;
  assert.ok((await text('linux/site/index.html')).includes(source), 'Notices page lacks ' + source);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    for (const prepared of [false, true]) {
      const page = await browser.newPage({ serviceWorkers: 'block' });
      page.setDefaultTimeout(180000);
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(root);
      // The script sets these links once the release module loads.
      await page.locator(`#release-source[href="${source}"]`).waitFor({ state: 'visible' });
      assert.ok(await page.getByText('Use trusted code only. Keep secrets out of the guest.').isVisible());
      const notices = page.locator('.controls a[href="linux/site/index.html"]');
      assert.ok(await notices.isVisible());
      assert.ok(!(await page.isChecked('#prepared')));
      const links = new Set();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        links.add(await page.evaluate(() => document.activeElement.getAttribute('href')));
      }
      for (const href of ['linux/site/index.html', 'review/index.html', 'review/source-supplement.tar', base,
        source, releases + 'tag/' + info.tag, 'linux/site/terms.html'])
        assert.ok(links.has(href), href);
      if (prepared) await page.check('#prepared');
      await page.click('#build');
      await page.waitForSelector('#build:enabled');
      assert.equal(await page.textContent('#output'), 'North');
      assert.equal(await page.textContent('#compiler'), prepared ? 'TinyCC' : 'GCC');
      assert.deepEqual(errors, []);
      await page.click('#stop');
      await page.close();
      console.log(JSON.stringify({ tag: info.tag, prepared, passed: true }));
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
