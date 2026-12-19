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
    await page.goto(root + 'chapters/first-program/');
    await ready('lesson-1');
    assert.equal(await page.locator('.pilot-lesson').count(), 5);
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Choose an answer/);
    await page.check('#lesson-1 input[value="0"]');
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Correct/);
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), true);
    await page.check('#lesson-1 input[value="1"]');
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), false);
    const original = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', original.replace('Hello, C!', 'Hello, Ada!'));
    await page.fill('#lesson-1 [data-prediction]', 'Hello, Ada!');
    await page.reload();
    await ready('lesson-1');
    assert.match(await page.inputValue('#lesson-1 [data-code]'), /Hello, Ada!/);
    assert.equal(await page.inputValue('#lesson-1 [data-prediction]'), 'Hello, Ada!');
    await page.locator('#lesson-1 [data-reset]').click();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await page.inputValue('#lesson-1 [data-prediction]'), '');
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.goto(root + 'chapters/values/');
    await ready('lesson-1');
    assert.equal(await page.locator('.pilot-lesson').count(), 5);
    await page.check('#lesson-1 input[value="1"]');
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Correct/);
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    assert.deepEqual(errors, []);
    console.log('PASS pilot chapter structure, quizzes, drafts, reset and responsive layout');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
