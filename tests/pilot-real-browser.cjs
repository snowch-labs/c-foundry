const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : 'http://127.0.0.1:8156/c-foundry/';
  const sourcePath = '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz';
  const sourceUrl = new URL(sourcePath, root).href;
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true});
    const errors = [];
    let failSource = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === sourceUrl) {
        if (failSource) return route.abort();
        return route.continue();
      }
      if (url.startsWith(root) || url.startsWith('blob:')) return route.continue();
      errors.push('Unexpected request ' + url);
      return route.abort();
    });
    const wait = async (id, text) => {
      await page.waitForFunction(({id, text}) => {
        const article = document.getElementById(id);
        return !article.querySelector('[data-build]').disabled && article.querySelector('[data-status]').textContent.includes(text);
      }, {id, text}, {timeout:370000});
    };
    const build = async (id, expected) => {
      await page.locator(`#${id} [data-build]`).click();
      await wait(id, expected);
    };
    await page.goto(root + 'chapters/first-program/');
    failSource = true;
    await page.locator('#lesson-1 [data-build]').click();
    await wait('lesson-1', 'Linux stopped');
    assert.equal(await page.locator('#stop-runtime').isDisabled(), true);
    failSource = false;
    await build('lesson-1', 'Built and ran');
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Hello, C!');
    const first = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', first.replace('Hello, C!', 'Hello, Ada!'));
    await build('lesson-1', 'Built and ran');
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Hello, Ada!');
    await build('lesson-4', 'Built and ran');
    assert.equal(await page.textContent('#lesson-4 [data-output]'), 'Hello');
    assert.match(await page.textContent('#runtime-status'), /ready/);
    const fourth = await page.inputValue('#lesson-4 [data-code]');
    await page.fill('#lesson-4 [data-code]', fourth.replace(';', ''));
    await build('lesson-4', 'Build failed');
    assert.match(await page.textContent('#lesson-4 [data-output]'), /Earlier output:[\s\S]*Hello[\s\S]*Build diagnostic:[\s\S]*error:/);
    await page.locator('#lesson-4 [data-run]').click();
    await wait('lesson-4', 'Ran the last');
    assert.equal(await page.textContent('#lesson-4 [data-output]'), 'Hello');
    await page.locator('#stop-runtime').click();
    assert.equal(await page.locator('[data-run]:enabled').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS real shared-v64 pilot failed-start retry, build, edit, shared guest, diagnostic and previous output');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
