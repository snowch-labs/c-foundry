// Manuals in the header: what the lesson uses, all entries, the search, and the
// button beside each program to mend or write. Needs the server of tests/check-browser.sh.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

const ROOT = process.env.URL || 'http://127.0.0.1:8156/c-foundry/';

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const [width, height] of [[320, 640], [820, 1180]]) for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({viewport: {width, height}, colorScheme, reducedMotion: 'reduce'});
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      const panel = page.locator('#manuals-dialog'), names = () => panel.locator('.manuals-call').evaluateAll(nodes => nodes.map(node => node.dataset.call));
      const go = async route => { await page.goto(ROOT + route); await page.waitForSelector('#manuals-open'); };
      await go('');
      const {REFERENCE} = await page.evaluate(async address => { const {REFERENCE} = await import(address); return {REFERENCE}; }, ROOT + 'manuals.mjs');
      await page.click('#manuals-open');
      assert.equal((await names()).length, REFERENCE.calls.length, 'the home page shows all');
      await page.keyboard.press('Escape');
      await go('chapters/arrays-text/lesson-7/'); await page.click('#manuals-open');
      assert.deepEqual((await names()).sort(), [...REFERENCE.lessons['chapters/arrays-text/lesson-7/']].sort());
      assert.equal(await panel.locator('[data-manuals-here]').innerText(), 'In this lesson');
      assert.ok(await panel.evaluate(node => { const box = node.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && node.scrollWidth <= node.clientWidth; }), 'the panel fits');
      await panel.locator('[data-manuals-search]').fill('line break');
      assert.ok((await names()).includes('strcspn'), 'the search looks through all');
      await page.keyboard.press('Escape');
      // To the task without a new page load: its list and words are those of the chapter.
      await page.locator('.pager a[rel=next]').click();
      await page.waitForSelector('[data-lesson="arrays-text-task"]');
      const line = page.locator('[data-open-manuals]');
      const [now, was] = await page.evaluate(() => {
        const top = () => document.querySelector('[data-code]').getBoundingClientRect().top, {classList} = document.documentElement, now = top();
        classList.remove('has-manuals'); const was = top(); classList.add('has-manuals'); return [now, was];
      });
      assert.equal(now, was, 'the program does not move when the line gets its button');
      await line.focus(); await page.keyboard.press('Enter');
      assert.ok(await panel.evaluate(node => node.matches(':popover-open')));
      assert.equal(await panel.locator('[data-manuals-here]').innerText(), 'In this chapter');
      assert.ok((await names()).includes('strlen'));
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS Manuals');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
