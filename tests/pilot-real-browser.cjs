const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const {edits} = require('./try-it-edits.json');
const steps = require('./fix-steps.json').lessons;
const {openStep} = require('./runtime-browser.cjs');

// PART=values: what only that chapter has. PART=shared: the rest. Without it: everything.
const PART = process.env.PART || 'all';

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  // The pinned runtime's version folder, on the same origin (runtime.json).
  const runtimeRoot = new URL('/runtime-linux/', root).href;
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true, reducedMotion:'reduce'});
    // The first-start introduction has its own test (tests/document-browser.cjs).
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
    const errors = [];
    let failRuntime = false;
    page.on('pageerror', error => errors.push(error.message));
    // On the context, so the runtime's service worker requests are routed too.
    await page.context().route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(runtimeRoot)) {
        if (failRuntime) return route.abort();
        return route.continue();
      }
      if (url.startsWith(root) || url.startsWith('blob:')) return route.continue();
      errors.push('Unexpected request ' + url);
      return route.abort();
    });
    // Each lesson has its own page. A link to another lesson swaps the page in
    // the same document, so Linux keeps running.
    let chapter = 'first-program';
    const open = async (id, name = chapter) => {
      chapter = name;
      const selector = `article#${id}[data-lesson^="${name}-"]`;
      if (await page.locator(selector).count()) return;
      await arrive(id, name);
      // A lesson shows its program and Build and run together in Run it. A task has no steps.
      await openStep(page, selector, 'run');
    };
    const step = (id, name) => openStep(page, '#' + id, name);
    const arrive = async (id, name) => {
      const selector = `article#${id}[data-lesson^="${name}-"]`;
      await page.evaluate(href => {
        const link = Object.assign(document.createElement('a'), {href});
        document.body.append(link);
        link.click();
        link.remove();
      }, root + 'chapters/' + name + '/' + (id === 'chapter-task' ? 'task' : id) + '/');
      await page.locator(selector).waitFor();
    };
    const fill = async (id, text) => {
      await open(id);
      // A program of several files is one text with #file lines. The editor shows one file at a
      // time, so the whole text goes in through its value, as saved work does (program-tabs.mjs).
      if (await page.locator(`#${id}[data-files]`).count())
        await page.locator(`#${id} [data-code]`).evaluate((node, text) => {
          node.value = text;
          node.dispatchEvent(new Event('input', {bubbles: true}));
        }, text);
      else await page.fill(`#${id} [data-code]`, text);
    };
    const code = async id => {
      await open(id);
      // In the page's own world, where a program of several files has its value (program-tabs.mjs).
      return page.locator(`#${id} [data-code]`).evaluate(node => node.value);
    };
    // How the first-start introduction says that the last build ended.
    const ended = () => page.evaluate(() => window.cFoundryCodeRunner.outcome);
    const wait = async (id, text) => {
      await page.waitForFunction(({id, text}) => {
        const article = document.getElementById(id);
        return article.querySelector('[data-build]').getAttribute('aria-disabled') !== 'true' && (article.querySelector('[data-status]').textContent + ' ' + (article.querySelector('[data-task-feedback]:not([hidden])')?.textContent ?? '')).includes(text);
      }, {id, text}, {timeout:370000}).catch(async error => {
        // A build that ended another way waits here the whole time: say how it ended.
        const status = await page.textContent(`#${id} [data-status]`).catch(() => 'unknown');
        throw new Error(`Waited for "${text}" in #${id}. Its status: ${status}`, {cause: error});
      });
    };
    const build = async (id, expected) => {
      await open(id);
      await page.locator(`#${id} [data-build]`).click();
      await wait(id, expected);
    };
    const output = async id => {
      await open(id);
      return page.textContent(`#${id} [data-output]`);
    };
    const runner = () => page.evaluate(() => ({state: window.cFoundryCodeRunner.state, boots: window.cFoundryCodeRunner.boots}));
    const badge = () => page.locator('#code-runner-open').getAttribute('data-runner-availability');
    // Free memory in the header's Code runner panel stops Linux, as Stop Linux did.
    const free = async () => {
      await page.locator('#code-runner-open').click();
      await page.locator('[data-runner-free]').click();
      await page.keyboard.press('Escape');
      assert.equal((await runner()).state, 'stopped');
    };
    // A start failure opens the recovery dialog. Stay on lesson closes it.
    const stay = async () => {
      await page.locator('#runtime-recovery-dialog').waitFor({state: 'visible'});
      await page.locator('[data-runtime-stay]').click();
    };
    // Every Try it edit in tests/try-it-edits.json, built through its lesson in the guest.
    const tryEdits = async chapter => {
      for (const edit of edits.filter(item => item.lesson.startsWith(chapter + '-'))) {
        const id = edit.lesson.endsWith('-task') ? 'chapter-task' : 'lesson-' + edit.lesson.split('-').pop();
        await open(id, chapter);
        // Start from the unchanged example, whatever draft the browser kept.
        const original = await page.locator(`#${id} [data-code]`).evaluate(node => node.defaultValue);
        let code = original;
        for (const [from, to] of edit.replace) {
          assert.equal(code.split(from).length, 2, from);
          code = code.replace(from, to);
        }
        await fill(id, code);
        await build(id, edit.status ? 'Program exited with status ' + edit.status + '.' : 'Built and ran');
        assert.equal(await ended(), edit.status ? 'program-failed' : 'done');
        const shown = await output(id);
        // Lesson 8.7 is about a warning of GCC, which stands above what the program prints.
        if (edit.warns) assert.ok(shown.includes(edit.warns) && shown.endsWith('\n\n' + edit.output), shown);
        else assert.equal(shown, edit.output, edit.lesson);
        await fill(id, original);
      }
    };
    const boots = () => page.evaluate(() => [window.cFoundryCodeRunner.state, window.cFoundryCodeRunner.boots].join());
    // Step 3's block as the page came, whole, must be what the example printed in the guest. After the run the
    // block holds that run's own output (pilot.mjs, showYours). XXXXXX stands for the six characters of a
    // file name that change at each build (Lesson 14.3).
    const stepThree = async (id, said) => {
      const given = await page.evaluate(async () => new DOMParser().parseFromString(await (await fetch(location.href)).text(), 'text/html')
        .querySelector('article [data-step-output]')?.textContent ?? null);
      if (given === null) return;
      // A failed build shows the last output above its messages, as "Earlier output:".
      const printed = said.replace(/^[\s\S]*?(?:Compiler|TinyCC) errors:\n/, '').replace(/^(?:Compiler|TinyCC) warnings:\n[\s\S]*?\n\n/, '').trimEnd();
      const lines = text => text.trimEnd().split('\n').map(line => line.trimEnd());
      const pattern = line => new RegExp('^' + line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/XXXXXX/g, '[A-Za-z0-9]{6}') + '$');
      assert.ok(lines(given).length === lines(printed).length && lines(given).every((line, index) => pattern(line).test(lines(printed)[index])),
        `${id}: step 3 shows\n${given}\nbut the example printed\n${printed}`);
      assert.deepEqual(await page.$eval(`#${id} [data-step-output]`, node => ({text: node.textContent, shows: node.dataset.shows})),
        {text: printed, shows: 'your-run'}, id);
    };
    // What only one chapter has, apart from its Try it edits. A new chapter needs its own entry.
    // Each lesson's example prints what tests/fix-steps.json says.
    const starters = async () => {
      for (const step of steps.filter(item => item.lesson.startsWith(chapter + '-'))) {
        const id = 'lesson-' + step.lesson.at(-1);
        // A lesson that runs its example in GDB: tests/gdb-real.cjs types into it.
        await open(id);
        if (await page.locator(`#${id}[data-debugger]`).count()) continue;
        // Lesson 14.3 starts with a program that the linker stops, on purpose.
        if (step.starterBuildFails) {
          await build(id, 'The build failed, as this lesson planned.');
          assert.ok((await output(id)).includes(step.starterBuildFails), id);
          await stepThree(id, await output(id));
          continue;
        }
        await build(id, step.starterStatus ? 'Program exited with status ' + step.starterStatus + (step.starterStatus > 128 ? ':' : '.') : 'Built and ran');
        const said = await output(id);
        // The programs of lessons 7.8 and 8.7 build with a warning, which stands above the program's output.
        assert.ok(step.starterWarns ? said.includes(step.starterWarns) && said.endsWith('\n\n' + (step.starterError || step.starter)) : said === (step.starterError || step.starter), id + ': ' + said);
        await stepThree(id, said);
      }
    };
    const chapters = {
      // Its examples and its task are part of the shared checks below.
      'first-program': async () => {},
      values: async () => {
        for (const [id, expected] of [
          ['lesson-1', '7\n2.5\nA\n1'],
          ['lesson-2', '21 4'],
          ['lesson-3', '3 1'],
          ['lesson-4', '3.5\n3.0'],
          ['lesson-5', '4294967295\n4294967295']
        ]) {
          await build(id, 'Built and ran');
          assert.equal(await output(id), expected);
        }
        const biscuits = '#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n' +
          '    printf("Each child gets %d biscuits.\\n", biscuits / children);\n    printf("%d are left over.\\n", biscuits % children);\n' +
          '    printf("Exact share: %.1f\\n", (double)biscuits / children);\n    return 0;\n}\n';
        await fill('chapter-task', biscuits);
        await build('chapter-task', 'Your output matches the target. The page also ran your program with 14 biscuits, and the numbers were right again.');
        await fill('chapter-task', '#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n' +
          '    printf("Each child gets 2 biscuits.\\n");\n    printf("2 are left over.\\n");\n    printf("Exact share: 2.5\\n");\n    return 0;\n}\n');
        await build('chapter-task', 'But with 14 biscuits, your program did not print the right numbers.');
        await fill('chapter-task', biscuits.replace('= 10;', '= 14;'));
        await build('chapter-task', 'Line 1 of your output differs from the target.');
        assert.equal(await output('chapter-task'), 'Each child gets 3 biscuits.\n2 are left over.\nExact share: 3.5');
        // Starting the task again clears it and leaves Linux running: the next build needs no start.
        const running = await boots();
        assert.match(running, /^ready,/);
        page.once('dialog', dialog => dialog.accept());
        await page.locator('.lesson-restart button').click();
        assert.match(await page.evaluate(() => localStorage.getItem('c-foundry:pilot:values-task')), /^\{"started":"[^"]+"\}$/);
        assert.equal(await boots(), running);
        await build('chapter-task', 'Built and ran');
        assert.equal(await output('chapter-task'), '(no output)');
        assert.equal(await boots(), running);
      },
      // The other lessons and the task ask for input: tests/typed-input-real.cjs.
      'decisions-loops': async () => starters(),
      // The task and lesson 4.6 ask for input: tests/typed-input-real.cjs.
      functions: async () => {
        for (const step of steps.filter(item => item.lesson.startsWith('functions-'))) {
          const id = 'lesson-' + step.lesson.at(-1);
          await build(id, step.starterStatus ? 'Program exited with status ' + step.starterStatus + ':' : 'Built and ran');
          const said = await output(id);
          assert.ok(said === (step.starterError ?? step.starter), id + ': ' + said);
          await stepThree(id, said);
        }
        // Lesson 4.1's faulty program builds, and its warning names the line that does nothing.
        await open('lesson-1', 'functions');
        await step('lesson-1', 'fix');
        await page.locator('#lesson-1 [data-build]').click();
        await page.locator('#lesson-1 [data-fix-feedback]').waitFor();
        assert.match(await page.textContent('#lesson-1 [data-output]'), /main\.c:9:5: warning: statement with no effect/);
      },
      'arrays-text': async () => starters(),
      pointers: async () => starters(),
      'number-limits': async () => starters(),
      'heap-memory': async () => starters(),
      structs: async () => starters(),
      'more-pointers': async () => starters(),
      'bits-bytes': async () => starters(),
      files: async () => {
        await starters();
        // Lesson 13.4's second Try it: a file stays in the lesson's folder between runs and
        // across lessons while Linux runs, and is gone once Linux stops or the page reloads.
        const original = await code('lesson-4');
        const adds = original.replace('fopen("buy.txt", "w")', 'fopen("buy.txt", "a")');
        assert.notEqual(adds, original);
        await fill('lesson-4', adds);
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs\nmilk\neggs');
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs\nmilk\neggs\nmilk\neggs');
        const running = (await runner()).boots;
        await build('lesson-5', 'Built and ran');
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs\n'.repeat(4).trimEnd());
        assert.equal((await runner()).boots, running);
        await free();
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs');
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs\nmilk\neggs');
        // Stop run during a program stops Linux too, and the file goes with it.
        await fill('lesson-4', '#include <unistd.h>\nint main(void) { sleep(25); return 0; }');
        await page.locator('#lesson-4 [data-build]').click();
        await page.waitForFunction(() => /^Running/.test(document.querySelector('#lesson-4 [data-status]').textContent), null, {timeout: 120_000});
        await page.locator('#code-runner-open').click();
        await page.locator('[data-runner-stop]').click();
        await page.waitForFunction(() => /stopped/i.test(document.querySelector('#lesson-4 [data-status]').textContent));
        await page.keyboard.press('Escape');
        await fill('lesson-4', adds);
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs');
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs\nmilk\neggs');
        await page.reload();
        await page.locator('article#lesson-4').waitFor();
        await openStep(page, 'article#lesson-4', 'run');
        await build('lesson-4', 'Built and ran');
        assert.equal(await output('lesson-4'), 'milk\neggs');
        await fill('lesson-4', original);
      },
      'several-files': async () => {
        await starters();
        // The files of an earlier build go: the same function in a file with another name
        // would otherwise be defined twice.
        const original = await code('lesson-1');
        const renamed = original.replace('#file twice.c', '#file double.c');
        assert.notEqual(renamed, original);
        await fill('lesson-1', renamed);
        await build('lesson-1', 'Built and ran');
        assert.equal(await output('lesson-1'), '42');
        // A compiler error names its file and line. Its tab gets a mark, and a button opens the file there.
        await fill('lesson-1', original.replace('return n * 2;', 'return n * 2'));
        await build('lesson-1', 'Build failed. Fix the first error and build again.');
        assert.match(await output('lesson-1'), /twice\.c:2:\d+: error: expected ';'/);
        const hint = page.locator('#lesson-1 [data-hint]');
        assert.match(await hint.textContent(), /The first error is on line 2 of twice\.c\./);
        assert.equal(await page.locator('#lesson-1').getByRole('tab', {name: /^twice\.c ?, has a fault$/}).count(), 1);
        await hint.getByRole('button', {name: 'Show line 2 of twice.c'}).click();
        assert.equal(await page.locator('#lesson-1').getByRole('tab', {selected: true}).textContent(), 'twice.c, has a fault');
        assert.equal(await page.textContent('#lesson-1 [data-position]'), 'Line 2, column 1');
        assert.ok(await page.locator('#lesson-1 [data-code]').evaluate(node => node === document.activeElement));
        await fill('lesson-1', original);
        await build('lesson-1', 'Built and ran');
        assert.equal(await page.locator('#lesson-1').getByRole('tab', {name: /has a fault/}).count(), 0);
        // The linker's message has no line: its words name the function and the file that calls it.
        await build('lesson-3', 'The build failed, as this lesson planned.');
        assert.match(await page.textContent('#lesson-3 [data-hint]'), /^The linker found no definition of area in any file\. main\.c uses it\. The linker names no line\.$/);
      },
      'find-faults': async () => starters(),
      'counting-work': async () => starters(),
      'searching': async () => starters(),
      'recursion': async () => starters(),
      'sorting': async () => starters(),
      'strategies': async () => starters(),
      'lists': async () => starters(),
      'stacks-queues': async () => starters(),
      'hash-tables': async () => starters(),
      'search-trees': async () => starters(),
      'heaps': async () => starters(),
      'graphs': async () => starters(),
      'table': async () => starters(),
      'parsing': async () => starters(),
      'queries': async () => starters(),
      'saving': async () => starters(),
      'pages': async () => starters(),
      'index': async () => starters(),
      'query-plans': async () => starters(),
      'recovery': async () => starters(),
      'finish-database': async () => starters(),
      'lanes': async () => starters(),
      'processor-choice': async () => starters(),
      'columns': async () => starters(),
      'row-masks': async () => starters(),
      'column-totals': async () => starters(),
      'bit-packing': async () => starters(),
      'varints': async () => starters(),
      'byte-order': async () => starters(),
      'half-floats': async () => starters(),
      'first-gpu': async () => starters(),
    };
    const chapterChecks = async name => {
      chapter = name;
      await tryEdits(name);
      await chapters[name]();
    };
    if (PART !== 'all' && PART !== 'shared') {
      assert.ok(Object.hasOwn(chapters, PART), 'no checks for chapter ' + PART);
      await page.goto(root + 'chapters/' + PART + '/');
      await page.locator('.lessons').waitFor();
      await chapterChecks(PART);
      assert.deepEqual(errors, []);
      console.log('PASS real runtime-linux, chapter ' + PART + ': every Try it edit, and its own checks');
      return;
    }
    // The runtime cannot be reached: the frame never loads. The lesson's own quiet start
    // fails without a dialog (linux-line.mjs); Build and run tries again and says so.
    failRuntime = true;
    await page.goto(root + 'chapters/first-program/lesson-1/');
    await page.waitForFunction(() => window.cFoundryCodeRunner.failed, null, {timeout: 60_000});
    assert.equal(await page.locator('#runtime-recovery-dialog[open]').count(), 0);
    await step('lesson-1', 'run');
    await page.locator('#lesson-1 [data-build]').click();
    await wait('lesson-1', 'Linux could not');
    await stay();
    assert.equal((await runner()).state, 'stopped');
    assert.equal(await badge(), 'unavailable');
    // The failure is reported in the status line, not as program output.
    assert.equal(await page.textContent('#lesson-1 [data-status]'), 'Linux could not be loaded. ' +
      'Check your connection, then try again. Your code and output are kept.');
    assert.equal(await output('lesson-1'), 'Output appears here after you build and run.');
    // The next click tries again, with no reload, as the status says.
    failRuntime = false;
    // The first run of the unchanged example marks the choice.
    await step('lesson-1', 'read');
    await page.check('#lesson-1 input[value="C"]');
    await step('lesson-1', 'run');
    await build('lesson-1', 'Built and ran');
    assert.equal(await output('lesson-1'), 'Hello, C!');
    const marked = await page.textContent('#lesson-1 [data-predict-result]');
    assert.match(marked, /^You chose C\. Answer: /);
    assert.equal(await page.locator('#lesson-1 [data-stale]').isVisible(), false);
    // An edit marks the output stale once; further typing does not say it again.
    await page.locator('#lesson-1 [data-announce]').evaluate(node => {
      window.statusChanges = 0;
      new MutationObserver(() => { window.statusChanges += 1; }).observe(node, {childList:true, characterData:true, subtree:true});
    });
    await page.locator('#lesson-1 [data-code]').focus();
    await page.keyboard.press('End');
    await page.keyboard.type('// note');
    assert.equal(await page.locator('#lesson-1 [data-stale]').isVisible(), true);
    assert.match(await page.textContent('#lesson-1 [data-announce]'), /changed since this output/);
    assert.equal(await page.evaluate(() => window.statusChanges), 1);
    // A build started from the keyboard keeps focus on its button throughout.
    await page.locator('#lesson-1 [data-build]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#lesson-1 [data-build]').evaluate(button => button === document.activeElement), true);
    await wait('lesson-1', 'Built and ran');
    assert.equal(await page.locator('#lesson-1 [data-build]').evaluate(button => button === document.activeElement), true);
    assert.equal(await page.locator('#lesson-1 [data-stale]').isVisible(), false);
    // The choice was marked once, by the unchanged example. Later builds leave it.
    assert.equal(await page.textContent('#lesson-1 [data-predict-result]'), marked);
    const first = await code('lesson-1');
    const warningSource = first.replace('Hello, C!', 'Hello, Ada!').replace('    return 0;', '    int unused;\n    return 0;');
    await fill('lesson-1', warningSource);
    await build('lesson-1', 'Built and ran');
    const warningOutput = await output('lesson-1');
    assert.match(warningOutput, /Compiler warnings:\n[\s\S]*unused/);
    assert.match(warningOutput, /Hello, Ada!/);
    // Lesson changes keep the same Linux: no new boot.
    const booted = (await runner()).boots;
    const secondOriginal = await code('lesson-2');
    for (const [id, expected] of [
      ['lesson-2', 'First\nSecond'],
      ['lesson-3', 'Count: 3\nProgress: 100%'],
      ['lesson-5', 'Hi!\ncount=4']
    ]) {
      await build(id, 'Built and ran');
      assert.equal(await output(id), expected);
    }
    // Lesson 1.4 starts with a program that does not build, on purpose.
    await build('lesson-4', 'The build failed, as this lesson planned.');
    assert.equal(await ended(), 'build-failed');
    assert.equal((await runner()).boots, booted);
    assert.equal(await badge(), 'ready');
    // The chapter task checks the learner's output against its target.
    const battery = '#include <stdio.h>\n\nint main(void) {\n    printf("Battery: 45%%\\n");\n    printf("Charging\\n");\n    return 0;\n}\n';
    await fill('chapter-task', battery.replace('Charging', 'charging'));
    await build('chapter-task', 'Line 2 of your output differs from the target in capital letters.');
    await fill('chapter-task', battery.replace('Charging\\n', 'Charging\\n\\n'));
    await build('chapter-task', 'Your output has an extra empty line after line 2.');
    await fill('chapter-task', battery.replace('45%%', '45%% '));
    await build('chapter-task', 'Your output matches the target, apart from a space at the end of line 1, which the check ignores.');
    await fill('chapter-task', battery.replace('Charging\\n', 'Charging'));
    await build('chapter-task', 'Your output matches the target, apart from no newline at the end of the last line, which the check ignores.');
    await fill('chapter-task', battery);
    await build('chapter-task', 'Task done. Your output matches the target.');
    await open('lesson-2');
    await page.locator('#lesson-2').evaluate(article => { article.dataset.timeout = '1'; });
    await fill('lesson-2', '#include <stdio.h>\n\nint main(void) {\n    for (;;) {\n    }\n    return 0;\n}\n');
    await page.locator('#lesson-2 [data-build]').click();
    // One build at a time (SE-5): a second Build and run while one runs does nothing.
    await page.waitForFunction(() => window.cFoundryCodeRunner.busy);
    assert.equal(await page.getAttribute('#lesson-2 [data-build]', 'aria-disabled'), 'true');
    await page.locator('#lesson-2 [data-build]').click();
    await wait('lesson-2', 'Program timed out');
    assert.equal(await ended(), 'timed-out');
    assert.match(await output('lesson-2'), /Program timed out/);
    assert.equal(await page.locator('#lesson-2 [data-build]').isEnabled(), true);
    await fill('lesson-2', secondOriginal);
    await build('lesson-2', 'Built and ran');
    assert.equal(await output('lesson-2'), 'First\nSecond');
    // Exit statuses: a return value, and signals in plain words with the number kept.
    for (const [body, expected] of [
      ['    printf("First\\n");\n    return 3;', 'Program exited with status 3.'],
      ['    int *p = 0;\n    *p = 1;\n    return 0;', 'Program exited with status 139: segmentation fault'],
      ['    for (int i = 0; i < 20000; i++) printf("%d\\n", i);\n    return 0;', 'Program exited with status 153: output limit reached']
    ]) {
      await fill('lesson-2', '#include <stdio.h>\n\nint main(void) {\n' + body + '\n}\n');
      await build('lesson-2', expected);
    }
    assert.match(await output('lesson-2'), /\nFile size limit exceeded$/);
    // A file longer than the old 16 KB limit reaches GCC whole, up to the 48 KB limit.
    const padding = '/*' + 'x'.repeat(48800) + '*/\n';
    await fill('lesson-2', '#include <stdio.h>\n\nint main(void) {\n    FILE *f = fopen("main.c", "rb");\n    fseek(f, 0, SEEK_END);\n    printf("%ld\\n", ftell(f));\n    return 0;\n}\n' + padding);
    const sent = (await code('lesson-2')).length + 1;
    await build('lesson-2', 'Built and ran');
    assert.equal(await output('lesson-2'), String(sent));
    // Dense code makes GCC write files larger than main.c (assembly, object file, program).
    // A 47 KB program of printf lines must still build and run.
    let dense = '#include <stdio.h>\n\nint main(void) {\n';
    for (let i = 0; dense.length < 47000; i += 1) dense += '    printf("Line ' + String(i).padStart(5, '0') + ' of a long program.\\n");\n';
    dense += '    return 0;\n}\n';
    await fill('lesson-2', dense);
    await build('lesson-2', 'Built and ran');
    assert.match(await output('lesson-2'), /^Line 00000 of a long program\.\n[\s\S]*\nLine \d{5} of a long program\.$/);
    // Past the compiler's limit the page explains the limit, not an internal compiler error.
    // A string of 500,000 bytes of \1 is quick for GCC to read, and its assembly, \001 for
    // each byte, passes the limit. A table of 300,000 numbers took GCC up to two minutes to
    // read on a busy machine, past the 120 seconds that the page gives a build.
    const rows = ['#define S1 "' + '\\1'.repeat(10) + '"'];
    for (let level = 2; level <= 5; level += 1) rows.push('#define S' + level + ' ' + Array(10).fill('S' + (level - 1)).join(' '));
    await fill('lesson-2', '#include <stdio.h>\n' + rows.join('\n') + '\nstatic const char text[] = S5 S5 S5 S5 S5;\n\nint main(void) {\n    printf("%d\\n", text[7]);\n    return 0;\n}\n');
    await build('lesson-2', 'Build stopped: this program is too large for the compiler on this page.');
    assert.match(await output('lesson-2'), /grew past 1 MB, the limit on this page/);
    assert.doesNotMatch(await output('lesson-2'), /internal compiler error|bug report/);
    // An empty main.c gets a plain hint for the linker's message.
    await fill('lesson-2', '');
    await build('lesson-2', 'Build failed');
    assert.match(await output('lesson-2'), /undefined reference to `main'/);
    assert.match(await page.textContent('#lesson-2 [data-hint]'), /no function called main/);
    // Curly quotes pasted from a document get a plain hint beside GCC's errors.
    await fill('lesson-2', '#include <stdio.h>\n\nint main(void) {\n    printf(\u201cHi\\n\u201d);\n    return 0;\n}\n');
    await build('lesson-2', 'Build failed');
    assert.match(await page.textContent('#lesson-2 [data-hint]'), /curly quotation marks/);
    await fill('lesson-2', secondOriginal);
    await build('lesson-2', 'Built and ran');
    assert.equal(await page.locator('#lesson-2 [data-hint]').isVisible(), false);
    await page.locator('#lesson-2').evaluate(article => { delete article.dataset.timeout; });
    const fourth = await code('lesson-4');
    const fixedFourth = fourth.replace('printf("Bye\\n")\n', 'printf("Bye\\n");\n');
    assert.notEqual(fixedFourth, fourth);
    await fill('lesson-4', fixedFourth);
    await build('lesson-4', 'Built and ran');
    await fill('lesson-4', fourth);
    await build('lesson-4', 'The build failed, as this lesson planned.');
    assert.match(await output('lesson-4'), /Earlier output:[\s\S]*Hello[\s\S]*Compiler errors:[\s\S]*error:/);
    // The lesson quotes GCC's message for this exact edit. It must match the guest, apart from trailing spaces.
    const trim = text => text.split('\n').map(line => line.trimEnd()).join('\n').trim();
    const diagnostic = async id => trim((await output(id)).split('Compiler errors:\n')[1]);
    assert.equal(await diagnostic('lesson-4'), trim(await page.locator('#lesson-4 [data-explain] .code-block').nth(1).textContent()));
    await fill('lesson-4', fixedFourth);
    await build('lesson-4', 'Built and ran');
    assert.equal(await output('lesson-4'), 'Hello\nBye');
    await free();
    assert.match(await page.textContent('#lesson-4 [data-stale]'), /Linux has stopped since this output/);
    // A failed start keeps the last real output. The runtime keeps the files it
    // fetched and could start from them, so they are removed first.
    await page.evaluate(async () => { for (const name of await caches.keys()) await caches.delete(name); });
    failRuntime = true;
    await page.locator('#lesson-4 [data-build]').click();
    await wait('lesson-4', 'Linux could not');
    // A file that did not arrive may come on the next try, so the dialog offers that, and a reload.
    await stay();
    assert.match(await page.textContent('#lesson-4 [data-status]'), /^Linux could not start, because a file it needs did not arrive\. Check your connection, then try again\. Your code and output are kept\.$/);
    assert.equal(await output('lesson-4'), 'Hello\nBye');
    assert.match(await page.textContent('#lesson-4 [data-stale]'), /Linux has stopped since this output/);
    // Start in the header loads the frame again, which fails too. It says why once, with one next step.
    await page.locator('#code-runner-open').click();
    await page.locator('[data-runner-start]').click();
    await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'stopped' && !window.cFoundryCodeRunner.busy);
    assert.equal(await page.evaluate(() => window.cFoundryCodeRunner.reason),
      'Linux could not be loaded. Check your connection, then try again.');
    assert.match(await page.textContent('[data-runner-status]'), /^Linux could not be loaded\. Check your connection, then try again\.$/);
    await stay();
    if (await page.locator('#code-runner-dialog').isVisible()) await page.keyboard.press('Escape');
    failRuntime = false;
    // Fix Lesson 1.1's faulty program, then leave and come back.
    // tests/lesson-form-real.cjs builds every fix and wrong attempt.
    await open('lesson-1');
    await step('lesson-1', 'fix');
    let fixed = await code('lesson-1');
    for (const [from, to] of steps[0].fixes[0].replace) fixed = fixed.replace(from, to);
    await fill('lesson-1', fixed);
    // The result of a check stands with the fix, and the status line is empty.
    await build('lesson-1', '');
    assert.match(await page.textContent('#lesson-1 [data-fix-feedback]'), /^Fixed\. /);
    // The fix and the question can be repeated on the same Linux, and the lesson
    // stays done. tests/repeat-browser.cjs checks every part of this.
    const linux = await boots();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#lesson-1 [data-fix-feedback] ~ .lesson-again [data-again]').click();
    await build('lesson-1', '');
    assert.match(await page.textContent('#lesson-1 [data-fix-feedback]'), /^Not fixed yet\. /);
    assert.equal(await page.locator('#lesson-1 [data-donebar]').isVisible(), true);
    await fill('lesson-1', fixed);
    // The result of a check stands with the fix, and the status line is empty.
    await build('lesson-1', '');
    assert.match(await page.textContent('#lesson-1 [data-fix-feedback]'), /^Fixed\. /);
    await step('lesson-1', 'run');
    // The example was edited above, so this asks first.
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#lesson-1 [data-predict-feedback] + .lesson-again [data-again]').click();
    assert.equal(await page.textContent('#lesson-1 [data-predict-result]'), '');
    // A tap on a choice just after Try again is ignored, as part of a double tap.
    await page.waitForTimeout(600);
    await page.check(`#lesson-1 input[value="${/^You chose (\w)/.exec(marked)[1]}"]`);
    await step('lesson-1', 'run');
    await build('lesson-1', 'Built and ran');
    assert.equal(await page.textContent('#lesson-1 [data-predict-result]'), marked);
    await step('lesson-1', 'fix');
    assert.equal(await code('lesson-1'), fixed);
    assert.equal(await boots(), linux);
    await page.reload();
    assert.equal(page.url(), root + 'chapters/first-program/lesson-1/#step-4');
    await page.locator('#lesson-1 [data-donebar]').waitFor();
    assert.equal(await page.textContent('#lesson-1 [data-predict-result]'), marked);
    await open('lesson-4');
    assert.equal(await output('lesson-4'), 'Hello\nBye');
    assert.equal(await page.textContent('#lesson-4 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update the output.');
    // The chapter task matched its target earlier, so it and Lesson 1.1 are done.
    await page.locator('.place a').click();
    await page.waitForURL(root + 'chapters/first-program/');
    for (const id of ['first-program-1', 'first-program-task'])
      assert.equal(await page.locator(`.lessons .is-done[data-lesson="${id}"]`).isVisible(), true, id);
    assert.deepEqual(await page.locator('.lessons li:not([data-optional]) [data-state]').allTextContents(), ['Done', 'Next', '', '', '', 'Done']);
    if (PART === 'all') for (const name of Object.keys(chapters)) await chapterChecks(name);
    await open('lesson-3', 'first-program');
    const kept = await output('lesson-3');
    await open('chapter-task', 'values');
    // Linux has been ready in this browser and keeps its files, so after the reload above
    // it starts by itself while the learner reads (linux-line.mjs). Free memory stops it,
    // and the course then waits for the learner.
    if ((await runner()).state !== 'stopped') {
      await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'ready', null, {timeout: 120_000});
      await free();
    }
    assert.equal((await runner()).state, 'stopped');
    // Back on Chapter 1 by its link, from Chapter 2's list (on a phone a lesson
    // page leads to its chapter's list): the done marks, the answer and the
    // last output (marked as earlier) are kept.
    await page.locator('.place a').click();
    await page.waitForURL(root + 'chapters/values/');
    await page.locator('.place a').click();
    await page.locator('.home-rows a[href="chapters/first-program/"]').click();
    await page.waitForURL(root + 'chapters/first-program/');
    assert.deepEqual(await page.locator('.lessons li:not([data-optional]) [data-state]').allTextContents(), ['Done', 'Next', '', '', '', 'Done']);
    await open('lesson-3', 'first-program');
    assert.equal(await output('lesson-3'), kept);
    assert.equal(await page.textContent('#lesson-3 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update the output.');
    await open('lesson-1');
    await step('lesson-1', 'fix');
    assert.equal(await page.locator('#lesson-1 [data-donebar]').isVisible(), true);
    assert.deepEqual(errors, []);
    console.log('PASS real runtime-linux: ' + (PART === 'all' ? 'all ten examples, every Try it edit, task variant check' : 'what the chapters share, the examples of Chapter 1') + ', the fix step of lesson 1.1, dense 47 KB code, compiler limit message, no-main hint, checker differences, failed-start retry, failed start keeps output, the marked choice, earlier output and done marks kept across pages, persistent warnings, stale output, focus, one build at a time, chapter task checks, timeout recovery, exit statuses, long files, curly-quote hint, quoted diagnostics and previous output');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
