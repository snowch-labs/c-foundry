// Step 3 of a lesson shows the output of the learner's own run (pilot.mjs, showYours), on real
// Linux. Three cases, each also after a reload:
//   - a run of the example as given: step 3's block holds that run's output;
//   - a run of a changed example: the block holds the given output, and the line above it says
//     "You changed the example. The given program prints:";
//   - no run yet, the question asked again, or the lesson started again: the block is as the page came.
// A second tab takes in the run, and a record about another example says nothing.
// Lesson 1.1 has an ordinary block. Lesson 1.4 shows a whole message of GCC, and Lesson 14.3 a
// message of the linker with a file name that changes at each build, which the page shows as
// /tmp/ccXXXXXX.o until the learner's own run fills in the real one.
//
// Usage: ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... node tests/your-run-real.cjs
//   ROOT is a served course (tests/serve-runtime.cjs). Needs playwright (NODE_PATH).
const assert = require('node:assert/strict');
const playwright = require('playwright');
const {openStep} = require('./runtime-browser.cjs');
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const WAIT = {timeout: 600_000};
const CHANGED = 'You changed the example. The given program prints:';

async function main() {
  const browser = await playwright.chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
  try {
    // One context, so that a second tab shares the first one's storage.
    const context = await browser.newContext({viewport: {width: 390, height: 844}, reducedMotion: 'reduce', hasTouch: true});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await context.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
    const go = async path => {
      await page.goto(ROOT + 'chapters/' + path + '/');
      await page.waitForSelector('.step-title button');
    };
    // Step 3's block and the line above it, as they stand now.
    const block = (tab = page) => tab.$eval('[data-step-output]', node => ({text: node.textContent, shows: node.dataset.shows ?? '', lead: node.previousElementSibling.textContent}));
    // The same, as the page came.
    const given = () => page.evaluate(async () => {
      const node = new DOMParser().parseFromString(await (await fetch(location.href)).text(), 'text/html').querySelector('article [data-step-output]');
      return {text: node.textContent, shows: '', lead: node.previousElementSibling.textContent};
    });
    const saved = id => page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
    // The whole program, also one of several files (program-tabs.mjs).
    const put = text => page.locator('[data-code]').evaluate((node, text) => {
      node.value = text;
      node.dispatchEvent(new Event('input', {bubbles: true}));
    }, text);
    const example = () => page.locator('[data-code]').evaluate(node => node.defaultValue);
    const build = async ended => {
      await openStep(page, 'article[data-lesson]', 'run');
      await page.click('[data-build]');
      await page.waitForFunction(ended => document.querySelector('[data-build]').getAttribute('aria-disabled') !== 'true' &&
        document.querySelector('[data-status]').textContent.includes(ended), ended, WAIT);
      return page.textContent('[data-output]');
    };
    const reload = async () => {
      await page.reload();
      await page.waitForSelector('.step-title button');
    };
    // A failed build shows the last output above its messages, as "Earlier output:".
    const printed = said => said.replace(/^[\s\S]*?Compiler errors:\n/, '').trimEnd();

    // Lesson 1.1. Before any run the block is as the page came.
    await go('first-program/lesson-1');
    const first = await given();
    assert.deepEqual(await block(), first);
    assert.equal(first.lead, 'The program prints:');
    // A second tab of the same lesson, open before the run.
    const other = await context.newPage();
    other.on('pageerror', error => errors.push(String(error)));
    await other.goto(page.url());
    await other.waitForSelector('.step-title button');
    assert.deepEqual(await block(other), first);
    // A run of the example as given: the block holds what this run printed. So that the test can tell, the
    // block as the page came is made to say something else first.
    await page.$eval('[data-step-output]', node => { node.textContent = 'not from a run'; });
    let said = await build('Built and ran');
    assert.equal(said, first.text);
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: first.lead});
    assert.deepEqual((await saved('first-program-1')).yours.parts, [['out', said]]);
    // The other tab takes in the run when the learner moves to another step there.
    await openStep(other, 'article[data-lesson]', 'why');
    assert.deepEqual(await block(other), {text: said, shows: 'your-run', lead: first.lead});
    await other.close();
    await reload();
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: first.lead});
    // A record about another example says nothing: the block is as the page came.
    const kept = await saved('first-program-1');
    await page.evaluate(([key, record]) => localStorage.setItem(key, JSON.stringify(record)),
      ['c-foundry:pilot:first-program-1', {...kept, yours: {...kept.yours, of: '00000000'}}]);
    await reload();
    assert.deepEqual(await block(), first);
    await page.evaluate(([key, record]) => localStorage.setItem(key, JSON.stringify(record)), ['c-foundry:pilot:first-program-1', kept]);
    await reload();
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: first.lead});
    // A run of a changed example: the output of the program as given, and the line says so.
    const original = await example();
    await put(original.replace('Hello, C!', 'Hello, changed!'));
    said = await build('Built and ran');
    assert.equal(said, 'Hello, changed!');
    assert.deepEqual(await block(), {text: first.text, shows: 'given-changed', lead: CHANGED});
    await openStep(page, 'article[data-lesson]', 'why');
    assert.equal(await page.isVisible('[data-step-output]'), true);
    await reload();
    assert.deepEqual(await block(), {text: first.text, shows: 'given-changed', lead: CHANGED});
    // The example as given again: the learner's run once more.
    await put(original);
    said = await build('Built and ran');
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: first.lead});
    // Try again asks the question again, and the block is as the page came.
    await openStep(page, 'article[data-lesson]', 'run');
    await page.locator('[data-predict-feedback] + .lesson-again [data-again]').click();
    assert.deepEqual(await block(), first);
    assert.equal((await saved('first-program-1')).yours, undefined);
    await reload();
    assert.deepEqual(await block(), first);
    // Start this lesson again, after a run: the block is as the page came, and the record keeps no run.
    said = await build('Built and ran');
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: first.lead});
    await page.locator('.lesson-restart button').click();
    assert.deepEqual(await block(), first);
    assert.equal((await saved('first-program-1'))?.yours, undefined);
    await reload();
    assert.deepEqual(await block(), first);

    // Lesson 1.4: the whole message of GCC, as the page came, is what GCC prints. Line ends may differ in spaces.
    await go('first-program/lesson-4');
    const message = await given();
    said = printed(await build('The build failed, as this lesson planned.'));
    const lines = text => text.split('\n').map(line => line.trimEnd());
    assert.deepEqual(lines(said), lines(message.text));
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: message.lead});
    await put((await example()).replace('printf("Bye\\n")', 'printf("Bye\\n");'));
    await build('Built and ran');
    assert.deepEqual(await block(), {text: message.text, shows: 'given-changed',
      lead: 'You changed the example. Without the semicolon on line 5, GCC prints this message:'});

    // Lesson 14.3: the linker names a file that changes at each build. The page shows a pattern, and after
    // the learner's run the real name, also after a reload.
    await go('several-files/lesson-3');
    const linker = await given();
    assert.match(linker.text, /^\/usr\/bin\/ld: \/tmp\/ccXXXXXX\.o: in function `main':$/m);
    said = printed(await build('The build failed, as this lesson planned.'));
    const name = /\/tmp\/cc[A-Za-z0-9]{6}\.o/.exec(said)?.[0];
    assert.ok(name, said);
    assert.equal(said, linker.text.replace('/tmp/ccXXXXXX.o', name));
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: linker.lead});
    await reload();
    assert.deepEqual(await block(), {text: said, shows: 'your-run', lead: linker.lead});
    // The next build has another name, and step 3 follows it.
    const again = printed(await build('The build failed, as this lesson planned.'));
    assert.notEqual(again, said);
    assert.equal((await block()).text, again);
    assert.deepEqual(errors, []);
    console.log('PASS step 3 from the learner\'s run: Lessons 1.1, 1.4 and 14.3, a run as given, a changed run, Try again, Start this lesson again, a second tab, a record about another example and reloads');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
