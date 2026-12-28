// The manual pages that the course ships (site/manuals/), in the Manuals panel: an entry's
// button opens its page at its part, with the licence notice at the end of the page, and
// Back goes to the list again. Every page and part that manuals.py names opens. A lesson
// keeps its own pages for use offline. At 390 and 1200 px, light and dark, the panel stays
// in the window without sideways scrolling. Needs the server of tests/check-browser.sh.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const ROOT = process.env.URL || 'http://127.0.0.1:8156/c-foundry/';
const SHOTS = process.env.SHOTS;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const [width, height] of [[390, 844], [1200, 900]]) for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({viewport: {width, height}, colorScheme, reducedMotion: 'reduce'});
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      const panel = page.locator('#manuals-dialog');
      await page.goto(ROOT + 'chapters/first-program/lesson-1/');
      await page.waitForSelector('#manuals-open');
      await page.click('#manuals-open');
      const call = panel.locator('.manuals-call[data-call="printf"]');
      await call.locator('summary').click();
      const read = call.locator('[data-read-page="printf.3"]');
      await read.waitFor();
      assert.equal(await read.innerText(), 'Read printf(3) here');
      assert.ok(await call.locator('a[href="https://man7.org/linux/man-pages/man3/printf.3.html"]').count(), 'the official link stays');
      await read.click();
      const article = panel.locator('[data-manual-body] article[data-page="printf.3"]');
      await article.waitFor();
      await page.waitForFunction(() => document.activeElement?.id === 'description');
      // The notice ends the page and can be seen.
      const notice = await article.evaluate(node => {
        const last = node.lastElementChild, box = last.getBoundingClientRect();
        return {id: last.id, height: box.height, text: last.innerText};
      });
      assert.equal(notice.id, 'licence-notice');
      assert.ok(notice.height > 20, 'the notice has a size');
      assert.match(notice.text, /GNU General Public License, version 2 or any later version/);
      assert.match(notice.text, /manpages-dev.*6\.03-2/s);
      assert.match(notice.text, /Converted from the original manual page to HTML on 2026-12-28/);
      const fits = await panel.evaluate(node => {
        const box = node.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
          node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth;
      });
      assert.ok(fits, 'the panel fits the window and does not scroll sideways');
      const back = panel.locator('[data-manuals-back]');
      assert.ok((await back.boundingBox()).height >= 44, 'Back is at least 44 px high');
      if (SHOTS) {
        fs.mkdirSync(SHOTS, {recursive: true});
        await page.screenshot({path: path.join(SHOTS, `printf-${width}-${colorScheme}.png`)});
        await article.locator('#licence-notice').scrollIntoViewIfNeeded();
        await page.screenshot({path: path.join(SHOTS, `notice-${width}-${colorScheme}.png`)});
      }
      await back.click();
      assert.ok(await call.evaluate(node => !node.closest('[hidden]')), 'Back shows the list again');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.readPage), 'printf.3', 'the focus goes back to the button');

      if (width === 1200 && colorScheme === 'light') {
        // Every page and part that an entry names opens there, as a link in a lesson's text would open it.
        const {REFERENCE} = await page.evaluate(async address => ({REFERENCE: (await import(address)).REFERENCE}), ROOT + 'manuals.mjs');
        const pairs = [...new Set(REFERENCE.calls.filter(item => item.page).map(item => `${item.page}#${item.anchor}`))];
        assert.ok(pairs.length >= 30);
        for (const pair of pairs) {
          const [id, anchor] = pair.split('#');
          await page.evaluate(([id, anchor]) => {
            const link = document.createElement('a');
            link.href = `?manual=${id}&manual-at=${anchor}`;
            link.dataset.manualPage = id; link.dataset.manualAnchor = anchor; link.textContent = id;
            document.querySelector('main').append(link);
            link.click();
            link.remove();
          }, [id, anchor]);
          await panel.locator(`[data-manual-body] article[data-page="${id}"]`).waitFor();
          await page.waitForFunction(([id, anchor]) => {
            const target = document.querySelector(`#manuals-dialog article[data-page="${id}"] [id="${CSS.escape(anchor)}"]`);
            return target?.classList.contains('is-target') && document.activeElement === target;
          }, [id, anchor]);
          assert.equal(await panel.locator('[data-manual-body] #licence-notice').count(), 1, pair);
          await page.keyboard.press('Escape');
        }
        // A lesson keeps the pages its entries name, once the page is idle, for use offline.
        await page.goto(ROOT + 'chapters/files/lesson-1/');
        await page.waitForSelector('#manuals-open');
        const own = new Set(REFERENCE.lessons['chapters/files/lesson-1/'].map(key => REFERENCE.calls.find(item => item.id === key).page).filter(Boolean));
        assert.ok(own.has('fopen.3'));
        await page.waitForFunction(async wanted => {
          const kept = [];
          for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) kept.push(new URL(request.url).pathname);
          return wanted.every(id => kept.some(file => file.endsWith(`/manuals/pages/${id}.html`)));
        }, [...own], {timeout: 30000, polling: 500});
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS Manual set');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
