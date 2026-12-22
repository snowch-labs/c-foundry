const { chromium } = require('playwright');
const assert = require('node:assert/strict');

// Repeating a question, a fix step and a whole lesson without clearing browser
// data. The runner's replies are made here, so no Linux starts:
// tests/pilot-real-browser.cjs repeats a lesson on real Linux.
(async () => {
  const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  const KEY = 'c-foundry:pilot:';
  try {
    const context = await browser.newContext({viewport:{width:390, height:844}, hasTouch:true});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // Every confirmation is recorded. accept says how the learner answers it.
    const asked = [];
    let accept = true;
    page.on('dialog', dialog => { asked.push(dialog.message()); return accept ? dialog.accept() : dialog.dismiss(); });
    const questions = () => asked.splice(0);
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
    const visible = selector => page.locator(selector).isVisible();
    const text = async selector => (await page.textContent(selector)).replace(/\s+/g, ' ').trim();
    const focused = selector => page.evaluate(value => document.activeElement.matches(value), selector);
    const storage = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).sort()));
    const stored = async id => JSON.parse((await storage())[KEY + id] ?? 'null');
    const code = () => page.inputValue('[data-code]');

    // The replies: the runner answers a build with what reply holds. Stopping
    // or releasing Linux is counted, and no repeat may do it.
    const stub = () => page.evaluate(() => {
      const runner = window.cFoundryCodeRunner;
      window.calls = {builds: 0, stops: 0};
      runner.execute = (client, label, data, done) => {
        window.calls.builds += 1;
        const reply = structuredClone(window.reply);
        if (window.hold) window.held = () => done(reply);
        else done(reply);
      };
      for (const name of ['release', 'stop']) {
        const real = runner[name];
        if (typeof real === 'function') runner[name] = function (...args) { window.calls.stops += 1; return real.apply(this, args); };
      }
    });
    const visit = async path => {
      await page.goto(root + 'chapters/' + path);
      await page.waitForFunction(() => document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
      await stub();
    };
    const build = async (out, variant) => {
      await page.evaluate(([out, variant]) => {
        const good = {status: 0, err: ''};
        window.reply = out === null ? {compile: {status: 1, err: 'main.c:4:20: error: expected \u2018;\u2019'}} :
          {compile: good, run: {status: 0, out, err: ''}, variant: variant ? {compile: good, run: {status: 0, out: variant, err: ''}} : undefined};
      }, [out, variant]);
      await page.locator('[data-build]').click();
    };
    // What a learner sees and can use, for comparing a page with its first visit.
    const state = () => page.evaluate(() => {
      const main = document.querySelector('main').cloneNode(true);
      // Set on arrival or by a restart, and not seen.
      main.querySelector('h1').removeAttribute('tabindex');
      main.querySelector('[data-status]').textContent = '';
      const live = document.querySelector('main');
      // The order of attributes, and an empty class, say nothing.
      const list = node => [node.nodeName, ...[...node.attributes].filter(item => item.name !== 'class' || item.value)
        .map(item => `${item.name}=${item.value}`).sort()].join(' ');
      return {html: [...main.querySelectorAll('*')].map(node => list(node) + (node.children.length ? '' : ': ' + node.textContent)), code: live.querySelector('[data-code]').value,
        checked: [...live.querySelectorAll('input')].map(input => [input.type, input.checked, input.type === 'text' ? input.value : '']),
        shown: [...live.querySelectorAll('*')].map(node => node.getClientRects().length > 0).join()};
    });
    const fits = async label => {
      for (const width of [320, 390, 820]) {
        await page.setViewportSize({width, height:844});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label} at ${width}`);
        const small = await page.evaluate(() => [...document.querySelectorAll('[data-again]')].filter(node => node.getClientRects().length)
          .map(node => [node.textContent, node.getBoundingClientRect()])
          .filter(([, box]) => box.width < 44 || box.height < 44).map(([name, box]) => `${name} ${box.width}x${box.height}`));
        assert.deepEqual(small, [], `${label} at ${width}`);
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
          // Text contrast of at least 4.5 to 1 on the nearest filled background.
          const faint = await page.evaluate(() => {
            const rgb = value => (value.match(/[\d.]+/g) ?? []).map(Number);
            const light = parts => parts.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
              .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
            return [...document.querySelectorAll('[data-again]')].filter(node => node.getClientRects().length).map(node => {
              let back = node;
              while (back && (rgb(getComputedStyle(back).backgroundColor)[3] ?? 1) === 0) back = back.parentElement;
              const [a, b] = [light(rgb(getComputedStyle(node).color)), light(rgb(getComputedStyle(back).backgroundColor))].sort((x, y) => y - x);
              return (a + .05) / (b + .05);
            }).filter(ratio => ratio < 4.5);
          });
          assert.deepEqual(faint, [], `${label} ${theme}`);
        }
        await page.evaluate(() => { delete document.documentElement.dataset.theme; });
      }
      await page.setViewportSize({width:390, height:844});
    };

    // Every lesson and task page has one control at its end, after the done
    // bar and before Previous and Next.
    const pages = [];
    await page.goto(root);
    for (const chapter of new Set(await page.locator('main a[href*="chapters/"]').evaluateAll(links => links.map(a => a.pathname.split('/chapters/')[1].split('/')[0])))) {
      await page.goto(root + 'chapters/' + chapter + '/');
      for (const href of await page.locator('.pilot-contents li > a').evaluateAll(links => links.map(a => a.getAttribute('href')))) pages.push(chapter + '/' + href);
    }
    assert.ok(pages.length >= 12);
    const others = {'c-foundry:compiler': 'tinycc', 'c-foundry:code-runner-idle-minutes': '20', 'c-foundry-pilot': 'x',
      'sandbox:typed-input:lesson-1': '{"done":true}', 'c-foundry:pilotage': 'y'};
    for (const path of pages) {
      const id = path.replace('/lesson-', '-').replace('/task', '-task').replace(/\/$/, '');
      await visit(path);
      await page.evaluate(() => localStorage.clear());
      await visit(path);
      const first = await state();
      const before = await storage();
      const restart = page.locator('.lesson-restart button');
      assert.equal(await restart.count(), 1, path);
      assert.equal(await restart.textContent(), path.endsWith('task/') ? 'Start this task again' : 'Start this lesson again');
      assert.equal(await page.evaluate(() => {
        const place = node => document.querySelector('.lesson-restart').compareDocumentPosition(document.querySelector(node));
        return Boolean(place('.lesson-pager') & Node.DOCUMENT_POSITION_FOLLOWING) &&
          [...document.querySelectorAll('.lesson-done, [data-build]')].every(node => document.querySelector('.lesson-restart').compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING);
      }), true, path);
      // Nothing to clear yet: it goes to the top without a question and writes nothing.
      await restart.click();
      assert.deepEqual(questions(), [], path);
      assert.deepEqual(await storage(), before, path);
      // With work of every kind on it, and other work and settings saved, only this lesson's record goes.
      const starter = await code();
      const work = path.endsWith('task/') ? {code:'/* mine */\n', output:{text:'x', source:'/* mine */\n', last:'x'}, done:true} :
        {form:2, mode:'fix', code:starter, fix:'/* my fix */\n', choice:await page.locator('[data-predict]').getAttribute('data-answer'),
          marked:true, output:{text:'x', source:'/* my fix */\n', last:'x'}, done:true};
      const saved = Object.fromEntries(pages.map(item => item.replace('/lesson-', '-').replace('/task', '-task').replace(/\/$/, ''))
        .filter(item => item !== id).map((item, index) => [KEY + item, ` {"done" : true, "code":"kept ${index}"} `]));
      await page.goto(root + 'chapters/' + path.split('/')[0] + '/');
      await page.evaluate(entries => entries.forEach(([key, value]) => localStorage.setItem(key, value)),
        Object.entries({...others, ...saved, [KEY + id]: JSON.stringify(work)}));
      await page.evaluate(() => sessionStorage.setItem('c-foundry:test', 'z'));
      await visit(path);
      const full = await storage();
      // The compiler box follows the setting, which is not the lesson's.
      await restart.click();
      assert.equal(questions().length, 1, path);
      const {[KEY + id]: gone, ...rest} = full;
      assert.ok(gone);
      assert.deepEqual(await storage(), rest, path);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('c-foundry:test')), 'z');
      assert.deepEqual(await page.evaluate(() => window.calls), {builds:0, stops:0}, path);
      assert.equal(await focused('main h1'), true, path);
      assert.equal(await page.evaluate(() => scrollY), 0);
      const again = await state();
      assert.equal(again.code, starter, path);
      if (path.endsWith('task/')) assert.match(await text('[data-progress]'), /^You have done \d+ of the \d+ parts/);
      // Leaving does not bring the record back, and the lists show it as not done.
      await page.locator('.lesson-place a').click();
      await page.locator('.pilot-contents').waitFor();
      assert.equal(await page.locator(`.pilot-contents [data-done="${id}"]`).isVisible(), false, path);
      assert.deepEqual(await storage(), rest, path);
      const [doneHere, total] = await page.evaluate(() => [[...document.querySelectorAll('.pilot-contents [data-done]')].filter(node => !node.hidden).length,
        document.querySelectorAll('.pilot-contents [data-done]').length]);
      assert.equal(doneHere, total - 1, path);
      await page.goto(root);
      assert.equal(await page.locator(`.home-lessons li[data-lesson="${id}"]`).evaluate(node => node.classList.contains('is-done')), false, path);
      // The page is as on a first visit, with the settings of a first visit.
      await page.evaluate(() => localStorage.clear());
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY + id, JSON.stringify(work)]);
      await visit(path);
      await restart.click();
      questions();
      assert.deepEqual(await state(), first, path);
    }

    // The question, answered again in place. Other lessons and the done mark stay.
    const path = 'values/lesson-3/', id = 'values-3';
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(([key]) => localStorage.setItem(key, ' {"done":true} '), [KEY + 'values-2']);
    await visit(path);
    const starter = await code();
    const again = page.locator('[data-predict] [data-again]');
    assert.equal(await again.isVisible(), false);
    await page.check('input[value="A"]');
    await build('3 1\n');
    assert.match(await text('[data-predict-feedback]'), /^You chose A\. /);
    assert.equal(await page.getByRole('button', {name:'Try again with this question', exact:true}).count(), 1);
    await fits('an answered question');
    // By keyboard. The choices come back unanswered, with nothing on the page that gives the answer away.
    await again.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(questions(), []);
    assert.equal(await visible('[data-choices]'), true);
    assert.equal(await page.locator('[data-predict] input:checked').count(), 0);
    assert.equal(await visible('[data-predict-feedback]'), false);
    assert.equal(await again.isVisible(), false);
    assert.equal(await text('[data-predict-result]'), '');
    assert.equal(await text('[data-predict-step]'), 'Before you run it');
    assert.equal(await page.textContent('[data-output]'), 'Output appears here after you build and run.');
    assert.equal(await page.isDisabled('[data-run]'), true);
    assert.equal(await page.locator('[data-explain]').evaluate(node => node.open), false);
    assert.equal(await visible('[data-fix]'), true);
    assert.equal(await focused('input[value="A"]'), true);
    assert.equal(await text('[data-status]'), 'Your guess is cleared. Guess again, then choose Build and run.');
    assert.deepEqual([(await stored(id)).choice, (await stored(id)).marked, (await stored(id)).opened], ['', false, true]);
    // The cleared answer stays cleared on the next visit, and the fix step stays.
    await visit(path);
    assert.equal(await visible('[data-choices]'), true);
    assert.equal(await visible('[data-fix]'), true);
    // The new guess is marked by the next run.
    await page.check('input[value="C"]');
    await build('3 1\n');
    assert.match(await text('[data-predict-feedback]'), /^You chose C\. Output matches\./);
    assert.equal(await text('[data-announce]'), await text('[data-predict-feedback]'));
    assert.equal(await page.locator('[data-explain]').evaluate(node => node.open), true);
    // Changed code is not cleared without asking.
    await page.fill('[data-code]', starter + '/* mine */\n');
    accept = false;
    await again.click();
    assert.deepEqual(questions(), ['Answer this question again? Your changes to the example will be cleared.']);
    assert.equal(await code(), starter + '/* mine */\n');
    assert.match(await text('[data-predict-feedback]'), /^You chose C\. /);
    accept = true;
    await again.click();
    questions();
    assert.equal(await code(), starter);

    // The fix step, with the question still open: the faulty program closes the
    // box, which says the question is about the example.
    await page.locator('[data-fix-load]').click();
    assert.equal(await page.locator('[data-predict]').evaluate(node => node.open), false);
    assert.equal(await text('[data-predict-step]'), 'About the example');
    await fits('fixing with the question open');
    const faulty = await code();
    const fixed = faulty.replace('min\\n", total / 60', 'min\\n", total % 60');
    assert.notEqual(fixed, faulty);
    await page.fill('[data-code]', fixed);
    await build('2 h\n15 min\n', '3 h\n20 min\n');
    assert.match(await text('[data-fix-feedback]'), /^Fixed\. /);
    assert.equal(await visible('[data-donebar]'), true);
    await fits('a passed fix');
    // Repeat a passed fix. It asks first, and the lesson stays done whatever the next result is.
    const redo = page.getByRole('button', {name:'Try again with Fix this code', exact:true});
    accept = false;
    await redo.click();
    assert.deepEqual(questions(), ['Load the faulty program again and clear your changes to it? The lesson stays done.']);
    assert.equal(await code(), fixed);
    accept = true;
    await redo.click();
    questions();
    assert.equal(await code(), faulty);
    assert.equal(await visible('[data-fix-feedback]'), false);
    assert.equal(await text('[data-status]'), 'Faulty program loaded again. Not built yet.');
    assert.equal(await focused('[data-code]'), true);
    await build('2 h\n2 min\n');
    assert.match(await text('[data-fix-feedback]'), /^Not fixed yet\. /);
    assert.equal(await visible('[data-donebar]'), true);
    assert.equal((await stored(id)).done, true);
    // A failed fix too, with the button above its message.
    await page.fill('[data-code]', faulty + '/* try */\n');
    await build('2 h\n2 min\n');
    await page.locator('[data-fix-load]').click();
    assert.equal(questions().length, 1);
    assert.equal(await code(), faulty);
    // From the example: back to the fix, or the faulty program afresh.
    await page.fill('[data-code]', fixed);
    await page.locator('[data-fix-back]').click();
    assert.equal(await text('[data-fix-load]'), 'Back to your fix for lesson 2.3');
    // The question is about the code shown again, so its box is open.
    assert.equal(await page.locator('[data-predict]').evaluate(node => node.open), true);
    const afresh = page.getByRole('button', {name:'Load the faulty program again', exact:true});
    await fits('the example with a fix kept');
    await page.locator('[data-fix-load]').click();
    assert.equal(await code(), fixed);
    assert.equal(await afresh.count(), 0);
    await page.locator('[data-fix-back]').click();
    await afresh.click();
    assert.equal(questions().length, 1);
    assert.equal(await code(), faulty);
    // Answering the question again from the fix step keeps the fix.
    await page.fill('[data-code]', fixed);
    await page.locator('[data-fix-back]').click();
    await build('3 1\n');
    await page.locator('[data-fix-load]').click();
    await page.locator('[data-predict] > summary').click();
    await again.click();
    assert.deepEqual(questions(), []);
    assert.equal(await code(), starter);
    assert.deepEqual([(await stored(id)).fix, (await stored(id)).done, (await stored(id)).mode], [fixed, true, 'example']);
    assert.equal((await storage())[KEY + 'values-2'], ' {"done":true} ');

    // While a build runs, nothing can be cleared under it.
    await page.evaluate(() => { window.hold = true; });
    await build('3 1\n');
    const during = await storage();
    assert.equal(await page.locator('.lesson-restart button').getAttribute('aria-disabled'), 'true');
    await page.locator('.lesson-restart button').click({force:true});
    assert.deepEqual(questions(), []);
    assert.deepEqual(await storage(), during);
    await page.evaluate(() => { window.hold = false; window.held(); });
    assert.equal(await page.locator('.lesson-restart button').getAttribute('aria-disabled'), 'false');
    // Starting again asks once. Cancelled, it changes nothing. By keyboard.
    const before = await storage();
    accept = false;
    await page.locator('.lesson-restart button').focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(questions(), ['Start this lesson again? This clears your guess, your code, its output and the tick on the contents page. Other lessons stay as they are.']);
    assert.deepEqual(await storage(), before);
    accept = true;
    await page.keyboard.press('Space');
    assert.equal(questions().length, 1);
    assert.equal(id in await storage(), false);
    assert.equal(await text('[data-status]'), 'This lesson is back at the start. Not built yet.');
    assert.equal(await visible('[data-donebar]'), false);
    assert.deepEqual(await page.evaluate(() => window.calls.stops), 0);
    // The lesson can then be done again from the start.
    await page.check('input[value="B"]');
    await build('3 1\n');
    assert.match(await text('[data-predict-feedback]'), /^You chose B\. /);
    assert.equal((await stored(id)).done, false);

    // A chapter list open in another tab follows a lesson started again.
    const other = await context.newPage();
    await other.goto(root + 'chapters/values/');
    const mark = other.locator('.pilot-contents [data-done="values-2"]');
    assert.equal(await mark.isVisible(), true);
    await visit('values/lesson-2/');
    await page.locator('.lesson-restart button').click();
    questions();
    await mark.waitFor({state:'hidden'});
    await other.close();

    // One typed number, and a program that does not build on purpose.
    await visit('first-program/lesson-5/');
    await page.fill('[data-guess]', '5');
    await build('Hi!\ncount=4\n');
    await again.click();
    assert.equal(await page.inputValue('[data-guess]'), '');
    assert.equal(await focused('[data-guess]'), true);
    await page.fill('[data-guess]', '4');
    await build('Hi!\ncount=4\n');
    assert.match(await text('[data-predict-feedback]'), /^You typed 4\. Output matches\./);
    await visit('first-program/lesson-4/');
    await build(null);
    await again.click();
    await page.check('input[value="B"]');
    await build(null);
    assert.match(await text('[data-predict-result]'), /^You chose B\. /);
    // Without a guess the answer can be hidden and guessed too.
    await visit('first-program/lesson-2/');
    await build('First\nSecond\n');
    assert.match(await text('[data-predict-result]'), /^Answer: /);
    await again.click();
    assert.equal(await visible('[data-choices]'), true);

    // Without scripts there is no control that cannot work.
    const plain = await browser.newContext({javaScriptEnabled:false});
    const still = await plain.newPage();
    await still.goto(root + 'chapters/' + path);
    assert.equal(await still.getByText('Start this lesson again').count(), 0);
    assert.equal(await still.locator('[data-again]').count(), 0);
    await plain.close();
    // With storage blocked the page still starts again, for this visit.
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
    await visit(path);
    await page.fill('[data-code]', 'x');
    await page.locator('.lesson-restart button').click();
    assert.equal(questions().length, 1);
    assert.equal(await code(), starter);
    assert.deepEqual(errors, []);
    console.log(`PASS repeating: ${pages.length} pages started again with every other key byte-identical, back to their first visit and unticked on the lists; ` +
      'a question answered again by choice, by number, after a failed build and with no guess; a passed and a failed fix repeated with the lesson still done; ' +
      'cancelled, during a build, by keyboard, in another tab, 320 to 820 px in light and dark, without scripts and with storage blocked');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
