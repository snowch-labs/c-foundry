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
    const output = id => page.textContent(`#${id} [data-output]`);
    await page.goto(root + 'chapters/first-program/');
    failSource = true;
    await page.locator('#lesson-1 [data-build]').click();
    await wait('lesson-1', 'Linux stopped');
    assert.equal(await page.locator('#stop-runtime').isDisabled(), true);
    failSource = false;
    await build('lesson-1', 'Built and ran');
    assert.equal(await output('lesson-1'), 'Hello, C!');
    const first = await page.inputValue('#lesson-1 [data-code]');
    const warningSource = first.replace('Hello, C!', 'Hello, Ada!').replace('    return 0;', '    int unused;\n    return 0;');
    await page.fill('#lesson-1 [data-code]', warningSource);
    await build('lesson-1', 'Built and ran');
    const warningOutput = await output('lesson-1');
    assert.match(warningOutput, /Compiler warnings:\n[\s\S]*unused/);
    assert.match(warningOutput, /Hello, Ada!/);
    await page.locator('#lesson-1 [data-run]').click();
    await wait('lesson-1', 'Ran the last');
    assert.equal(await output('lesson-1'), warningOutput);
    const secondOriginal = await page.inputValue('#lesson-2 [data-code]');
    for (const [id, expected] of [
      ['lesson-2', 'First\nSecond'],
      ['lesson-3', 'Count: 3\nProgress: 100%'],
      ['lesson-6', 'Hi!\ncount=4'],
      ['lesson-4', 'Hello']
    ]) {
      await build(id, 'Built and ran');
      assert.equal(await output(id), expected);
    }
    assert.match(await page.textContent('#runtime-status'), /ready/);
    await page.locator('#lesson-2').evaluate(article => { article.dataset.timeout = '1'; });
    await page.fill('#lesson-2 [data-code]', '#include <stdio.h>\n\nint main(void) {\n    for (;;) {\n    }\n    return 0;\n}\n');
    await build('lesson-2', 'Program timed out');
    assert.match(await output('lesson-2'), /Program timed out/);
    assert.match(await page.textContent('#runtime-status'), /ready/);
    assert.equal(await page.locator('#lesson-2 [data-build]').isEnabled(), true);
    await page.fill('#lesson-2 [data-code]', secondOriginal);
    await build('lesson-2', 'Built and ran');
    assert.equal(await output('lesson-2'), 'First\nSecond');
    await page.locator('#lesson-2').evaluate(article => { delete article.dataset.timeout; });
    const fourth = await page.inputValue('#lesson-4 [data-code]');
    await page.fill('#lesson-4 [data-code]', fourth.replace(';', ''));
    await build('lesson-4', 'Build failed');
    assert.match(await output('lesson-4'), /Earlier output:[\s\S]*Hello[\s\S]*Build diagnostic:[\s\S]*error:/);
    // The lesson quotes GCC's message for this exact edit. It must match the guest, apart from trailing spaces.
    const trim = text => text.split('\n').map(line => line.trimEnd()).join('\n').trim();
    const diagnostic = async id => trim((await output(id)).split('Build diagnostic:\n')[1]);
    const quoted = async (id, index) => trim(await page.locator(`#${id} .pilot-snippet`).nth(index).textContent());
    assert.equal(await diagnostic('lesson-4'), await quoted('lesson-4', 1));
    await page.fill('#lesson-4 [data-code]', fourth.replace('\\n");', '\\n);'));
    await build('lesson-4', 'Build failed');
    const messages = (await diagnostic('lesson-4')).match(/^main\.c:\d+:\d+: (warning|error):/gm);
    assert.deepEqual(messages.map(line => line.split(': ')[1].replace(':', '')), ['warning', 'error', 'error', 'error']);
    const quiz = await quoted('lesson-4', 2);
    await page.fill('#lesson-4 [data-code]', '#include <stdio.h>\n\nint main(void) {\n    printf("Score: 90%%\\n")\n    printf("Done\\n");\n    return 0;\n}\n');
    await build('lesson-4', 'Build failed');
    assert.equal(await diagnostic('lesson-4'), quiz);
    await page.locator('#lesson-4 [data-run]').click();
    await wait('lesson-4', 'Ran the last');
    assert.equal(await output('lesson-4'), 'Hello');
    await page.locator('#stop-runtime').click();
    assert.equal(await page.locator('[data-run]:enabled').count(), 0);
    await page.goto(root + 'chapters/values/');
    for (const [id, expected] of [
      ['lesson-1', '7 2.5 A 1'],
      ['lesson-2', '21 4'],
      ['lesson-3', '3 1'],
      ['lesson-4', '3.5 3.0'],
      ['lesson-5', '4294967295\n4294967295']
    ]) {
      await build(id, 'Built and ran');
      assert.equal(await output(id), expected);
    }
    // The 2.5 quiz shows a program and the output it gave on this page.
    const program = await page.locator('#lesson-5 .pilot-quiz pre code').textContent();
    const shown = await page.locator('#lesson-5 .pilot-quiz samp').textContent();
    await page.fill('#lesson-5 [data-code]', program + '\n');
    await build('lesson-5', 'Built and ran');
    assert.equal(await output('lesson-5'), shown);
    await page.locator('#stop-runtime').click();
    assert.equal(await page.locator('[data-run]:enabled').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS real shared-v64 all ten examples, failed-start retry, persistent warnings, timeout recovery, diagnostics and previous output');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
