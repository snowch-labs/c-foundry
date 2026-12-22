const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}, hasTouch:true});
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const ready = async id => page.waitForFunction(value => document.querySelector(`#${value} [data-build]`).getAttribute('aria-disabled') === 'false', id);
    const lesson = (chapter, folder) => root + 'chapters/' + chapter + '/' + folder + '/';
    const KEY = 'c-foundry:pilot:';
    const stored = id => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY + id);
    // Saves a record for a lesson while no lesson is mounted, then opens the lesson.
    const seed = async (chapter, folder, record) => {
      await page.goto(root + 'chapters/' + chapter + '/');
      await page.evaluate(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)),
        [KEY + chapter + '-' + folder.replace('lesson-', ''), record]);
      await page.goto(lesson(chapter, folder));
      await ready(folder);
    };
    const visible = selector => page.locator(selector).isVisible();
    const text = async selector => (await page.textContent(selector)).replace(/\s+/g, ' ').trim();
    // No sideways scrolling, and every target in the lesson form at least 44 px each way (CDG-86).
    const fits = async label => {
      for (const width of [320, 360, 390, 820, 1280]) {
        await page.setViewportSize({width, height:800});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label} at ${width}`);
        const small = await page.evaluate(() => [...document.querySelectorAll(
          '.lesson-form button, .lesson-form .lesson-choice, .lesson-predict.is-opened > summary, .lesson-explain > summary, ' +
          '.lesson-form input[data-guess], .lesson-done a, .lesson-form .compiler-choice')]
          .filter(node => node.getClientRects().length)
          .map(node => [node.textContent.trim().slice(0, 30) || node.outerHTML.slice(0, 60), node.getBoundingClientRect()])
          .filter(([, box]) => box.width < 44 || box.height < 44).map(([name, box]) => `${name} ${box.width}x${box.height}`));
        assert.deepEqual(small, [], `${label} at ${width}`);
      }
      await page.setViewportSize({width:360, height:800});
    };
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
    for (const editor of await page.locator('.pilot-editor, .lesson-run').all()) {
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
    for (const name of ['Build and run', 'Run last build', 'Reset example', 'Load the faulty program']) {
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
    await page.locator('#lesson-1 [data-code]').evaluate(node => node.dispatchEvent(new Event('input', {bubbles:true})));
    await page.waitForFunction(() => document.querySelector('#lesson-1 [data-storage]').textContent !== '');

    // The lesson form before the first run (the shared guide, CDG-76 to CDG-86).
    // One question as a labelled radio group, nothing to mark yet, and the
    // walkthrough, the fix step and the done bar wait for the first run.
    const question = await text('#lesson-1 .lesson-question');
    assert.equal(question, 'What will Output show when line 4, the printf line, runs?');
    assert.equal(await page.getByRole('group', {name:question}).locator('input[type=radio]').count(), 3);
    assert.deepEqual(await page.locator('#lesson-1 input[type=radio]').evaluateAll(nodes => nodes.map(node => node.labels[0].textContent.trim().slice(0, 1))),
      ['A', 'B', 'C']);
    assert.equal(await text('#lesson-1 [data-skip]'), 'Not sure? Build and run anyway. A guess is optional.');
    assert.equal(await text('#lesson-1 [data-predict-step]'), 'Before you run it');
    for (const part of ['[data-explain]', '[data-fix]', '[data-donebar]', '[data-predict-feedback]', '[data-fix-source]'])
      assert.equal(await visible('#lesson-1 ' + part), false, part);
    // The question box cannot be closed before the first run.
    const box = page.locator('#lesson-1 [data-predict]');
    assert.equal(await box.locator('summary').getAttribute('aria-disabled'), 'true');
    await box.locator('summary').click();
    assert.equal(await box.evaluate(node => node.open), true);
    // Choosing by keyboard or by touch marks nothing and reveals nothing; the choice is kept.
    await page.locator('#lesson-1 input[value="A"]').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.isChecked('#lesson-1 input[value="B"]'), true);
    await page.locator('#lesson-1 .lesson-choice').nth(2).tap();
    assert.equal(await page.isChecked('#lesson-1 input[value="C"]'), true);
    assert.equal(await visible('#lesson-1 [data-predict-feedback]'), false);
    assert.equal(await visible('#lesson-1 [data-explain]'), false);
    assert.equal(await text('#lesson-1 [data-announce]'), '');
    assert.deepEqual([(await stored('first-program-1')).choice, (await stored('first-program-1')).marked], ['C', false]);
    await fits('lesson 1.1 before the first run');

    // After the first run (seeded here: tests/lesson-form-real.cjs runs it in
    // the guest). Each choice gets its own feedback and the answer; the choices
    // and the skip note go; the walkthrough and Fix this code appear.
    const answerText = await box.getAttribute('data-answer-text');
    const answer = await box.getAttribute('data-answer');
    const feedbacks = Object.fromEntries(await page.locator('#lesson-1 template[data-feedback]').evaluateAll(nodes =>
      nodes.map(node => [node.dataset.feedback, node.content.textContent.replace(/\s+/g, ' ').trim()])));
    const starterOutput = 'Hello, C!\n';
    const ran = (choice, extra = {}) => ({form:2, mode:'example', code:starter, fix:null, choice, marked:true,
      output:{text:starterOutput, source:starter, last:starterOutput}, done:false, ...extra});
    for (const choice of ['A', 'B', 'C', '']) {
      await seed('first-program', 'lesson-1', ran(choice));
      assert.equal(await text('#lesson-1 [data-predict-feedback]'), feedbacks[choice], choice);
      assert.equal(await text('#lesson-1 [data-predict-result]'), (choice ? `You chose ${choice}. ` : '') + `Answer: ${answerText}.`);
      assert.equal(await page.locator('#lesson-1 [data-predict-feedback]').evaluate(node => node.classList.contains('is-wrong')),
        Boolean(choice) && choice !== answer, choice);
      assert.equal(await text('#lesson-1 [data-predict-step]'), 'Your guess');
      for (const [part, shown] of [['[data-choices]', false], ['[data-skip]', false], ['[data-explain]', true], ['[data-fix]', true],
        ['[data-donebar]', false], ['[data-fix-back]', false]])
        assert.equal(await visible('#lesson-1 ' + part), shown, `${choice} ${part}`);
      assert.equal(await text('#lesson-1 [data-fix-load]'), 'Load the faulty program for lesson 1.1');
      // Output from an earlier visit shows once the choice is marked, marked as earlier.
      assert.equal(await page.textContent('#lesson-1 [data-output]'), starterOutput);
      assert.equal(await visible('#lesson-1 [data-stale]'), true);
    }
    // Collapse and reopen, by touch and by keyboard.
    const summary = box.locator('summary');
    assert.equal(await summary.getAttribute('aria-disabled'), null);
    await summary.tap();
    assert.equal(await box.evaluate(node => node.open), false);
    assert.equal(await visible('#lesson-1 [data-predict-feedback]'), false);
    assert.equal(await visible('#lesson-1 [data-predict-result]'), true);
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await box.evaluate(node => node.open), true);
    assert.equal(await visible('#lesson-1 [data-predict-feedback]'), true);
    await fits('lesson 1.1 after the first run');
    // Output from an earlier visit stays hidden while the choice is not marked (CDG-83).
    await seed('first-program', 'lesson-1', {...ran('B'), marked:false});
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Output appears here after you build and run.');
    assert.equal(await visible('#lesson-1 [data-stale]'), false);
    assert.equal(await page.isChecked('#lesson-1 input[value="B"]'), true);
    assert.equal(await visible('#lesson-1 [data-explain]'), false);

    // Fix this code: the faulty program loads into the editor and the question
    // and the walkthrough close to their summaries. Back to the example keeps the fix.
    await seed('first-program', 'lesson-1', ran('C'));
    const faulty = await page.locator('#lesson-1 [data-fix-source]').textContent() + '\n';
    await page.locator('#lesson-1 [data-fix-load]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), faulty);
    assert.equal(await box.evaluate(node => node.open), false);
    assert.equal(await page.locator('#lesson-1 [data-explain]').evaluate(node => node.open), false);
    assert.equal(await page.textContent('#lesson-1 [data-status]'), 'Faulty program loaded. Not built yet.');
    // The closed box says the guess was about the example, and keeps the question and the result.
    assert.equal(await text('#lesson-1 [data-predict-step]'), 'Earlier: your guess');
    assert.equal(await text('#lesson-1 .lesson-question'), question);
    assert.equal(await text('#lesson-1 [data-predict-result]'), `You chose C. Answer: ${answerText}.`);
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Output appears here after you build and run.');
    assert.equal(await text('#lesson-1 [data-reset]'), 'Reset faulty program for lesson 1.1');
    assert.equal(await visible('#lesson-1 [data-fix-back]'), true);
    assert.equal(await page.evaluate(() => document.activeElement.matches('#lesson-1 [data-code]')), true);
    await fits('lesson 1.1 while fixing');
    const myFix = faulty.replace('Hello,', 'Hello, ');
    await page.fill('#lesson-1 [data-code]', myFix);
    await page.locator('#lesson-1 [data-fix-back]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), starter);
    assert.equal(await text('#lesson-1 [data-predict-step]'), 'Your guess');
    assert.equal(await text('#lesson-1 [data-fix-load]'), 'Back to your fix for lesson 1.1');
    await page.locator('#lesson-1 [data-fix-load]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), myFix);
    assert.equal(await page.textContent('#lesson-1 [data-status]'), 'Your work on the faulty program is back. Not built yet.');
    // The fix draft and the mode are kept across visits.
    await page.reload();
    await ready('lesson-1');
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), myFix);
    assert.equal(await text('#lesson-1 [data-fix-load]'), 'Load the faulty program again for lesson 1.1');
    assert.equal(await text('#lesson-1 [data-predict-step]'), 'Earlier: your guess');
    assert.deepEqual([(await stored('first-program-1')).mode, (await stored('first-program-1')).fix], ['fix', myFix]);
    // Loading it again asks first, then clears the changes.
    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#lesson-1 [data-fix-load]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), myFix);
    page.on('dialog', dialog => dialog.accept());
    await page.locator('#lesson-1 [data-fix-load]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), faulty);
    // A done lesson shows the done bar, with the next lesson.
    await seed('first-program', 'lesson-1', ran('C', {done:true}));
    assert.equal(await visible('#lesson-1 [data-donebar]'), true);
    assert.equal((await page.locator('#lesson-1 [data-donebar]').innerText()).replace(/\s+/g, ' ').trim(),
      '✓Lesson 1.1 done. It is now ticked on the contents page. Next: 1.2 Statements in main run in order');
    assert.equal(await page.locator('#lesson-1 [data-donebar] a').getAttribute('href'), '../lesson-2/');
    await fits('lesson 1.1 done');

    // Lesson 1.5 takes one typed number, matched by its value.
    await seed('first-program', 'lesson-5', null);
    assert.equal(await page.locator('#lesson-5 [data-guess]').getAttribute('inputmode'), 'numeric');
    assert.equal(await page.getByLabel('Your answer, one number').count(), 1);
    const fifth = await page.inputValue('#lesson-5 [data-code]');
    const fifthOutput = 'Hi!\ncount=4\n';
    for (const [typed, template, wrong] of [['04', '4', false], ['5', '5', true], ['12', '*', true]]) {
      await seed('first-program', 'lesson-5', {form:2, mode:'example', code:fifth, fix:null, choice:typed, marked:true,
        output:{text:fifthOutput, source:fifth, last:fifthOutput}, done:false});
      // The template names the number typed where it has a data-n slot.
      const expected = await page.locator(`#lesson-5 template[data-feedback="${template}"]`).evaluate((node, value) => {
        const copy = node.content.cloneNode(true);
        for (const slot of copy.querySelectorAll('[data-n]')) slot.textContent = value;
        return copy.textContent.replace(/\s+/g, ' ').trim();
      }, typed);
      assert.equal(await text('#lesson-5 [data-predict-feedback]'), expected.replace(/\s+/g, ' '), typed);
      assert.equal(await text('#lesson-5 [data-predict-result]'), `You typed ${typed}. Answer: 4.`);
      assert.equal(await page.locator('#lesson-5 [data-predict-feedback]').evaluate(node => node.classList.contains('is-wrong')), wrong);
    }
    await fits('lesson 1.5 after the first run');

    // Work saved before the lesson form: a done lesson stays done, a draft is
    // kept, an untouched copy of an old starter gives way to the new one, and a
    // typed prediction or quiz answer is dropped without a message.
    const oldStarter = await page.evaluate(() => fetch('../lesson-4/').then(r => r.text())
      .then(text => new DOMParser().parseFromString(text, 'text/html').querySelector('template[data-old-starter]').content.textContent));
    await seed('first-program', 'lesson-4', {code:oldStarter, prediction:'It prints Hello', quiz:{selected:'1', tried:['1'], checked:true, revealed:true}, done:true});
    const fourth = await page.locator('#lesson-4 [data-code]').evaluate(node => node.defaultValue);
    assert.notEqual(fourth, oldStarter);
    assert.equal(await page.inputValue('#lesson-4 [data-code]'), fourth);
    assert.equal(await visible('#lesson-4 [data-donebar]'), true);
    assert.equal(await visible('#lesson-4 [data-explain]'), false);
    let record = await stored('first-program-4');
    assert.equal(record.done, true);
    assert.equal('prediction' in record || 'quiz' in record, false);
    await seed('first-program', 'lesson-4', {code:'/* my draft */\n', prediction:'5', done:false});
    assert.equal(await page.inputValue('#lesson-4 [data-code]'), '/* my draft */\n');
    record = await stored('first-program-4');
    assert.equal(record.code, '/* my draft */\n');
    assert.equal('prediction' in record, false);
    // Code wider than a phone screen scrolls sideways, with a note and keyboard access.
    await seed('first-program', 'lesson-4', {form:2, mode:'example', code:fourth, fix:null, choice:'B', marked:true, done:false});
    assert.equal(await page.getByRole('textbox', {name:'main.c for lesson 1.4'}).count(), 1);
    const wide = page.locator('#lesson-4 [data-explain] pre.pilot-snippet').nth(0);
    assert.equal(await wide.evaluate(node => node.scrollWidth > node.clientWidth), true);
    assert.equal(await wide.getAttribute('tabindex'), '0');
    assert.match(await page.locator('#lesson-4 [data-explain] .pilot-scroll-note').first().textContent(), /Scroll it sideways/);
    // On a tablet the walkthrough spans the page and the block fits.
    await page.setViewportSize({width:820, height:800});
    await page.waitForFunction(() => document.querySelector('#lesson-4 [data-explain] .pilot-scroll-note').hidden);
    assert.equal(await wide.getAttribute('tabindex'), null);
    await fits('lesson 1.4 after the first run');
    // Lesson 1.1 is done for the rest of this test.
    await seed('first-program', 'lesson-1', ran('C', {done:true}));
    await page.setViewportSize({width:360, height:800});
    await open('first-program', 'lesson-1');
    await ready('lesson-1');
    const original = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', original.replace('Hello, C!', 'Hello, Ada!'));
    // Lesson 1.1's fix step passed, so it is done. Lesson 1.2 is not.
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
      // Lesson 1.2 was run on that visit, so its choice is marked.
      localStorage.setItem(key, JSON.stringify({...saved, form:2, mode:'example', code, fix:null, choice:'Yes', marked:true,
        output:{text:'First\nSecond', source:code, last:'First\nSecond'}}));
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
    // The marked choice and the walkthrough already earned.
    assert.equal(await text('#lesson-1 [data-predict-result]'), `You chose C. Answer: ${answerText}.`);
    assert.equal(await visible('#lesson-1 [data-explain]'), true);
    assert.equal(await visible('#lesson-1 [data-donebar]'), true);
    // Next leads to Lesson 1.2, in the same document.
    await page.locator('.lesson-pager a[rel=next]').click();
    await page.waitForURL(lesson('first-program', 'lesson-2'));
    await ready('lesson-2');
    assert.equal(await text('#lesson-2 [data-predict-result]'), 'You chose Yes. Answer: no third line.');
    assert.match(await text('#lesson-2 [data-predict-feedback]'), /^You chose Yes, but there is no third line\. /);
    // Lesson 1.2 is in steps. It opens at What happened, where the choice is marked.
    assert.equal(await visible('#lesson-2 [data-explain]'), true);
    // The earlier output is shown and marked as such.
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
    assert.equal(await page.textContent('#lesson-2 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update it.');
    assert.equal(await page.locator('#lesson-2 [data-output]').evaluate(node => node.classList.contains('pilot-stale')), true);
    // Reset shows once the example is changed.
    assert.equal(await visible('#lesson-2 [data-reset]'), false);
    await page.fill('#lesson-2 [data-code]', secondCode + '\n');
    // Reset asks first. Cancelled, it keeps everything; accepted, it clears the example but keeps the choice and the done mark.
    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#lesson-2 [data-reset]').tap();
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
    page.on('dialog', dialog => dialog.accept());
    await page.locator('#lesson-2 [data-reset]').tap();
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'Output appears here after you build and run.');
    assert.equal(await page.locator('#lesson-2 [data-stale]').isVisible(), false);
    assert.equal(await visible('#lesson-2 [data-explain]'), true);
    await page.locator('.lesson-pager a[rel=prev]').click();
    await ready('lesson-1');
    await page.locator('#lesson-1 [data-reset]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await visible('#lesson-1 [data-donebar]'), true);
    // A reload lands on the same lesson.
    await page.reload();
    await ready('lesson-1');
    assert.equal(page.url(), lesson('first-program', 'lesson-1'));
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await visible('#lesson-1 [data-explain]'), true);
    await open('first-program', 'lesson-2');
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'Output appears here after you build and run.');
    await fits('lesson 1.2 after reset');
    await page.goto(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    for (const width of [320, 360, 390, 820, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.goto(lesson('values', 'lesson-1'));
    await ready('lesson-1');
    assert.equal(await page.locator('.pilot-lesson').count(), 1);
    await page.check('#lesson-1 input[value="B"]');
    assert.equal((await stored('values-1')).choice, 'B');
    await fits('lesson 2.1 before the first run');
    // Chapter 2's lessons after the first run and while fixing, with the longest choices and code.
    for (const number of [1, 2, 3, 4, 5]) {
      await seed('values', 'lesson-' + number, null);
      const code = await page.inputValue(`#lesson-${number} [data-code]`);
      const choice = await page.locator(`#lesson-${number} [data-predict]`).getAttribute('data-answer');
      await seed('values', 'lesson-' + number, {form:2, mode:'example', code, fix:null, choice, marked:true, done:false});
      await fits(`lesson 2.${number} after the first run`);
      await page.locator(`#lesson-${number} [data-fix-load]`).click();
      await fits(`lesson 2.${number} while fixing`);
    }
    await seed('values', 'lesson-1', null);
    // On a phone every line of the program, example and faulty, shows in full in
    // the editor: nothing is hidden off the side or below (CDG-81).
    const shown = async label => assert.deepEqual(await page.locator('.pilot-lesson [data-code]').evaluate(node =>
      [node.scrollWidth <= node.clientWidth, node.scrollHeight <= node.clientHeight + 1]), [true, true], label);
    // From 360 px no line of the program wraps. Each line is measured in a copy of
    // the editor's text box, with the editor's font, width and wrapping, and must
    // take one line's height.
    const unwrapped = async label => assert.deepEqual(await page.locator('.pilot-lesson [data-code]').evaluate(node => {
      const style = getComputedStyle(node);
      const box = document.createElement('div');
      Object.assign(box.style, {position:'absolute', visibility:'hidden', left:'0', top:'0', boxSizing:'content-box',
        width: (node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) + 'px',
        font: style.font, letterSpacing: style.letterSpacing, tabSize: style.tabSize, whiteSpace:'pre-wrap', overflowWrap:'break-word'});
      document.body.append(box);
      const one = Object.assign(document.createElement('div'), {textContent: 'x'});
      box.append(one);
      const height = one.getBoundingClientRect().height;
      const wrapped = node.value.split('\n').filter(line => {
        one.textContent = line || ' ';
        return one.getBoundingClientRect().height > height * 1.5;
      });
      box.remove();
      return wrapped;
    }), [], label);
    const widths = async label => {
      for (const width of [320, 360, 390, 480]) {
        await page.setViewportSize({width, height:800});
        await shown(`${label} at ${width}`);
        if (width >= 360) await unwrapped(`${label} at ${width}`);
      }
    };
    for (const [chapter, number] of [...[1, 2, 3, 4, 5].map(n => ['first-program', n]), ...[1, 2, 3, 4, 5].map(n => ['values', n])]) {
      await seed(chapter, 'lesson-' + number, null);
      const code = await page.inputValue(`#lesson-${number} [data-code]`);
      const choice = await page.locator(`#lesson-${number} [data-predict]`).getAttribute('data-answer');
      await seed(chapter, 'lesson-' + number, {form:2, mode:'example', code, fix:null, choice, marked:true, done:false});
      // A lesson in steps has its own layout: tests/steps-browser.cjs.
      if (await page.locator('.steps').count()) continue;
      await widths(`${chapter} ${number} example`);
      // On a phone the order is the program, the question, the warning, then Build and run.
      await page.setViewportSize({width:360, height:800});
      const stack = await Promise.all(['.lesson-code', '[data-predict]', '.safety-note', '.controls:has([data-build])']
        .map(selector => page.locator(`#lesson-${number} ${selector}`).boundingBox()));
      stack.slice(1).forEach((box, index) => assert.ok(stack[index].y + stack[index].height <= box.y + 1, `${chapter} ${number} order at 360, part ${index + 2}`));
      // On wide screens the program is on the left and the question on the right (CDG-81).
      await page.setViewportSize({width:1280, height:800});
      const [card, question] = await Promise.all([`#lesson-${number} .lesson-code`, `#lesson-${number} [data-predict]`]
        .map(selector => page.locator(selector).boundingBox()));
      assert.ok(card.x + card.width <= question.x && Math.abs(card.y - question.y) < 2, `${chapter} ${number} wide layout`);
      await page.locator(`#lesson-${number} [data-fix-load]`).click();
      // In fix mode the editor's card names the task and shows the fix instruction above the program.
      assert.equal(await page.textContent(`#lesson-${number} .lesson-code .lesson-step`), 'Fix this program');
      assert.equal(await page.textContent(`#lesson-${number} .lesson-goal`), await page.textContent(`#lesson-${number} [data-fix-goal]`));
      assert.ok(await page.isVisible(`#lesson-${number} .lesson-goal`));
      assert.match(await page.getAttribute(`#lesson-${number} [data-code]`, 'aria-describedby'), /^goal-\S+ position-/);
      await widths(`${chapter} ${number} faulty program`);
      await page.locator(`#lesson-${number} [data-fix-back]`).click();
      assert.equal(await page.textContent(`#lesson-${number} .lesson-code .lesson-step`), 'Read this program');
      assert.ok(!await page.isVisible(`#lesson-${number} .lesson-goal`));
      await page.setViewportSize({width:360, height:800});
      await seed(chapter, 'lesson-' + number, null);
    }
    // The chapter tasks' starters too.
    for (const chapter of ['first-program', 'values']) {
      await page.goto(lesson(chapter, 'task'));
      await page.evaluate(key => localStorage.removeItem(key), KEY + chapter + '-task');
      await page.reload();
      await ready('chapter-task');
      await widths(`${chapter} task`);
      await page.setViewportSize({width:360, height:800});
    }
    await seed('values', 'lesson-1', null);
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
      // The typed prediction and the quiz answer of the old record are not kept.
      assert.equal(await moved.inputValue('#lesson-5 [data-guess]'), '');
      const moved5 = await moved.evaluate(key => JSON.parse(localStorage.getItem(key)), NEW);
      assert.deepEqual(['prediction' in moved5, 'quiz' in moved5, moved5.done], [false, false, true]);
      await moved.fill('#lesson-5 [data-code]', '/* saved in 1.5 */\n');
      await moved.evaluate(([key, value]) => localStorage.setItem(key, value), [OLD, JSON.stringify({...saved, code:'/* older */\n'})]);
      await moved.reload();
      await moved.waitForFunction(() => document.querySelector('#lesson-5 [data-build]')?.getAttribute('aria-disabled') === 'false');
      assert.equal(await moved.inputValue('#lesson-5 [data-code]'), '/* saved in 1.5 */\n');
      // Nothing tells which is newer, so 1.5's work stays and 1.6's is kept apart.
      assert.deepEqual(await keys(), [null, '/* saved in 1.5 */\n', '/* older */\n']);
      await context.close();
    }
    // Without scripts a lesson is still readable: the program, the question and
    // its choices, the walkthrough, and the faulty program with its instruction.
    {
      const context = await browser.newContext({viewport:{width:390, height:844}, javaScriptEnabled:false});
      const plain = await context.newPage();
      await plain.goto(lesson('first-program', 'lesson-2'));
      for (const part of ['[data-code]', '.lesson-question', '[data-choices]', '[data-explain]', '[data-fix] p', '[data-fix-source]'])
        assert.equal(await plain.locator('#lesson-2 ' + part).first().isVisible(), true, 'without scripts ' + part);
      assert.match(await plain.textContent('#lesson-2 [data-fix-source]'), /return 0;\s+printf\("Second\\n"\);/);
      assert.equal(await plain.locator('#lesson-2 [data-fix-load]').isVisible(), false);
      assert.equal(await plain.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await context.close();
    }
    const valuesOriginal = await page.inputValue('#lesson-1 [data-code]');
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
    await page.reload();
    await ready('lesson-1');
    await page.fill('#lesson-1 [data-code]', valuesOriginal + '\n// storage check\n');
    assert.match(await page.textContent('#lesson-1 [data-storage]'), /unavailable/);
    await page.check('#lesson-1 input[value="A"]');
    assert.match(await page.textContent('#lesson-1 [data-storage]'), /unavailable/);
    assert.deepEqual(errors, []);
    console.log('PASS pilot structure, one lesson per page, runner in the header, one source block per page with the header link, accessible names, editor position, size refusal, the lesson form (choices by keyboard and touch, feedback per choice, collapse and reopen, earlier output hidden until marked, Fix this code load and back, done bar, typed number, work saved before the form), 44 px targets, drafts, earlier output and done marks kept across pages, without scripts, Lesson 1.6 work moved to 1.5, reset, responsive layout and storage failure');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
