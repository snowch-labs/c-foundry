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
    const context = await browser.newContext({viewport: {width: 390, height: 844}}), page = await context.newPage(), errors = [];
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
    let third;
    for (let step = 0; step < 5; step += 1) {
      // A program still waits in the other tab while this one goes on. What the learner types there is kept.
      if (step === 3) {
        await third.waitForFunction(text => document.querySelector('[data-code]').value === text, programs[3]);
        await third.click('[data-build]');
        await third.waitForSelector('.program-input.is-waiting', WAIT);
      }
      await page.fill('[data-code]', programs[step + 1]);
      assert.match(await run(TYPED[step]), step < 4 ? new RegExp(`^Step ${step + 1} done`) : /^Project done/);
      console.log(name, 'step', step + 1, 'passed');
      const code = '[data-code]', now = n => page.waitForSelector(`.project-steps > .step:nth-child(${n}) [aria-current=step]`), next = page.locator('.step-next button');
      // A step that passed stays passed. Later changes are work on the next step, and Undo brings back what passed.
      if (step === 0) {
        await page.fill(code, 'int broken');
        await page.click('[data-build]');
        await page.waitForFunction(() => /Build failed/.test(document.querySelector('[data-status]').textContent), null, WAIT);
        assert.equal(await next.innerText(), 'Go to step 2');
        await page.click('[data-reset]');
        assert.equal(await page.inputValue(code), programs[1]);
        assert.match(await page.innerText('[data-task-feedback]'), /^Step 1 done/);
        await page.fill(code, 'int changed');
        await page.reload();
        await now(2);
        assert.equal(await page.inputValue(code), 'int changed');
        await page.click('[data-reset]');
        assert.equal(await page.inputValue(code), programs[1]);
        continue;
      }
      // Another tab that stands at this step too follows when the learner goes on here, and writes nothing old back.
      if (step === 2) {
        const other = await context.newPage();
        other.on('pageerror', error => errors.push(error.message));
        await other.goto(page.url());
        await other.waitForSelector('.step-title button');
        await next.click();
        await now(4);
        await other.fill(code, programs[3] + '// more');
        assert.equal(await other.locator('.step-next button').count(), 0);
        await page.waitForFunction(text => document.querySelector('[data-code]').value === text, programs[3] + '// more');
        await now(4);
        await page.click('[data-reset]');
        assert.equal(await page.inputValue(code), programs[3]);
        third = other;
        continue;
      }
      // The next step opens from the button, and also after the learner left the page.
      if (step === 3) {
        await page.click('.step-next button');
        await now(5);
        // Newer work of the next step stays when a key is pressed in the tab where a program still waits.
        await page.fill(code, programs[4] + '// newer');
        await third.locator('[data-code]').press('x');
        await third.waitForSelector('.project-steps > .step:nth-child(5) [aria-current=step]');
        assert.equal(await third.inputValue('[data-code]'), programs[4] + '// newer');
        await page.waitForTimeout(300);
        assert.equal(await page.inputValue(code), programs[4] + '// newer');
        await third.locator('[data-code]').press('End');
        await third.keyboard.type('// kept');
        await third.waitForSelector('.project-steps > .step:nth-child(5) [aria-current=step]');
        assert.match(await third.inputValue('[data-code]'), /\/\/ kept/);
        const typed = await third.inputValue('[data-code]');
        await page.waitForFunction(text => document.querySelector('[data-code]').value === text, typed);
        await third.fill('[data-code]', programs[4]);
        await page.waitForFunction(text => document.querySelector('[data-code]').value === text, programs[4]);
      } else if (step === 1) await page.reload();
      else if (step < 4) await page.click('.step-next button');
      if (step < 4) {
        await page.waitForSelector(`.project-steps > .step:nth-child(${step + 2}) [aria-current=step]`);
        assert.equal(await page.inputValue('[data-code]'), programs[step + 1]);
        await page.fill('[data-code]', 'x');
        await page.click('[data-reset]');
        assert.equal(await page.inputValue('[data-code]'), programs[step + 1]);
      }
    }
    assert.match(await third.innerText('[data-task-feedback]'), /^Project done/);
    await page.goto(ROOT);
    assert.equal(await page.textContent('[data-project] [data-state]'), 'Done');
    assert.deepEqual(errors, []);
    console.log(name, 'PASS');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
