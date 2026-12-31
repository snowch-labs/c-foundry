const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}, hasTouch:true, reducedMotion:'reduce'});
    // This file starts no Linux: the browser asks to save data, so a lesson does not start it by itself (linux-line.mjs).
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}}));
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const ready = async id => page.waitForFunction(value => document.querySelector(`#${value} [data-build]`).getAttribute('aria-disabled') === 'false', id);
    // The live site can fail to answer once. The course's worker then shows its own page with the
    // status 503. Only that, only on the live site and only once in a run is loaded a second time.
    let again = process.argv.includes('--hosted');
    const visit = async address => {
      let answer = await page.goto(address);
      if (answer.status() >= 500 && again) {
        again = false;
        console.log(`::warning::${answer.status()} "${await page.title()}" at ${address}. Loading the page once more.`);
        await page.waitForTimeout(3000);
        answer = await page.goto(address);
      }
      assert.equal(answer.status(), 200, `${answer.status()} "${await page.title()}" at ${address}`);
    };
    // The programs in another lesson's page, with the same second try.
    const pageOf = async address => {
      const get = () => page.evaluate(url => fetch(url).then(async answer => {
        const other = new DOMParser().parseFromString(await answer.text(), 'text/html');
        return {status:answer.status, code:other.querySelector('[data-code]')?.value,
          starter:other.querySelector('template[data-old-starter]')?.content.textContent};
      }), address);
      let answer = await get();
      if (answer.status >= 500 && again) {
        again = false;
        console.log(`::warning::${answer.status} for the programs in ${address}. Asking once more.`);
        await page.waitForTimeout(3000);
        answer = await get();
      }
      assert.equal(answer.status, 200, `${answer.status} for the programs in ${address}`);
      return answer;
    };
    const lesson = (chapter, folder) => root + 'chapters/' + chapter + '/' + folder + '/';
    const KEY = 'c-foundry:pilot:';
    const stored = id => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY + id);
    // Saves a record for a lesson while no lesson is mounted, then opens the lesson.
    const seed = async (chapter, folder, record) => {
      await visit(root + 'chapters/' + chapter + '/');
      await page.evaluate(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)),
        [KEY + chapter + '-' + folder.replace('lesson-', ''), record]);
      await visit(lesson(chapter, folder));
      await ready(folder);
    };
    // Opens a step by its title. The page takes no second tap for a moment.
    const step = async name => {
      await page.locator(`[data-step=${name}] .step-title button[aria-expanded=false]`).click();
      await page.waitForTimeout(420);
    };
    const visible = selector => page.locator(selector).isVisible();
    const text = async selector => (await page.textContent(selector)).replace(/\s+/g, ' ').trim();
    // The steps change their layout with the width a moment after the window does.
    const resize = async (width, height) => {
      await page.setViewportSize({width, height});
      await page.waitForFunction(() => document.querySelector('.is-steps')?.classList.contains('is-wide') !== !matchMedia('(min-width: 48rem)').matches);
    };
    // No sideways scrolling, and every target in the lesson form at least 44 px each way (CDG-86).
    const fits = async label => {
      for (const width of [320, 360, 390, 820, 1280]) {
        await resize(width, 800);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label} at ${width}`);
        const small = await page.evaluate(() => [...document.querySelectorAll(
          '.lesson-form button, .lesson-form .lesson-choice, .lesson-form summary, ' +
          '.lesson-form input[data-guess], .lesson-done a')]
          .filter(node => node.checkVisibility())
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
    await visit(root + 'chapters/first-program/');
    assert.equal(await page.locator('article[data-lesson]').count(), 0);
    assert.deepEqual(await page.locator('.lessons li:not([data-optional]) > a').evaluateAll(links => links.map(a => a.getAttribute('href'))),
      ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/']);
    assert.equal(await page.locator('.lessons li:not([data-optional]) .objective').count(), 6);
    // A new visitor sees no marks.
    assert.deepEqual(await page.locator('.lessons li:not([data-optional]) [data-state]').allTextContents(), ['', '', '', '', '', '']);
    await page.locator('.lessons a[href="lesson-1/"]').click();
    await page.waitForURL(lesson('first-program', 'lesson-1'));
    await ready('lesson-1');
    // One lesson on the page, with its place in the chapter.
    assert.equal(await page.locator('article[data-lesson]').count(), 1);
    assert.equal(await page.textContent('.place'), 'Chapter 1: Your first C program Lesson 1 of 5');
    // The runner's state and actions are in the header's Code runner control (HC-3),
    // and the compiler and the offline copy in Settings. The lesson has none of it,
    // and nothing sits between an editor and its Output.
    assert.equal(await page.locator('header #code-runner-open').count(), 1);
    assert.equal(await page.locator('main #stop-runtime, main #runtime-status, main input[type=checkbox]').count(), 0);
    assert.doesNotMatch(await page.innerText('main .lesson-run'), /TinyCC|GCC|trusted|secrets|last build/);
    // One Source and licences block, in the footer, closed to one line (RRC-2, RRC-16).
    // runtime_pin.py html checks its content. The warnings start it (RRC-17).
    assert.equal(await page.locator('#source-and-licences').count(), 1);
    assert.ok(await page.locator('footer details.source-details > summary').isVisible());
    assert.equal(await page.locator('footer #source-and-licences').isVisible(), false);
    assert.equal(await page.locator('main').getByText('Use trusted code only').count(), 0);
    assert.equal(await page.textContent('#source-and-licences > :first-child'), 'Use trusted code only. Keep secrets out of the guest.');
    // It opens and closes by keyboard.
    await page.locator('.source-details > summary').focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('.source-files a').first().isVisible());
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('footer #source-and-licences').isVisible(), false);
    // The link to the block stands beside Build and run, and is reached by keyboard without starting Linux.
    await step('run');
    await page.locator('.lesson-run [data-build]').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Source and licences');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#source-and-licences');
    await step('read');
    // Each lesson's controls and output have their own accessible names and a visible Output heading.
    for (const name of ['Build and run', 'Reset example']) {
      const names = await page.getByRole('button', {name}).evaluateAll(nodes => nodes.map(node => node.textContent));
      assert.equal(new Set(names).size, names.length, name);
    }
    assert.equal(await page.locator('#lesson-1 [data-output]').getAttribute('aria-live'), null);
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
    await step('run');
    assert.equal(await page.getByRole('heading', {name:'Output of lesson 1.1'}).count(), 1);
    await page.locator('#lesson-1 [data-build]').click();
    assert.equal(await page.textContent('#lesson-1 [data-status]'), 'main.c is 69 KB. This page builds files up to 48 KB. Make main.c shorter, then build again.');
    assert.equal(await page.evaluate(() => [window.cFoundryCodeRunner.state, window.cFoundryCodeRunner.boots].join()), 'stopped,0');
    await step('read');
    await page.fill('#lesson-1 [data-code]', starter);

    // One question as a labelled radio group, and nothing marked yet. tests/steps-browser.cjs
    // tests the steps themselves.
    const question = await text('#lesson-1 .lesson-question');
    assert.equal(question, 'What will Output show when line 4, the printf line, runs?');
    assert.equal(await page.getByRole('group', {name:question}).locator('input[type=radio]').count(), 3);
    assert.deepEqual(await page.locator('#lesson-1 input[type=radio]').evaluateAll(nodes => nodes.map(node => node.labels[0].textContent.trim().slice(0, 1))),
      ['A', 'B', 'C']);
    for (const part of ['[data-explain]', '[data-fix]', '[data-donebar]', '[data-predict-feedback]', '[data-fix-source]'])
      assert.equal(await visible('#lesson-1 ' + part), false, part);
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
    // the guest). Each choice gets its own feedback and the answer, and the choices go.
    const box = page.locator('#lesson-1 [data-predict]');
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
      await step('run');
      assert.equal(await visible('#lesson-1 [data-predict-feedback]'), true);
      assert.equal(await text('#lesson-1 [data-predict-result]'), (choice ? `You chose ${choice}. ` : '') + `Answer: ${answerText}.`);
      assert.equal(await page.locator('#lesson-1 [data-predict-feedback]').evaluate(node => node.classList.contains('is-wrong')),
        Boolean(choice) && choice !== answer, choice);
      // Output from an earlier visit shows once the choice is marked, marked as earlier.
      assert.equal(await page.textContent('#lesson-1 [data-output]'), starterOutput);
      assert.equal(await visible('#lesson-1 [data-stale]'), true);
      await step('read');
      // The choices themselves say which one is the answer (CDG-174).
      assert.equal(await visible('#lesson-1 [data-choices]'), true);
      assert.equal(await visible('#lesson-1 [data-predict-result]'), false);
      assert.equal(await page.locator('#lesson-1 .is-answer .lesson-verdict').innerText(), choice === answer ? 'Your guess was right' : 'The answer');
    }
    await fits('lesson 1.1 after the first run');
    // Output from an earlier visit stays hidden while the choice is not marked (CDG-83).
    await seed('first-program', 'lesson-1', {...ran('B'), marked:false});
    assert.equal(await page.isChecked('#lesson-1 input[value="B"]'), true);
    await step('run');
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Output appears here after you build and run.');
    assert.equal(await visible('#lesson-1 [data-stale]'), false);

    // The fix step: the faulty program is in the editor there, and the work on it is kept across visits.
    await seed('first-program', 'lesson-1', ran('C'));
    const faulty = await page.locator('#lesson-1 [data-fix-source]').textContent() + '\n';
    await step('fix');
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), faulty);
    await fits('lesson 1.1 while fixing');
    const myFix = faulty.replace('Good\\n', 'Good ');
    await page.fill('#lesson-1 [data-code]', myFix);
    assert.equal(await text('#lesson-1 [data-reset]'), 'Reset faulty program for lesson 1.1');
    await page.reload();
    await ready('lesson-1');
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), myFix);
    assert.deepEqual([(await stored('first-program-1')).mode, (await stored('first-program-1')).fix], ['fix', myFix]);
    // Loading it again asks first, then clears the changes.
    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#lesson-1 [data-reset]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), myFix);
    page.on('dialog', dialog => dialog.accept());
    await page.locator('#lesson-1 [data-reset]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), faulty);
    // A done lesson shows the done bar, with the next lesson.
    await seed('first-program', 'lesson-1', ran('C', {done:true, step:'fix', fix:myFix, fixed:true}));
    assert.equal(await visible('#lesson-1 [data-donebar]'), true);
    assert.equal((await page.locator('#lesson-1 [data-donebar]').innerText()).replace(/\s+/g, ' ').trim(),
      'Lesson 1.1 done. The contents page now shows this lesson as done. Next: 1.2 Statements in main run in order');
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
    const oldStarter = (await pageOf('../lesson-4/')).starter;
    assert.equal(typeof oldStarter, 'string');
    await seed('first-program', 'lesson-4', {code:oldStarter, prediction:'It prints Hello', quiz:{selected:'1', tried:['1'], checked:true, revealed:true}, done:true});
    const fourth = await page.locator('#lesson-4 [data-code]').evaluate(node => node.defaultValue);
    assert.notEqual(fourth, oldStarter);
    assert.equal(await page.inputValue('#lesson-4 [data-code]'), fourth);
    assert.equal(await page.textContent('[data-step=fix] .step-result'), 'Fixed');
    let record = await stored('first-program-4');
    assert.equal(record.done, true);
    assert.equal('prediction' in record || 'quiz' in record, false);
    await seed('first-program', 'lesson-4', {code:'/* my draft */\n', prediction:'5', done:false});
    assert.equal(await page.inputValue('#lesson-4 [data-code]'), '/* my draft */\n');
    record = await stored('first-program-4');
    assert.equal(record.code, '/* my draft */\n');
    assert.equal('prediction' in record, false);
    // Code wider than a phone screen scrolls sideways, with a note and keyboard access.
    await seed('first-program', 'lesson-4', {form:2, mode:'example', code:fourth, fix:null, choice:'C', marked:true, questionVersion:'2', done:false});
    assert.equal(await page.getByRole('textbox', {name:'main.c for lesson 1.4'}).count(), 1);
    const wide = page.locator('#lesson-4 [data-explain] pre.code-block').nth(1);
    assert.equal(await wide.evaluate(node => node.scrollWidth > node.clientWidth), true);
    assert.equal(await wide.getAttribute('tabindex'), '0');
    assert.match(await page.locator('#lesson-4 [data-explain] .scroll-note').first().textContent(), /Scroll it sideways/);
    await fits('lesson 1.4 after the first run');
    // Lesson 1.1 is done for the rest of this test.
    await seed('first-program', 'lesson-1', ran('C', {done:true}));
    await open('first-program', 'lesson-1');
    await ready('lesson-1');
    const original = await page.inputValue('#lesson-1 [data-code]');
    await page.fill('#lesson-1 [data-code]', original.replace('Hello, C!', 'Hello, Ada!'));
    // Lesson 1.1's fix step passed, so it is done. Lesson 1.2 is not.
    // The chapter page shows the marks and the progress.
    const progress = () => page.locator('.lessons li:not([data-optional]) [data-state]').allTextContents();
    const done = id => page.locator(`.lessons .is-done[data-lesson="${id}"]`).isVisible();
    await page.locator('.place a').click();
    await page.waitForURL(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    assert.equal(await done('first-program-2'), false);
    assert.deepEqual(await progress(), ['Done', 'Next', '', '', '', '']);
    // An output from an earlier visit, kept with the draft. Its program is gone from Linux.
    const secondCode = (await pageOf('lesson-2/')).code;
    assert.equal(typeof secondCode, 'string');
    await page.evaluate(code => {
      const key = 'c-foundry:pilot:first-program-2';
      const saved = JSON.parse(localStorage.getItem(key));
      // Lesson 1.2 was run on that visit, so its choice is marked.
      localStorage.setItem(key, JSON.stringify({...saved, form:2, mode:'example', code, fix:null, choice:'Yes', marked:true,
        output:{text:'First\nSecond', source:code, last:'First\nSecond'}}));
    }, secondCode);
    // Leave the chapter and come back.
    await visit(lesson('values', 'lesson-1'));
    await ready('lesson-1');
    // The lesson's title is on the first screen.
    const [title, screen] = await page.evaluate(() => [document.querySelector('main h1').getBoundingClientRect().bottom, innerHeight]);
    assert.ok(title < screen * 0.75, `title ends at ${title} of ${screen}`);
    await page.locator('.place a').click();
    await page.waitForURL(root + 'chapters/values/');
    await page.locator('.place a').click();
    await page.waitForURL(root);
    await page.locator('.home-rows a[href="chapters/first-program/"]').click();
    await page.waitForURL(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    assert.deepEqual(await progress(), ['Done', 'Next', '', '', '', '']);
    await page.locator('.lessons a[href="lesson-1/"]').click();
    await page.waitForURL(lesson('first-program', 'lesson-1'));
    await ready('lesson-1');
    assert.match(await page.inputValue('#lesson-1 [data-code]'), /Hello, Ada!/);
    // The marked choice and the walkthrough already earned.
    assert.equal(await text('#lesson-1 [data-predict-result]'), `You chose C. Answer: ${answerText}.`);
    assert.equal(await visible('#lesson-1 [data-explain]'), true);
    assert.equal(await page.textContent('[data-step=fix] .step-result'), 'Fixed');
    // Next leads to Lesson 1.2, in the same document.
    await page.locator('.pager a[rel=next]').click();
    await page.waitForURL(lesson('first-program', 'lesson-2'));
    await ready('lesson-2');
    assert.equal(await text('#lesson-2 [data-predict-result]'), 'You chose Yes. Answer: no third line.');
    assert.match(await text('#lesson-2 [data-predict-feedback]'), /^You chose Yes, but there is no third line\. /);
    // Lesson 1.2 is in steps. It opens at What happened, where the choice is marked.
    assert.equal(await visible('#lesson-2 [data-explain]'), true);
    // The earlier output is shown and marked as such.
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
    assert.equal(await page.textContent('#lesson-2 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update the output.');
    assert.equal(await page.locator('#lesson-2 [data-output]').evaluate(node => node.classList.contains('is-stale')), true);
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
    await page.locator('.pager a[rel=prev]').click();
    await ready('lesson-1');
    await page.locator('#lesson-1 [data-reset]').tap();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await page.textContent('[data-step=fix] .step-result'), 'Fixed');
    // A reload lands on the same lesson.
    await page.reload();
    await ready('lesson-1');
    assert.equal(page.url().split('#')[0], lesson('first-program', 'lesson-1'));
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), original);
    assert.equal(await visible('#lesson-1 [data-explain]'), true);
    await open('first-program', 'lesson-2');
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'Output appears here after you build and run.');
    await fits('lesson 1.2 after reset');
    await visit(root + 'chapters/first-program/');
    assert.equal(await done('first-program-1'), true);
    for (const width of [320, 360, 390, 820, 1280]) {
      await resize(width, 800);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await visit(lesson('values', 'lesson-1'));
    await ready('lesson-1');
    assert.equal(await page.locator('article[data-lesson]').count(), 1);
    await page.check('#lesson-1 input[value="B"]');
    assert.equal((await stored('values-1')).choice, 'B');
    await fits('lesson 2.1 before the first run');
    await seed('values', 'lesson-1', null);
    // On a phone every line of the program, example and faulty, shows in full in
    // the editor: nothing is hidden off the side or below (CDG-81).
    const shown = async label => assert.deepEqual(await page.locator('article[data-lesson] [data-code]').evaluate(node =>
      [node.scrollWidth <= node.clientWidth, node.scrollHeight <= node.clientHeight + 1]), [true, true], label);
    // From 360 px no line of the program wraps. Each line is measured in a copy of
    // the editor's text box, with the editor's font, width and wrapping, and must
    // take one line's height.
    const unwrapped = async label => assert.deepEqual(await page.locator('article[data-lesson] [data-code]').evaluate(node => {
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
        await resize(width, 800);
        await shown(`${label} at ${width}`);
        if (width >= 360) await unwrapped(`${label} at ${width}`);
      }
    };
    for (const [chapter, number] of [...[1, 2, 3, 4, 5].map(n => ['first-program', n]), ...[1, 2, 3, 4, 5].map(n => ['values', n]), ['decisions-loops', 9], ...[1, 2, 3, 4, 5, 7].map(n => ['functions', n]), ...[1, 2, 3, 4, 5, 6, 7].map(n => ['arrays-text', n]), ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => ['pointers', n]), ...[1, 2, 3, 4, 5, 6, 7].map(n => ['number-limits', n]), ...[1, 2, 3, 4, 5, 6].map(n => ['heap-memory', n]), ...[1, 2, 3, 4, 5, 6, 7].map(n => ['structs', n]), ...[1, 2, 3, 4, 5, 6].map(n => ['more-pointers', n]), ...[1, 2, 3, 4, 5, 6, 7].map(n => ['bits-bytes', n])]) {
      await seed(chapter, 'lesson-' + number, null);
      await widths(`${chapter} ${number} example`);
      await step('fix');
      await widths(`${chapter} ${number} faulty program`);
      await page.setViewportSize({width:360, height:800});
    }
    // The chapter tasks' starters too.
    for (const chapter of ['first-program', 'values', 'decisions-loops', 'functions', 'arrays-text', 'lines-text', 'pointers', 'number-limits', 'heap-memory', 'structs', 'more-pointers', 'bits-bytes', 'files', 'several-files', 'find-faults', 'counting-work', 'searching', 'recursion', 'sorting', 'strategies', 'lists', 'stacks-queues', 'hash-tables', 'search-trees', 'heaps', 'graphs', 'table', 'parsing', 'queries', 'saving', 'pages', 'index', 'query-plans', 'recovery', 'finish-database', 'lanes', 'processor-choice', 'columns', 'row-masks', 'column-totals', 'bit-packing', 'varints', 'byte-order', 'half-floats', 'first-gpu']) {
      await visit(lesson(chapter, 'task'));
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
      await context.addInitScript(() => Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}}));
      const moved = await context.newPage();
      moved.on('pageerror', error => errors.push(error.message));
      await moved.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
      const OLD = 'c-foundry:pilot:first-program-6', NEW = 'c-foundry:pilot:first-program-5';
      const keys = () => moved.evaluate(([a, b]) => [localStorage.getItem(a), JSON.parse(localStorage.getItem(b))?.code ?? null,
        JSON.parse(localStorage.getItem(a + ':kept'))?.code ?? null], [OLD, NEW]);
      const saved = {code:'/* saved in 1.6 */\n', prediction:'4', quiz:{selected:'1', tried:['0', '1'], checked:true, revealed:true}, done:true};
      await moved.goto(root + 'chapters/values/');
      await moved.evaluate(([key, value]) => localStorage.setItem(key, value), [OLD, JSON.stringify(saved)]);
      await moved.goto(root + 'chapters/first-program/');
      assert.equal(await moved.locator('.lessons .is-done[data-lesson="first-program-5"]').isVisible(), true);
      assert.deepEqual(await moved.locator('.lessons li:not([data-optional]) [data-state]').allTextContents(), ['Next', '', '', '', 'Done', '']);
      assert.deepEqual(await keys(), [null, saved.code, null]);
      await moved.locator('.lessons a[href="lesson-5/"]').click();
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
      assert.match(await plain.textContent('#lesson-2 [data-fix-source]'), /return 0;\s+printf\("Go\\n"\);/);
      assert.equal(await plain.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await context.close();
    }
    const valuesOriginal = await page.inputValue('#lesson-1 [data-code]');
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
    await page.reload();
    await ready('lesson-1');
    assert.equal(await page.textContent('#lesson-1 [data-status]'), '');
    await page.fill('#lesson-1 [data-code]', valuesOriginal + '\n// storage check\n');
    assert.match(await page.textContent('#lesson-1 [data-storage]'), /unavailable/);
    await page.check('#lesson-1 input[value="A"]');
    assert.match(await page.textContent('#lesson-1 [data-storage]'), /unavailable/);
    assert.deepEqual(errors, []);
    console.log('PASS pilot structure, one lesson per page, runner in the header, one source block per page, accessible names, editor position, size refusal, the lesson form (choices by keyboard and touch, feedback per choice, earlier output hidden until marked, the fix kept and reset, done bar, typed number, work saved before the form), 44 px targets, drafts, earlier output and done marks kept across pages, without scripts, Lesson 1.6 work moved to 1.5, reset, responsive layout and storage failure');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
