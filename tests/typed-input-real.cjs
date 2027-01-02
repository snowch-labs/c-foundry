// Lessons whose program asks for input, through their pages on real Linux. It
// needs runtime-linux v0.2.0-rc.3 or later. tests/browser_parts.py runs it for
// each lesson and task on its own.
//
// Usage: ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... node tests/typed-input-real.cjs
// COMPILER=tinycc runs them with TinyCC, whose own messages have no hints. LESSON=id runs one.
// WIDTH=820 runs them at a tablet's width, 390 without it.
//   ROOT is a served course (tests/serve-runtime.cjs). Needs playwright (NODE_PATH).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');
const ENGINE = process.env.BROWSER || 'chromium';
const {lessons, tasks} = JSON.parse(fs.readFileSync(path.join(__dirname, 'typed-steps.json'), 'utf8'));
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const COMPILER = process.env.COMPILER || 'gcc';
// What each task's page says it typed.
const TYPED = {'half-floats-task': 'new test, fill 30, bars, end; then new test, bars, add 5 Bo 0 and so on to end; then new test, fill 57, drop 40, processor old, processor real, bars, end', 'byte-order-task': 'new test, fill 30, send big, receive, end; then new test, receive, send big and so on to end; then new test, fill 57, drop 40, processor old, processor real, send big, receive, end', 'varints-task': 'new test, fill 30, export, import, end; then new test, export, add 127 Cy 40 and so on to end; then new test, fill 57, drop 30, processor old, processor real, export, import, end', 'bit-packing-task': 'new test, fill 30, export, import, end; then new test, import, export, add 9 Cy 120, add 5 Bo 0, export, import, processor old, import, end; then new test, fill 57, export, processor old, processor real, import, drop 20, import, end', 'column-totals-task': 'new test, fill 30, compare age > 30, average age > 30, end; then new test, compare id > 0, add 5 Bo 0 and so on to end; then new test, fill 60, compare id < 300 and so on to end', 'row-masks-task': 'new test, fill 10, count age > 30, count age < 30, count id = 40, end; then new test, count id > 0, add 5 Bo 22, count id = 5, add 3 Ana 41, add 9 Cy 41, add 1 Di 7, oldest id > 0, count age = 41, end; then new test, fill 30, average id < 100, average id > 100, oldest age < 60, oldest id > 250, count id = 300, count id = 295, count age > 120, end; then new test, fill 60, drop 600 and so on to end', 'columns-task': 'new test, fill 20, count age > 30, average id > 0, why count id > 0, end; then new test, count id > 0, add 5 Bo 22, count id > 0, add 3 Ana 41, oldest id > 0, average age > 0, end; then new test, fill 30, drop 50 and so on to end; then new test, fill 20, count age > 30 and so on to end', 'processor-choice-task': 'new test, fill 30, oldest id > 0, processor old, oldest id > 0, end; then new test, add 5 Bo 0, oldest id > 0, add 3 Ana 44, oldest id > 0, add 8 Cy 44, oldest id > 0, oldest id > 8, end; then new test, fill 60, oldest age < 60 and so on to end', 'lanes-task': 'new test, fill 20, check, end; then new test, check, end; then new test, add 7 Ana 34, check, save, open test, show, end; then new test, fill 60, check and so on to end', 'finish-database-task': 'new test, add 7 Ana 34, change 7 35, find 7, change 8 20, change 7 121, stop, find 7, end; then new test, change 7 35, change 7, change x 5, change 7 x, change 7 35 1, end; then new test, add 7 Ana 34, power 1, change 7 35, find 7, power 2, change 7 35, find 7, end; then new test, fill 20, find 110 and so on to end; then new test, add 7 Ana 34, add 3 Ben 19 and so on to end; then new test, add 7 Ana 34, begin and so on to end; then new test, add 7 Maximilian 34, begin and so on to end; then new test, add 7 Ana 34, drop 7 and so on to end', 'recovery-task': 'new test, add 7 Ana 34, begin and so on to end; then new test, stop, show, commit, undo, end; then new test, add 7 Ana 34, add 3 Ben 19, stop, show, drop 3, stop, show, end; then new test, add 7 Ana 34, begin, drop 7, add 7 Maximilian 41, commit, stop, show, end; then new test, add 7 Ana 34, begin, drop 7, add 5 Bo 22, undo, add 9 Kim 30, stop, show, end; then new test, begin, add 7 Ana 34 and so on to end; then new test, fill 20, save and so on to end; then new test, fill 9, begin and so on to end; then new test, fill 99, count id > 0, stop, show, add 7 Ana 34, stop, show, end', 'query-plans-task': 'new test, fill 60, why show id > 590, show id > 590, count id > 100, why count id > 100, end; then new test, show, why show id = 5, count id < 5, oldest id > 5, end; then new test, fill 50, why show age > 60 and so on to end; then new test, fill 60, why show id < 40 and so on to end; then new test, fill 60, drop 600 and so on to end; then new test, add 1 Ana 34, add 3 Ben 19, add 5 Bo 22, why show id < 4, why show id > 1, show id > 1, end', 'index-task': 'new test, fill 12, leaves, find 70, find 75, range 30 60, end; then new test, find 5, range 1 999, leaves, drop 5, end; then new test, add 7 Ana 34, add 3 Ben 19 and so on to end; then new test, fill 30, leaves, find 10, find 9, find 300, find 301, find 170, end; then new test, fill 30, range 40 90, range 85 86, range 290 999, range 90 50, range 0 10, end; then new test, fill 20, drop 50 and so on to end; then new test, fill 8, save, drop 10, open test, find 10, leaves, range 20 21, end; then new test, fill 99, leaves, range 500 560, find 990, end', 'pages-task': 'new test, add 7 Ana 34, add 12 Maximilian 41, add 9 Kim 30, pages, drop 12, add 5 Bo 22, pages, show, end; then new test, pages, show, end; then new test, add 300 Ana 34, add 999 Ben 19, show, save, open test, show, end; then new test, pages, show and so on to end; then new test, pages, show and so on to end; then new test, add 7 Ana 34, add 3 Ben 19 and so on to end; then new test, pages, show and so on to end; then new test, pages, show and so on to end', 'saving-task': 'add 7 Ana 34, add 3 Ben 19, save, drop 7, show, load, show, count age > 30, end; then end; then load, save, load, add 9 Kim 30, load, show, end; then add 7 Ana 34, save, flip 20, load, show, end; then add 7 Ana 34, save, flip 0, load, end; then add 7 Ana 34, save, flip 11, load, show, end; then add 7 Ana 34, add 3 Ben 19, save and so on to end; then add 7 Ana 34, save, flip 28, load, cut 28, load, end; then add 1 A 1, add 2 B 2, add 3 C 3 and so on to end; then add 1 A 1, add 2 B 2, add 3 C 3 and so on to end; then add 7 Ana 34, save, drop 7 and so on to end; then add 7 Ana 34, add 3 Ben 19, add 9 Kim 30 and so on to end', 'queries-task': 'count age > 30, show id < 5, average age > 30, oldest id > 4, end; then end; then count age = 30, count age < 30, count age > 30, show age = 30, show id = 12, end; then count age > 90, show age > 90, average age > 90, oldest id = 1, end; then show id > 5, count id < 100, average id > 0, oldest age < 40, end; then count age >= 30, sum age > 3, count name > 3, show age > x, count age, show, end; then average age < 31, average id > 4, average age = 45, oldest age < 34, end; then show age > 0, count age < 0, show id = 0, oldest age > 0, end', 'parsing-task': 'add 7 Ana 34, add 3 Ben 19, drop 7, show, end; then end; then add 7 Ana, add 7 Ana 34 9, drop, drop 7 8, show all, end 1, list, show, end; then add x Ana 34, add 7 Ana 3y, add 12345 Ana 3, add 7 Ana 34, drop x, drop x 8, add x Ana, drop 7, show, end; then add 7 Margaret 34, add 0 Kim 3, add 9 Kim 121, add 1 Bo 0, show, end; then add 1 A 1, add 2 B 2, add 3 C 3, add 4 D 4, add 5 E 5, add 2 F 6, drop 9, show, end; then add 7 averyverylongname 3, add 1 2 3 4 5, show, add 8 Ola 22, show, end; then ADD 7 Ana 34, add 7 Ana 34, add 7 Ana 34, end', 'table-task': 'add, 7, Ana and so on to end; then end; then add, 0, Kim and so on to end; then add, 1, Ana and so on to end; then add, 1, Ana and so on to end; then drop, 1, list, show, end; then add, 1, Ana and so on to end; then add, 12, x and so on to end', 'first-gpu-task': '10, 25, 0, 50, 100 and 5', 'graphs-task': '1, 5, 5, 1, 2, 6, 0; then 0; then 1, 2, 0; then 3, 3, 0; then 6, 1, 0; then 4, 1, 1, 4, 0; then 5, 3, 2, 5, 0; then 1, 7, 0; then 2, 1, 3, 5, 1, 4, 0', 'heaps-task': '3, 1, 2, 1, 3, 0; then 0; then 5, 0; then 2, 2, 2, 2, 2, 2, 0; then 9, 8, 7, 6, 5, 4, 3, 2, 1, 0; then 1, 2, 3, 4, 5, 0; then 2, 1, 2 and so on to 0; then 4, 4, 1 and so on to 0; then 4, 2, 1 and so on to 0', 'search-trees-task': '35, 75, 0; then 0; then 80, 80, 0; then 1, 200, 0; then 151, 200, 0; then 5, 15, 125, 135, 0; then 40, 60, 0; then 10, 10, 150, 150, 0', 'hash-tables-task': 'red, blue, red, green, red, end; then end; then tea, end; then cat, act, tac, cat, end; then te, tea, team, tea, te, end; then a, ar, ten and so on to end; then a, b, c and so on to end', 'stacks-queues-task': 'sum\\(price\\[2\\]\\), count\\(id\\)\\), max\\(a\\[1\\)\\], avg\\(\\(age\\), end; then end; then \\(\\), end; then \\], end; then \\(\\[\\)\\], \\[, end; then \\(\\(a\\)\\[b\\]\\(c\\)\\), x\\)\\(, end; then \\(\\[\\[, end; then f\\(a\\[1\\]\\(2\\)\\), g\\[\\(x\\]\\), end', 'lists-task': '12, 7, 30, -12, 0; then 0; then 5, -5, 0; then 4, 8, 6, -4, -8, 0; then 3, -9, 0; then -2, 0; then 10, 20, 30, -20, -30, -10, 0', 'strategies-task': '95, 50, 0; then 0; then 245, 0; then 1, 0; then 40, 0; then 75, 130, 0; then 100, 0', 'sorting-task': '25, 5, 0; then 0; then 50, 1, 0; then 9, 8, 7, 6, 0; then 21, 0; then 4, 40, 0', 'recursion-task': '4, -1; then -1; then 3, -1; then 0, -1; then 1, 2, -1; then 8, 6, -1; then 9', 'searching-task': '9, 2, 14, 5, 9, 0; then 0; then 7, 0; then 5, 4, 3, 2, 1, 0; then 1, 2, 3, 0; then 3, 3, 3, 0; then 30, 10, 20, 10, 30, 40, 0', 'several-files-task': '50, -80, -20, 0; then 0; then -5, 0; then 100, -100, 7, 0; then 30, 40, -71, -70, 0', 'find-faults-task': '25, 1, 0; then 10, 0; then 11, 20, 0; then 200, 199, 0; then 0', 'decisions-loops-task': '4; then 7; then 9; then 1; then -2, 0, 3', 'functions-task': '3, 2, 1, 4, 5, 6 and 10', 'arrays-text-task': 'banana, next, wax, nana, onion, a, sun and bananarama', 'lines-text-task': '407, 999, 050, 12, 1234, 5a7, 407b and door', 'pointers-task': 'next, sun, banana, a, on, keyboard and pointers', 'number-limits-task': '3000000000, 407, 2147483647, 2147483648, 2147483650, 5000000000, 99999999999, 0 and 1234567890123456', 'heap-memory-task': '5, 8, 2, 0; then 7, 0; then 4, 3, 0; then 1, 2, 3, 4, 5, 6, 7, 8, 9, 0; then 0; then 40, 39, 38 and so on to 0', 'more-pointers-task': '2, 1, 3, 4 and 0', 'bits-bytes-task': '1000, 0, 4294967295, 305419896, 16777216 and 258', 'files-task': '1000, 70000, 0; then 0; then 4294967295, 0; then 305419896, 258, 16777216, 0; then 7, 7, 0', 'counting-work-task': '2, 4, 4, 9, 0; then 0; then 5, 0; then 1, 2, 3, 4, 5, 6, 7, 8, 0; then 3, 3, 0; then 1, 5, 9, 9, 0; then 10, 20, 30, 0', 'structs-task': 'soup, jam, tea, end; then milk, end; then bread, bread, tea, end; then jam, end; then end; then tea, soup, milk, bread, cake, milk, end; then te, teas, end'};
const VIEW = {width: Number(process.env.WIDTH) || 390, height: process.env.WIDTH ? 1100 : 740};
const COUNT = /^You have (done|finished)/;
const WAIT = {timeout: 240_000};

async function main() {
  const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'} : {});
  try {
    const page = await browser.newPage({viewport: VIEW, reducedMotion: 'reduce', hasTouch: true});
    const errors = [], rest = () => page.waitForTimeout(450);
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(compiler => {
      localStorage.setItem('c-foundry:code-runner-intro:2', '1');
      localStorage.setItem('c-foundry:compiler', compiler);
    }, COMPILER);
    // The program's value in the page's own world: for a program of several files, the whole program
    // with its #file lines (program-tabs.mjs). A whole program goes in the same way.
    const text = selector => page.textContent(selector), code = () => page.locator('[data-code]').evaluate(node => node.value);
    const put = async (selector, source) => {
      const several = await page.locator(selector).evaluate((node, source) => {
        if (!node.closest('[data-files]')) return false;
        node.focus();
        node.value = source;
        node.dispatchEvent(new Event('input', {bubbles: true}));
        return true;
      }, source);
      if (!several) await page.fill(selector, source);
    };
    const step = async id => { await page.click('#step-' + id); await rest(); };
    const waits = () => page.waitForSelector('.program-input.is-waiting', WAIT);
    const ended = () => page.waitForFunction(() => document.querySelector('.program-input').hidden &&
      document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
    // Until the program has answered the line: each answer writes the status line anew.
    const say = async line => {
      await page.evaluate(() => { window.before = document.querySelector('[data-status]').firstChild; });
      await page.fill('.program-row input', line);
      await page.click('.program-enter');
      await page.waitForFunction(() => {
        const {firstChild} = document.querySelector('[data-status]');
        return document.querySelector('.program-input').hidden || firstChild && firstChild !== window.before && firstChild.textContent !== 'The program is running.';
      }, null, WAIT);
    };
    const inView = selector => page.locator(selector).evaluate(node => {
      const box = node.getBoundingClientRect();
      return box.top >= -1 && box.bottom <= innerHeight + 1;
    });
    // The one main button: the accent colour, in view on the page.
    const main = () => page.evaluate(() => {
      const accent = getComputedStyle(document.querySelector('.program-enter')).backgroundColor;
      return [...document.querySelectorAll('.lesson-form :is(button, .lesson-done a)')].filter(node => node.checkVisibility() &&
        getComputedStyle(node).backgroundColor === accent).map(node => node.textContent.replace(/ for lesson .*/, ''));
    });

    for (const {lesson, example, fixes, attempts} of lessons) {
      if (process.env.LESSON && process.env.LESSON !== lesson) continue;
      const [, chapter, number] = /^(.*)-(\d+)$/.exec(lesson);
      const open = async () => {
        await page.goto(`${ROOT}chapters/${chapter}/lesson-${number}/`);
        await page.waitForSelector('.step-title button');
        await rest();
      };
      await open();
      await page.click('[data-next=run]');
      await rest();
      assert.deepEqual(await main(), ['Build and run']);
      // The program waits: field, question and Enter in view, the field has the focus, and nothing else is a main button.
      await page.click('[data-build]');
      await waits();
      await rest();
      assert.deepEqual(await main(), ['Enter']);
      assert.ok(await inView('.program-enter') && await inView('.program-row input'));
      assert.ok(await page.evaluate(() => document.activeElement === document.querySelector('.program-row input')));
      assert.equal(await page.isVisible('[data-build]'), false);
      // With half of the screen under a phone's keyboard, the question, the field and Enter are in view.
      await page.setViewportSize({...VIEW, height: Math.round(VIEW.height * .54)});
      await rest();
      assert.ok(await inView('.program-enter') && await inView('.program-row input'), 'above the keyboard');
      assert.ok(await page.locator('[data-output]').evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const line = [...range.getClientRects()].at(-1), box = node.getBoundingClientRect();
        return line.top >= Math.max(0, box.top) && line.bottom <= Math.min(innerHeight, box.bottom) + 1;
      }), 'the last line of Output above the keyboard');
      await page.setViewportSize(VIEW);
      await rest();
      // Early in step 3: the way back leads to the field. On a wide screen the field is still beside the step.
      await step(3);
      assert.deepEqual(await main(), [VIEW.width < 768 ? 'Go to step 2: Type your answer' : 'Enter']);
      if (VIEW.width < 768) await page.click('.step-need:not([hidden]) button');
      await rest();
      assert.ok(await inView('.program-enter'));
      if (VIEW.width >= 768) await step(2);
      // Stop leaves Linux running, and the next run starts anew.
      await page.click('[data-stop]');
      await ended();
      assert.equal(await text('[data-status]'), 'You stopped the program.');
      assert.deepEqual(await main(), ['Build and run']);
      const named = await page.getAttribute('article[data-lesson]', 'data-lines');
      assert.equal(named !== null, example[0].lines.length > 1);
      // Step 3's block as the page came, and the lines that it shows as typed.
      const given = await page.evaluate(async () => {
        const node = new DOMParser().parseFromString(await (await fetch(location.href)).text(), 'text/html').querySelector('article [data-step-output]');
        return node && {text: node.textContent, typed: [...node.querySelectorAll('.program-typed')].map(part => part.textContent)};
      });
      for (const {lines, out} of example) {
        await page.click('[data-build]');
        for (const line of lines) {
          await waits();
          // A phone shows its number keyboard where every line is a number (tests/test_typed_input.py checks which).
          // Several lines to type stand beside the field.
          const wants = await page.getAttribute('article[data-lesson]', 'data-typed');
          assert.equal(await page.getAttribute('.program-row input', 'inputmode'), wants === 'number' ? 'numeric' : null);
          if (named) assert.ok(await inView('.program-lines') && await inView('.program-row input'));
          await say(line);
        }
        await ended();
        const shown = await page.evaluate(() => [...document.querySelector('[data-output]').childNodes]
          .map(node => node.nodeType === 3 ? node.data : '').join(''));
        assert.equal(shown, out, lines.join());
        // Step 3 shows this run when it typed the lines that the block speaks of, and the block as given after other lines.
        if (given) assert.deepEqual(await page.$eval('[data-step-output]', node => ({text: node.textContent, shows: node.dataset.shows ?? ''})),
          JSON.stringify(lines) === JSON.stringify(given.typed) ? {text: (await text('[data-output]')).trimEnd(), shows: 'your-run'} : {text: given.text, shows: ''}, lines.join());
      }
      await rest();
      assert.deepEqual(await main(), ['Next: what happened']);
      // Another step's program stops one that waits, and says so.
      await page.click('[data-build]');
      await waits();
      await step(4);
      assert.match(await text('[data-status]'), /^The program in step 2 was still waiting for you/);

      const faulty = await code(), {lines} = await page.evaluate(() => JSON.parse(document.querySelector('[data-fix-inputs]').textContent)[0]);
      // The faulty program, run as it was given, gets the general hint.
      const general = await page.evaluate(() => document.querySelector('template[data-hint-general]').content.textContent);
      for (const item of [{name: 'the program as given', replace: [], phase: 'given', hint: general}, ...attempts, ...fixes]) {
        const changed = item.replace.reduce((source, [old, now]) => { assert.ok(source.includes(old)); return source.replace(old, () => now); }, faulty);
        await page.evaluate(() => {
          const status = document.querySelector('[data-status]');
          window.running = false;
          window.watch ??= new MutationObserver(() => { window.running ||= status.textContent === 'The program is running.'; });
          window.watch.observe(status, {childList: true, characterData: true, subtree: true});
        });
        await put('[data-code]', changed);
        await page.click('[data-build]');
        await page.waitForFunction(() => document.querySelector('[data-build]').getAttribute('aria-disabled') === 'true');
        // Until it ends the learner answers whatever it asks. A case has lines of its own where these would never end it.
        for (let turn = 0; ; turn += 1) {
          assert.ok(turn < 8, item.name);
          await page.waitForFunction(() => document.querySelector('.program-input.is-waiting') ||
            document.querySelector('.program-input').hidden && document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
          if (!await page.locator('.program-input.is-waiting').count()) break;
          await say((item.lines ?? lines)[turn] ?? '1');
        }
        // While it works on a line, a screen reader does not read that it waits.
        if (item.phase === 'time') assert.equal(await page.evaluate(() => window.running), true, item.name);
        if (named) assert.match(await text('.program-lines'), /^Type 40, then 12\.$|^Type 4, then 6, then 8\.$/);
        const verdict = await text('[data-fix-feedback]');
        assert.match(verdict, item.phase ? /^Not fixed yet\. / : /^Fixed\. /, item.name);
        if (item.hint && (COMPILER === 'gcc' || item.phase !== 'build')) assert.ok(verdict.includes(item.hint), item.name + ': ' + verdict);
        if (!item.phase) assert.ok((await main())[0].startsWith('Next: '), item.name);
      }
      // The lesson is done, and stays so.
      await open();
      assert.equal(await text('#step-4 .step-result'), 'Fixed');
      console.log(`${lesson}: ${example.length} examples, ${fixes.length} fixes, ${attempts.length} wrong attempts`);
    }
    // A chapter task: no steps. The page checks after each run that ends by itself.
    for (const {lesson, solutions, attempts} of tasks) {
      if (process.env.LESSON && process.env.LESSON !== lesson) continue;
      await page.goto(`${ROOT}chapters/${lesson.replace(/-task$/, '')}/task/`);
      await page.waitForFunction(() => document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
      const verdict = () => page.evaluate(() => { const box = document.querySelector('[data-task-feedback]'); return box.hidden ? '' : box.textContent; });
      const run = async (source, lines) => {
        await put('[data-code]', source);
        await page.click('[data-build]');
        await page.waitForFunction(() => document.querySelector('[data-build]').getAttribute('aria-disabled') === 'true');
        for (let turn = 0; ; turn += 1) {
          assert.ok(turn < 8);
          await page.waitForFunction(() => document.querySelector('.program-input.is-waiting') ||
            document.querySelector('.program-input').hidden && document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
          if (!await page.locator('.program-input.is-waiting').count()) break;
          assert.equal(await page.isVisible('[data-build]'), false);
          // The tasks of chapters 9, 13, 14, 15, 16, 17, 19, 20, 21, 24, 25 and 26 ask until they get a 0, and that of chapter 18 until it gets a number that is no row.
          await say(lines[turn] ?? (lesson === 'recursion-task' ? '-1' : ['heap-memory-task', 'files-task', 'several-files-task', 'find-faults-task', 'counting-work-task', 'searching-task', 'sorting-task', 'strategies-task', 'lists-task', 'search-trees-task', 'heaps-task', 'graphs-task'].includes(lesson) && turn > 2 ? '0' : ['structs-task', 'stacks-queues-task', 'hash-tables-task', 'table-task', 'parsing-task', 'queries-task', 'saving-task', 'pages-task', 'index-task', 'query-plans-task', 'recovery-task', 'finish-database-task', 'lanes-task', 'processor-choice-task', 'columns-task', 'row-masks-task', 'column-totals-task', 'bit-packing-task', 'varints-task', 'byte-order-task', 'half-floats-task'].includes(lesson) ? 'end' : '4'));
        }
      };
      const starter = await code(), done = () => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.done === true, 'c-foundry:pilot:' + lesson);
      await run(starter, []);
      assert.match(await verdict(), /^Not finished yet\. /);
      for (const item of attempts) {
        await run(item.replace.reduce((source, [old, now]) => source.replaceAll(old, () => now), solutions[0]), ['4']);
        const said = await verdict();
        // A needed line that never runs: the page says so before the hint.
        const after = item.after ? `A line after ${item.after} never runs, so the page does not count it. ` : '';
        assert.ok(said.startsWith('Not finished yet. ' + after + item.hint), item.name + ': ' + said);
        // A program that is right for every line, but works in a way that the task refuses, has nothing to compare.
        assert.equal(said.includes('Compare with the expected output'), item.phase !== 'source', item.name);
      }
      assert.equal(await done(), false);
      // Stop, and a program that does not build, leave no old result.
      await put('[data-code]', solutions[0]);
      await page.click('[data-build]');
      await waits();
      assert.equal(await verdict(), '');
      await page.click('[data-stop]');
      await ended();
      assert.equal(await text('[data-status]'), 'You stopped the program. To check your program, let the program end.');
      await run(solutions[0].replace('return 0;', 'return 0'), []);
      assert.equal(await verdict(), '');
      assert.match(await text('[data-output]'), /errors:\n/);
      for (const source of solutions) {
        await run(source, ['0', '4']);
        assert.match(await verdict(), new RegExp('^Task done\\. .* The page typed ' + TYPED[lesson] + ', and your program was right each time\\.$'));
        assert.ok(await done());
        assert.ok(await inView('[data-task-feedback]'));
      }
      assert.match(await text('[data-progress]'), COUNT);
      console.log(`${lesson}: ${solutions.length} solutions, ${attempts.length} wrong attempts`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exit(1); });
