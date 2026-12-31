// The optional page "Write it yourself" of a chapter, on real Linux: it fits every
// width, its own answer passes, and the chapter's list then says Done.
//
// Usage: ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... CHAPTER=values node tests/write-browser.cjs
// CHAPTER takes several names with spaces between, and every chapter without it.
const {chromium, firefox, webkit} = require('playwright'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/', SHOTS = process.env.SHOTS, W = {timeout: 240_000};
const site = path.join(__dirname, '../site/chapters');
const CHAPTERS = process.env.CHAPTER ? process.env.CHAPTER.split(' ') : fs.readdirSync(site).filter(name => fs.existsSync(path.join(site, name, 'write/index.html')));
(async () => {
  const name = process.env.BROWSER || 'chromium', browser = await {chromium, firefox, webkit}[name].launch({executablePath: name === 'chromium' ? process.env.CHROMIUM || '/usr/bin/google-chrome' : undefined});
  try {
    const page = await browser.newPage({viewport: {width: +process.env.W || 390, height: 844}}), errors = []; page.on('pageerror', e => errors.push(e.message));
    for (const chapter of CHAPTERS) {
      await page.goto(ROOT + `chapters/${chapter}/write/`); await page.waitForSelector('.build-button:not([disabled])', W); await page.waitForTimeout(400);
      for (const w of [320, 390, 820, 1280]) { await page.setViewportSize({width: w, height: 900}); await page.waitForTimeout(150); assert.ok(await page.evaluate(() => { for (const d of document.querySelectorAll('details.step-more')) d.open = true; return document.documentElement.scrollWidth <= innerWidth; }), chapter + ' wide ' + w); if (SHOTS && w === 390) await page.screenshot({path: `${SHOTS}/${chapter}.png`, fullPage: true}); }
      await page.setViewportSize({width: 390, height: 844});
      const lines = await page.$$eval('.program-typed', n => n.map(x => x.textContent));
      // The answer of a program of several files names each file above its text (Chapter 14): each goes into its own tab.
      const parts = await page.evaluate(() => { const answer = document.querySelector('template[data-answer]').content, named = [...answer.querySelectorAll('p + pre')].filter(pre => /^[\w-]+\.[ch]:$/.test(pre.previousElementSibling.textContent));
        return named.length ? named.map(pre => [pre.previousElementSibling.textContent.slice(0, -1), pre.textContent]) : [[null, answer.querySelector('pre').textContent]]; });
      const back = page.locator('[data-intro-back]');
      for (const [file, text] of parts) { if (file) await page.getByRole('tab', {name: file, exact: true}).click(); await page.fill('[data-code]', text); }
      await page.click('[data-build]');
      for (const line of lines) {
        await page.waitForFunction(() => document.querySelector('.program-input.is-waiting') || document.querySelector('[data-intro-back]')?.checkVisibility(), null, W);
        if (await back.isVisible()) await back.click();
        await page.waitForSelector('.program-input.is-waiting', W);
        await page.evaluate(() => { window.before = document.querySelector('[data-status]').firstChild; });
        await page.fill('.program-row input', line); await page.click('.program-enter');
        await page.waitForFunction(() => { const {firstChild} = document.querySelector('[data-status]'); return document.querySelector('.program-input').hidden || firstChild && firstChild !== window.before && firstChild.textContent !== 'The program is running.'; }, null, W);
      }
      await page.waitForFunction(() => { const b = document.querySelector('[data-intro-back]'); if (b?.checkVisibility() && !document.querySelector('[data-build]').disabled) b.click(); const f = document.querySelector('[data-task-feedback]'); return !f.hidden; }, null, W);
      const said = (await page.innerText('[data-task-feedback]')).replace(/\s+/g, ' '); console.log(name, chapter, '=>', said.slice(0, 150)); assert.match(said, /^Task done|done\./i, chapter);
      await page.goto(ROOT + `chapters/${chapter}/`); await page.waitForTimeout(300); assert.equal(await page.innerText('[data-optional]:has(a[href="write/"]) [data-state]'), 'Done');
    }
    assert.deepEqual(errors, []); console.log(name, 'PASS');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
