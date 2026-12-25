// The project at the end of part 1 on real Linux: a wrong try, then each step, with a reload on the way.
// ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... node tests/project-browser.cjs
const {chromium, firefox, webkit} = require('playwright');
const assert = require('node:assert/strict');
const programs = require('./projects.json')['list-you-can-ask'];
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const TYPED = [['add', 'milk', '2', 'stop'], ['add', 'tea', '7', 'show', 'stop'], ['add', 'tea', '7', 'total', 'stop'],
  ['add', 'tea', '7', 'find', 'tea', 'stop'], ['add', 'jam', 'two', 'show', 'stop']];
const WAIT = {timeout: 300_000};
(async () => {
  const name = process.env.BROWSER || 'chromium';
  const browser = await {chromium, firefox, webkit}[name].launch({executablePath: process.env.CHROMIUM || undefined});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}}), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.goto(ROOT);
    await page.click('[data-project]');
    await page.waitForSelector('.step-title button');
    assert.equal(await page.locator('.step-more summary', {hasText: 'Show an outline'}).count(), 5);
    const run = async lines => {
      await page.click('[data-build]');
      for (const line of lines) {
        const back = page.locator('[data-intro-back]');
        if (await back.isVisible()) await back.click();
        await page.waitForSelector('.program-input.is-waiting', WAIT);
        await page.evaluate(() => { window.before = document.querySelector('[data-status]').firstChild; });
        if (await back.isVisible()) await back.click();
        await page.fill('.program-row input', line);
        await page.click('.program-enter');
        await page.waitForFunction(() => {
          const {firstChild} = document.querySelector('[data-status]');
          return document.querySelector('.program-input').hidden || firstChild && firstChild !== window.before && firstChild.textContent !== 'The program is running.';
        }, null, WAIT);
      }
      await page.waitForSelector('[data-task-feedback]:not([hidden])', WAIT);
      return page.innerText('[data-task-feedback]');
    };
    assert.match(await run(['add', 'stop']), /^Not finished yet[^]*does not know the command add yet/);
    for (let step = 0; step < 5; step += 1) {
      await page.fill('[data-code]', programs[step + 1]);
      assert.match(await run(TYPED[step]), step < 4 ? new RegExp(`^Step ${step + 1} done`) : /^Project done/);
      console.log(name, 'step', step + 1, 'passed');
      // The next step opens from the button, and also after the learner left the page.
      if (step === 1) await page.reload();
      else if (step < 4) await page.click('.step-next button');
      if (step < 4) {
        await page.waitForSelector(`.project-steps > .step:nth-child(${step + 2}) [aria-current=step]`);
        assert.equal(await page.inputValue('[data-code]'), programs[step + 1]);
        await page.fill('[data-code]', 'x');
        await page.click('[data-reset]');
        assert.equal(await page.inputValue('[data-code]'), programs[step + 1]);
      }
    }
    await page.goto(ROOT);
    assert.equal(await page.textContent('[data-project] [data-state]'), 'Done');
    assert.deepEqual(errors, []);
    console.log(name, 'PASS');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
