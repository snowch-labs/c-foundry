const { chromium } = require('playwright');
const assert = require('node:assert/strict');

// Repeating a question, a fix step and a whole lesson without clearing browser
// data. The runner's replies are made here, so no Linux starts:
// tests/pilot-real-browser.cjs repeats a lesson on real Linux.
(async () => {
  const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  const KEY = 'c-foundry:pilot:';
  // What a restart leaves in place of the work: an id, so other tabs can tell.
  const MARK = /^\{"started":"[^"]+"\}$/;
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
    // Just after Try again a tap on a choice is ignored, as part of a double tap.
    const settle = () => page.waitForTimeout(600);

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
      const announced = main.querySelector('.steps ~ [data-announce]');
      if (announced) announced.textContent = '';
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

    // Output's own note, not one under a wide program in the text.
    const output = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
      const block = document.querySelector('[data-output]');
      const note = block.nextElementSibling;
      done({wide: block.scrollWidth > block.clientWidth, note: note.classList.contains('pilot-scroll-note') && note.getClientRects().length > 0});
    }))));
    const waits = async label => {
      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({width, height:844});
        assert.deepEqual(await output(), {wide:false, note:false}, `${label} at ${width}`);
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
      // Before a run, the sentence in Output wraps: nothing is cut off, and no
      // note says the block is wider than the screen.
      await waits(path + ' before a run');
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
      const left = await storage();
      assert.match(left[KEY + id], MARK, path);
      assert.deepEqual(left, {...rest, [KEY + id]: left[KEY + id]}, path);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('c-foundry:test')), 'z');
      assert.deepEqual(await page.evaluate(() => window.calls), {builds:0, stops:0}, path);
      assert.equal(await focused('main h1'), true, path);
      assert.equal(await page.evaluate(() => scrollY), 0);
      await waits(path + ' started again');
      const again = await state();
      assert.equal(again.code, starter, path);
      if (path.endsWith('task/')) assert.match(await text('[data-progress]'), /^You have done \d+ of the \d+ parts/);
      // Leaving does not bring the record back, and the lists show it as not done.
      await page.locator('.lesson-place a').click();
      await page.locator('.pilot-contents').waitFor();
      assert.equal(await page.locator(`.pilot-contents [data-done="${id}"]`).isVisible(), false, path);
      assert.deepEqual(await storage(), left, path);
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
      // So is a later visit, and there is nothing to ask about.
      await visit(path);
      assert.deepEqual(await state(), first, path);
      const mark = await storage();
      await restart.click();
      assert.deepEqual(questions(), [], path);
      assert.deepEqual(await storage(), mark, path);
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
    // The walkthrough gives the answer, so it is still closed, also on coming back by a link.
    assert.equal(await page.locator('[data-explain]').evaluate(node => node.open), false);
    await page.locator('.lesson-pager a[rel=next]').click();
    await page.locator('#lesson-4 [data-build]').waitFor();
    await page.locator('.lesson-pager a[rel=prev]').click();
    await page.locator('#lesson-3 [data-build][aria-disabled=false]').waitFor();
    assert.equal(await visible('[data-choices]'), true);
    assert.equal(await page.locator('[data-explain]').evaluate(node => node.open), false);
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
    // The feedback is read out when it changes, and the button is not part of it.
    assert.equal(await text('[data-fix-feedback]'), 'Fixed. Your program prints the expected output.');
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
    assert.equal(await redo.count(), 0);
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
    // From the example too, where the fix is not in the editor. By a double tap:
    // the second tap lands on a choice and does not pick it. A later tap does.
    await build('3 1\n');
    const choice = page.locator('.lesson-choice').nth(2);
    // In one step, so a slow machine cannot part the two taps.
    await page.evaluate(() => {
      document.querySelector('[data-predict] [data-again]').click();
      document.querySelectorAll('.lesson-choice')[2].dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true, detail:1}));
    });
    assert.equal(await page.locator('[data-predict] input:checked').count(), 0);
    assert.equal((await stored(id)).choice, '');
    assert.equal((await stored(id)).fix, fixed);
    await settle();
    await choice.tap();
    assert.equal(await page.isChecked('input[value="C"]'), true);
    // The faulty program's output from an earlier visit does not answer the question, so it shows.
    await page.locator('[data-fix-load]').click();
    await build('2 h\n15 min\n', '3 h\n20 min\n');
    await visit(path);
    assert.equal(await page.textContent('[data-output]'), '2 h\n15 min');
    await page.locator('[data-fix-back]').click();
    await build('3 1\n');

    // While a build runs, nothing can be cleared under it.
    await page.evaluate(() => { window.hold = true; });
    await build('3 1\n');
    const during = await storage();
    assert.equal(await page.locator('.lesson-restart button').getAttribute('aria-disabled'), 'true');
    await page.locator('.lesson-restart button').click({force:true});
    assert.equal(await text('[data-wait]'), 'Wait for the build to finish, then start again. To stop it, use Code runner at the top of the page.');
    // The status line still says what Linux is doing.
    assert.equal(await text('[data-status]'), 'Waiting for Linux and the C compiler…');
    await again.click({force:true});
    assert.equal(await visible('[data-predict-feedback]'), true);
    assert.deepEqual(questions(), []);
    assert.deepEqual(await storage(), during);
    await page.evaluate(() => { window.hold = false; window.held(); });
    assert.equal(await page.locator('.lesson-restart button').getAttribute('aria-disabled'), 'false');
    assert.equal(await text('[data-wait]'), '');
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
    assert.match((await storage())[KEY + id], MARK);
    assert.equal(await page.isDisabled('[data-run]'), true);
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

    // Real output keeps its columns: a wide line scrolls, with the note. A short one has none.
    await visit(path);
    await build('3 1\n');
    assert.deepEqual(await output(), {wide:false, note:false});
    const long = '3 1' + ' and a line that is much wider than a phone'.repeat(3);
    await build(long + '\n');
    assert.deepEqual(await output(), {wide:true, note:true});
    // It is so on the next visit too, and the note goes with the output.
    await visit(path);
    assert.equal(await page.textContent('[data-output]'), long);
    assert.deepEqual(await output(), {wide:true, note:true});
    await page.locator('.lesson-restart button').click();
    questions();
    await waits('after wide output');

    // The same lesson open in two tabs. Started again in one, the other goes
    // back to the start too, and never writes its older copy over the restart.
    // One tab sees what another saved a moment later, so every such read waits.
    const raw = target => target.evaluate(key => localStorage.getItem(key), KEY + id);
    const synced = async target => {
      const want = await raw(page);
      await target.waitForFunction(([key, value]) => localStorage.getItem(key) === value, [KEY + id, want]);
    };
    const eventually = async (check, label) => {
      let last;
      for (let i = 0; i < 400; i += 1) {
        last = await stored(id);
        if (last && check(last)) return last;
        await page.waitForTimeout(50);
      }
      return assert.fail(label + ': ' + JSON.stringify(last));
    };
    const deaf = () => addEventListener('storage', event => event.stopImmediatePropagation(), true);
    const tab = async init => {
      const second = await context.newPage();
      second.on('pageerror', error => errors.push(error.message));
      second.on('dialog', dialog => dialog.accept());
      if (init) await second.addInitScript(init);
      await second.goto(root + 'chapters/values/');
      await synced(second);
      await second.goto(root + 'chapters/' + path);
      await second.waitForFunction(() => document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
      return second;
    };
    const old = {form:2, mode:'fix', code:starter, fix:fixed, choice:'A', marked:true, opened:true,
      output:{text:'2 h', source:fixed, last:'2 h'}, done:true};
    const saveOld = async (extra = {}) => {
      await page.goto(root + 'chapters/values/');
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY + id, JSON.stringify({...old, ...extra})]);
      await visit(path);
    };
    const restart = async () => {
      await page.locator('.lesson-restart button').click();
      assert.equal(questions().length, 1);
      assert.match(await raw(page), MARK);
    };
    const following = 'Started again in another tab. Not built yet.';
    const follows = target => target.waitForFunction(value => document.querySelector('[data-status]').textContent === value, following);
    const atStart = async second => {
      assert.equal(await second.textContent('[data-status]'), following);
      assert.equal(await second.inputValue('[data-code]'), starter);
      assert.equal(await second.locator('[data-predict] input:checked').count(), 0);
      for (const part of ['[data-donebar]', '[data-fix]', '[data-predict-feedback]'])
        assert.equal(await second.locator(part).isVisible(), false, part);
    };
    const editSaves = async second => {
      const code = starter + '/* new */\n';
      await second.fill('[data-code]', code);
      const now = await eventually(record => record.code === code, 'the edit in the other tab');
      assert.deepEqual([now.done, now.marked, now.fix, now.choice], [false, false, null, '']);
    };
    await saveOld();
    let second = await tab();
    assert.equal(await second.locator('[data-donebar]').isVisible(), true);
    await second.locator('[data-build]').focus();
    await restart();
    await follows(second);
    await atStart(second);
    assert.match(await raw(page), MARK);
    // The learner's place there is not moved.
    assert.equal(await second.evaluate(() => document.activeElement.matches('[data-build]')), true);
    await editSaves(second);
    await second.close();
    // A build running in the other tab: its result belongs to the old work, so it is dropped.
    await saveOld();
    second = await tab();
    const holdBuilds = () => {
      window.asked = 0;
      window.cFoundryCodeRunner.execute = (client, label, data, done) => {
        window.asked += 1;
        window.held = () => done({compile:{status:0, err:''}, run:{status:0, out:'2 h\n15 min\n', err:''},
          variant:{compile:{status:0, err:''}, run:{status:0, out:'3 h\n20 min\n', err:''}}});
      };
    };
    await second.evaluate(holdBuilds);
    await second.locator('[data-build]').click();
    await restart();
    await follows(second);
    await second.evaluate(() => window.held());
    await atStart(second);
    assert.equal(await second.locator('[data-build]').getAttribute('aria-disabled'), 'false');
    assert.equal(await second.isDisabled('[data-run]'), true);
    assert.match(await raw(page), MARK);
    // The next build there counts as usual.
    await second.check('input[value="C"]');
    await second.locator('[data-build]').click();
    await second.evaluate(() => window.held());
    assert.match(await second.textContent('[data-predict-feedback]'), /^You chose C\. /);
    await second.close();
    // A build there that waits for Linux to start is not sent.
    await saveOld();
    second = await tab();
    await second.evaluate(holdBuilds);
    await second.evaluate(async url => {
      const {environment} = await import(url);
      environment.draining = new Promise(done => { window.started = () => { environment.draining = null; done({}); }; });
    }, root + 'machine.mjs');
    await second.locator('[data-build]').click();
    assert.equal(await second.getAttribute('[data-build]', 'aria-disabled'), 'true');
    await restart();
    await follows(second);
    await second.evaluate(() => window.started());
    await second.waitForFunction(() => document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false');
    await atStart(second);
    assert.equal(await second.evaluate(() => window.asked), 0);
    await second.close();
    // A tab that missed the message checks before it writes.
    await saveOld();
    second = await tab(deaf);
    await restart();
    await synced(second);
    assert.equal(await second.locator('[data-donebar]').isVisible(), true);
    await second.locator('[data-code]').press('Control+End');
    await second.keyboard.type('x');
    await atStart(second);
    assert.match(await raw(second), MARK);
    await editSaves(second);
    await second.close();
    // Also when there is later work: it is shown, not written over.
    for (const kept of [false, true]) {
      await saveOld();
      second = await tab(deaf);
      await restart();
      await page.check('input[value="B"]');
      await page.fill('[data-code]', starter + '/* later */\n');
      const later = await raw(page);
      await synced(second);
      // A page the browser kept while it was away catches up when it is shown again.
      if (kept) await second.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true})));
      else {
        await second.locator('[data-code]').press('Control+End');
        await second.keyboard.type('x');
      }
      assert.equal(await second.textContent('[data-status]'), following);
      assert.equal(await second.inputValue('[data-code]'), starter + '/* later */\n');
      assert.equal(await second.isChecked('input[value="B"]'), true);
      assert.equal(await second.locator('[data-donebar]').isVisible(), false);
      assert.equal(await raw(second), later);
      await second.close();
    }
    // Finished in another tab, and nothing done in this one: starting again
    // here still asks, because it clears that work.
    await page.evaluate(() => localStorage.clear());
    await visit(path);
    second = await tab();
    await second.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY + id, JSON.stringify(old)]);
    await eventually(record => record.done, 'the work of the other tab');
    accept = false;
    await page.locator('.lesson-restart button').click();
    assert.equal(questions().length, 1);
    assert.deepEqual(await stored(id), old);
    accept = true;
    await restart();
    await second.close();
    // Reset example is not a restart: the other tab keeps its work.
    await page.evaluate(() => localStorage.clear());
    await visit(path);
    await page.fill('[data-code]', starter + '/* a */\n');
    second = await tab();
    await page.locator('[data-reset]').click();
    assert.equal(questions().length, 1);
    await second.waitForFunction(key => localStorage.getItem(key) === null, KEY + id);
    await second.waitForTimeout(300);
    assert.equal(await second.inputValue('[data-code]'), starter + '/* a */\n');
    await second.close();
    // Reset in a tab that shows none of the work asks first, because it clears what
    // another tab saved. Cancelled, it clears nothing. A chapter task is the same.
    for (const [place, name, work] of [[path, id, old], ['values/task/', 'values-task', {code:'/* mine */\n', done:true}]]) {
      const put = target => target.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY + name, JSON.stringify(work)]);
      const there = () => page.waitForFunction(([key, value]) => localStorage.getItem(key) === value, [KEY + name, JSON.stringify(work)]);
      await page.evaluate(() => localStorage.clear());
      await visit(place);
      await page.locator('[data-reset]').click();
      assert.deepEqual(questions(), [], 'nothing is saved, so there is nothing to ask');
      second = await context.newPage();
      await second.goto(root);
      await put(second);
      await there();
      accept = false;
      await page.locator('[data-reset]').click();
      assert.deepEqual(questions(), ['Reset this example and clear its saved draft? This also clears the work that another tab saved here.']);
      assert.deepEqual(await stored(name), work);
      accept = true;
      await page.locator('[data-reset]').click();
      assert.equal(questions().length, 1);
      assert.equal(await stored(name), null);
      // Work that this tab saved itself is only its own: the question is as before.
      await page.fill('[data-code]', '/* here */\n');
      await page.locator('[data-reset]').click();
      assert.deepEqual(questions(), ['Reset this example and clear its saved draft?']);
      await second.close();
    }
    // Nor is clearing browser data. What is on the screen stays, and the next
    // key saves it again, in this tab and in another. This lesson was started again earlier.
    await saveOld({started:'earlier'});
    second = await tab();
    const quiet = await second.textContent('[data-status]');
    await page.evaluate(() => localStorage.clear());
    await second.waitForFunction(key => localStorage.getItem(key) === null, KEY + id);
    await second.waitForTimeout(300);
    for (const target of [page, second]) {
      assert.equal(await target.inputValue('[data-code]'), fixed);
      assert.equal(await target.locator('[data-donebar]').isVisible(), true);
    }
    assert.equal(await second.textContent('[data-status]'), quiet);
    await second.locator('[data-code]').press('Control+End');
    await second.keyboard.type('/* on */');
    const saved = await eventually(record => record.fix === fixed + '/* on */', 'work after browser data was cleared');
    assert.deepEqual([saved.done, saved.started], [true, 'earlier']);
    await second.close();
    // A chapter list the browser kept while it was away shows the marks as they are now.
    const list = await context.newPage();
    await list.addInitScript(deaf);
    await list.goto(root + 'chapters/values/');
    await synced(list);
    await list.reload();
    const tick = list.locator(`.pilot-contents [data-done="${id}"]`);
    assert.equal(await tick.isVisible(), true);
    await visit(path);
    await restart();
    await synced(list);
    assert.equal(await tick.isVisible(), true);
    await list.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true})));
    assert.equal(await tick.isVisible(), false);
    await list.close();
    // With storage full, a lesson can still be started again and an example reset.
    await saveOld();
    const full = () => page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await full();
    await page.locator('.lesson-restart button').click();
    assert.equal(questions().length, 1);
    assert.equal(await raw(page), null);
    assert.equal(await text('[data-storage]'), 'Edits are saved in this browser.');
    await visit(path);
    await page.fill('[data-code]', starter + '/* b */\n');
    await full();
    await page.locator('[data-reset]').click();
    questions();
    assert.equal(await raw(page), null);
    assert.equal(await text('[data-storage]'), 'Draft cleared.');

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
    await settle();
    await page.check('input[value="B"]');
    await build(null);
    assert.match(await text('[data-predict-result]'), /^You chose B\. /);
    // Without a guess the answer can be hidden and guessed too.
    await visit('values/lesson-1/');
    await build('7\n2.5\nA\n1\n');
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
      'before a run, Output wraps at 320 to 430 px and only wide output has the note; a second tab follows a restart, also during a build or when it missed the message, ' +
      'and later work is kept; cleared browser data leaves the program on screen; full storage; a double tap; ' +
      'cancelled, during a build, by keyboard, in a chapter list in another tab, 320 to 820 px in light and dark, without scripts and with storage blocked');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
