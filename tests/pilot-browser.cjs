const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}, hasTouch:true});
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const ready = async id => page.waitForFunction(value => document.querySelector(`#${value} [data-build]`).getAttribute('aria-disabled') === 'false', id);
    const answer = async id => Number(await page.locator(`#${id} .pilot-quiz`).getAttribute('data-answer'));
    const selectKeyboard = async (id, value) => {
      await page.locator(`#${id} input[value="0"]`).focus();
      if (value === 0) await page.keyboard.press('Space');
      for (let index = 0; index < value; index += 1) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(`#${id} [data-check]`).evaluate(button => button === document.activeElement), true);
    };
    const lesson = (chapter, folder) => root + 'chapters/' + chapter + '/' + folder + '/';
    // Moves to another lesson page as a link does, in the same document.
    const open = async (chapter, id) => {
      const selector = `article#${id}[data-lesson^="${chapter}-"]`;
      if (await page.locator(selector).count()) return;
      await page.evaluate(href => {
        const link = Object.assign(document.createElement('a'), {href});
        document.body.append(link);
        link.click();
        link.remove();
      }, lesson(chapter, id === 'chapter-task' ? 'task' : id));
      await page.locator(selector).waitFor();
    };
    // The chapter page lists its lessons. It holds none of them.
    await page.goto(root + 'chapters/first-program/');
    assert.equal(await page.locator('.pilot-lesson').count(), 0);
    assert.deepEqual(await page.locator('.pilot-contents li > a').evaluateAll(links => links.map(a => a.getAttribute('href'))),
      ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/']);
    assert.equal(await page.locator('.pilot-contents li > p').count(), 6);
    await page.locator('.pilot-start a').click();
    await page.waitForURL(lesson('first-program', 'lesson-1'));
    await ready('lesson-1');
    // One lesson on the page, with its place in the chapter.
    assert.equal(await page.locator('.pilot-lesson').count(), 1);
    assert.equal(await page.textContent('.lesson-place'), 'Chapter 1: Your first C program · Lesson 1 of 5');
    // The runner's state and actions are in the header's Code runner control (HC-3).
    // Lesson content comes before any runtime administration, and nothing sits
    // between an editor and its Output.
    assert.equal(await page.locator('header #code-runner-open').count(), 1);
    // App status's Linux section (runtime-offline.mjs) is #runtime-status; none in the page itself.
    assert.equal(await page.locator('main #stop-runtime, main #runtime-status').count(), 0);
    assert.equal(await page.evaluate(() => {
      const first = document.querySelector('.pilot-lesson');
      return [...document.querySelectorAll('main .pilot-runtime')]
        .every(node => first.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), true);
    // Beside each Output: only the short backend line (CDG-36), with no row of links.
    for (const editor of await page.locator('.pilot-editor').all()) {
      const notes = await editor.evaluate(node => {
        const output = node.querySelector('[data-output]');
        const runtime = [...node.querySelectorAll('.pilot-runtime')];
        return {after: runtime.every(item => output.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING),
          text: runtime.map(item => item.innerText), links: node.querySelectorAll('.pilot-runtime a').length};
      });
      assert.equal(notes.after, true);
      assert.deepEqual(notes.text, ['GCC 12.2, or TinyCC when chosen, builds your code and runs it on Linux in this browser.']);
      assert.equal(notes.links, 0);
    }
    // One Source and licences block, in the footer, closed to one line (RRC-2, RRC-16).
    // runtime_pin.py html checks its content. The warnings are beside Build and run (RRC-17).
    assert.equal(await page.locator('#source-and-licences').count(), 1);
    assert.ok(await page.locator('footer details.source-details > summary').isVisible());
    assert.equal(await page.locator('footer #source-and-licences').isVisible(), false);
    assert.equal(await page.getByText('Use trusted code only').count(), 1);
    assert.ok(await page.locator('main .safety-note').isVisible());
    // It opens and closes by keyboard.
    await page.locator('.source-details > summary').focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('.source-files a').first().isVisible());
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('footer #source-and-licences').isVisible(), false);
    // The header link to the block follows Code runner and is reached by keyboard without starting Linux.
    await page.locator('#code-runner-open').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Source and licences');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#source-and-licences');
    // Each lesson's controls and output have their own accessible names and a visible Output heading.
    for (const name of ['Build and run', 'Run last build', 'Reset example', 'Check answer']) {
      const names = await page.getByRole('button', {name}).evaluateAll(nodes => nodes.map(node => node.textContent));
      assert.equal(new Set(names).size, names.length, name);
    }
    assert.equal(await page.locator('#lesson-1 [data-output]').getAttribute('aria-live'), null);
    assert.equal(await page.locator('#lesson-1 .pilot-output-heading').isVisible(), true);
    assert.equal(await page.getByRole('heading', {name:'Output of lesson 1.1'}).count(), 1);
    // The editor does not wrap or cap its length, and it shows the caret's line and column.
    assert.equal(await page.locator('[data-code][maxlength]').count(), 0);
    assert.equal(await page.locator('#lesson-1 [data-code]').getAttribute('wrap'), 'off');
    await page.locator('#lesson-1 [data-code]').focus();
    await page.keyboard.press('Control+End');
    assert.equal(await page.textContent('#lesson-1 [data-position]'), 'Line 7, column 1');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('End');
    assert.equal(await page.textContent('#lesson-1 [data-position]'), 'Line 4, column 27');
    // A file over the limit is refused with a clear message, before Linux starts.
    const starter = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', starter + '//' + 'x'.repeat(70000) + '\n');
    await page.locator('#lesson-1 [data-build]').click();
    assert.equal(await page.textContent('#lesson-1 [data-status]'), 'main.c is 69 KB. This page builds files up to 48 KB. Make it shorter, then build again.');
    assert.equal(await page.evaluate(() => [window.cFoundryCodeRunner.state, window.cFoundryCodeRunner.boots].join()), 'stopped,0');
    await page.fill('#lesson-1 [data-code]', starter);
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Choose an answer/);
    const correct = await answer('lesson-1');
    const choices = await page.locator('#lesson-1 input[type=radio]').count();
    const feedbacks = await page.locator('#lesson-1 template[data-feedback]').evaluateAll(nodes => nodes.map(node => node.content.textContent));
    // A wrong answer gets that option's feedback and another try; the explanation, which gives the answer, waits.
    await selectKeyboard('lesson-1', (correct + 1) % choices);
    await page.keyboard.press('Enter');
    assert.equal(await page.textContent('#lesson-1 [data-quiz-feedback]'), feedbacks[(correct + 1) % choices] + ' Choose another answer and check again.');
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), false);
    await selectKeyboard('lesson-1', correct);
    assert.equal(await page.textContent('#lesson-1 [data-quiz-feedback]'), '');
    await page.keyboard.press('Enter');
    assert.equal(await page.textContent('#lesson-1 [data-quiz-feedback]'), 'Correct.');
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), true);
    // Once revealed, the explanation stays when the learner looks at other options.
    await page.locator(`#lesson-1 input[value="${(correct + 2) % choices}"]`).check();
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), true);
    // After every wrong answer has been tried, the explanation is shown.
    await open('first-program', 'lesson-2');
    const second = await answer('lesson-2');
    const wrong = [0, 1, 2, 3].filter(value => value !== second);
    for (const [index, value] of wrong.entries()) {
      await page.check(`#lesson-2 input[value="${value}"]`);
      await page.locator('#lesson-2 [data-check]').click();
      assert.match(await page.textContent('#lesson-2 [data-quiz-feedback]'), /^Not quite\. /);
      assert.equal(await page.locator('#lesson-2 [data-quiz-explanation]').isVisible(), index === wrong.length - 1);
    }
    // Code and messages wider than a phone screen scroll sideways, with a note and keyboard access.
    await open('first-program', 'lesson-4');
    assert.equal(await page.getByRole('textbox', {name:'main.c for lesson 1.4'}).count(), 1);
    const quizMessage = page.locator('#lesson-4 .pilot-quiz pre.pilot-snippet');
    assert.equal(await quizMessage.evaluate(node => node.scrollWidth > node.clientWidth), true);
    assert.equal(await quizMessage.getAttribute('tabindex'), '0');
    assert.match(await page.locator('#lesson-4 .pilot-quiz .pilot-scroll-note').textContent(), /Scroll it sideways/);
    assert.equal(await page.locator('#lesson-4 .pilot-quiz .pilot-scroll-note').isVisible(), true);
    await page.setViewportSize({width:1280, height:800});
    await page.waitForFunction(() => document.querySelector('#lesson-4 .pilot-quiz .pilot-scroll-note').hidden);
    assert.equal(await quizMessage.getAttribute('tabindex'), null);
    await page.setViewportSize({width:360, height:800});
    await open('first-program', 'lesson-1');
    await ready('lesson-1');
    const original = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', original.replace('Hello, C!', 'Hello, Ada!'));
    await page.fill('#lesson-1 [data-prediction]', 'Hello, Ada!');
    // Lesson 1.1's check was answered correctly, so it is done. Lesson 1.2 is not.
    // The chapter page shows the marks and the progress.
    const progress = () => page.textContent('[data-progress]');
    const done = id => page.locator(`.pilot-contents [data-done="${id}"]`).isVisible();
    await page.locator('.lesson-place a').click();
    await page.waitForURL(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    assert.equal(await done('first-program-2'), false);
    assert.match(await progress(), /^You have done 1 of the 6 parts of this chapter\./);
    // An output from an earlier visit, kept with the draft. Its program is gone from Linux.
    const secondCode = await page.evaluate(() => fetch('lesson-2/').then(r => r.text())
      .then(text => new DOMParser().parseFromString(text, 'text/html').querySelector('[data-code]').value));
    await page.evaluate(code => {
      const key = 'c-foundry:pilot:first-program-2';
      const saved = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({...saved, output:{text:'First\nSecond', source:code, last:'First\nSecond'}}));
    }, secondCode);
    // Leave the chapter and come back.
    await page.goto(lesson('values', 'lesson-1'));
    await ready('lesson-1');
    // On a phone a lesson page starts with the lesson: the course links are on
    // the chapter lists, which the place line links to.
    assert.equal(await page.locator('.pilot-nav').isVisible(), false);
    // The lesson's title is on the first screen.
    const [title, screen] = await page.evaluate(() => [document.querySelector('main h1').getBoundingClientRect().bottom, innerHeight]);
    assert.ok(title < screen * 0.75, `title ends at ${title} of ${screen}`);
    await page.locator('.lesson-place a').click();
    await page.waitForURL(root + 'chapters/values/');
    assert.equal(await page.locator('.pilot-nav').isVisible(), true);
    await page.locator('.pilot-nav a[href="../first-program/"]').click();
    await page.waitForURL(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    assert.match(await progress(), /^You have done 1 of the 6 parts/);
    await page.locator('.pilot-contents a[href="lesson-1/"]').click();
    await page.waitForURL(lesson('first-program', 'lesson-1'));
    await ready('lesson-1');
    assert.match(await page.inputValue('#lesson-1 [data-code]'), /Hello, Ada!/);
    assert.equal(await page.inputValue('#lesson-1 [data-prediction]'), 'Hello, Ada!');
    // The answer checks: the option last chosen, and the explanations already earned.
    assert.equal(await page.isChecked(`#lesson-1 input[value="${(correct + 2) % choices}"]`), true);
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), true);
    assert.equal(await page.textContent('#lesson-1 [data-quiz-feedback]'), '');
    // Next leads to Lesson 1.2, in the same document.
    await page.locator('.lesson-pager a[rel=next]').click();
    await page.waitForURL(lesson('first-program', 'lesson-2'));
    await ready('lesson-2');
    assert.equal(await page.isChecked(`#lesson-2 input[value="${wrong.at(-1)}"]`), true);
    assert.match(await page.textContent('#lesson-2 [data-quiz-feedback]'), /^Not quite\. /);
    assert.equal(await page.locator('#lesson-2 [data-quiz-explanation]').isVisible(), true);
    // The earlier output is shown and marked as such; Run last build stays off.
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
    assert.equal(await page.textContent('#lesson-2 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update it.');
    assert.equal(await page.locator('#lesson-2 [data-output]').evaluate(node => node.classList.contains('pilot-stale')), true);
    assert.equal(await page.isDisabled('#lesson-2 [data-run]'), true);
    assert.equal(await page.textContent('#lesson-2 [data-status]'), 'Not built on this visit.');
    // Reset asks first. Cancelled, it keeps everything; accepted, it clears the example but keeps the check and the done mark.
    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#lesson-2 [data-reset]').tap();
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
    page.on('dialog', dialog => dialog.accept());
    await page.locator('#lesson-2 [data-reset]').tap();
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'Waiting for your first build.');
    assert.equal(await page.locator('#lesson-2 [data-stale]').isVisible(), false);
    await page.locator('.lesson-pager a[rel=prev]').click();
    await ready('lesson-1');
    await page.locator('#lesson-1 [data-reset]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await page.inputValue('#lesson-1 [data-prediction]'), '');
    // A reload lands on the same lesson.
    await page.reload();
    await ready('lesson-1');
    assert.equal(page.url(), lesson('first-program', 'lesson-1'));
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await page.locator('#lesson-1 [data-quiz-explanation]').isVisible(), true);
    await open('first-program', 'lesson-2');
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'Waiting for your first build.');
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.goto(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.goto(lesson('values', 'lesson-1'));
    await ready('lesson-1');
    assert.equal(await page.locator('.pilot-lesson').count(), 1);
    const valuesAnswer = await answer('lesson-1');
    await page.check(`#lesson-1 input[value="${valuesAnswer}"]`);
    await page.locator('#lesson-1 [data-check]').click();
    assert.match(await page.textContent('#lesson-1 [data-quiz-feedback]'), /Correct/);
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    // Lesson 1.5 was Lesson 1.6 until 2026-12-21. Work saved under 1.6's key
    // moves to 1.5's key once and shows in 1.5 and on the chapter page. Work
    // already under 1.5's key is not replaced; the other record is kept apart.
    {
      const context = await browser.newContext({viewport:{width:1280, height:800}});
      const moved = await context.newPage();
      moved.on('pageerror', error => errors.push(error.message));
      await moved.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
      const OLD = 'c-foundry:pilot:first-program-6', NEW = 'c-foundry:pilot:first-program-5';
      const keys = () => moved.evaluate(([a, b]) => [localStorage.getItem(a), JSON.parse(localStorage.getItem(b))?.code ?? null,
        JSON.parse(localStorage.getItem(a + ':kept'))?.code ?? null], [OLD, NEW]);
      const saved = {code:'/* saved in 1.6 */\n', prediction:'4', quiz:{selected:'1', tried:['0', '1'], checked:true, revealed:true}, done:true};
      await moved.goto(root + 'chapters/values/');
      await moved.evaluate(([key, value]) => localStorage.setItem(key, value), [OLD, JSON.stringify(saved)]);
      await moved.goto(root + 'chapters/first-program/');
      assert.equal(await moved.locator('.pilot-contents [data-done="first-program-5"]').isVisible(), true);
      assert.match(await moved.textContent('[data-progress]'), /^You have done 1 of the 6 parts/);
      assert.deepEqual(await keys(), [null, saved.code, null]);
      await moved.locator('.pilot-contents a[href="lesson-5/"]').click();
      await moved.waitForURL(lesson('first-program', 'lesson-5'));
      await moved.waitForFunction(() => document.querySelector('#lesson-5 [data-build]')?.getAttribute('aria-disabled') === 'false');
      assert.equal(await moved.inputValue('#lesson-5 [data-code]'), saved.code);
      assert.equal(await moved.inputValue('#lesson-5 [data-prediction]'), '4');
      assert.equal(await moved.isChecked('#lesson-5 input[value="1"]'), true);
      await moved.fill('#lesson-5 [data-code]', '/* saved in 1.5 */\n');
      await moved.evaluate(([key, value]) => localStorage.setItem(key, value), [OLD, JSON.stringify({...saved, code:'/* older */\n'})]);
      await moved.reload();
      await moved.waitForFunction(() => document.querySelector('#lesson-5 [data-build]')?.getAttribute('aria-disabled') === 'false');
      assert.equal(await moved.inputValue('#lesson-5 [data-code]'), '/* saved in 1.5 */\n');
      // Nothing tells which is newer, so 1.5's work stays and 1.6's is kept apart.
      assert.deepEqual(await keys(), [null, '/* saved in 1.5 */\n', '/* older */\n']);
      await context.close();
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
    console.log('PASS pilot structure, one lesson per page, runner in the header, one source block per page with the header link, accessible names, editor position, size refusal, keyboard/touch quizzes, drafts, answers, earlier output and done marks kept across pages, Lesson 1.6 work moved to 1.5, reset, responsive layout and storage failure');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
