const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}, hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const ready = async id => page.waitForFunction(value => !document.querySelector(`#${value} [data-build]`).disabled, id);
    const answer = async id => Number(await page.locator(`#${id} .pilot-quiz`).getAttribute('data-answer'));
    const selectKeyboard = async (id, value) => {
      await page.locator(`#${id} input[value="0"]`).focus();
      if (value === 0) await page.keyboard.press('Space');
      for (let index = 0; index < value; index += 1) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(`#${id} [data-check]`).evaluate(button => button === document.activeElement), true);
    };
    await page.goto(root + 'chapters/first-program/');
    await ready('lesson-1');
    assert.equal(await page.locator('.pilot-lesson').count(), 5);
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Choose an answer/);
    const correct = await answer('lesson-1');
    await selectKeyboard('lesson-1', correct);
    await page.keyboard.press('Enter');
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Correct/);
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), true);
    const choices = await page.locator('#lesson-1 input[type=radio]').count();
    await selectKeyboard('lesson-1', (correct + 1) % choices);
    await page.keyboard.press('Enter');
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Not yet/);
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), false);
    const original = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', original.replace('Hello, C!', 'Hello, Ada!'));
    await page.fill('#lesson-1 [data-prediction]', 'Hello, Ada!');
    await page.reload();
    await ready('lesson-1');
    assert.match(await page.inputValue('#lesson-1 [data-code]'), /Hello, Ada!/);
    assert.equal(await page.inputValue('#lesson-1 [data-prediction]'), 'Hello, Ada!');
    await page.locator('#lesson-1 [data-reset]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await page.inputValue('#lesson-1 [data-prediction]'), '');
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.goto(root + 'chapters/values/');
    await ready('lesson-1');
    assert.equal(await page.locator('.pilot-lesson').count(), 5);
    const valuesAnswer = await answer('lesson-1');
    await page.check(`#lesson-1 input[value="${valuesAnswer}"]`);
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Correct/);
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    const valuesOriginal = await page.inputValue('#lesson-1 [data-code]');
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
    await page.reload();
    await ready('lesson-1');
    await page.fill('#lesson-1 [data-code]', valuesOriginal + '\n// storage check\n');
    assert.match(await page.textContent('#lesson-1 [data-storage]'), /unavailable/);
    await page.fill('#lesson-1 [data-prediction]', 'storage check');
    assert.match(await page.textContent('#lesson-1 [data-storage]'), /unavailable/);
    assert.deepEqual(errors, []);
    console.log('PASS pilot structure, keyboard/touch quizzes, drafts, reset, responsive layout and storage failure');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
