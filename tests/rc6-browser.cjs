// Run against the reviewed public site only after deployment.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const prepared of [false, true]) {
      const page = await browser.newPage({serviceWorkers:'block'});
      page.setDefaultTimeout(180000);
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.goto('https://snowch-labs.github.io/c-foundry/');
      assert.ok(!await page.isChecked('#prepared'));
      const links = new Set();
      for (let i=0; i<32; i++) {
        await page.keyboard.press('Tab');
        links.add(await page.evaluate(() => document.activeElement.getAttribute('href')));
      }
      for (const href of ['review/index.html', 'review/rc6-source.tar',
          '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz',
          'https://github.com/snowch-labs/course-and-lab-shared/releases/download/v0.1.0-rc.6/c-foundry-source.tar'])
        assert.ok(links.has(href), href);
      if (prepared) await page.check('#prepared');
      await page.click('#build');
      await page.waitForSelector('#build:enabled');
      assert.equal(await page.textContent('#output'), 'North');
      assert.equal(await page.textContent('#compiler'), prepared ? 'TinyCC' : 'GCC');
      assert.deepEqual(errors, []);
      await page.click('#stop');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(err => {console.error(err);process.exitCode=1});
