const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const {edits} = require('./try-it-edits.json');

(async () => {
  const root = process.argv.includes('--hosted') ? 'https://snowch-labs.github.io/c-foundry/' : 'http://127.0.0.1:8156/c-foundry/';
  // The pinned runtime's version folder, on the same origin (runtime.json).
  const runtimeRoot = new URL('/runtime-linux/', root).href;
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true});
    // The first-start introduction has its own test (tests/document-browser.cjs).
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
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
      await page.fill(`#${id} [data-code]`, text);
    };
    const code = async id => {
      await open(id);
      return page.inputValue(`#${id} [data-code]`);
    };
    const wait = async (id, text) => {
      await page.waitForFunction(({id, text}) => {
        const article = document.getElementById(id);
        return article.querySelector('[data-build]').getAttribute('aria-disabled') !== 'true' && article.querySelector('[data-status]').textContent.includes(text);
      }, {id, text}, {timeout:370000});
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
        assert.equal(await output(id), edit.output, edit.lesson);
        await fill(id, original);
      }
    };
    // The runtime cannot be reached: the frame never loads.
    await page.goto(root + 'chapters/first-program/lesson-1/');
    failRuntime = true;
    await page.locator('#lesson-1 [data-build]').click();
    await wait('lesson-1', 'Linux stopped');
    await stay();
    assert.equal((await runner()).state, 'stopped');
    assert.equal(await badge(), 'unavailable');
    // The failure is reported in the status line, not as program output.
    assert.equal(await page.textContent('#lesson-1 [data-status]'), 'Linux stopped. Linux could not be loaded. ' +
      'Check your connection, then reload the page to try again. Your code and output are kept.');
    assert.equal(await output('lesson-1'), 'Waiting for your first build.');
    // A page keeps its one runtime frame, so the learner reloads, as the status says.
    failRuntime = false;
    await page.reload();
    await page.fill('#lesson-1 [data-prediction]', 'Hello, C!');
    await build('lesson-1', 'Built and ran');
    assert.equal(await output('lesson-1'), 'Hello, C!');
    assert.equal(await page.textContent('#lesson-1 [data-predicted]'), 'You predicted: Hello, C!');
    assert.equal(await page.locator('#lesson-1 [data-stale]').isVisible(), false);
    // An edit marks the output stale once; further typing does not rewrite the status.
    await page.locator('#lesson-1 [data-status]').evaluate(node => {
      window.statusChanges = 0;
      new MutationObserver(() => { window.statusChanges += 1; }).observe(node, {childList:true, characterData:true, subtree:true});
    });
    await page.locator('#lesson-1 [data-code]').focus();
    await page.keyboard.press('End');
    await page.keyboard.type('// note');
    assert.equal(await page.locator('#lesson-1 [data-stale]').isVisible(), true);
    assert.match(await page.textContent('#lesson-1 [data-status]'), /changed since this output/);
    assert.equal(await page.evaluate(() => window.statusChanges), 1);
    // A build started from the keyboard keeps focus on its button throughout.
    await page.locator('#lesson-1 [data-build]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#lesson-1 [data-build]').evaluate(button => button === document.activeElement), true);
    await wait('lesson-1', 'Built and ran');
    assert.equal(await page.locator('#lesson-1 [data-build]').evaluate(button => button === document.activeElement), true);
    assert.equal(await page.locator('#lesson-1 [data-stale]').isVisible(), false);
    // The prediction was about the unchanged example, so it is not shown beside other output.
    assert.equal(await page.locator('#lesson-1 [data-predicted]').isVisible(), false);
    const first = await code('lesson-1');
    const warningSource = first.replace('Hello, C!', 'Hello, Ada!').replace('    return 0;', '    int unused;\n    return 0;');
    await fill('lesson-1', warningSource);
    await build('lesson-1', 'Built and ran');
    const warningOutput = await output('lesson-1');
    assert.match(warningOutput, /Compiler warnings:\n[\s\S]*unused/);
    assert.match(warningOutput, /Hello, Ada!/);
    await page.locator('#lesson-1 [data-run]').click();
    await wait('lesson-1', 'Ran the last');
    assert.equal(await output('lesson-1'), warningOutput);
    // Lesson changes keep the same Linux: no new boot.
    const booted = (await runner()).boots;
    const secondOriginal = await code('lesson-2');
    for (const [id, expected] of [
      ['lesson-2', 'First\nSecond'],
      ['lesson-3', 'Count: 3\nProgress: 100%'],
      ['lesson-5', 'Hi!\ncount=4'],
      ['lesson-4', 'Hello']
    ]) {
      await build(id, 'Built and ran');
      assert.equal(await output(id), expected);
    }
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
    await build('chapter-task', 'Built and ran the current source. Your output matches the target.');
    await open('lesson-2');
    await page.locator('#lesson-2').evaluate(article => { article.dataset.timeout = '1'; });
    await fill('lesson-2', '#include <stdio.h>\n\nint main(void) {\n    for (;;) {\n    }\n    return 0;\n}\n');
    await page.locator('#lesson-2 [data-build]').click();
    // One build at a time (SE-5): a second Build and run while one runs does nothing.
    await page.waitForFunction(() => window.cFoundryCodeRunner.busy);
    assert.equal(await page.getAttribute('#lesson-2 [data-build]', 'aria-disabled'), 'true');
    await page.locator('#lesson-2 [data-build]').click();
    await wait('lesson-2', 'Program timed out');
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
    const rows = ['#define R1 1,2,3,4,5,6,7,8,9,10'];
    for (let level = 2; level <= 5; level += 1) rows.push('#define R' + level + ' ' + Array(10).fill('R' + (level - 1)).join(','));
    await fill('lesson-2', '#include <stdio.h>\n' + rows.join('\n') + '\nstatic const int table[] = {R5, R5, R5};\n\nint main(void) {\n    printf("%d\\n", table[7]);\n    return 0;\n}\n');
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
    await fill('lesson-4', fourth.replace(';', ''));
    await build('lesson-4', 'Build failed');
    assert.match(await output('lesson-4'), /Earlier output:[\s\S]*Hello[\s\S]*Compiler errors:[\s\S]*error:/);
    // The lesson quotes GCC's message for this exact edit. It must match the guest, apart from trailing spaces.
    const trim = text => text.split('\n').map(line => line.trimEnd()).join('\n').trim();
    const diagnostic = async id => trim((await output(id)).split('Compiler errors:\n')[1]);
    const quoted = async (id, index) => trim(await page.locator(`#${id} .pilot-snippet`).nth(index).textContent());
    assert.equal(await diagnostic('lesson-4'), await quoted('lesson-4', 1));
    await fill('lesson-4', fourth.replace('\\n");', '\\n);'));
    await build('lesson-4', 'Build failed');
    const messages = (await diagnostic('lesson-4')).match(/^main\.c:\d+:\d+: (warning|error):/gm);
    assert.deepEqual(messages, ['main.c:4:12: warning:', 'main.c:4:12: error:', 'main.c:5:5: error:', 'main.c:5:14: error:']);
    assert.match(await page.textContent('#lesson-4'), /The first two, a warning and an error, both point at 4:12/);
    const quiz = await quoted('lesson-4', 2);
    await fill('lesson-4', '#include <stdio.h>\n\nint main(void) {\n    printf("Score: 90%%\\n")\n    printf("Done\\n");\n    return 0;\n}\n');
    await build('lesson-4', 'Build failed');
    assert.equal(await diagnostic('lesson-4'), quiz);
    await page.locator('#lesson-4 [data-run]').click();
    await wait('lesson-4', 'Ran the last');
    assert.equal(await output('lesson-4'), 'Hello');
    // The last build is older than the editor text, so its output is marked as such.
    assert.match(await page.textContent('#lesson-4 [data-stale]'), /edited main.c since this output/);
    await free();
    assert.equal(await page.locator('[data-run]:enabled').count(), 0);
    assert.match(await page.textContent('#lesson-4 [data-stale]'), /Linux has stopped since this output/);
    // A failed start keeps the last real output.
    failRuntime = true;
    await page.locator('#lesson-4 [data-build]').click();
    await wait('lesson-4', 'Linux stopped');
    await stay();
    assert.equal(await output('lesson-4'), 'Hello');
    assert.match(await page.textContent('#lesson-4 [data-stale]'), /Linux has stopped since this output/);
    failRuntime = false;
    // Answer Lesson 1.1's check, then leave and come back.
    await open('lesson-1');
    const answer = await page.locator('#lesson-1 .pilot-quiz').getAttribute('data-answer');
    await page.check(`#lesson-1 input[value="${answer}"]`);
    await page.locator('#lesson-1 [data-check]').click();
    await page.reload();
    assert.equal(page.url(), root + 'chapters/first-program/lesson-1/');
    assert.equal(await page.isChecked(`#lesson-1 input[value="${answer}"]`), true);
    assert.equal(await page.textContent('#lesson-1 [data-quiz-feedback]'), 'Correct.');
    await open('lesson-4');
    await page.waitForFunction(() => document.querySelector('#lesson-4 [data-status]').textContent === 'Not built on this visit.');
    assert.equal(await output('lesson-4'), 'Hello');
    assert.equal(await page.textContent('#lesson-4 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update it.');
    assert.equal(await page.isDisabled('#lesson-4 [data-run]'), true);
    // The chapter task matched its target earlier, so it and Lesson 1.1 are done.
    await page.locator('.lesson-place a').click();
    await page.waitForURL(root + 'chapters/first-program/');
    for (const id of ['first-program-1', 'first-program-task'])
      assert.equal(await page.locator(`.pilot-contents [data-done="${id}"]`).isVisible(), true, id);
    assert.match(await page.textContent('[data-progress]'), /^You have done 2 of the 6 parts of this chapter\./);
    await tryEdits('first-program');
    const kept = await output('lesson-3');
    chapter = 'values';
    await tryEdits('values');
    // Lesson 2.1 step 3: a double given to %d. GCC warns; the number is not defined by C.
    const types = await code('lesson-1');
    await fill('lesson-1', types.replace('    return 0;', '    printf("%d\\n", distance);\n    return 0;'));
    await build('lesson-1', 'Built and ran');
    assert.match(await output('lesson-1'), /^Compiler warnings:\nmain\.c: In function 'main':\nmain\.c:10:14: warning: format '%d' expects argument of type 'int', but argument 2 has type 'double' \[-Wformat=\][\s\S]*\n7 2\.5 A 1\n-?\d+$/);
    await fill('lesson-1', types);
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
    const biscuits = '#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n' +
      '    printf("Each child gets %d biscuits.\\n", biscuits / children);\n    printf("%d are left over.\\n", biscuits % children);\n' +
      '    printf("Exact share: %.1f\\n", (double)biscuits / children);\n    return 0;\n}\n';
    await fill('chapter-task', biscuits);
    await build('chapter-task', 'Your output matches the target. The page also ran it with 14 biscuits, and it printed the right numbers for that too.');
    await fill('chapter-task', '#include <stdio.h>\n\nint main(void) {\n    int biscuits = 10;\n    int children = 4;\n' +
      '    printf("Each child gets 2 biscuits.\\n");\n    printf("2 are left over.\\n");\n    printf("Exact share: 2.5\\n");\n    return 0;\n}\n');
    await build('chapter-task', 'But with 14 biscuits, your program did not print the right numbers.');
    await fill('chapter-task', biscuits.replace('= 10;', '= 14;'));
    await build('chapter-task', 'Line 1 of your output differs from the target.');
    assert.equal(await output('chapter-task'), 'Each child gets 3 biscuits.\n2 are left over.\nExact share: 3.5');
    // The 2.5 quiz: its lines, built on this page, print the answer it marks correct.
    await open('lesson-5');
    const lines = await page.locator('#lesson-5 .pilot-quiz pre code').textContent();
    const right = await page.locator('#lesson-5 .pilot-quiz').getAttribute('data-answer');
    const label = (await page.locator(`#lesson-5 .pilot-quiz label:has(input[value="${right}"])`).textContent()).trim();
    await fill('lesson-5', '#include <stdio.h>\n\nint main(void) {\n' + lines.split('\n').map(line => '    ' + line).join('\n') + '\n    return 0;\n}\n');
    await build('lesson-5', 'Built and ran');
    assert.equal(await output('lesson-5'), label);
    await free();
    assert.equal(await page.locator('[data-run]:enabled').count(), 0);
    // Back on Chapter 1 by its link, from Chapter 2's list (on a phone a lesson
    // page leads to its chapter's list): the done marks, the answer and the
    // last output (marked as earlier) are kept.
    await page.locator('.lesson-place a').click();
    await page.waitForURL(root + 'chapters/values/');
    await page.locator('.pilot-nav a[href="../first-program/"]').click();
    await page.waitForURL(root + 'chapters/first-program/');
    assert.match(await page.textContent('[data-progress]'), /^You have done 2 of the 6 parts/);
    await open('lesson-3', 'first-program');
    await page.waitForFunction(() => document.querySelector('#lesson-3 [data-status]').textContent === 'Not built on this visit.');
    assert.equal(await output('lesson-3'), kept);
    assert.equal(await page.textContent('#lesson-3 [data-stale]'), 'This output is from an earlier visit. Choose Build and run to update it.');
    await open('lesson-1');
    assert.equal(await page.textContent('#lesson-1 [data-quiz-feedback]'), 'Correct.');
    assert.deepEqual(errors, []);
    console.log('PASS real runtime-linux: all ten examples, every Try it edit, 2.1 mismatch warning, dense 47 KB code, compiler limit message, no-main hint, task variant check, checker differences, failed-start retry, failed start keeps output, answers, earlier output and done marks kept across pages, persistent warnings, stale output, focus, one build at a time, chapter task checks, timeout recovery, exit statuses, long files, curly-quote hint, quoted diagnostics and previous output');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
