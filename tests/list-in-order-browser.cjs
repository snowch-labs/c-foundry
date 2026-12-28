// The project at the end of part 3 on real Linux: a program of three files in tabs, the
// given program with its hint, the answer after three builds that fail, then each step,
// with a reload on the way. It fits every width.
// ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... node tests/list-in-order-browser.cjs
const {chromium, firefox, webkit} = require('playwright');
const assert = require('node:assert/strict');
const programs = require('./projects.json')['list-in-order'];
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const WAIT = {timeout: 300_000};
// The file of a program after its line `#file NAME`.
const file = (program, name) => program.split('#file ').find(part => part.startsWith(name + '\n')).slice(name.length + 1);
// What the learner types in each step: the example of the step on the page.
const TYPED = [
  ['fill', '1000', 'looks', 'find', '2', 'find', '1999', 'stop'],
  ['add', '30', 'Cy', '25', 'add', '10', 'Ann', '30', 'add', '20', 'Ben', '41', 'add', '10', 'Dan', '50', 'show', 'stop'],
  ['add', '10', 'Ann', '30', 'add', '20', 'Ben', '41', 'add', '30', 'Cy', '25', 'remove', '20', 'show', 'remove', '20', 'stop'],
  ['add', '5', 'Ann', '34', 'add', '2', 'Ben', '20', 'add', '9', 'Cy', '34', 'add', '7', 'Dee', '20', 'byage', 'show', 'stop'],
  ['add', '5', 'Ann', '34', 'add', '2', 'Ben', '20', 'add', '9', 'Cy', '34', 'add', '4', 'Ed', '52', 'ages', '20', '34', 'ages', '21', '33', 'stop'],
];
(async () => {
  const name = process.env.BROWSER || 'chromium';
  const browser = await {chromium, firefox, webkit}[name].launch({executablePath: name === 'chromium' ? process.env.CHROMIUM || undefined : undefined});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}}), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    // The row of the project is at the end of part 3 on the home page.
    await page.goto(ROOT);
    await page.goto(new URL(await page.getAttribute('[data-project="part-3-project"]', 'href'), ROOT).href);
    await page.waitForSelector('.step-title button');
    await page.waitForSelector('.build-button:not([disabled])', WAIT);
    assert.equal(await page.locator('.step-more summary', {hasText: 'Show an outline'}).count(), 5);
    // Three tabs, and the one that the learner writes in is open.
    assert.deepEqual(await page.getByRole('tab').allInnerTexts(), ['main.c', 'members.h', 'members.c']);
    assert.equal(await page.getByRole('tab', {selected: true}).innerText(), 'members.c');
    assert.equal(await page.inputValue('[data-code]'), file(programs[0], 'members.c'));
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height: 900});
      await page.waitForTimeout(150);
      assert.ok(await page.evaluate(() => {
        for (const box of document.querySelectorAll('details.step-more')) box.open = true;
        return document.documentElement.scrollWidth <= innerWidth;
      }), 'wide ' + width);
      await page.evaluate(() => { for (const box of document.querySelectorAll('details.step-more')) box.open = false; });
    }
    await page.setViewportSize({width: 390, height: 844});

    const run = async lines => {
      await page.click('[data-build]');
      for (const line of lines) {
        const back = page.locator('[data-intro-back]');
        await page.waitForFunction(() => document.querySelector('.program-input.is-waiting') || document.querySelector('[data-intro-back]')?.checkVisibility(), null, WAIT);
        if (await back.isVisible()) await back.click();
        await page.waitForSelector('.program-input.is-waiting', WAIT);
        await page.evaluate(() => { window.before = document.querySelector('[data-status]').firstChild; });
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
    const write = async text => {
      // The first start of Linux shows an introduction in place of the editor, until the learner goes back.
      const back = page.locator('[data-intro-back]');
      if (await back.isVisible()) await back.click();
      await page.getByRole('tab', {name: /^members\.c/}).click();
      await page.fill('[data-code]', text);
    };
    // The program as given looks at every row: the hint for that.
    assert.match(await run(TYPED[0]), /^Not finished yet[^]*One find looked at more rows than a binary search needs/);
    // Three tries that do not build bring the answer, and the error names the file.
    const answer = page.locator('.project-steps > .step:nth-child(1) [data-answer-box]');
    assert.equal(await answer.isVisible(), false);
    for (let n = 0; n < 2; n += 1) {
      await write(file(programs[0], 'members.c').replace('return count;', 'return count'));
      await page.click('[data-build]');
      await page.waitForFunction(() => /Build failed/.test(document.querySelector('[data-status]').textContent), null, WAIT);
      await page.waitForFunction(() => !document.querySelector('[data-build]').disabled, null, WAIT);
    }
    assert.match(await page.innerText('.lesson-run'), /members\.c/);
    await answer.waitFor({state: 'visible'});
    assert.match(await answer.innerText(), /Show the answer/);
    for (let step = 0; step < 5; step += 1) {
      await write(file(programs[step + 1], 'members.c'));
      assert.equal(await page.inputValue('[data-code]'), file(programs[step + 1], 'members.c'));
      assert.match(await run(TYPED[step]), step < 4 ? new RegExp(`^Step ${step + 1} done`) : /^Project done/);
      console.log(name, 'step', step + 1, 'passed');
      if (step === 4) break;
      // The next step opens from its button, or after the learner left the page.
      if (step === 2) await page.reload();
      else await page.click('.step-next button');
      await page.waitForSelector(`.project-steps > .step:nth-child(${step + 2}) [aria-current=step]`, WAIT);
      await page.waitForSelector('.build-button:not([disabled])', WAIT);
      // The program goes on in the next step, in all three files, and Undo brings it back.
      assert.equal(await page.evaluate(() => document.querySelector('[data-code]').value), programs[step + 1]);
      await write('int changed;');
      await page.click('[data-reset]');
      assert.equal(await page.evaluate(() => document.querySelector('[data-code]').value), programs[step + 1]);
    }
    await page.goto(ROOT);
    assert.equal(await page.textContent('[data-project="part-3-project"] [data-state]'), 'Done');
    assert.deepEqual(errors, []);
    console.log(name, 'PASS');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
