const { chromium } = require('playwright');
const assert = require('node:assert/strict');

// A lesson in steps (site/chapters/steps.mjs): one step at a time, nothing
// locked, nothing that opens or closes by itself. Back, a reload, links to and
// from the lessons beside it, saved work, two tabs, printing, and the page
// without scripts. The runner's replies are made here, so no Linux starts:
// tests/pilot-real-browser.cjs and tests/lesson-form-real.cjs use real Linux.
//   ONLY=a,b runs some of the groups at the end of this file. WIDTHS=390,820.
//   CHAPTER=values: the groups that go through every lesson take that chapter's.
(async () => {
  const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM, headless: true});
  const CHAPTER = root + 'chapters/first-program/', LESSON = CHAPTER + 'lesson-2/', KEY = 'c-foundry:pilot:first-program-2';
  const EMPTY = 'Output appears here after you build and run.';
  const HEIGHTS = {320: 640, 360: 740, 390: 844, 767: 1024, 768: 1024, 820: 1180, 844: 390, 1280: 800};
  const ok = {status: 0, err: ''};
  const good = {compile: ok, run: {...ok, out: 'First\nSecond\n'}}, short = {compile: ok, run: {...ok, out: 'Ready\nSet\n'}};
  const unbuilt = {compile: {status: 1, err: 'main.c:4:20: error: expected \u2018;\u2019'}};
  const learners = [];

  // One learner: a browser with its own storage, and one tab on the lesson.
  const learner = async ({width = 390, theme = 'light', motion = 'reduce', kept = {}, at = LESSON, scripts = true} = {}) => {
    const context = await browser.newContext({viewport: {width, height: HEIGHTS[width]}, colorScheme: theme, reducedMotion: motion, hasTouch: true, javaScriptEnabled: scripts});
    learners.push(context);
    // The browser asks to save data, so a lesson starts no Linux by itself (linux-line.mjs):
    // a build starts it, as before. Dozens of these pages run at once on one machine.
    await context.addInitScript(() => Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}}));
    const asked = [], errors = [];
    const me = {context, asked, errors, accept: true};
    await context.addInitScript(entries => {
      try {
        localStorage.setItem('c-foundry:code-runner-intro:2', '1');
        if (sessionStorage.getItem('c-foundry:test')) return;
        sessionStorage.setItem('c-foundry:test', '1');
        for (const [key, value] of entries) localStorage.setItem(key, value);
      } catch {}
    }, Object.entries(kept));
    me.tab = async (address = LESSON) => {
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.on('dialog', dialog => { asked.push(dialog.message()); return me.accept ? dialog.accept() : dialog.dismiss(); });
      await page.goto(address);
      if (scripts && /lesson-\d/.test(address)) await ready(page);
      return page;
    };
    me.page = await me.tab(at);
    return me;
  };
  const ready = async page => {
    await page.waitForFunction(() => document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
    // The runner answers with window.reply, or waits for held() while hold is set.
    await page.evaluate(() => {
      window.cFoundryCodeRunner.execute = (client, label, data, done) => {
        const reply = structuredClone(window.reply);
        if (window.hold) window.held = () => done(reply);
        else done(reply);
      };
    });
  };
  const rest = page => page.waitForTimeout(450);
  // A good run prints what the program in the editor should print.
  const build = async (page, reply) => {
    if (reply === good && (await code(page)).includes('Ready')) reply = {compile: ok, run: {...ok, out: 'Ready\nSet\nGo\n'}};
    await page.evaluate(value => { window.reply = value; }, reply);
    await page.locator('[data-build]').click();
  };
  const step = async (page, id) => {
    await page.locator(`[data-step=${id}] .step-title button`).click();
    await rest(page);
  };
  const through = async page => {
    const line = page.locator('.is-walking [data-frames-next]');
    while (await line.count()) await line.click();
  };
  const next = async (page, id) => {
    // In a lesson with a picture to step through, the way on comes after the last line.
    if (id === 'fix') await through(page);
    await page.locator(`[data-next=${id}]:visible`).click();
    await rest(page);
  };
  // The lesson moves forward, never back: the open step has what the learner needs there. On a wide screen the
  // program, Build and run, and Output stand beside the steps. On a phone:
  // - read: the program. Nothing is to be run yet.
  // - run: all three. The program is a repeat there, so it may be folded.
  // - why: the program. Build and run and Output come when the learner opens "Try it" ('try').
  // - fix: all three.
  const forward = async (page, part, place) => {
    const id = part === 'try' ? 'why' : part;
    const wide = page.viewportSize().width >= 768;
    const found = await page.evaluate(id => ['[data-code]', '[data-build]', '[data-output]'].map(selector => {
      const node = document.querySelector(selector), fold = node.closest('details:not([open])');
      return !node.closest('.steps-bench') && node.closest('[data-step]')?.dataset.step !== id ? 'in another step' :
        node.checkVisibility({visibilityProperty: true}) ? 'here' : fold?.closest('[data-step]')?.dataset.step === id ? 'folded' : 'hidden';
    }), id);
    if (['read', 'why'].includes(part) && !wide) assert.equal(found[0], 'here', `${place}, step ${part}: the program`);
    else assert.deepEqual(found, [id === 'run' && !wide && found[0] === 'folded' ? 'folded' : 'here', 'here', 'here'],
      `${place}, step ${part}: the program, the button and Output`);
  };
  // While a program runs, and when it ends in step 2, the button that the learner chose stays where it is.
  const steady = async (page, reply, place, ends = true) => {
    const button = page.locator('[data-build]'), top = () => button.evaluate(node => node.getBoundingClientRect().top);
    await button.scrollIntoViewIfNeeded();
    const before = await top(), still = async when => {
      const moved = await top() - before;
      assert.ok(Math.abs(moved) <= 1, `${place}: Build and run moves by ${moved} px ${when}`);
    };
    await page.evaluate(() => { window.hold = true; });
    await build(page, reply);
    await rest(page);
    await still('while the program runs');
    await page.evaluate(() => { window.hold = false; window.held(); });
    await rest(page);
    if (!ends) return;
    // On a phone the page may move up when it ends, just far enough for Next, with Build and run in view.
    const next = page.locator('[data-step=run] [data-next=why]');
    if (page.viewportSize().width < 768 && await top() < before - 1 && await next.isVisible()) {
      const [low, height] = [await next.evaluate(node => node.parentNode.getBoundingClientRect().bottom), page.viewportSize().height];
      assert.ok(await top() >= 7 && Math.abs(low - (height - 8)) <= 2 || Math.abs(await top() - 8) <= 1, `${place}: the page moves no further than it needs, ${low} of ${height}`);
    } else await still('when the program ends');
  };
  const text = async (page, selector) => (await page.textContent(selector)).replace(/\s+/g, ' ').trim();
  // In the page's own world, where a program of several files has its value: the whole program, with its
  // #file lines (program-tabs.mjs). The editor itself shows one file at a time.
  const code = page => page.locator('[data-code]').evaluate(node => node.value);
  // A whole program goes into a lesson of several files through that value, as saved work does.
  const put = async (page, text) => {
    const several = await page.locator('[data-code]').evaluate((node, text) => {
      if (!node.closest('[data-files]')) return false;
      node.focus();
      node.value = text;
      node.dispatchEvent(new Event('input', {bubbles: true}));
      return true;
    }, text);
    if (!several) await page.fill('[data-code]', text);
  };
  const record = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY);
  const state = page => page.evaluate(() => {
    const steps = [...document.querySelectorAll('[data-step]')];
    return {
      open: steps.filter(item => !item.querySelector('.step-body').hasAttribute('hidden')).map(item => item.dataset.step),
      told: steps.filter(item => item.querySelector('.step-title button').getAttribute('aria-expanded') === 'true').map(item => item.dataset.step),
      current: document.querySelector('[data-step] [aria-current=step]').closest('[data-step]').dataset.step,
      focus: document.activeElement.closest('.step-title')?.parentElement.dataset.step ?? document.activeElement.tagName,
      hash: location.hash,
      done: steps.filter(item => item.classList.contains('is-done')).map(item => item.dataset.step),
      results: steps.map(item => item.querySelector('.step-result').textContent),
      sideways: document.documentElement.scrollWidth > innerWidth,
      overlap: [...document.querySelectorAll('.step-title button')].some(node => node.scrollWidth > node.clientWidth + 1),
    };
  });
  const at = async (page, id, focus = id) => {
    const now = await state(page);
    assert.deepEqual([now.open, now.told, now.current], [[id], [id], id]);
    if (focus) assert.equal(now.focus, focus);
    assert.equal(now.sideways, false, 'no sideways scroll in ' + id);
    assert.equal(now.overlap, false);
    return now;
  };
  const inView = (page, selector) => page.locator(selector).evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.height > 0 && box.top >= -1 && box.bottom <= innerHeight + 1;
  });
  // The one button in the main colour, by its words.
  const main = page => page.evaluate(() => {
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = accent;
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return [...document.querySelectorAll('.lesson-form :is(button, a)')].filter(node => node.checkVisibility() && getComputedStyle(node).backgroundColor === colour)
      .map(node => node.textContent.replace(/ for lesson.*/, '')).join(' + ');
  });
  // What the page tells the learner to do is on the page: each control that a line
  // names is there, in the open step or on the left, and not in a closed part.
  const named = async (page, where) => assert.deepEqual(await page.evaluate(() => {
    const seen = selector => [...document.querySelectorAll(selector)].filter(node => node.checkVisibility({visibilityProperty: true}));
    const buttons = seen('.lesson-form :is(button, summary)').map(node => node.textContent).join('\n');
    return seen('.lesson-form :is(p, [data-status], .step-wait, .step-need p)').filter(node => !node.closest('.lesson-explain, .lesson-feedback') && !node.querySelector('.lesson-question')).map(node => node.textContent)
      .flatMap(words => ['Build and run', 'Reset example', 'Reset faulty program', 'Show main.c', 'Try again', 'Next:'].filter(name => words.includes(name) && !buttons.includes(name)).map(name => name + ' in: ' + words));
  }), [], where);
  const where = (width, words) => `${width} px: ${words}`;
  // What the choices say, whether they take no other guess, and the steps with a tick.
  const marks = async page => [...await page.evaluate(() => {
    const choices = [...document.querySelectorAll('.lesson-choice')].filter(label => label.checkVisibility());
    return [Object.fromEntries(choices.filter(label => label.querySelector('.lesson-verdict')).map(label => [label.querySelector('input').value, label.querySelector('.lesson-verdict').textContent])),
      choices.length > 0 && choices.every(label => label.querySelector('input').disabled)];
  }), (await state(page)).done];
  const shown = (page, selector) => page.locator(selector).first().isVisible();
  // Every lesson, from its own page and from tests/fix-steps.json.
  const visited = new Set();
  const lessons = async function* (page) {
    for (const {lesson: id, starter, starterBuildFails, starterStatus, starterError, fixes, attempts} of require('./fix-steps.json').lessons) {
      const [, chapter, number] = id.match(/^(.*)-(\d+)$/), address = `${root}chapters/${chapter}/lesson-${number}/`;
      if (process.env.LESSON && process.env.LESSON !== id) continue;
      if (process.env.CHAPTER && process.env.CHAPTER !== chapter) continue;
      visited.add(id);
      await page.goto(address);
      await ready(page);
      const given = await page.evaluate(() => {
        const flat = node => node.textContent.replace(/\s+/g, ' ').trim(), box = document.querySelector('[data-predict]');
        const said = [...document.querySelectorAll('template[data-feedback]')].map(node => [node.dataset.feedback, flat(node.content)]);
        return {
          starter: document.querySelector('[data-code]').defaultValue, faulty: document.querySelector('[data-fix-source]').textContent + '\n',
          gcc: document.querySelector('[data-compiler=gcc]') !== null, version: document.querySelector('[data-fix]').dataset.fixVersion, question: box.dataset.questionVersion,
          goal: flat(document.querySelector('[data-fix-goal]')),
          target: document.querySelector('[data-fix-target]').textContent, variant: document.querySelector('[data-fix-variant-target]')?.textContent,
          general: flat(document.querySelector('template[data-hint-general]').content),
          answer: box.dataset.answer, answerText: box.dataset.answerText, typed: box.querySelector('[data-guess]') !== null, said: Object.fromEntries(said),
          // What a row says about a choice: its letter and its words, so that nobody has to go
          // back. A choice that is saved as a word, such as No, is named by that word.
          words: Object.fromEntries([...document.querySelectorAll('.lesson-choice')].map(node => [node.querySelector('input').value,
            node.querySelector('.lesson-letter').textContent === node.querySelector('input').value ? (node.querySelector('input').value + ', ' +
              [...node.querySelector('.lesson-letter + span').childNodes].map(part => part.textContent.trim()).filter(Boolean).join(' ')).replace(/\s*\n\s*/g, ' / ') : node.querySelector('input').value])),
          old: [...document.querySelectorAll('template[data-old-starter]')].map(node => node.content.textContent),
          oldFaulty: [...document.querySelectorAll('template[data-old-faulty]')].map(node => node.content.textContent),
        };
      });
      const edit = list => list.reduce((code, [from, to]) => { assert.equal(code.split(from).length, 2, id); return code.replace(from, to); }, given.faulty);
      const out = text => ({compile: ok, run: {...ok, out: text + '\n'}});
      const error = {compile: {status: 1, err: 'main.c: In function \u2018main\u2019:\nmain.c:5:20: error: expected \u2018;\u2019 before \u2018return\u2019\n'}};
      // Lesson 4.7's program stops itself: a message of the system and a status, and nothing printed.
      // Lesson 13.3's program prints its message, then hands back 1 from main.
      const stopped = {compile: ok, run: {status: starterStatus, out: starterError ? '' : starter + '\n', err: starterError ? starterError + '\n' : ''}};
      yield {id, key: 'c-foundry:pilot:' + id, address, ...given,
        shown: starterBuildFails ? 'Compiler errors:\n' + error.compile.err : starterError ? stopped.run.err : starter,
        first: starterBuildFails ? error : starterStatus ? stopped : out(starter), builds: !starterBuildFails,
        ended: starterBuildFails ? 'The build failed, as this lesson planned. Step 2 says why.' : starterStatus ? {1: 'Program exited with status 1.', 134: 'Program exited with status 134: the program stopped itself (abort).', 139: 'Program exited with status 139: segmentation fault (the program used memory it is not allowed to use).'}[starterStatus] : 'Built and ran the current source.',
        fixed: edit(fixes[0].replace), tried: edit(attempts[0].replace), pass: {...out(given.target), variant: given.variant ? out(given.variant) : undefined},
        next: id === 'processor-choice-7' ? 'Back to Chapter 37 lessons' : `Next: ${id === 'first-program-5' ? 'Chapter 1 task' : id === 'values-5' ? 'Chapter 2 task' : id === 'decisions-loops-9' ? 'Chapter 3 task' : id === 'functions-7' ? 'Chapter 4 task' : id === 'arrays-text-7' ? 'Chapter 5 task' : id === 'pointers-8' ? 'Chapter 7 task' : id === 'number-limits-7' ? 'Chapter 8 task' : id === 'heap-memory-6' ? 'Chapter 9 task' : id === 'structs-7' ? 'Chapter 10 task' : id === 'more-pointers-6' ? 'Chapter 11 task' : id === 'bits-bytes-7' ? 'Chapter 12 task' : id === 'files-7' ? 'Chapter 13 task' : id === 'several-files-6' ? 'Chapter 14 task' : id === 'find-faults-6' ? 'Chapter 15 task' : id === 'counting-work-6' ? 'Chapter 16 task' : id === 'searching-6' ? 'Chapter 17 task' : id === 'recursion-6' ? 'Chapter 18 task' : id === 'sorting-7' ? 'Chapter 19 task' : id === 'strategies-7' ? 'Chapter 20 task' : id === 'lists-7' ? 'Chapter 21 task' : id === 'stacks-queues-6' ? 'Chapter 22 task' : id === 'hash-tables-7' ? 'Chapter 23 task' : id === 'search-trees-7' ? 'Chapter 24 task' : id === 'heaps-6' ? 'Chapter 25 task' : id === 'graphs-6' ? 'Chapter 26 task' : id === 'table-6' ? 'Chapter 27 task' : id === 'parsing-6' ? 'Chapter 28 task' : id === 'queries-6' ? 'Chapter 29 task' : id === 'saving-6' ? 'Chapter 30 task' : id === 'pages-6' ? 'Chapter 31 task' : id === 'index-5' ? 'Chapter 32 task' : id === 'query-plans-5' ? 'Chapter 33 task' : id === 'recovery-6' ? 'Chapter 34 task' : id === 'finish-database-6' ? 'Chapter 35 task' : id === 'lanes-5' ? 'Chapter 36 task' : id === 'processor-choice-6' ? 'Chapter 37 task' : id === 'columns-5' ? 'Chapter 38 task' : id === 'row-masks-5' ? 'Chapter 39 task' : id === 'column-totals-5' ? 'Chapter 40 task' : id === 'bit-packing-6' ? 'Chapter 41 task' : id === 'varints-6' ? 'Chapter 42 task' : id === 'byte-order-5' ? 'Chapter 43 task' : id === 'half-floats-5' ? 'Chapter 44 task' : id === 'first-gpu-6' ? 'Chapter 45 task' :
          {'first-program': 1, values: 2, functions: 4, 'arrays-text': 5, pointers: 7, 'number-limits': 8, 'heap-memory': 9, structs: 10, 'more-pointers': 11, 'bits-bytes': 12, files: 13, 'several-files': 14, 'find-faults': 15, 'counting-work': 16, searching: 17, recursion: 18, sorting: 19, strategies: 20, lists: 21, 'stacks-queues': 22, 'hash-tables': 23, 'search-trees': 24, heaps: 25, graphs: 26, table: 27, parsing: 28, queries: 29, saving: 30, pages: 31, index: 32, 'query-plans': 33, recovery: 34, 'finish-database': 35, lanes: 36, 'processor-choice': 37, columns: 38, 'row-masks': 39, 'column-totals': 40, 'bit-packing': 41, varints: 42, 'byte-order': 43, 'half-floats': 44, 'first-gpu': 45}[chapter] + '.' + (Number(number) + 1)}`};
    }
  };
  const guess = async (page, one, value) => {
    if (one.typed) await page.fill('[data-guess]', value);
    else await page.check(`input[value="${value}"]`);
  };
  // What does not fit on a page, also with text at 200%.
  const fits = async (page, width, name, bad) => {
    for (const size of ['', '212%']) {
      const place = `${name}, ${width} px${size && ', text at 200%'}`;
      const wrong = await page.evaluate(([size, width]) => {
        const page = document.documentElement, seen = node => node.checkVisibility({visibilityProperty: true}) && !node.closest('.visually-hidden');
        page.style.fontSize = size;
        // Code, output and tables scroll inside their own box. The lesson around them does not.
        const own = node => node.closest('pre, textarea, .lesson-out, .table-box');
        const list = [...document.querySelectorAll('.lesson-form *')].filter(node => seen(node) && !(own(node) && own(node) !== node));
        const wide = list.filter(node => node.getBoundingClientRect().right > innerWidth + .5).map(node => node.className || node.tagName);
        const cut = list.filter(node => node.matches('button, summary, label, p, h3') && !node.matches('.code-place') && node.scrollWidth > node.clientWidth + 1).map(node => node.className || node.tagName);
        const small = size ? [] : list.filter(node => node.matches('button, summary, .lesson-choice, .lesson-done a, input[data-guess]')).map(node => node.getBoundingClientRect())
          .filter(box => box.width < 44 || box.height < 44).map(box => `${box.width}x${box.height}`);
        const editor = document.querySelector('[data-code]');
        // From 360 px no line of a program that the page gives is cut. A longer line that the
        // learner writes, as in the fix of lesson 2.4, scrolls inside the editor.
        const mine = ![editor.defaultValue, document.querySelector('[data-fix-source]')?.textContent].some(given => given?.trimEnd() === editor.value.trimEnd());
        const code = !size && width >= 360 && !mine && seen(editor) && editor.scrollWidth > editor.clientWidth;
        const sideways = !size && page.scrollWidth > innerWidth;
        page.style.fontSize = '';
        return {wide, cut, small, code, sideways};
      }, [size, width]);
      if (wrong.code || wrong.sideways || wrong.wide.length + wrong.cut.length + wrong.small.length) bad.push([place, wrong]);
    }
  };
  const FIXED = source => source.replace('    return 0;\n', '').replace(/}\n$/, '    return 0;\n}\n');

  const groups = {
    // The whole lesson, at each width and in both themes.
    async lesson() {
      for (const theme of ['light', 'dark']) for (const width of (process.env.WIDTHS || '320,390,767,768,820,1280').split(',').map(Number)) {
        const wide = width >= 768, me = await learner({width, theme}), {page} = me;
        const where = `${width} px, ${theme}`;
        assert.equal(await page.evaluate(() => document.activeElement === document.body && scrollY === 0), true);
        let now = await at(page, 'read', null);
        assert.deepEqual(now.results, ['', '', '', '']);
        assert.deepEqual([now.done, now.hash], [[], '']);
        // The titles are headings, each with its place among the steps.
        assert.deepEqual(await page.locator('.step-title').evaluateAll(list => list.map(node => node.tagName + ' ' + node.textContent)),
          ['H2 Step 1 of 4: Read the program and guess', 'H2 Step 2 of 4: Run the program', 'H2 Step 3 of 4: What happened', 'H2 Step 4 of 4: Fix a program and check it']);
        const starter = await code(page);
        // On a phone the code is in the open step. From 768 px it stays with Output on the left.
        const place = () => page.evaluate(() => [document.querySelector('.lesson-code'), document.querySelector('.lesson-run')]
          .map(node => node.closest('.steps-bench') ? 'left' : node.closest('[data-step]').dataset.step));
        assert.deepEqual(await place(), wide ? ['left', 'left'] : ['read', 'run'], where);
        assert.equal(await shown(page, '[data-build]'), wide);
        assert.equal(await text(page, '[data-next=run]'), 'Go to step 2 without a guess');
        const fits = async label => {
          const bad = await page.evaluate(() => {
            const seen = node => node.getClientRects().length > 0 && !node.closest('[hidden]');
            const small = [...document.querySelectorAll('.lesson-form button, .lesson-form .lesson-choice, .lesson-form summary, .lesson-done a, [data-again]')]
              .filter(seen).filter(node => getComputedStyle(node).visibility !== 'hidden')
              .map(node => [node.textContent.trim().slice(0, 40), node.getBoundingClientRect()]).filter(([, box]) => box.width < 44 || box.height < 44)
              .map(([name, box]) => `${name} ${box.width}x${box.height}`);
            const rgb = value => (value.match(/[\d.]+/g) ?? []).map(Number);
            const light = parts => parts.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
              .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
            const faint = [...document.querySelectorAll('.lesson-form :is(p, span, button, summary, h3, strong, li, a, small, label)')]
              .filter(node => seen(node) && [...node.childNodes].some(child => child.nodeType === 3 && child.data.trim())).map(node => {
                let back = node;
                while (back && (rgb(getComputedStyle(back).backgroundColor)[3] ?? 1) === 0) back = back.parentElement;
                const [a, b] = [light(rgb(getComputedStyle(node).color)), light(rgb(getComputedStyle(back).backgroundColor))].sort((x, y) => y - x);
                return [node.textContent.trim().slice(0, 40), (a + .05) / (b + .05)];
              }).filter(([, ratio]) => ratio < 4.5);
            // One main button at a time, and none before a guess.
            const accent = getComputedStyle(document.querySelector('.lesson-done a')).backgroundColor;
            const main = [...document.querySelectorAll('.lesson-form :is(button, a)')].filter(node => seen(node) && getComputedStyle(node).backgroundColor === accent).length;
            return {small, faint, main};
          });
          assert.deepEqual(bad, {small: [], faint: [], main: label === 'step 1' ? 0 : 1}, `${label} at ${where}`);
          // Every line of the program fits from 360 px.
          if (width >= 360 && await shown(page, '[data-code]')) assert.equal(await page.locator('[data-code]').evaluate(node => node.scrollWidth > node.clientWidth), false, `${label} at ${where}`);
        };
        await fits('step 1');
        await page.locator('.lesson-choice').first().tap();
        now = await state(page);
        assert.deepEqual([now.open, now.done], [['read'], []], 'a choice does not close the step, and a guess gets no tick before its answer');
        assert.equal(await text(page, '[data-next=run]'), 'Next: run the program');
        await next(page, 'run');
        now = await at(page, 'run');
        assert.deepEqual([now.results[0], now.hash], ['Your guess: Yes', '#step-2']);
        assert.equal(await inView(page, '[data-build]'), true, where);
        assert.equal(await inView(page, '[data-output]'), true, where);
        await fits('step 2');
        const still = await page.evaluate(() => scrollY);
        await build(page, good);
        await rest(page);
        now = await at(page, 'run', 'BUTTON');
        // The smallest phone has no room for Output, the result and Next below Build and run.
        if (width > 320) assert.equal(await page.evaluate(() => scrollY), still, 'nothing moves when a program ends');
        assert.equal(await inView(page, '[data-build]'), true, `${where}: Build and run stays in view`);
        assert.equal(await inView(page, '[data-step=run] [data-next=why]'), true, `${where}: Next is in view after the run`);
        assert.deepEqual(now.results.slice(1), ['Output ended with: Second', '', ''], 'a closed row does not give the answer away');
        assert.equal(await text(page, '[data-output]'), 'First Second');
        await fits('step 2 after the run');
        assert.match(await text(page, '[data-predict-feedback]'), /^You chose Yes, but there is no third line\. /);
        assert.equal(await shown(page, '[data-predict-feedback]'), true);
        assert.equal(await inView(page, '[data-predict-feedback]'), true, where);
        await next(page, 'why');
        now = await at(page, 'why');
        assert.equal(await shown(page, '[data-predict-feedback]'), false, 'the result stands in step 2');
        for (const part of ['[data-code]', '[data-explain]', '.takeaway']) assert.equal(await shown(page, part), true, part);
        await fits('step 3');
        // Try it brings Build and run to the instructions, and the tapped line stays where it was.
        const line = page.locator('.lesson-try > summary');
        assert.equal(await page.locator('.lesson-try').evaluate(node => node.open), false);
        await line.scrollIntoViewIfNeeded();
        const before = await line.evaluate(node => node.getBoundingClientRect().top);
        await line.click();
        await rest(page);
        assert.ok(Math.abs(await line.evaluate(node => node.getBoundingClientRect().top) - before) <= 2, where);
        assert.deepEqual(await place(), wide ? ['left', 'left'] : ['why', 'why']);
        assert.equal(await shown(page, '[data-build]'), true);
        await line.click();
        await rest(page);
        assert.equal(await shown(page, '[data-build]'), wide);
        // As a learner who has read to the end of the step.
        if (wide) await page.locator('[data-next=fix]').evaluate(node => scrollBy({top: node.getBoundingClientRect().bottom - innerHeight + 40, behavior: 'instant'}));
        await next(page, 'fix');
        now = await at(page, 'fix');
        assert.equal(now.results[2], 'The answer was No');
        assert.notEqual(await code(page), starter);
        // The code on the left does not go up with the longer step that closed.
        const top = () => page.locator('[data-code]').evaluate(node => node.getBoundingClientRect().top);
        if (wide) assert.ok(await top() >= 0, `${where}: the first line of the faulty program is in view`);
        assert.match(await page.getAttribute('[data-code]', 'aria-describedby'), /^goal-first-program-2 /, 'the goal is read with the editor');
        assert.equal(await page.locator('.step-how').count(), 0, 'the title and the button say what to do');
        await named(page, where);
        assert.equal(await shown(page, '.step-more:has([aria-label="The example"])'), false);
        await fits('step 4');
        await build(page, short);
        await rest(page);
        assert.match(await text(page, '[data-fix-feedback]'), /^Not fixed yet\. Read main from the top: which statement stops the program/);
        assert.equal(await inView(page, '[data-fix-feedback]'), true, where);
        if (wide) assert.ok(await top() >= 0, `${where}: and still is beside the hint`);
        assert.equal(await text(page, '[data-status]'), '', 'the status line does not repeat the result');
        assert.equal(await page.locator('[data-fix-feedback] pre').isVisible(), true, 'the general hint knows nothing about this output, so the comparison is open');
        assert.equal(await page.evaluate(() => {
          const [box, editor] = [document.querySelector('[data-fix-feedback]'), document.querySelector('.lesson-code')].map(node => node.getBoundingClientRect());
          return document.querySelector('.is-wide') ? box.left >= editor.right : box.top >= editor.bottom;
        }), true, 'the hint stands below the code and Output, or beside them');
        await fits('a hint');
        const example = page.locator('.step-more:has([aria-label="The example"])');
        await example.locator('summary').click();
        assert.equal(await example.locator('pre').textContent(), starter.trimEnd());
        await example.locator('summary').click();
        await put(page, FIXED(await code(page)));
        await build(page, good);
        await rest(page);
        assert.match(await text(page, '[data-fix-feedback]'), /^Fixed\. The return line ends the program at once/);
        assert.equal(await inView(page, '[data-fix-feedback]'), true, where);
        assert.equal(await inView(page, '[data-donebar] a'), true, where);
        assert.equal(await shown(page, '.step-how'), false);
        assert.equal(await shown(page, '.step-more:has([aria-label="The example"])'), false);
        now = await state(page);
        assert.deepEqual(now.done, ['run', 'why', 'fix'], 'a tick never stands beside a wrong answer');
        await fits('fixed');
        // A finished step says so to a screen reader. The step with a wrong guess does not.
        assert.equal(await page.getByRole('button', {name: /^Step 1 of 4: Read the program and guess ?Your guess: Yes\. It was not right\.$/}).count(), 1);
        assert.equal(await page.getByRole('button', {name: /^Step 2 of 4: Run the program ?, done Output ended with: Second$/}).count(), 1);
        // Nothing covers the controls at the end of the page.
        await page.evaluate(() => scrollTo(0, 99999));
        assert.equal(await page.locator('.lesson-restart button').evaluate(node => {
          const box = node.getBoundingClientRect();
          return document.elementFromPoint(box.left + 9, box.top + box.height / 2) === node;
        }), true, where);
        assert.deepEqual(me.asked, []);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
    },

    // Every lesson from its first step to its last, with each choice, by a learner on a phone and on a tablet.
    async ten() {
      const look = await learner(), titles = new Set();
      for await (const one of lessons(look.page)) for (const width of [390, 820]) {
        const guesses = one.typed ? ['4', '5', '3', '0', '12', ''] : [...Object.keys(one.said)];
        // Each guess on a phone. The tablet needs only the layout, once.
        for (const value of width === 390 ? guesses : guesses.slice(0, 1)) {
          // TinyCC is chosen, so a lesson that always uses GCC has one line more under Build and run.
          const me = await learner({width, at: one.address, kept: {'c-foundry:compiler': 'tinycc'}}), {page} = me, place = `${one.id}, ${value || 'no guess'}, ${width} px`;
          const usesGcc = async () => assert.equal(await shown(page, '.lesson-run [data-uses-gcc]'), one.gcc, place + ': the line about GCC');
          titles.add(await text(page, 'h1'));
          await forward(page, 'read', place);
          if (value) await guess(page, one, value);
          // The page asks for a guess, so the way past it is not the main button.
          assert.equal(await main(page), value ? 'Next: run the program' : '', place);
          assert.equal(await text(page, '[data-next=run]'), value ? 'Next: run the program' : 'Go to step 2 without a guess', place);
          // The tap on Next ends the typing. The button keeps its words, or WebKit drops the tap.
          assert.equal(await page.evaluate(() => {
            const words = document.querySelector('[data-next=run]').firstChild;
            document.querySelector('[data-choices]').dispatchEvent(new Event('change', {bubbles: true}));
            return document.querySelector('[data-next=run]').firstChild === words;
          }), true, place);
          await next(page, 'run');
          await named(page, place);
          await usesGcc();
          assert.equal(await inView(page, '[data-build]'), true, place);
          assert.match(await text(page, '[data-step=run] .step-body > p'), /^[A-Z].*[.?]$/);
          await forward(page, 'run', place);
          await steady(page, one.first, place + ', step 2');
          // Nothing calls a build that this lesson means to fail the learner's mistake.
          assert.equal(await text(page, '[data-status]'), one.ended, place);
          assert.equal((await page.textContent('[data-output]')).trimEnd(), one.shown.trimEnd(), place);
          let now = await at(page, 'run', 'BUTTON');
          assert.equal(now.results[1], one.builds ? 'Output ended with: ' + one.shown.trimEnd().split('\n').at(-1).slice(0, 60) : 'The program did not build', place);
          assert.equal(await inView(page, '[data-step=run] [data-next=why]'), true, place + ': Next is in view after the run');
          assert.equal(await main(page), 'Next: what happened', place);
          const slot = one.said[value] ? value : Object.keys(one.said).find(item => item.split(' ').includes(value)) ?? '*';
          const right = !value || value === one.answer;
          assert.equal(await text(page, '[data-predict-feedback]'), one.said[slot].replace('You typed .', `You typed ${value}.`), place);
          assert.equal(await page.locator('[data-predict-feedback]').evaluate(node => node.classList.contains('is-wrong')), !right, place);
          assert.equal(await inView(page, '[data-predict-feedback]'), true, place);
          await next(page, 'why');
          if (await page.locator('.is-walking').count()) {
            assert.equal(await main(page), 'Next', place + ': the picture comes first');
            await through(page);
          }
          for (const part of ['[data-code]', '[data-explain]', '.takeaway']) assert.equal(await shown(page, part), true, `${place} ${part}`);
          assert.equal(await main(page), 'Next: fix a program', place);
          await forward(page, 'why', place);
          const trial = page.locator('.lesson-try > summary');
          if (await trial.count()) {
            await trial.click();
            await rest(page);
            await forward(page, 'try', place);
            await trial.click();
            await rest(page);
          }
          await next(page, 'fix');
          now = await at(page, 'fix');
          await forward(page, 'fix', place);
          assert.equal(now.results[2], !value ? 'Answer: ' + one.answerText : right ? 'Your guess was right' : 'The answer was ' + (one.words[one.answer] ?? one.answer), place);
          if (value !== guesses[0]) {
            await me.context.close();
            continue;
          }
          // The fix: its goal, a wrong attempt with its hint, and the fix that marks the lesson done.
          assert.equal(await code(page), one.faulty, place);
          await usesGcc();
          assert.equal(await text(page, '[data-fix-goal]'), one.goal);
          assert.equal(await shown(page, '[data-fix-target]'), true, place + ': the wanted output stands above the program');
          await named(page, place);
          await steady(page, unbuilt, place + ', step 4', false);
          assert.equal(await text(page, '[data-fix-feedback]'), 'Not fixed yet. ' + one.general, place);
          assert.equal(await inView(page, '[data-fix-feedback]'), true, place);
          // When no hint knows the mistake, the box says why the build failed, in view.
          for (const [compiler, err, words] of [
            ['gcc', 'main.c: In function \u2018main\u2019:\nmain.c:9:2: error: expected \u2018;\u2019 before \u2018}\u2019\nmain.c:9:3: error: another\n', 'The first error names line 9: expected \u2018;\u2019 before \u2018}\u2019'],
            ['tinycc', "main.c:9: error: ';' expected (got \"}\")\n", "The first error names line 9: ';' expected (got \"}\")"],
            ['gcc', "ld: undefined reference to `main'\n", 'GCC found no function called main.']]) {
            await put(page, one.faulty + '// ' + words.length + '\n');
            await build(page, {compiler, compile: {status: 1, err}});
            await rest(page);
            // A program of several files names the file of the line too (Chapter 14).
            const said = one.faulty.startsWith('#file ') ? words.replace('names line 9:', 'names line 9 of main.c:') : words;
            assert.ok((await text(page, '[data-fix-feedback]')).startsWith('Not fixed yet. The program did not build. ' + said), `${place}: ${await text(page, '[data-fix-feedback]')}`);
            assert.equal(await inView(page, '[data-fix-feedback]'), true, `${place}: the reason is in view`);
            assert.equal(await text(page, '[data-hint]'), '', place + ': and is said once');
          }
          // A program that crashed: the box says so, and says nothing about the output yet.
          for (const [status, words] of [[139, 'Your program did not end as it should: segmentation fault (the program used memory it is not allowed to use). Look at the line that you changed last.'],
            [3, 'Your program handed back 3 from main. A program that ends well hands back 0.']]) {
            await put(page, one.faulty + '// ' + status + '\n');
            await build(page, {compile: ok, run: {...ok, status, out: 'x\n'}});
            await rest(page);
            assert.equal((await text(page, '[data-fix-feedback]')).split(' Compare with')[0], 'Not fixed yet. ' + words, place);
            assert.equal(await inView(page, '[data-fix-feedback]'), true, place);
          }
          // Another output that no hint knows: the general hint, with the comparison open.
          await put(page, one.faulty + '// other\n');
          await build(page, {compile: ok, run: {...ok, out: 'Something\nelse\n'}});
          await rest(page);
          // In 14.2, 14.4 and 14.5 the faulty program lacks what the lesson is about (the include line, a guard,
          // a static helper), which a source rule names whatever the output.
          const ruled = {'several-files-2': 'The program works, but main.c', 'several-files-4': 'The program builds now. But money.h', 'several-files-5': 'Keep both helpers',
            'first-gpu-1': 'The program does not copy', 'first-gpu-2': 'No thread uses', 'first-gpu-3': 'The kernel does not use', 'first-gpu-6': 'Use < in the test'}[one.id];
          if (one.id !== 'first-program-4') assert.ok((await text(page, '[data-fix-feedback]')).startsWith('Not fixed yet. ' + (ruled ?? one.general)), place);
          assert.equal(await page.locator('[data-fix-feedback] .step-more').evaluate(node => node.open), one.id !== 'first-program-4' && !ruled, place);
          assert.equal(await text(page, '[data-fix-feedback] .step-more pre'), 'Something else', place + ': the comparison shows what the program printed');
          // The line under the editor counts as the compiler does, on the empty last line too. In a program
          // of several files it counts in the file in view.
          await put(page, one.faulty);
          const inEditor = await page.locator('[data-code]').evaluate(node => Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').get.call(node));
          const lines = inEditor.split('\n').length;
          for (const [spot, words] of [[inEditor.length, `Line ${lines}, column 1`], [inEditor.length - 1, `Line ${lines - 1}, column 2`], [0, 'Line 1, column 1']]) {
            await put(page, one.faulty);
            await page.locator('[data-code]').evaluate((node, at) => { node.focus(); node.setSelectionRange(at, at); node.dispatchEvent(new Event('keyup')); }, spot);
            assert.equal(await text(page, '[data-position]'), words, place);
          }
          await put(page, one.fixed);
          await build(page, one.pass);
          await rest(page);
          assert.match(await text(page, '[data-fix-feedback]'), /^Fixed\. /, place);
          assert.equal(await inView(page, '[data-donebar] a'), true, place);
          assert.ok((await main(page)).startsWith(one.next), `${place}: ${await main(page)}`);
          const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key);
          assert.deepEqual([saved.done, saved.fixed, saved.choice, saved.fix], [true, true, value, one.fixed], place);
          await page.reload();
          await ready(page);
          await at(page, 'fix', null);
          assert.equal(await shown(page, '[data-fix-goal]') || await shown(page, '[data-fix-wanted]') || await shown(page, '.step-how'), false, place + ': nothing says that a fixed program has a fault');
          assert.ok((await main(page)).startsWith(one.next), place);
          assert.deepEqual(me.errors, []);
          await me.context.close();
        }
      }
      assert.equal(titles.size, visited.size);
    },

    // Every step of every lesson fits, also with text at twice its size.
    // The lessons whose program asks for input. They answer only on real Linux
    // (typed-input-real.cjs), so here a record brings each step as after a run.
    async asks() {
      const bad = [];
      for (const {lesson: id, example} of require('./typed-steps.json').lessons) for (const width of [320, 360, 390, 820, 1280]) {
        if (process.env.LESSON && process.env.LESSON !== id) continue;
        const [, chapter, number] = id.match(/^(.*)-(\d+)$/), address = `${root}chapters/${chapter}/lesson-${number}/`;
        if (process.env.CHAPTER && process.env.CHAPTER !== chapter) continue;
        const me = await learner({width, at: address}), {page} = me;
        await fits(page, width, `${id}, step 1`, bad);
        await forward(page, 'read', `${id}, ${width} px`);
        for (const value of ['A', 'B', 'C', '']) {
          await page.evaluate(([key, ran, choice]) => localStorage.setItem(key, JSON.stringify({form: 2, mode: 'example', code: document.querySelector('[data-code]').defaultValue,
            fix: null, choice, marked: true, opened: true, done: false, step: 'why', ran, told: true, walked: true, fixed: false})), ['c-foundry:pilot:' + id, example[0].out, value]);
          await page.goto(address + '#step-3');
          await page.reload();
          await ready(page);
          const place = `${id}, ${value || 'no guess'}`;
          const {said, sentence, answer, words} = await page.evaluate(value => {
            const box = document.querySelector('[data-predict]');
            return {said: box.querySelector(`template[data-feedback="${value}"]`).content.textContent, sentence: document.querySelector('[data-predict-feedback]').textContent,
              answer: box.dataset.answer, words: box.dataset.answerText};
          }, value);
          assert.equal(sentence, said, place);
          assert.ok(said.startsWith(value ? `You chose ${value}. ` : `Answer: ${words}. `), place);
          // Only the right choice is told so.
          assert.equal(/^You chose (.)\. \1 is the right answer/.test(said), value === answer, place);
          await forward(page, 'why', `${place}, ${width} px`);
          await page.locator('.lesson-try > summary').click();
          await rest(page);
          await forward(page, 'try', `${place}, ${width} px`);
          await fits(page, width, `${place}, step 3`, bad);
        }
        await step(page, 'run');
        await fits(page, width, `${id}, step 2`, bad);
        await forward(page, 'run', `${id}, ${width} px`);
        await step(page, 'fix');
        await forward(page, 'fix', `${id}, ${width} px`);
        await fits(page, width, `${id}, step 4`, bad);
        assert.equal(await shown(page, '[data-fix-shown]'), true, id + ': the wanted output stands above the program');
        // After three wrong tries the page offers the answer, and changes nothing in the program.
        const given = await code(page), answer = page.locator('[data-answer-box]');
        for (let i = 0; i < 3; i += 1) {
          assert.equal(await answer.isVisible(), false, id);
          await build(page, {compile: {status: 1, err: 'main.c:9:1: error: something\n'}});
        }
        await rest(page);
        assert.equal(await answer.isVisible(), true, id);
        await answer.locator('summary').click();
        await fits(page, width, `${id}, the answer`, bad);
        assert.equal(await code(page), given, id);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
      assert.deepEqual(bad, []);
    },

    async fits() {
      const look = await learner(), bad = [];
      for await (const one of lessons(look.page)) for (const width of [320, 360, 390, 820, 1280]) {
        const me = await learner({width, at: one.address}), {page} = me;
        const check = (id, name) => fits(page, width, `${one.id}, ${name}`, bad);
        await check('read', 'step 1');
        await next(page, 'run');
        await build(page, one.first);
        await rest(page);
        await check('run', 'step 2');
        await next(page, 'why');
        await through(page);
        if (await page.locator('.lesson-try').count()) await page.locator('.lesson-try > summary').click();
        await check('why', 'step 3');
        await next(page, 'fix');
        await check('fix', 'step 4');
        await put(page, one.fixed);
        await build(page, one.pass);
        await rest(page);
        await check('fix', 'fixed');
        await me.context.close();
      }
      assert.deepEqual(bad, []);
    },

    // Nothing is locked. Back, a reload, and the lessons beside it.
    async places() {
      const me = await learner(), {page} = me;
      const starter = await code(page);
      await step(page, 'fix');
      let now = await at(page, 'fix');
      const faulty = await code(page);
      assert.notEqual(faulty, starter, 'step 4 brings its own program, before any run');
      await step(page, 'why');
      await at(page, 'why');
      assert.equal(await code(page), starter);
      assert.equal(await shown(page, '[data-explain]'), false);
      assert.equal(await page.getByText('Run the program first. The explanation comes here when the program ends.').isVisible(), true);
      // A look around is not work.
      assert.equal(await record(page), null);
      await page.goBack();
      await rest(page);
      await at(page, 'fix');
      await page.goBack();
      await rest(page);
      assert.equal((await at(page, 'read')).hash, '');
      await page.goForward();
      await rest(page);
      await at(page, 'fix');
      // Two quick taps are one step, and a tap on what has just gone does nothing.
      await page.evaluate(() => {
        for (const [id, part] of [['read', '.step-title button'], ['run', '.step-title button'], ['read', '[data-next]']])
          document.querySelector(`[data-step=${id}] ${part}`).click();
      });
      await rest(page);
      await at(page, 'read');
      // The open step closes and opens by its own title. It is still the step.
      await step(page, 'read');
      now = await state(page);
      assert.deepEqual([now.open, now.told, now.current], [[], [], 'read']);
      await step(page, 'read');
      await at(page, 'read');
      // By keyboard: Tab reaches the titles in order, Enter opens one.
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      assert.equal((await state(page)).focus, 'read');
      await page.locator('[data-next=run]').focus();
      await page.keyboard.press('Tab');
      assert.equal((await state(page)).focus, 'run');
      await page.keyboard.press('Enter');
      await rest(page);
      await at(page, 'run');
      assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible')), true);
      // A failed build opens the code beside its messages.
      assert.equal(await page.locator('.step-more:has(.step-slot)').evaluate(node => node.open), false);
      await build(page, unbuilt);
      assert.equal(await page.locator('.step-more:has(.step-slot)').evaluate(node => node.open), true);
      assert.equal(await shown(page, '[data-code]'), true);
      // Work on the fix, then a look at another step: the work, the output and the hint come back.
      await step(page, 'fix');
      const mine = faulty.replace('return 0;', 'return 1;');
      await put(page, mine);
      await build(page, short);
      const hint = await text(page, '[data-fix-feedback]');
      assert.match(hint, /^Not fixed yet\./);
      await step(page, 'why');
      assert.equal(await code(page), starter);
      await step(page, 'fix');
      assert.equal(await code(page), mine);
      assert.equal(await text(page, '[data-fix-feedback]'), hint);
      assert.equal(await text(page, '[data-output]'), 'Ready Set');
      // A reload stays at the step and keeps the work.
      await page.reload();
      await ready(page);
      now = await at(page, 'fix', null);
      assert.equal(now.hash, '#step-4');
      assert.equal(await code(page), mine);
      // Without the address's end too, as from a link on another page.
      await page.goto(LESSON);
      await ready(page);
      await at(page, 'fix', null);
      assert.equal(await code(page), mine);
      // A returning learner's page opens at its top, however many steps have a result.
      await page.goto(LESSON);
      await ready(page);
      await rest(page);
      assert.equal(await page.evaluate(() => scrollY), 0);
      await page.reload();
      await ready(page);
      await rest(page);
      assert.equal(await page.evaluate(() => scrollY), 0);
      // To the next lesson and back: the document is the same, and so is the step.
      await page.evaluate(() => { window.mark = 'one document'; });
      await step(page, 'run');
      await page.locator('.pager a[rel=next]').click();
      await page.waitForURL(CHAPTER + 'lesson-3/');
      await page.locator('#lesson-3 [data-build][aria-disabled=false]').waitFor({state: 'attached'});
      assert.deepEqual(await page.evaluate(() => [document.activeElement.tagName, scrollY]), ['H1', 0]);
      await page.goBack();
      await page.waitForURL(LESSON + '#step-2');
      await ready(page);
      await rest(page);
      await at(page, 'run');
      await page.locator('.pager a[rel=prev]').click();
      await page.waitForURL(CHAPTER + 'lesson-1/');
      await page.locator('#lesson-1 [data-build][aria-disabled=false]').waitFor({state: 'attached'});
      // By a link the lesson opens as any other: its title, at the top, and the step the learner left.
      await page.locator('.pager a[rel=next]').click();
      await page.waitForURL(LESSON);
      await ready(page);
      now = await at(page, 'run', 'H1');
      assert.equal(await page.evaluate(() => scrollY), 0);
      // Back through the lesson before it, by every entry.
      await page.goBack();
      await page.waitForURL(CHAPTER + 'lesson-1/');
      await page.goBack();
      await page.waitForURL(LESSON + '#step-2');
      await page.goBack();
      await page.waitForURL(LESSON);
      await page.locator('[data-step=fix] [aria-current=step]').waitFor();
      await rest(page);
      assert.equal(await page.evaluate(() => window.mark), 'one document');
      // A word that the learner searches for opens its row. A tap makes it the step.
      const found = await page.evaluate(() => {
        const body = document.querySelector('[data-step=why] .step-body');
        body.dispatchEvent(new Event('beforematch', {bubbles: true}));
        return body.previousElementSibling.querySelector('button').getAttribute('aria-expanded');
      });
      assert.equal(found, 'true');
      assert.deepEqual((await state(page)).open, ['why', 'fix']);
      await step(page, 'why');
      await at(page, 'why');
      // An address that names a step opens it.
      await page.goto(CHAPTER);
      await page.goto(LESSON + '#step-3');
      await ready(page);
      await at(page, 'why', null);
      assert.deepEqual(me.errors, []);
    },

    // Work saved by the long form that this lesson had, and the way back to it.
    async saved() {
      const VERSION = '2';
      const empty = await learner(), starter = await code(empty.page);
      await step(empty.page, 'fix');
      const faulty = await code(empty.page), output = {text: 'First\nSecond', source: starter, last: 'First\nSecond'};
      await empty.context.close();
      const long = {form: 2, mode: 'example', code: starter, fix: null, choice: '', marked: false, opened: false, done: false, fixVersion: VERSION};
      const cases = [
        ['a choice', {...long, choice: 'Yes'}, 'read', ['Your guess: Yes', '', '', '']],
        ['a changed example', {...long, code: starter + '// mine\n'}, 'read', ['', '', '', '']],
        ['a marked guess', {...long, choice: 'Yes', marked: true, opened: true, output}, 'why', ['Your guess: Yes. It was not right.', 'Output ended with: Second', 'The answer was No', '']],
        ['a run without a guess', {...long, marked: true, opened: true, output}, 'why', ['No guess', 'Output ended with: Second', 'Answer: no third line', '']],
        ['a question asked again', {...long, opened: true, fix: faulty + '// mine\n'}, 'read', ['', '', '', 'Not fixed yet']],
        ['a fix while the question is open again', {...long, mode: 'fix', opened: true, fix: faulty + '// mine\n'}, 'fix', ['', '', '', 'Not fixed yet']],
        ['a fix not finished', {...long, mode: 'fix', choice: 'No', marked: true, opened: true, fix: faulty + '// mine\n',
          output: {text: 'Ready\nSet', source: faulty, last: 'Ready\nSet'}}, 'fix', ['Your guess: No. It was right.', '', 'Your guess was right', 'Not fixed yet']],
        ['a finished lesson', {...long, mode: 'fix', choice: 'No', marked: true, opened: true, fix: FIXED(faulty), done: true,
          output: {text: 'Ready\nSet\nGo', source: FIXED(faulty), last: 'Ready\nSet\nGo'}}, 'fix', ['Your guess: No. It was right.', '', 'Your guess was right', 'Fixed']],
        ['a finished lesson at the example', {...long, choice: 'No', marked: true, opened: true, fix: FIXED(faulty), done: true}, 'why',
          ['Your guess: No. It was right.', '', 'Your guess was right', 'Fixed']],
        ['a record without the form', {code: starter + '// old\n', done: true}, 'read', ['', '', '', 'Fixed']],
      ];
      for (const [name, value, id, results] of cases) for (const width of [390, 820]) {
        const saved = JSON.stringify(value), me = await learner({width, kept: {[KEY]: saved}}), {page} = me;
        const now = await at(page, id, null);
        assert.deepEqual(now.results, results, name);
        assert.equal(await code(page), id === 'fix' ? value.fix : value.code, name);
        // Reading it changes nothing, so the old page finds it as it was.
        assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), saved, name);
        if (value.output) assert.equal(await page.textContent('[data-output]'), value.output.text, name);
        // The other steps find their part of it.
        await step(page, 'fix');
        assert.equal(await code(page), value.fix ?? faulty, name);
        await step(page, 'run');
        assert.equal(await code(page), value.code, name);
        const {step: here, ran, told, ...rest} = await record(page);
        assert.equal(here, 'run', name);
        // Everything that the long form reads is there.
        for (const part of ['choice', 'marked', 'done', 'fix']) if (value[part]) assert.deepEqual(rest[part], value[part], name + ' ' + part);
        assert.deepEqual([rest.form, rest.mode, rest.code], [2, 'example', value.code], name);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
      // The example's output is there on a later visit too, and after work on the fix.
      const me = await learner({width: 820}), {page} = me;
      await build(page, good);
      await step(page, 'fix');
      assert.equal(await page.textContent('[data-output]'), EMPTY);
      await put(page, FIXED(faulty));
      // The fix is kept for the long form, though the learner has not marked a guess.
      assert.deepEqual([(await record(page)).mode, (await record(page)).opened], ['fix', true]);
      await page.reload();
      await ready(page);
      await step(page, 'why');
      assert.equal(await page.textContent('[data-output]'), 'First\nSecond');
      assert.equal((await state(page)).results[1], 'Output ended with: Second');
    },

    // Work that every lesson's long form saved, in each of its states, opens at the
    // right step, keeps everything, and is not written until the learner does something.
    async kept() {
      const look = await learner();
      for await (const one of lessons(look.page)) {
        const long = {form: 2, mode: 'example', code: one.starter, fix: null, choice: '', marked: false, opened: false, done: false, fixVersion: one.version, questionVersion: one.question};
        const output = {text: one.shown, source: one.starter, last: one.builds ? one.shown : ''}, mine = one.tried;
        const answer = one.answer, wrong = one.typed ? '5' : Object.keys(one.said).find(value => value && value !== answer);
        const ended = !one.builds ? '' : 'Output ended with: ' + one.shown.trimEnd().split('\n').at(-1).slice(0, 60);
        const said = value => one.words[value] ?? value, ends = (words, end) => words + (/[.!?…]$/.test(words) ? ' ' : '. ') + end, right = [ends('Your guess: ' + said(answer), 'It was right.'), '', 'Your guess was right'];
        if (one.id === 'values-3') assert.equal(said('A'), 'A, 3.5 1');
        const cases = [
          ['a choice', {...long, choice: wrong}, 'read', ['Your guess: ' + said(wrong), '', '', '']],
          ['a changed example', {...long, code: one.starter + '// mine\n'}, 'read', ['', '', '', '']],
          ['a right guess', {...long, choice: answer, marked: true, opened: true, output}, 'why', [right[0], ended, 'Your guess was right', '']],
          ['a wrong guess', {...long, choice: wrong, marked: true, opened: true, output}, 'why', [ends('Your guess: ' + said(wrong), 'It was not right.'), ended, 'The answer was ' + said(answer), '']],
          ['a run without a guess', {...long, marked: true, opened: true, output}, 'why', ['No guess', ended, 'Answer: ' + one.answerText, '']],
          ['a question asked again', {...long, opened: true, fix: mine}, 'read', ['', '', '', 'Not fixed yet']],
          ['a fix not finished', {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: mine, output: {text: 'x', source: mine, last: 'x'}}, 'fix', [...right, 'Not fixed yet']],
          ['the faulty program loaded', {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: one.faulty}, 'fix', [...right, '']],
          ['a finished lesson', {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: one.fixed, done: true, output: {text: one.target, source: one.fixed, last: one.target}}, 'fix', [...right, 'Fixed']],
          ['a finished lesson with the fault back', {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: one.faulty, done: true}, 'fix', [...right, 'Fixed']],
          ['a finished lesson at the example', {...long, choice: answer, marked: true, opened: true, fix: one.fixed, done: true, output}, 'why', [right[0], ended, 'Your guess was right', 'Fixed']],
          ['a restart', {started: 'x'}, 'read', ['', '', '', '']],
          ...one.old.map(old => ['an untouched old starter', {...long, code: old, done: true}, 'read', ['', '', '', 'Fixed']]),
        ];
        for (const [name, value, id, results] of cases) {
          const saved = JSON.stringify(value), me = await learner({width: 390, at: one.address, kept: {[one.key]: saved}}), {page} = me, place = `${one.id}, ${name}`;
          const now = await at(page, id, null), example = !value.code || one.old.includes(value.code) ? one.starter : value.code;
          assert.deepEqual(now.results, results, place);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), one.key), saved, place + ': reading it changes nothing');
          assert.equal(await code(page), id === 'fix' ? value.fix : example, place);
          await named(page, place);
          // A fixed program has no fault to look for. One with the fault back has.
          if (id === 'fix') for (const part of ['[data-fix-goal]', '[data-fix-wanted]']) assert.equal(await shown(page, part), value.fix !== one.fixed, place);
          if (id !== 'fix') await step(page, 'fix');
          assert.equal(await code(page), value.fix ?? one.faulty, place);
          assert.equal((await main(page)).startsWith(one.next), value.fix === one.fixed, place);
          await step(page, 'read');
          assert.equal(await code(page), example, place);
          const after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key);
          for (const part of ['choice', 'marked', 'done', 'fix', 'started']) if (value[part]) assert.deepEqual(after[part], value[part], `${place}: ${part}`);
          assert.deepEqual(me.errors, []);
          await me.context.close();
        }
        // A fix step whose program changed since: the new program takes the place of the
        // old one and of work on it, the page says so, and a finished lesson stays finished.
        const news = 'This step has a new program since your last visit.', mineWas = ' Your fix for the old program is no longer in the editor. You can read and copy your fix at the end of this step.';
        if (one.version) for (const [name, done, value] of [
          ['old work not finished, from the long form', false, {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: '/* half way */\n', output: {text: 'x', source: 'y', last: 'x'}}],
          ['the old faulty program', false, {...long, choice: answer, marked: true, opened: true, fix: one.oldFaulty[0], output}],
          ['old work not finished, left at the example', false, {...long, choice: answer, marked: true, opened: true, fix: '/* half way */\n', output}],
          ['a lesson finished in the long form', true, {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: '/* old fix */\n', done: true, output: {text: 'x', source: 'y', last: 'x'}}],
          ['a lesson finished in steps', true, {...long, mode: 'fix', choice: answer, marked: true, opened: true, fix: '/* old fix */\n', done: true, step: 'fix', ran: '', told: true, fixed: true}],
        ]) {
          delete value.fixVersion;
          const saved = JSON.stringify(value), me = await learner({at: one.address, kept: {[one.key]: saved}}), {page} = me, place = `${one.id}, ${name}`;
          const now = await at(page, value.mode === 'fix' ? 'fix' : 'why', null);
          assert.equal(now.results[3], done ? 'Fixed' : '', place);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), one.key), saved, place + ': reading it changes nothing');
          const work = value.fix === one.oldFaulty[0] ? '' : value.fix, kept = page.locator('[data-step=fix] .step-more', {hasText: 'Your old program'});
          const words = news + (work && mineWas) + (done ? ' The lesson stays done.' : '');
          const now_ = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key);
          if (value.mode !== 'fix') {
            // The news waits for the learner, also after other steps and a reload.
            await step(page, 'read');
            assert.equal((await now_()).newFix, true, place);
            await page.reload();
            await ready(page);
            await step(page, 'fix');
          }
          assert.equal(await code(page), one.faulty, place);
          assert.equal(await text(page, '[data-step=fix] .step-news'), words, place);
          assert.equal(await kept.isVisible(), Boolean(work), place);
          if (work) assert.equal(await kept.locator('pre').textContent(), work, place);
          // The old program's output went with it, and does not pass for the example's.
          await step(page, 'run');
          if (value.mode === 'fix') {
            assert.equal(await page.textContent('[data-output]'), EMPTY, place);
            assert.equal((await now_()).output, undefined, place);
          } else assert.equal(await page.textContent('[data-output]'), one.shown, place);
          // It is news once. The old work stays in reach until the new program is fixed.
          await step(page, 'fix');
          assert.equal((await now_()).newFix, undefined, place);
          assert.equal((await now_()).oldFix, work || undefined, place);
          for (const part of ['.step-news', '[data-fix-goal]']) assert.equal(await page.locator('[data-step=fix] ' + part).first().isVisible(), true, place + part);
          assert.equal(await shown(page, '[data-donebar]'), done, place);
          await named(page, place);
          await build(page, unbuilt);
          await rest(page);
          assert.match(await text(page, '[data-fix-feedback]'), /^Not fixed yet\. /, place);
          assert.equal((await page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key)).done, done, place);
          await put(page, one.fixed);
          await build(page, one.pass);
          await rest(page);
          assert.equal(await page.locator('[data-step=fix] .step-news').first().isVisible(), false, place);
          assert.equal(await kept.isVisible(), false, place);
          const after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key);
          assert.deepEqual([after.done, after.fixed, after.fix, after.fixVersion, after.choice], [true, true, one.fixed, one.version, answer], place);
          await page.reload();
          await ready(page);
          assert.equal(await code(page), one.fixed, place);
          assert.deepEqual(me.errors, []);
          await me.context.close();
        }
        // A question that changed with its program: the guess was about the old one, so the
        // question is asked again. The done mark, the fix and a changed example stay.
        if (one.question) for (const [name, value, id] of [
          ['a finished lesson, from the long form', {mode: 'fix', fix: one.fixed, done: true, output: {text: one.target, source: one.fixed, last: one.target}}, 'fix'],
          ['a finished lesson, in steps', {fix: one.fixed, done: true, fixed: true, step: 'why', ran: 'x', told: true, output: {text: 'x', source: 'y', last: 'x'}}, 'read'],
          ['a guess and no run', {marked: false, opened: false}, 'read'],
          ['a changed example', {code: '/* mine */\n', output: {text: 'x', source: '/* mine */\n', last: 'x'}}, 'read'],
        ]) {
          const old = {...long, code: one.old.at(-1), choice: 'B', marked: true, opened: true, ...value};
          delete old.questionVersion;
          const saved = JSON.stringify(old), me = await learner({at: one.address, kept: {[one.key]: saved}}), {page} = me, place = `${one.id}, ${name}`;
          const now_ = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key), done = old.done;
          let now = await at(page, id, null);
          assert.deepEqual(now.results, ['', '', '', done ? 'Fixed' : ''], place);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), one.key), saved, place + ': reading it changes nothing');
          if (id === 'fix') {
            assert.equal(await code(page), one.fixed, place);
            await step(page, 'why');
            assert.equal((await now_()).newQuestion, true, place);
            await page.reload();
            await ready(page);
            await step(page, 'read');
          }
          assert.equal(await text(page, '[data-step=read] .step-news'), 'This program and its question are new since your last visit, so your guess is cleared.' + (done ? ' The lesson stays done.' : ''), place);
          assert.equal(await page.locator('[data-step=read] .step-news').isVisible(), true, place);
          assert.equal(await code(page), value.code ?? one.starter, place);
          assert.equal(await page.locator('[data-predict] input:checked').count(), 0, place);
          await guess(page, one, one.answer);
          assert.equal(await page.locator('[data-step=read] .step-news').isVisible(), false, place);
          await next(page, 'run');
          assert.equal(await page.textContent('[data-output]'), EMPTY, place);
          now = await now_();
          assert.deepEqual([now.choice, now.done, now.fix, now.newQuestion, now.questionVersion], [one.answer, done, old.fix, undefined, one.question], place);
          assert.deepEqual(me.errors, []);
          await me.context.close();
        }
        // From before the lesson form: the done mark and the draft stay. A typed prediction and a quiz answer go.
        const me = await learner({at: one.address, kept: {[one.key]: JSON.stringify({code: '/* draft */\n', prediction: '5', quiz: {selected: '1'}, done: true})}});
        await at(me.page, 'read', null);
        assert.equal(await code(me.page), '/* draft */\n', one.id);
        const after = await me.page.evaluate(key => JSON.parse(localStorage.getItem(key)), one.key);
        assert.deepEqual([after.done, 'prediction' in after, 'quiz' in after], [true, false, false], one.id);
        await me.context.close();
      }
    },

    // Try again, Start this lesson again, Reset, and two tabs.
    async repeat() {
      for (const width of [390, 820]) {
        const me = await learner({width, kept: {'c-foundry:pilot:values-2': ' {"done":true} ', 'c-foundry:compiler': 'gcc'}}), {page} = me;
        const starter = await code(page);
        await page.check('input[value=Yes]');
        await next(page, 'run');
        await build(page, good);
        await next(page, 'why');
        // The choices say which one was right, and take no other guess.
        await step(page, 'read');
        assert.deepEqual(await marks(page), [{Yes: 'Your guess', No: 'The answer'}, true, ['run', 'why']]);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await next(page, 'run');
        // From the result, back to the question, which is open again.
        await page.locator('[data-step=run] [data-again]').click();
        await rest(page);
        let now = await at(page, 'read', 'INPUT');
        assert.deepEqual(now.results, ['', '', '', '']);
        assert.deepEqual(now.done, []);
        assert.deepEqual(await marks(page), [{}, false, []]);
        assert.equal(await page.locator('[data-predict] input:checked').count(), 0);
        assert.equal(await page.textContent('[data-output]'), EMPTY);
        assert.deepEqual(me.asked, []);
        await step(page, 'why');
        assert.equal(await shown(page, '[data-explain]'), false, 'the answer is not on the page');
        await page.reload();
        await ready(page);
        assert.equal(await shown(page, '[data-explain]'), false);
        await step(page, 'read');
        await page.waitForTimeout(600);
        await page.check('input[value=No]');
        await next(page, 'run');
        await build(page, good);
        // Also beside the question. Changed code is not cleared without asking.
        await step(page, 'read');
        assert.deepEqual(await marks(page), [{No: 'Your guess was right'}, true, ['read', 'run']], 'right after the run');
        await next(page, 'run');
        await next(page, 'why');
        await step(page, 'read');
        assert.deepEqual(await marks(page), [{No: 'Your guess was right'}, true, ['read', 'run', 'why']]);
        await put(page, starter + '// mine\n');
        me.accept = false;
        await page.locator('[data-step=read] [data-again]').click();
        assert.deepEqual(me.asked.splice(0), ['Answer this question again? Your changes to the example will be cleared.']);
        assert.equal(await code(page), starter + '// mine\n');
        me.accept = true;
        // The fix, passed and then done again. The lesson stays done, and no phone keyboard opens.
        await step(page, 'fix');
        const faulty = await code(page);
        await put(page, FIXED(faulty));
        await build(page, good);
        await page.locator('[data-step=fix] [data-again]').click();
        assert.deepEqual(me.asked.splice(0), ['Load the faulty program again and clear your changes to it? The lesson stays done.']);
        assert.equal(await code(page), faulty);
        assert.equal((await state(page)).focus, 'fix');
        assert.equal(await shown(page, '[data-fix-feedback]'), false);
        assert.deepEqual([(await record(page)).done, (await record(page)).fix], [true, faulty]);
        assert.equal(await shown(page, '[data-donebar]'), true);
        // Reset shows only when there is something to reset. The example keeps its changes.
        const reset = page.locator('[data-reset]');
        assert.equal(await reset.isVisible(), false);
        await put(page, faulty + '// x\n');
        assert.equal(await text(page, '[data-reset]'), 'Reset faulty program for lesson 1.2');
        await reset.click();
        assert.deepEqual(me.asked.splice(0), ['Reset the faulty program and clear your changes to it?']);
        assert.equal(await code(page), faulty);
        assert.equal(await reset.isVisible(), false);
        assert.equal((await state(page)).focus, 'fix');
        await step(page, 'read');
        assert.equal(await code(page), starter + '// mine\n');

        // The same lesson in a second tab. Started again in one, the other follows.
        const other = await me.tab();
        await step(other, 'fix');
        await page.bringToFront();
        await page.locator('.lesson-restart button').click();
        assert.equal(me.asked.splice(0).length, 1);
        now = await state(page);
        assert.deepEqual([now.open, now.results, now.focus, now.hash], [['read'], ['', '', '', ''], 'H1', '']);
        assert.equal(await page.evaluate(() => scrollY), 0);
        assert.equal(await code(page), starter);
        assert.match(await page.evaluate(key => localStorage.getItem(key), KEY), /^\{"started":"[^"]+"\}$/);
        assert.equal(await page.evaluate(() => localStorage.getItem('c-foundry:pilot:values-2')), ' {"done":true} ');
        await other.waitForFunction(() => document.querySelector('[data-step] [aria-current=step]').closest('[data-step]').dataset.step === 'read');
        now = await state(other);
        assert.deepEqual([now.open, now.results, now.focus], [['read'], ['', '', '', ''], 'fix'], 'the learner\'s place there is not moved');
        const reason = 'Started again in another tab. Not built yet.';
        assert.equal(await text(other, width === 390 ? '.step-notice' : '[data-status]'), reason);
        assert.equal(await shown(other, width === 390 ? '.step-notice' : '[data-status]'), true, 'the reason is on screen');
        assert.equal(await other.locator('.step-notice').count(), width === 390 ? 1 : 0);
        assert.equal(await code(other), starter);
        // A walk through the steps there writes nothing.
        for (const id of ['fix', 'why', 'read']) await step(other, id);
        assert.match(await other.evaluate(key => localStorage.getItem(key), KEY), /^\{"started":"[^"]+"\}$/);
        // Work in the first tab stays when the learner moves on in the other one.
        await page.bringToFront();
        await step(page, 'fix');
        await put(page, FIXED(faulty));
        await build(page, good);
        const work = await page.evaluate(key => localStorage.getItem(key), KEY);
        await other.waitForFunction(([key, value]) => localStorage.getItem(key) === value, [KEY, work]);
        await other.bringToFront();
        for (const id of ['run', 'fix', 'read']) await step(other, id);
        const both = ({done, fixed, fix}) => [done, fixed, fix];
        assert.deepEqual(both(await record(other)), [true, true, FIXED(faulty)]);
        // The same when that tab has work of its own.
        await other.check('input[value=Yes]');
        await page.bringToFront();
        await put(page, FIXED(faulty) + '// newer\n');
        await other.waitForFunction(key => localStorage.getItem(key).includes('newer'), KEY);
        await other.bringToFront();
        for (const id of ['run', 'fix', 'read']) await step(other, id);
        assert.deepEqual([...both(await record(other)), (await record(other)).choice], [true, false, FIXED(faulty) + '// newer\n', 'Yes'], 'moving on never saves over newer work');
        await other.close();

        // During a build nothing is cleared. The step can change, and the editor follows when the build ends.
        await page.bringToFront();
        await step(page, 'run');
        await page.evaluate(() => { window.hold = true; });
        await build(page, good);
        await page.locator('.lesson-restart button').click({force: true});
        assert.equal(await text(page, '[data-wait]'), 'Wait for the build to finish, then start again. To stop the build, use Code runner at the top of the page.');
        assert.equal(await text(page, '[data-status]'), 'Waiting for Linux and the C compiler…', 'the status line still says what Linux is doing');
        await step(page, 'fix');
        assert.equal(await code(page), starter);
        await page.evaluate(() => { window.hold = false; window.held(); });
        assert.equal(await code(page), FIXED(faulty) + '// newer\n');
        assert.equal(await text(page, '[data-wait]'), '');
        assert.equal((await record(page)).marked, true, 'the run that ended still counts');
        assert.deepEqual(me.asked, []);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
    },

    // One lesson in two tabs: no tab takes away the done mark or writes an older copy
    // over newer work. A tab may miss the message about a change, as on a phone that
    // had put it to sleep, so it looks again before it writes.
    async tabs() {
      const NEWER = 'You changed this program in another tab. This tab now shows the newer version.';
      for (const width of [390, 820]) for (const deaf of [false, true]) {
        const place = `${width} px${deaf ? ', message missed' : ''}`;
        const pair = async (kept = {}) => {
          const me = await learner({width, kept}), old = await me.context.newPage();
          old.on('pageerror', error => me.errors.push(error.message));
          if (deaf) await old.addInitScript(() => addEventListener('storage', event => event.stopImmediatePropagation(), true));
          await old.goto(LESSON);
          await ready(old);
          return {me, old, page: me.page};
        };
        // What one tab wrote reaches the other a moment later.
        const same = async (from, to) => {
          const want = await from.evaluate(key => localStorage.getItem(key), KEY);
          await to.waitForFunction(([key, value]) => localStorage.getItem(key) === value, [KEY, want]);
          await to.bringToFront();
          await rest(to);
        };
        const finish = async page => {
          await page.bringToFront();
          await page.check('input[value=No]');
          await next(page, 'run');
          await build(page, good);
          await step(page, 'fix');
          const faulty = await code(page);
          await put(page, FIXED(faulty));
          await build(page, good);
          await rest(page);
          assert.equal((await record(page)).done, true);
          return faulty;
        };
        // Finished in one, a guess in the other.
        let {me, old, page} = await pair();
        const faulty = await finish(page), fixed = FIXED(faulty);
        await same(page, old);
        if (!deaf) {
          const now = await state(old);
          assert.deepEqual([now.open, now.results], [['read'], ['Your guess: No. It was right.', 'Output ended with: Second', 'Answer', 'Fixed'].map((words, index) => index === 2 ? now.results[2] : words)], place);
          assert.equal(await old.locator('input[value=Yes]').isDisabled(), true, 'the question is answered there too');
        } else await old.check('input[value=Yes]');
        if (deaf) await next(old, 'run');
        else await step(old, 'run');
        let now = await record(old);
        assert.deepEqual([now.done, now.fixed, now.fix, now.choice], [true, true, fixed, deaf ? 'Yes' : 'No'], place);
        await step(old, 'fix');
        assert.equal(await code(old), fixed, place);
        assert.equal(await shown(old, '[data-donebar]'), true, place);
        // And the first tab follows.
        await same(old, page);
        assert.equal(await shown(page, '[data-donebar]'), true, place);
        assert.equal(await code(page), fixed, place);
        // A key in an older copy brings the newer one, and says so.
        await put(page, fixed + '// one\n');
        await same(page, old);
        if (deaf) {
          assert.equal(await code(old), fixed);
          await old.locator('[data-code]').press('Control+End');
          await old.keyboard.type('x');
        }
        assert.equal(await code(old), fixed + '// one\n', place);
        // The goal and the expected output came back above it, and the words are still in view.
        assert.equal(await old.locator('.code-news').evaluateAll((list, words) => list.filter(node => {
          const box = node.getBoundingClientRect();
          return node.textContent === words && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight + 1;
        }).length, NEWER), 1, place + ': said once, in view');
        assert.equal((await record(old)).fix, fixed + '// one\n', place);
        await old.locator('[data-code]').press('Control+End');
        await old.keyboard.type('// two');
        assert.equal((await record(old)).fix, fixed + '// one\n// two', place);
        assert.equal(await old.getByText(NEWER).count(), 0, place + ': it goes with the next key');
        // A tab that was asleep looks when the learner comes back to it.
        await same(old, page);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await put(page, fixed + '// three\n');
        await same(page, old);
        await old.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        assert.equal(await code(old), fixed + '// three\n', place);
        assert.deepEqual(me.errors, []);
        await me.context.close();

        // The example changed in one and the fix in the other: both stay. A reset in one leaves the other's work.
        ({me, old, page} = await pair());
        await step(old, 'fix');
        await old.fill('[data-code]', faulty + '// mine\n');
        await same(old, page);
        const starter = await code(page);
        await put(page, starter + '// mine\n');
        now = await record(page);
        assert.deepEqual([now.code, now.fix], [starter + '// mine\n', faulty + '// mine\n'], place);
        await page.locator('[data-reset]').click();
        now = await record(page);
        assert.deepEqual([now.code, now.fix], [starter, faulty + '// mine\n'], place);
        // During a build the editor stays as it is. A pass of the older copy counts, and the newer copy is kept.
        await same(page, old);
        await old.fill('[data-code]', fixed);
        await same(old, page);
        await step(page, 'fix');
        assert.deepEqual([await code(page), await code(old)], [fixed, fixed], place);
        await old.evaluate(() => { window.hold = true; });
        await build(old, good);
        await page.bringToFront();
        await put(page, fixed + '// newer\n');
        await same(page, old);
        assert.equal(await code(old), fixed, place);
        await old.evaluate(() => { window.hold = false; window.held(); });
        await rest(old);
        now = await record(old);
        assert.deepEqual([now.done, now.fix, await code(old)], [true, fixed + '// newer\n', fixed + '// newer\n'], place);
        assert.deepEqual(me.errors, []);
        await me.context.close();

        // Started again in one, and then finished in the other: the first tab holds nothing newer.
        ({me, old, page} = await pair());
        await finish(page);
        await same(page, old);
        await page.bringToFront();
        await page.locator('.lesson-restart button').click();
        await rest(page);
        await same(page, old);
        await old.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await step(old, 'fix');
        assert.equal(await code(old), faulty, place);
        await old.fill('[data-code]', fixed);
        await build(old, good);
        await rest(old);
        await same(old, page);
        await step(page, 'fix');
        await same(page, old);
        now = await record(old);
        assert.deepEqual([now.done, now.fixed, now.fix], [true, true, fixed], place + ': the work after a restart stays');
        assert.deepEqual([await code(page), await code(old)], [fixed, fixed], place);
        assert.equal(await old.getByText(NEWER).count(), 0, place);

        // A guess in one while the other builds the example: the build's output stays, also on the next visit.
        assert.deepEqual(me.errors, []);
        await me.context.close();
        ({me, old, page} = await pair());
        await next(page, 'run').catch(() => step(page, 'run'));
        await page.evaluate(() => { window.hold = true; });
        await build(page, good);
        await old.bringToFront();
        await old.check('input[value=Yes]');
        await same(old, page);
        await page.evaluate(() => { window.hold = false; window.held(); });
        await rest(page);
        assert.match(await page.textContent('[data-output]'), /^First\nSecond/, place);
        assert.equal((await state(page)).results[1], 'Output ended with: Second', place);
        await page.reload();
        await ready(page);
        assert.match(await page.textContent('[data-output]'), /^First\nSecond/, place);
        assert.equal((await state(page)).results[1], 'Output ended with: Second', place);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }

      // A tab still open on the course as it was before the steps knows no other tab, and writes
      // its own copy: a guess, with no fix and no done mark. The finished lesson here puts them back.
      for (const done of [true, false]) {
        const at = new URL('../../values/lesson-3/', LESSON).href, key = 'c-foundry:pilot:values-3', mine = '// my work\n';
        const me = await learner({at, kept: {[key]: JSON.stringify({form: 2, mode: 'fix', code: null, fix: mine, choice: 'A', marked: true, opened: true, done, step: 'fix',
          ran: '4 1', told: true, fixed: done})}}), {page} = me, live = await me.context.newPage();
        await live.goto(new URL('../../../', LESSON).href);
        assert.equal(await code(page), mine);
        await live.evaluate(([key, value]) => localStorage.setItem(key, value), [key,
          JSON.stringify({form: 2, mode: 'example', code: await page.evaluate(() => document.querySelector('[data-code]').defaultValue), fix: null, choice: 'B', marked: false, opened: false, done: false})]);
        await live.waitForFunction(key => JSON.parse(localStorage.getItem(key)).fix, key);
        const now = await live.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
        assert.deepEqual([now.fix, now.done, now.fixed], [mine, done, done]);
        assert.equal(await live.locator('main [data-chapter=values] [data-state]').textContent(), done ? '1 of 6 done' : '', 'the count on the home page');
        assert.equal(await code(page), mine);
        assert.equal(await page.getByText(NEWER).count(), 0);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
    },

    // A learner who is early in a step, or out of order. The main button does what
    // is needed next, and no text names something that is not there.
    async early() {
      for (const width of [320, 390, 820, 844]) {
        const wide = width >= 768, me = await learner({width}), {page} = me, starter = await code(page);
        const is = async (name, id, button, words) => {
          const where = `${width} px, ${name}`;
          await at(page, id, null);
          assert.equal(await main(page), button, where);
          await named(page, where);
          if (words) assert.equal((await page.locator(`[data-step=${id}] :is(.step-need, .step-wait, [data-fix-goal])`).evaluateAll(list => list.filter(node => node.checkVisibility())
            .map(node => (node.querySelector('p') ?? node).textContent))).join(' | '), words, where);
        };
        const hold = async on => { await page.evaluate(value => { window.hold = value; }, on); };
        const release = async () => { await page.evaluate(() => { window.hold = false; window.held(); }); };
        const go = page.locator('[data-step=why] .step-need button'), back = page.locator('[data-step=run] .step-need button');
        const heard = () => text(page, '[data-announce]');
        const GOAL = await text(page, '[data-fix-goal]');

        // Step 3 first. It leads to the run, and has nothing to explain yet.
        await step(page, 'why');
        await is('step 3 first', 'why', 'Go to step 2: Run the program', 'Run the program first. The explanation comes here when the program ends.');
        for (const part of ['.lesson-try', '[data-explain]', '[data-predict-feedback]']) assert.equal(await shown(page, part), false, part);
        assert.equal(await shown(page, '[data-code]'), wide, 'no code before there is something to explain');
        assert.equal(await shown(page, '[data-next=fix]'), true, 'and nothing is locked');
        await go.click();
        await rest(page);
        await is('step 2 before a run', 'run', 'Build and run', '');
        assert.equal((await state(page)).focus, 'run');
        assert.equal(await inView(page, '[data-build]'), true, `${width}: Build and run is in view`);
        // A tap cannot go past the run by a button that looks like the way on.
        assert.equal(await shown(page, '[data-next=why]'), false);

        // A build that runs.
        await hold(true);
        await build(page, good);
        await is('step 2 during a build', 'run', 'Build and run', '');
        await step(page, 'why');
        await is('step 3 during a build', 'why', 'Go to step 2: See the program run', 'The program has not finished. The explanation comes here when the program ends.');
        assert.equal((await state(page)).results[1], 'Still running');
        await step(page, 'fix');
        await is('step 4 during a build', 'fix', 'Build and run', 'The program to fix comes when this build ends.');
        assert.equal(await shown(page, '[data-code]'), wide, 'the correct program is not shown as the one to fix');
        assert.equal(await shown(page, '.step-how'), false);
        assert.equal(await shown(page, '[data-status]'), true);
        await release();
        assert.notEqual(await code(page), starter);
        await is('step 4 after it', 'fix', 'Build and run', GOAL);
        assert.equal(await shown(page, '[data-code]'), true);
        assert.equal(await heard(), 'The program to fix is in the editor now.');
        // The other way: a check that runs while the learner looks at the example's steps.
        await hold(true);
        await build(page, short);
        await step(page, 'read');
        await is('step 1 during a check', 'read', 'Next: see the result', 'The example comes back when this build ends.');
        assert.equal(await shown(page, '.lesson-question'), false, 'no question about a program that is not there');
        await step(page, 'run');
        await is('step 2 during a check', 'run', 'Next: what happened', 'The example comes back when this build ends.');
        assert.equal((await state(page)).results[3], 'Still running');
        await release();
        assert.equal(await code(page), starter);
        assert.equal(await heard(), 'The example is in the editor now.');
        await is('step 2 after it', 'run', 'Next: what happened', '');

        // Start this lesson again puts each step back to its first state.
        await page.locator('.lesson-restart button').click();
        await rest(page);
        await is('after Start again', 'read', '', '');
        await step(page, 'why');
        await is('step 3 after Start again', 'why', 'Go to step 2: Run the program', 'Run the program first. The explanation comes here when the program ends.');

        // A build that Linux did not finish: the reason is in step 2, and in step 4.
        await hold(true);
        await go.click();
        await rest(page);
        await build(page, {error: 'It did not start.'});
        await step(page, 'why');
        await release();
        await is('step 3 after a stop', 'why', 'Go to step 2: Run the program again', 'The program did not finish. Step 2 says why.');
        assert.equal((await state(page)).results[1], 'The program did not finish');
        const WHY = 'Linux stopped. It did not start. Your code and output are kept. Choose Build and run to try again.';
        await step(page, 'fix');
        await is('step 4 after a stop', 'fix', 'Build and run', GOAL);
        assert.equal(await text(page, '[data-status]'), WHY);
        await step(page, 'why');
        await go.click();
        await rest(page);
        await is('step 2 after a stop', 'run', 'Build and run', '');
        assert.equal(await text(page, '[data-status]'), WHY);
        assert.equal(await inView(page, '[data-status]'), true, where(width, 'the reason is in view'));

        // Code changed before the first run. "As given" is the program that Reset example brings back.
        await step(page, 'read');
        const mine = starter.replace('Second', 'Third');
        await put(page, mine);
        await step(page, 'why');
        await is('step 3 with changed code', 'why', 'Go to step 2: Reset and run', 'The question is about the program as given. You have changed the program.');
        await go.click();
        await rest(page);
        await is('step 2 with changed code', 'run', 'Build and run', 'You have changed the program. The question is about the program as given.');
        assert.equal(await text(page, '[data-step=run] .step-need button'), 'Reset example');
        await build(page, {compile: ok, run: {...ok, out: 'First\nThird\n'}});
        await is('step 2 after a changed run', 'run', 'Reset example', 'Output is from the changed program. The question is about the program as given.');
        // The smallest phone has room for the start of the line about it. The button is right below.
        if (width === 320) assert.ok(await page.locator('[data-step=run] .step-need p').evaluate(node => node.getBoundingClientRect().top + 24 <= innerHeight), where(width, 'the line about Reset example is in view'));
        else assert.equal(await inView(page, '[data-step=run] .step-need button'), true, where(width, 'Reset example is in view'));
        assert.equal(await text(page, '[data-status]'), 'Built and ran the current source.');
        // A build that fails shows the code with its own Reset.
        const list = on => page.evaluate(open => { document.querySelector('[data-step=run] .step-more').open = open; }, on);
        await list(true);
        // Put back by hand, it needs a run and no Reset.
        await put(page, starter);
        await is('the example put back by hand', 'run', 'Build and run');
        await put(page, mine.replace(';', ''));
        await list(false);
        await build(page, unbuilt);
        await is('step 2 after a failed build', 'run', 'Build and run', '');
        assert.equal(await shown(page, '[data-reset]'), true);
        await put(page, mine);
        await build(page, {compile: ok, run: {...ok, out: 'First\nThird\n'}});
        await hold(true);
        await build(page, good);
        await step(page, 'why');
        await is('step 3 while changed code runs', 'why', 'Go to step 2: See the program run', 'The question is about the program as given. You have changed the program.');
        await release();
        await go.click();
        await rest(page);
        await is('back in step 2', 'run', 'Reset example', 'Output is from the changed program. The question is about the program as given.');
        // A reload keeps the changed code, and what the step needs.
        await page.reload();
        await ready(page);
        await is('after a reload', 'run', 'Build and run', 'You have changed the program. The question is about the program as given.');
        me.accept = false;
        await back.click();
        assert.equal(await code(page), mine, 'Reset example asks first');
        me.accept = true;
        await back.click();
        await rest(page);
        assert.equal(me.asked.at(-1), 'Reset this example and clear its saved draft?');
        assert.equal(await code(page), starter);
        await is('step 2 after Reset example', 'run', 'Build and run', '');
        assert.equal(await inView(page, '[data-build]'), true, where(width, 'Build and run is in view after Reset'));

        // The run at last. The result is heard where it is seen, in step 2.
        const place = () => page.locator('[data-build]').evaluate(node => Math.round(node.getBoundingClientRect().top)), stays = await place();
        await build(page, good);
        await rest(page);
        // On a phone on its side the left side makes room for Output. Elsewhere nothing moves.
        // The smallest phone moves up, so that the result and Next are in view too.
        if (width === 320) assert.equal(await inView(page, '[data-build]'), true);
        else if (width !== 844) assert.ok(Math.abs(await place() - stays) <= 1, where(width, 'nothing moves when a program ends'));
        else assert.equal(await inView(page, '[data-build]'), true);
        assert.equal(await inView(page, '[data-step=run] [data-next=why]'), true, where(width, 'and Next is in view'));
        assert.equal(await inView(page, '[data-output]'), true, where(width, 'Output is in view'));
        if (wide) assert.equal(await page.evaluate(() => document.querySelector('[data-output]').getBoundingClientRect().bottom <= document.querySelector('.steps-bench').getBoundingClientRect().bottom), true, where(width, 'Output is inside the left side'));
        assert.match(await heard(), /^Two lines, no third\. /);
        await is('step 2 after the run', 'run', 'Next: what happened', '');
        // Step 1 again, now and after a reload: the program ran, so the way on is not a run.
        await step(page, 'read');
        await is('step 1 after the run', 'read', 'Next: see the result', '');
        await page.reload();
        await ready(page);
        await is('step 1 after the run, on a later visit', 'read', 'Next: see the result', '');
        await next(page, 'run');
        assert.equal(await shown(page, '[data-predict-feedback]'), true);
        await next(page, 'why');
        await is('step 3 after the run', 'why', 'Next: fix a program', '');
        for (const part of ['.lesson-try', '[data-explain]', '[data-code]']) assert.equal(await shown(page, part), true, part);

        // A finished lesson: the next one, also after a reload. Work on the fix again brings the check back.
        await next(page, 'fix');
        const faulty = await code(page);
        await put(page, FIXED(faulty));
        await build(page, good);
        await is('fixed', 'fix', 'Next: 1.3 Printing with printf', GOAL);
        assert.equal((await record(page)).fixed, true);
        // On a later visit nothing says that the program has a fault, also not to a screen reader.
        const goal = () => page.evaluate(() => [document.querySelector('[data-fix-goal]').checkVisibility(),
          document.querySelector('[data-code]').getAttribute('aria-describedby').includes('goal-')]);
        assert.deepEqual(await goal(), [true, true]);
        await page.reload();
        await ready(page);
        await is('a finished lesson', 'fix', 'Next: 1.3 Printing with printf', '');
        assert.deepEqual(await goal(), [false, false]);
        for (const part of ['[data-donebar]', '[data-step=fix] [data-again]']) assert.equal(await shown(page, part), true, part);
        // While the learner types nothing above the code moves. Only the main button changes.
        const line = () => page.locator('[data-code]').evaluate(node => Math.round(node.getBoundingClientRect().top + scrollY)), steady = await line();
        await put(page, faulty + ' ');
        await is('the fix again', 'fix', 'Build and run', '');
        assert.equal(await line(), steady);
        await put(page, FIXED(faulty));
        // Try again brings the fault back, and with it the goal, also after a reload.
        await page.locator('[data-step=fix] [data-again]:visible').click();
        assert.equal(await code(page), faulty);
        await is('Try again', 'fix', 'Build and run', GOAL);
        await page.reload();
        await ready(page);
        await is('a finished lesson with the fault back', 'fix', 'Build and run', GOAL);
        assert.deepEqual(await goal(), [true, true]);
        if (width === 844) {
          // Build and run at the lower edge of the left side: Output still comes into it.
          await page.evaluate(() => {
            const side = document.querySelector('.steps-bench');
            side.scrollTop = 0;
            side.scrollTop = document.querySelector('[data-build]').getBoundingClientRect().bottom - side.getBoundingClientRect().bottom + 8;
          });
          await build(page, short);
          assert.equal(await page.evaluate(() => document.querySelector('[data-output]').getBoundingClientRect().bottom <= document.querySelector('.steps-bench').getBoundingClientRect().bottom), true);
        }
        assert.deepEqual(me.errors, []);
        await me.context.close();

        // On a wide screen Build and run stands beside step 1. It opens no step, and with
        // or without a guess the way on is then what happened, in one tap.
        if (wide) for (const choice of ['', 'No']) {
          const beside = await learner({width});
          if (choice) await beside.page.check(`input[value="${choice}"]`);
          await build(beside.page, good);
          await at(beside.page, 'read', null);
          assert.deepEqual((await state(beside.page)).done, choice ? ['read', 'run'] : ['run']);
          assert.equal(await main(beside.page), 'Next: see the result', where(width, 'run from step 1, guess: ' + choice));
          await next(beside.page, 'run');
          assert.equal(await inView(beside.page, '[data-predict-feedback]'), true);
          await next(beside.page, 'why');
          await at(beside.page, 'why');
          assert.equal(await main(beside.page), 'Next: fix a program');
          assert.deepEqual(beside.errors, []);
          await beside.context.close();
        }

        // The example stopped for time has not shown its answer, so it judges no guess.
        const slow = await learner({width});
        await slow.page.check('input[value=Yes]');
        await next(slow.page, 'run');
        await build(slow.page, {compile: ok, run: {expired: true, status: 124, out: '', err: ''}});
        const undone = await state(slow.page);
        assert.deepEqual([undone.done, undone.results[0]], [[], 'Your guess: Yes']);
        assert.equal(await shown(slow.page, '[data-predict-feedback]'), false);
        await slow.context.close();

        // Straight to step 4: it needs no run before it.
        const other = await learner({width});
        await step(other.page, 'fix');
        assert.equal(await main(other.page), 'Build and run');
        await named(other.page, 'step 4 first');
        assert.equal(await shown(other.page, '[data-code]'), true);
        // A program that never ends: the result says so, not a hint about something else.
        await other.page.fill('[data-code]', '/* never ends */\n');
        await build(other.page, {compile: ok, run: {expired: true, status: 124, out: '', err: ''}});
        assert.equal(await text(other.page, '[data-fix-feedback]'), 'Not fixed yet. Your program did not end, so the page stopped it after 30 seconds. Look for what keeps the program running.');
        await other.context.close();
      }
      // Lesson 1.4: curly quotation marks give errors that its hints would take for another mistake.
      const curly = await learner({at: CHAPTER + 'lesson-4/'});
      await step(curly.page, 'fix');
      const wrong = {compile: {status: 1, err: "main.c:4:12: error: stray '\\342' in program\nmain.c:4:22: error: stray '\\' in program\n"}};
      for (const [from, to, words] of [['"Goodbye\\n);', '\u201cGoodbye\\n\u201d);', /^Not fixed yet\. The program did not build\. main\.c contains curly quotation marks/],
        ['\u201cGoodbye\\n\u201d);', '"Goodbye"\\n); // it\u2019s', /^Not fixed yet\. The \\n is part of the text/]]) {
        const before = await code(curly.page);
        assert.ok(before.includes(from));
        await curly.page.fill('[data-code]', before.replace(from, to));
        await build(curly.page, wrong);
        assert.match(await text(curly.page, '[data-fix-feedback]'), words);
      }
      await curly.context.close();
      // Work that the long form saved, before the question was answered.
      const start = {form: 2, mode: 'example', fix: null, choice: 'Yes', marked: false, opened: false, done: false};
      for (const [name, value, words, button] of [
        ['a guess', {}, 'Run the program first. The explanation comes here when the program ends.', 'Go to step 2: Run the program'],
        ['a changed example', {code: 'int main(void) { return 0; }\n'}, 'The question is about the program as given. You have changed the program.', 'Go to step 2: Reset and run'],
        ['a question asked again', {opened: true}, 'Run the program first. The explanation comes here when the program ends.', 'Go to step 2: Run the program'],
      ]) {
        const me = await learner(), given = await code(me.page);
        await me.context.close();
        const visit = await learner({kept: {[KEY]: JSON.stringify({...start, code: given, ...value})}});
        await step(visit.page, 'why');
        assert.equal(await text(visit.page, '[data-step=why] .step-need p'), words, name);
        assert.equal(await main(visit.page), button, name);
        await visit.context.close();
      }
    },

    // The text above the steps is about the example. In the fix step it is one closed line, which the learner can open.
    async start() {
      const line = '.lesson-start', words = '.intro';
      for (const width of [320, 390, 820, 1280]) {
        const me = await learner({width}), {page} = me, place = word => where(width, word);
        const state = async () => [await shown(page, line), await shown(page, words)];
        assert.deepEqual(await state(), [false, true], place('step 1'));
        for (const id of ['run', 'why']) { await step(page, id); assert.deepEqual(await state(), [false, true], place(id)); }
        await step(page, 'fix');
        assert.deepEqual(await state(), [true, false], place('the fix'));
        assert.equal(await inView(page, '[data-step=fix] .step-title'), true, place('the title of the step is in view'));
        assert.equal(await text(page, line), 'From the start of this lesson');
        assert.ok((await page.locator(line).boundingBox()).height >= 44, place('easy to tap'));
        await page.locator(line).click();
        assert.deepEqual([await page.getAttribute(line, 'aria-expanded'), await state()], ['true', [true, true]], place('opened'));
        // A try in the same step leaves the text as the learner has it.
        await build(page, short);
        await rest(page);
        assert.deepEqual(await state(), [true, true], place('after a try'));
        await step(page, 'read');
        assert.deepEqual(await state(), [false, true], place('back in step 1'));
        await step(page, 'fix');
        assert.deepEqual(await state(), [true, false], place('the fix again'));
        await page.reload();
        await ready(page);
        assert.deepEqual(await state(), [true, false], place('after a reload'));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, place('fits'));
        // The text above the steps closes and opens, and the steps stay where they are on the screen.
        if (width >= 820) for (const id of ['fix', 'read', 'fix', 'read']) {
          await page.evaluate(() => scrollBy({top: document.querySelector('.lesson-form').getBoundingClientRect().top - 8, behavior: 'instant'}));
          await page.waitForTimeout(100);
          const [before, after] = await page.evaluate(id => { const top = () => document.querySelector('.lesson-form').getBoundingClientRect().top, was = top(); document.querySelector(`[data-step=${id}] .step-title button`).click(); return [was, top()]; }, id);
          assert.ok(Math.abs(after - before) < 2, place(`the steps moved from ${before} to ${after} (${id})`));
          await rest(page);
        }
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
    },

    // What the page does not say, and what must not move.
    // After three wrong tries the page offers the answer, and the learner still has to run it.
    async answer() {
      const box = '[data-answer-box]', bad = {compile: ok, run: {...ok, out: 'Something else\n'}};
      const tries = (page, key) => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.tries, key);
      for (const width of [320, 390, 820, 1280]) {
        const me = await learner({width}), {page} = me, place = words => where(width, words);
        await step(page, 'fix');
        const faulty = await code(page), mine = faulty + '// mine\n';
        await put(page, mine);
        // Linux failed, or the compiler ran out of time: that is no try.
        for (const reply of [{error: 'Linux did not respond.'}, {compile: {status: 124, expired: true, err: ''}}]) await build(page, reply);
        assert.equal(await tries(page, KEY), undefined);
        // A build that fails is a try, like a wrong output.
        for (const [count, reply] of [[1, short], [2, {compile: {status: 1, err: 'main.c:9:1: error: something\n'}}]]) {
          await build(page, reply);
          await rest(page);
          assert.equal(await tries(page, KEY), count);
          assert.equal(await shown(page, box), false, place('no answer after ' + count));
        }
        // The count survives a reload.
        await page.reload();
        await ready(page);
        assert.equal(await shown(page, box), false);
        await build(page, bad);
        await rest(page);
        assert.equal(await shown(page, box), true, place('the answer is offered'));
        assert.equal(await inView(page, box + ' > summary'), true, place('in view'));
        assert.equal(await page.locator(box).evaluate(node => node.open), false, 'and is closed');
        const [link, hint, editor] = await Promise.all([box + ' > summary', '[data-fix-feedback]', '.lesson-code'].map(part => page.locator(part).boundingBox()));
        assert.equal(await text(page, box + ' > summary'), 'Show the answer');
        assert.ok(link.y >= hint.y + hint.height && link.y - hint.y - hint.height < 30, place('under the hint'));
        if (width < 820) assert.ok(hint.y >= editor.y + editor.height, place('and both below the code'));
        assert.ok(link.height >= 44 && link.height < 60, place('one line, easy to tap'));
        await page.locator(box + ' > summary').click();
        await rest(page);
        assert.equal(await page.locator(box + ' pre').textContent(), 'printf("Go\\n");\nreturn 0;');
        assert.equal(await inView(page, box), true, place('the whole answer is in view'));
        await at(page, 'fix', null);
        // It changes nothing in the program, and the lesson is not done.
        assert.equal(await code(page), mine);
        assert.equal((await record(page)).done, false);
        // It stays open after another wrong try, and is offered again after a reload.
        await build(page, short);
        await rest(page);
        assert.equal(await page.locator(box).evaluate(node => node.open), true);
        await page.reload();
        await ready(page);
        await rest(page);
        assert.equal(await shown(page, box), true, place('after a reload'));
        assert.equal(await page.locator(box).evaluate(node => node.open), false);
        // Only a right program passes. Then the answer has gone.
        await put(page, FIXED(faulty));
        await build(page, good);
        await rest(page);
        assert.match(await text(page, '[data-fix-feedback]'), /^Fixed\. /);
        assert.equal(await shown(page, box), false);
        assert.equal((await record(page)).done, true);
        await page.reload();
        await ready(page);
        await rest(page);
        assert.equal(await shown(page, box), false, place('a finished step'));
        // The pass cleared the count, and it stays cleared after a reload with an edit that was not built.
        assert.equal(await tries(page, KEY), undefined);
        await put(page, FIXED(faulty) + '// more\n');
        await page.reload();
        await ready(page);
        await rest(page);
        assert.equal(await tries(page, KEY), undefined);
        assert.equal(await shown(page, box), false, place('an edit that was not built'));
        // One wrong try after a pass does not bring the answer at once.
        await build(page, bad);
        await rest(page);
        assert.equal(await tries(page, KEY), 1);
        assert.equal(await shown(page, box), false, place('one wrong try after a pass'));
        await put(page, FIXED(faulty));
        await build(page, good);
        await rest(page);
        // Try again starts the count again, and so does Start this lesson again.
        await page.locator('[data-again]:visible', {hasText: 'Try again with this program'}).click();
        await rest(page);
        assert.equal(await tries(page, KEY), undefined);
        for (let i = 0; i < 3; i += 1) await build(page, bad);
        assert.equal(await shown(page, box), true);
        await page.locator('[data-again]:visible', {hasText: 'Start this lesson again'}).click();
        await step(page, 'fix');
        assert.equal(await shown(page, box), false);
        assert.equal(await tries(page, KEY), undefined);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
      // Two tabs share the count, and a pass in one clears it in the other.
      {
        const me = await learner(), {page} = me, other = await me.context.newPage();
        other.on('pageerror', error => me.errors.push(error.message));
        await other.goto(LESSON);
        await ready(other);
        const front = async tab => { await tab.bringToFront(); await rest(tab); };
        const one = async (tab, words, reply) => {
          await front(tab);
          await tab.fill('[data-code]', words);
          await build(tab, reply);
          await rest(tab);
        };
        await front(page);
        await step(page, 'fix');
        const faulty = await code(page);
        await one(page, faulty + '// one\n', bad);
        await one(page, faulty + '// two\n', bad);
        await front(other);
        await step(other, 'fix');
        await one(other, faulty + '// three\n', bad);
        assert.deepEqual([await tries(other, KEY), await shown(other, box)], [3, true], 'three tries in two tabs');
        await one(page, FIXED(faulty), good);
        await one(other, faulty + '// four\n', bad);
        assert.deepEqual([await tries(other, KEY), await shown(other, box)], [1, false], 'a pass in the other tab');
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
      // Every lesson and both tasks have one, and it fits a phone.
      const names = require('./fix-steps.json').lessons.map(item => item.lesson.match(/^(.*)-(\d+)$/));
      const pages = names.map(([, chapter, n]) => `${chapter}/lesson-${n}/`).concat([...new Set(names.map(name => name[1]))].map(chapter => chapter + '/task/'));
      assert.ok(pages.length >= 12);
      for (const path of pages) for (const width of [320, 390, 1280]) {
        const me = await learner({width, at: root + 'chapters/' + path}), {page} = me, task = path.endsWith('task/');
        // A task whose program asks for input answers only on real Linux (typed-input-real.cjs).
        if (await page.locator('[data-task-inputs]').count()) {
          await me.context.close();
          continue;
        }
        if (task) await ready(page);
        else await step(page, 'fix');
        const given = await code(page);
        for (let i = 0; i < 3; i += 1) {
          assert.equal(await shown(page, box), false, path);
          await build(page, bad);
        }
        await rest(page);
        assert.equal(await shown(page, box), true, path);
        await page.locator(box + ' > summary').click();
        await rest(page);
        assert.ok((await page.locator(box + ' pre').textContent()).length > 5, path);
        assert.equal(await page.locator(box + ' pre').evaluate(node => node.scrollWidth > node.clientWidth), false, `${path}: no line of the answer is cut off at ${width}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${path} at ${width}`);
        assert.equal(await code(page), given, path);
        if (task) {
          await page.reload();
          await ready(page);
          assert.equal(await shown(page, box), true, path + ' after a reload');
          const target = await page.locator('[data-target]').textContent(), other = page.locator('[data-variant-target]');
          await put(page, 'int biscuits = 10;\n');
          await build(page, {compile: ok, run: {...ok, out: target + '\n'}, ...await other.count() ? {variant: {compile: ok, run: {...ok, out: await other.textContent() + '\n'}}} : {}});
          await rest(page);
          const told = () => page.locator('[data-task-feedback]').innerText(), wrong = () => page.locator('[data-task-feedback]').evaluate(node => node.classList.contains('is-wrong'));
          if (await page.locator('[data-target]').count()) assert.match(await told(), /matches the target/, path);
          assert.match(await told(), /^Task done\./, path);
          assert.equal(await wrong(), false, path);
          await page.reload();
          await ready(page);
          assert.match(await told(), /^Task done\./, path + ' still says so after coming back');
          assert.equal(await shown(page, box), false, path + ' done');
          // A change after that is no try.
          for (let i = 0; i < 3; i += 1) await build(page, bad);
          assert.equal(await shown(page, box), false, path + ' done, and changed');
          const [head] = (await told()).split('\n');
          assert.doesNotMatch(head, /Task done|Not finished/, path);
        }
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
    },

    async quiet() {
      const me = await learner(), {page} = me;
      assert.equal(await page.locator('[data-run], [data-fix-load]').count(), 0);
      const words = () => page.evaluate(() => document.querySelector('.lesson-form').innerText);
      for (const noise of [/Not built/, /Draft/, /Run last build/, /Edits are saved/]) assert.doesNotMatch(await words(), noise);
      // Reset has its place beside the name, also on a narrow phone.
      const narrow = await learner({width: 320}), bar = narrow.page.locator('.lesson-code .bar');
      for (const id of ['read', 'fix']) {
        await step(narrow.page, id === 'read' ? 'run' : id);
        await step(narrow.page, id === 'read' ? id : 'read');
        await step(narrow.page, 'fix');
        if (id === 'read') await step(narrow.page, id);
        for (const size of ['100%', '130%', '200%']) {
          await narrow.page.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
          const [height, line] = await bar.evaluate(node => [node.offsetHeight, node.querySelector('label').offsetHeight]);
          assert.ok(height <= Math.max(48, line + 4), `no empty line above the code in ${id} at ${size}: ${height}`);
        }
        await narrow.page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      }
      const layout = () => page.evaluate(() => [...document.querySelectorAll('.lesson-form *')].filter(node => node.getClientRects().length && !node.matches('[data-storage], [data-position]'))
        .map(node => node.getBoundingClientRect()).map(box => [box.top + scrollY, box.height].map(Math.round).join()).join(' '));
      const editor = page.locator('[data-code]'), position = page.locator('[data-position]');
      assert.equal(await position.isVisible(), false);
      const before = await layout();
      await editor.focus();
      assert.equal(await position.isVisible(), true);
      assert.equal(await layout(), before, 'the line and column take no room');
      await page.keyboard.press('Control+End');
      assert.match(await position.textContent(), /^Line \d+, column 1$/);
      // One character changes nothing but its own line, the note and Reset, which has its place.
      await page.keyboard.type(' ');
      assert.equal(await layout(), before, 'the first edit moves nothing');
      assert.equal(await text(page, '[data-storage]'), 'Edits are saved in this browser.');
      await next(page, 'run');
      assert.equal(await text(page, '[data-storage]'), '');
      await step(page, 'read');
      await editor.focus();
      await page.keyboard.type(' ');
      assert.equal(await text(page, '[data-storage]'), '', 'said once in this browser');
      await page.reload();
      await ready(page);
      await editor.focus();
      await page.keyboard.type(' ');
      assert.equal(await text(page, '[data-storage]'), '');
      // A problem with storage shows in every case.
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
      await page.keyboard.type(' ');
      assert.equal(await text(page, '[data-storage]'), 'Browser storage unavailable. Copy your code before leaving.');
      for (const id of ['run', 'why', 'fix', 'read']) {
        await step(page, id);
        assert.equal(await shown(page, '[data-storage]'), true, 'a problem with saving shows in ' + id);
        assert.equal(await page.locator('[data-storage]').evaluate(node => node.checkVisibility()), true, id);
      }
      assert.deepEqual(me.errors, []);
      // With storage blocked the lesson still works.
      const blocked = await learner(), tab = await blocked.context.newPage();
      await tab.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
      await tab.goto(LESSON);
      await ready(tab);
      assert.equal(await text(tab, '[data-status]'), '');
      await step(tab, 'fix');
      await tab.fill('[data-code]', FIXED(await code(tab)));
      await build(tab, good);
      assert.match(await text(tab, '[data-fix-feedback]'), /^Fixed\./);
    },

    // The page glides, unless the device asks for less motion, and large text fits.
    async motion() {
      for (const width of [390, 820]) {
        const me = await learner({width, motion: 'no-preference'}), {page} = me;
        if (width === 820) {
          // On a wide screen that is not tall, a shorter step does not pull the code away.
          await page.setViewportSize({width: 1280, height: 800});
          await build(page, good);
          await step(page, 'why');
          await page.waitForTimeout(900);
          await page.locator('[data-next=fix]').evaluate(node => scrollBy({top: node.getBoundingClientRect().bottom - innerHeight + 40, behavior: 'instant'}));
          await page.waitForTimeout(600);
          const tops = await page.evaluate(() => new Promise(done => {
            const box = document.querySelector('[data-code]'), seen = [box.getBoundingClientRect().top];
            document.querySelector('[data-next=fix]').click();
            const watch = () => { seen.push(box.getBoundingClientRect().top); if (seen.length < 60) requestAnimationFrame(watch); else done(seen); };
            watch();
          }));
          assert.ok(Math.max(...tops) - Math.min(...tops) <= 16, `the code stays where it was: ${tops.map(Math.round)}`);
          // The check changes the text beside the code. The code and Output stay where they are.
          await page.waitForTimeout(600);
          const top = () => page.locator('.steps-bench').evaluate(node => node.getBoundingClientRect().top);
          for (const [source, reply] of [[value => value, short], [FIXED, good]]) {
            const from = await top();
            // By script, because a click by the test's browser may move the page first.
            await page.evaluate(([value, answer]) => {
              const box = document.querySelector('[data-code]');
              box.value = value;
              box.dispatchEvent(new Event('input', {bubbles: true}));
              window.reply = answer;
              document.querySelector('[data-build]').click();
            }, [source(await code(page)), reply]);
            await page.waitForTimeout(1200);
            assert.ok(Math.abs(await top() - from) <= 1, `the left side does not slip when a check ends: ${from} to ${await top()}`);
          }
          await page.setViewportSize({width, height: HEIGHTS[width]});
          await step(page, 'read');
          await page.waitForTimeout(900);
        }
        await page.evaluate(() => { document.querySelector('[data-step=read] [data-next]').scrollIntoView({block: 'end'}); });
        const glides = () => page.evaluate(id => new Promise(done => {
          const seen = [];
          const title = document.querySelector('[data-step=fix] .step-title');
          document.querySelector('[data-step=fix] .step-title button').click();
          const watch = () => { seen.push(title.getBoundingClientRect().top); if (seen.length < 60) requestAnimationFrame(watch); else done(seen); };
          watch();
        }));
        const path = await glides(), jumps = path.slice(1).map((top, i) => Math.abs(top - path[i]));
        const far = Math.abs(path.at(-1) - path[0]);
        if (far > 60) assert.ok(Math.max(...jumps) < far * .8, `${width}: the page glides: ${path.map(Math.round)}`);
        // The page is never left past its end, and does not slide when a step gets shorter.
        for (const id of ['why', 'fix', 'read', 'fix', 'run']) {
          await step(page, id);
          await page.waitForTimeout(600);
          const y = await page.evaluate(() => scrollY);
          await page.waitForTimeout(200);
          assert.equal(await page.evaluate(() => scrollY), y);
          assert.ok(await inView(page, `[data-step=${id}] .step-title button`), `${width}: the title of ${id} is in view`);
        }
        // A glide that goes nowhere, and so never ends for the browser, does not make the next tap wait.
        await step(page, 'read');
        await page.waitForTimeout(600);
        await page.evaluate(() => { window.move = window.scrollBy; window.scrollBy = () => {}; });
        await page.locator('[data-step=fix] .step-title button').evaluate(node => node.scrollIntoView({block: 'end', behavior: 'instant'}));
        await rest(page);
        await page.evaluate(() => { document.querySelector('[data-step=fix] .step-title button').click(); });
        await page.waitForTimeout(650);
        await page.evaluate(() => { document.querySelector('[data-step=read] .step-title button').click(); });
        assert.equal((await state(page)).current, 'read', `${width}: a tap after a glide that did not move`);
        await page.evaluate(() => { window.scrollBy = window.move; });
        await page.waitForTimeout(600);
        // Text at twice its size, as a browser's text setting gives it.
        for (const id of ['read', 'run', 'why', 'fix']) {
          await step(page, id);
          await page.waitForTimeout(600);
          const wrong = await page.evaluate(() => {
            const old = document.documentElement.style.fontSize;
            document.documentElement.style.fontSize = '212%';
            // The shared header is wider than a phone at this size, on every page. The lesson is not.
            const wide = Math.max(...[...document.querySelectorAll('.lesson-form *')].filter(node => node.getClientRects().length && !node.closest('pre, textarea'))
              .map(node => node.getBoundingClientRect().right)) - innerWidth;
            const cut = [...document.querySelectorAll('.lesson-form :is(button, summary, label, p, h3)')]
              .filter(node => node.getClientRects().length && !node.closest('.visually-hidden') && !node.matches('.code-place, .no-reset') && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible').length;
            document.documentElement.style.fontSize = old;
            return {wide, cut};
          });
          assert.ok(wrong.wide <= 0 && wrong.cut === 0, `${width}, ${id} at 200% text: ${JSON.stringify(wrong)}`);
        }
        // A keyboard that makes the window smaller, and then goes: the page stays where it was.
        await step(page, 'why');
        await page.waitForTimeout(600);
        const from = await page.evaluate(() => scrollY), {height} = page.viewportSize();
        await page.setViewportSize({width, height: Math.round(height * .55)});
        await rest(page);
        await page.setViewportSize({width, height});
        await rest(page);
        assert.ok(Math.abs(await page.evaluate(() => scrollY) - from) <= 2, `${width}: no jump when the keyboard closes`);
        await step(page, 'fix');
        await page.waitForTimeout(600);
        // A resize event without a new size changes nothing.
        await page.evaluate(() => scrollTo(0, 0));
        await rest(page);
        const set = () => page.locator('.lesson-form').getAttribute('style');
        const was = await set();
        await page.evaluate(() => visualViewport.dispatchEvent(new Event('resize')));
        assert.equal(await set(), was);
        // The other layout keeps the work, the step and the place of the parts.
        const mine = await code(page) + '// kept\n';
        await put(page, mine);
        await page.setViewportSize({width: width === 390 ? 844 : 390, height: 700});
        await rest(page);
        assert.equal(await code(page), mine);
        await at(page, 'fix', null);
        assert.deepEqual(me.errors, []);
        await me.context.close();
      }
    },

    // Without scripts, and on paper, every step is open and in order.
    async whole() {
      for (const width of [320, 820]) {
        const me = await learner({width, scripts: false}), {page} = me;
        for (const part of ['[data-code]', '.lesson-question', '[data-choices]', '[data-output]', '[data-explain]', '.takeaway', '.lesson-try ol', '[data-fix-goal]', '[data-fix-target]', '[data-fix-source]'])
          assert.equal(await shown(page, part), true, 'without scripts ' + part);
        assert.equal(await page.locator('[data-next], [data-again], .steps-bench').count(), 0);
        await me.context.close();
      }
      for (const width of [390, 820]) {
        const me = await learner({width}), {page} = me;
        await build(page, good).catch(() => {});
        await page.emulateMedia({media: 'print'});
        for (const part of ['[data-code]', '.lesson-question', '[data-output]', '[data-explain]', '.takeaway', '[data-fix-goal]', '[data-fix-target]', '[data-fix-source]'])
          assert.equal(await page.locator(part).first().evaluate(node => node.checkVisibility()), true, 'on paper ' + part);
        assert.equal(await page.locator('[data-next]').first().isVisible(), false);
        assert.equal(await page.locator('.step-need, .step-wait').evaluateAll(list => list.some(node => node.checkVisibility())), false, 'no line for a learner who is early');
        assert.equal(await page.locator('.lesson-try ol').evaluate(node => node.checkVisibility()), true, 'the optional changes are on paper');
        assert.equal(await page.locator('.step-paper').isVisible(), false);
        await page.emulateMedia({media: 'screen'});
        await at(page, 'read', null);
        // From step 4, with the other program in the editor, the question still has the example.
        const starter = await code(page);
        await step(page, 'fix');
        assert.equal(await page.locator('.step-paper').isVisible(), false);
        await page.emulateMedia({media: 'print'});
        assert.equal(await page.locator('[data-step=read] .step-paper').evaluate(node => node.checkVisibility()), true);
        assert.equal(await page.textContent('.step-paper'), starter.trimEnd());
        await me.context.close();
      }
    },
  };

  try {
    const wanted = process.env.ONLY ? process.env.ONLY.split(',') : Object.keys(groups);
    for (const name of wanted) {
      const start = Date.now();
      visited.clear();
      await groups[name]();
      if (['ten', 'fits', 'kept'].includes(name)) assert.ok(visited.size > 0, 'no lesson for ' + name);
      console.log(`PASS steps: ${name} (${Math.round((Date.now() - start) / 1000)} s)`);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
