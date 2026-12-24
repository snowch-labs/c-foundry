// The last page of each chapter: the way to tell what was unclear, and the
// question about a star once every part of the chapter is done. Needs the
// server of tests/check-browser.sh. No page here asks GitHub for anything.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

const ROOT = process.env.URL || 'http://127.0.0.1:8156/c-foundry/';
const PREFIX = 'c-foundry:pilot:';

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    const context = await browser.newContext({viewport: {width: 320, height: 640}});
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('request', request => { if (new URL(request.url()).hostname === 'github.com') errors.push(request.url()); });
    await page.goto(ROOT);
    const chapters = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="chapters/"]')].map(link => link.getAttribute('href').split('/')[1]))]);
    assert.ok(chapters.length >= 7, 'every chapter is found');
    const star = page.locator('.chapter-star');
    let shown = 0;
    for (const folder of chapters) {
      await page.goto(`${ROOT}chapters/${folder}/task/`);
      await page.waitForSelector('.chapter-end');
      assert.equal(await star.isVisible(), false, folder);
      // The words and the box stand below the program, and not above the title.
      assert.ok(await page.evaluate(() => { const top = name => document.querySelector(name).getBoundingClientRect().top; return top('.chapter-end') > top('[data-build]') && top('[data-progress]') > top('[data-build]'); }), folder + ': the end stands at the end');
      const form = new URL(await page.locator('.chapter-end > p a').getAttribute('href'));
      assert.equal(form.origin + form.pathname, 'https://github.com/snowch-labs/c-foundry/issues/new');
      assert.equal(form.searchParams.get('chapter'), await page.locator('.place a').textContent());
      const parts = await page.evaluate(() => document.querySelector('[data-progress]').dataset.lessons.split(' '));
      const done = keys => page.evaluate(([prefix, keys]) => { for (const key of keys) localStorage.setItem(prefix + key, '{"started":"1","done":true}'); }, [PREFIX, keys]);
      await done(parts.slice(1));
      await page.reload();
      await page.waitForSelector('.chapter-end');
      assert.equal(await star.isVisible(), false, folder + ': one part is left');
      await done(parts.slice(0, 1));
      await page.reload();
      await page.waitForSelector('.chapter-end');
      if (await star.isVisible()) shown++;
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, folder);
    }
    assert.equal(shown, 2, 'without an answer the question comes at the end of two chapters');
    await page.goto(`${ROOT}chapters/${chapters[0]}/task/`);
    await star.getByRole('button', {name: 'No, thanks'}).click();
    await page.reload();
    await page.waitForSelector('.chapter-end');
    assert.equal(await star.isVisible(), false, 'a no is for good');
    await page.goto(`${ROOT}chapters/${chapters[0]}/lesson-1/`);
    assert.equal(await page.locator('.chapter-end').count(), 0, 'only the last page asks');
    assert.deepEqual(errors, []);
    console.log(`PASS the end of ${chapters.length} chapters`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
