const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const {openStep} = require('./runtime-browser.cjs');

// The tabs of a program of several files (site/chapters/program-tabs.mjs, Chapter 14), the
// shared guide's rules CDG-187 and CDG-188: one file at a time in a named tab, a note on how
// many files make the program, the arrow keys, Home and End, a mark on a file with a fault
// that a screen reader hears, and a build message that names the file and line and opens it.
// The runner's replies are made here, so no Linux starts: tests/pilot-real-browser.cjs
// (PART=several-files) builds the same on real Linux. A lesson of one file has no tabs.
(async () => {
  const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM, headless: true});
  const errors = [];
  try {
    const context = await browser.newContext({viewport: {width: 320, height: 640}, hasTouch: true, reducedMotion: 'reduce'});
    await context.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const open = async address => {
      await page.goto(root + address);
      await page.waitForFunction(() => document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
      // The runner answers with window.reply, and keeps what it was asked in window.sent.
      await page.evaluate(() => {
        window.sent = [];
        window.cFoundryCodeRunner.execute = (client, label, data, done) => {
          window.sent.push(data);
          done(structuredClone(window.reply));
        };
      });
    };
    const lesson = page.locator('#lesson-1'), editor = lesson.locator('[data-code]');
    const tabs = lesson.getByRole('tablist', {name: 'Files of the program'});
    const shown = () => editor.evaluate(node => Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').get.call(node));

    // A lesson of one file: no tabs, and the editor's value is its own, as before Chapter 14.
    await open('chapters/files/lesson-1/');
    assert.equal(await page.getByRole('tablist').count(), 0);
    assert.equal(await editor.evaluate(node => Object.getOwnPropertyDescriptor(node, 'value')), undefined);
    assert.equal(await page.locator('.file-tabs, .file-note').count(), 0);
    // It keeps the browser's own Undo.
    const before1 = await editor.inputValue();
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('xyz');
    await page.keyboard.press('Control+z');
    const undone = await editor.inputValue();
    assert.ok(undone.length < (before1 + 'xyz').length && undone.startsWith(before1), 'the browser\'s own Undo');
    console.log('PASS a lesson of one file has no tabs, and its editor is as before');

    // Lesson 14.1: two tabs, named for the files; the label above the editor names the file in view.
    await open('chapters/several-files/lesson-1/');
    const given = await editor.evaluate(node => node.defaultValue);
    assert.ok(given.startsWith('#file main.c\n'));
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['main.c', 'twice.c']);
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'main.c');
    assert.equal(await editor.evaluate(node => node.value), given, 'the value is the whole program');
    assert.ok((await shown()).startsWith('#include <stdio.h>'), 'the editor shows main.c');
    assert.equal(await lesson.locator('.bar label').evaluate(node => node.firstChild.data), 'main.c');
    const note = lesson.locator('.file-note');
    assert.equal(await note.textContent(), 'Two files make one program. Choose a file to see it and change it.');
    assert.equal(await tabs.getAttribute('aria-describedby'), await note.getAttribute('id'));
    const panel = lesson.locator('.editor');
    assert.equal(await panel.getAttribute('role'), 'tabpanel');
    assert.equal(await panel.getAttribute('aria-labelledby'), await tabs.getByRole('tab', {selected: true}).getAttribute('id'));
    // The textarea keeps its own name, from the label, which names the file in view.
    console.log('PASS 14.1: two named tabs, the note, and the editor as the tab panel');

    // The keys: one tab in the Tab order; the arrows, Home and End choose, and the focus follows.
    assert.deepEqual(await tabs.getByRole('tab').evaluateAll(all => all.map(tab => tab.tabIndex)), [0, -1]);
    await tabs.getByRole('tab', {name: 'main.c'}).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'twice.c');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'twice.c');
    // Each file ends in an empty line, as the one file of other lessons does.
    assert.equal(await shown(), 'int twice(int n) {\n    return n * 2;\n}\n');
    assert.equal(await lesson.locator('.bar label').evaluate(node => node.firstChild.data), 'twice.c');
    assert.equal(await lesson.locator('[data-numbers]').textContent(), '1\n2\n3\n4');
    await page.keyboard.press('ArrowRight');
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'main.c', 'the arrows go round');
    await page.keyboard.press('End');
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'twice.c');
    await page.keyboard.press('Home');
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'main.c');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'twice.c');
    console.log('PASS the arrow keys, Home and End choose a file');

    // An edit in one file is part of the program, is saved, and comes back after a reload.
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n// twice');
    const whole = await editor.evaluate(node => node.value);
    assert.ok(whole.startsWith('#file main.c\n#include <stdio.h>'));
    assert.ok(whole.endsWith('}\n\n#file twice.c\nint twice(int n) {\n    return n * 2;\n}\n\n// twice'), whole);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('c-foundry:pilot:several-files-1')));
    assert.equal(saved.code, whole);
    await open('chapters/several-files/lesson-1/');
    assert.equal(await editor.evaluate(node => node.value), whole);
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'main.c');
    console.log('PASS an edit in one file is saved with the whole program');

    // Build and run sends the whole program, with its #file lines, as one text. On a phone,
    // step 2 has Build and run, and the program folds away below Output.
    await openStep(page, '#lesson-1', 'run');
    await lesson.locator('.step-more:has(.lesson-code)').evaluate(fold => { fold.open = false; });
    await page.evaluate(() => { window.reply = {compile: {status: 1, err: "twice.c: In function \u2018twice\u2019:\ntwice.c:2:17: error: expected \u2018;\u2019 before \u2018}\u2019 token\n"}}; });
    await lesson.locator('[data-build]').click();
    assert.equal(await page.evaluate(() => window.sent.at(-1).source), whole);
    // The tab of the file with the error has a mark, which a screen reader hears, and which is not colour alone.
    // The program is folded away below Output now, so its tabs are looked up with the hidden ones.
    const faulty = lesson.getByRole('tab', {name: /^twice\.c ?, has a fault$/, includeHidden: true});
    assert.equal(await faulty.count(), 1);
    assert.equal(await faulty.locator('.file-fault').count(), 1);
    assert.equal(await lesson.getByRole('tab', {name: 'main.c', exact: true, includeHidden: true}).count(), 1);
    // The note under Output names the file and the line, and its button opens the file there.
    const hint = lesson.locator('[data-hint]');
    assert.equal(await hint.isVisible(), true);
    assert.match(await hint.textContent(), /The first error is on line 2 of twice\.c\./);
    await hint.getByRole('button', {name: 'Show line 2 of twice.c'}).click();
    assert.equal(await lesson.locator('.step-more:has(.lesson-code)').evaluate(fold => fold.open), true, 'the folded program opens');
    assert.equal(await tabs.getByRole('tab', {selected: true}).textContent(), 'twice.c, has a fault');
    assert.equal(await page.evaluate(() => document.activeElement.matches('[data-code]')), true);
    assert.equal(await lesson.locator('[data-position]').textContent(), 'Line 2, column 1');
    // The line is in view.
    assert.ok(await editor.evaluate(node => {
      const top = node.getBoundingClientRect().top + parseFloat(getComputedStyle(node).lineHeight);
      return top > 0 && top < innerHeight;
    }));
    // A build that works takes the marks away.
    await page.evaluate(() => { window.reply = {compile: {status: 0, err: ''}, run: {status: 0, err: '', out: '42\n'}}; });
    await lesson.locator('[data-build]').click();
    assert.equal(await tabs.getByRole('tab', {name: /has a fault/}).count(), 0);
    console.log('PASS a build error marks its file, names its line, and opens it there');

    // A line in a file that starts with #file would make a new file: words, and no build.
    const asked = await page.evaluate(() => window.sent.length);
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n#file x.c');
    await lesson.locator('[data-build]').click();
    assert.equal(await page.evaluate(() => window.sent.length), asked);
    assert.match(await lesson.locator('[data-status]').textContent(), /Line \d+ of twice\.c starts with #file\. That line would start a new file, so change it\./);
    console.log('PASS a stray #file line gets words, not a build');

    // Reset brings back both files as given.
    page.once('dialog', dialog => dialog.accept());
    await lesson.locator('[data-reset]').click();
    assert.equal(await editor.evaluate(node => node.value), given);
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['main.c', 'twice.c']);

    // At 320 px nothing is wider than the screen, the tabs are 44 px high or more, and the chosen tab
    // is bold, not only another colour. With text at 200%, the tabs wrap and still fit.
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert.ok(await fits(), 'no sideways scroll at 320 px');
    for (const box of await tabs.getByRole('tab').evaluateAll(all => all.map(tab => tab.getBoundingClientRect().height))) assert.ok(box >= 44, box);
    assert.equal(await tabs.getByRole('tab', {selected: true}).evaluate(tab => getComputedStyle(tab).fontWeight), '700');
    assert.equal(await tabs.getByRole('tab', {selected: false}).evaluate(tab => getComputedStyle(tab).fontWeight), '400');
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    assert.ok(await fits(), 'no sideways scroll at 320 px with text at 200%');
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    console.log('PASS the tabs fit 320 px, are 44 px high, and the chosen one is bold');

    // Lesson 14.2 has three files. Its fix step puts another program of three files in the
    // editor, and its message names main.c.
    await open('chapters/several-files/lesson-2/');
    const two = page.locator('#lesson-2');
    assert.deepEqual(await two.getByRole('tab').allTextContents(), ['main.c', 'twice.h', 'twice.c']);
    assert.equal(await two.locator('.file-note').textContent(), 'Three files make one program. Choose a file to see it and change it.');
    // Without scripts, the files stand in the page one after another, each after its #file line.
    const bare = await browser.newContext({javaScriptEnabled: false, viewport: {width: 320, height: 640}});
    const plain = await bare.newPage();
    await plain.goto(root + 'chapters/several-files/lesson-2/');
    assert.match(await plain.locator('[data-code]').inputValue(), /^#file main\.c\n[^]*\n#file twice\.h\n[^]*\n#file twice\.c\n/);
    assert.equal(await plain.locator('.file-tabs').count(), 0);
    await bare.close();
    console.log('PASS 14.2: three tabs; without scripts the files stand in one text');

    // The tab panel's name follows the chosen tab, and the description of the tablist is the note.
    await two.getByRole('tab', {name: 'twice.h'}).click();
    assert.equal(await two.locator('.editor').getAttribute('aria-labelledby'), await two.getByRole('tab', {name: 'twice.h'}).getAttribute('id'));
    assert.equal(await two.locator('.bar label').evaluate(node => node.textContent), 'twice.h for lesson 14.2');

    // Undo and Redo keep a history for each file, also after another file was in view: the
    // browser's own history goes whenever the editor shows another file.
    const tab2 = name => two.getByRole('tab', {name, exact: true});
    const code2 = two.locator('[data-code]');
    const view = () => code2.evaluate(node => Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').get.call(node));
    const program = await code2.evaluate(node => node.value);
    await tab2('main.c').click();
    const main = await view();
    await code2.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('one');
    await page.keyboard.type(' two');
    assert.equal(await view(), main + 'one two');
    await tab2('twice.h').click();
    const header = await view();
    await code2.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('three');
    await tab2('main.c').click();
    await code2.click();
    await page.keyboard.press('Control+z');
    assert.equal(await view(), main + 'one', 'Undo takes back the last word typed in main.c');
    await page.keyboard.press('Control+z');
    assert.equal(await view(), main, 'and then the first');
    await page.keyboard.press('Control+z');
    assert.equal(await view(), main, 'nothing more to undo');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await view(), main + 'one', 'Redo');
    await page.keyboard.press('Control+y');
    assert.equal(await view(), main + 'one two');
    // The change is part of the program, and is saved, as a change typed is.
    assert.equal(await code2.evaluate(node => node.value), program.replace(main, main + 'one two').replace(header, header + 'three'));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('c-foundry:pilot:several-files-2')).code), await code2.evaluate(node => node.value));
    await tab2('twice.h').click();
    await code2.click();
    await page.keyboard.press('Control+z');
    assert.equal(await view(), header, 'twice.h has its own history');
    await page.keyboard.press('Control+z');
    assert.equal(await view(), header);
    // Reset puts the program as given back, and its files start without a history.
    page.once('dialog', dialog => dialog.accept());
    await two.locator('[data-reset]').click();
    assert.equal(await code2.evaluate(node => node.value), program);
    await code2.click();
    await page.keyboard.press('Control+z');
    assert.equal(await code2.evaluate(node => node.value), program);
    // A pause ends a step, so a word typed after it is a step of its own.
    await page.keyboard.press('Control+End');
    await page.keyboard.type('ab');
    await page.waitForTimeout(1700);
    await page.keyboard.type('cd');
    await page.keyboard.press('Control+z');
    assert.ok((await view()).endsWith('ab'), 'the pause ended the step');
    await page.keyboard.press('Control+z');
    assert.ok(!(await view()).endsWith('ab'));
    // The page may refuse a step, as it refuses a key typed into an older copy.
    await page.keyboard.type('xy');
    const typed = await view();
    await code2.evaluate(node => node.addEventListener('beforeinput', event => event.preventDefault(), {capture: true, once: true}));
    await page.keyboard.press('Control+z');
    assert.equal(await view(), typed, 'a refused step changes nothing');
    // While the page is busy the editor is read-only, and Undo waits.
    await code2.evaluate(node => { node.readOnly = true; });
    await page.keyboard.press('Control+z');
    assert.equal(await view(), typed);
    await code2.evaluate(node => { node.readOnly = false; });
    await page.keyboard.press('Control+z');
    assert.equal(await view(), typed.slice(0, -2));
    assert.equal(await code2.evaluate(node => node.value), program, 'back to the program as given');
    console.log('PASS Undo and Redo keep a history for each file across a change of tab');

    // On paper every file stands under its name, without its #file line, in place of the editor
    // that shows one file; and so does the fix step's program.
    await tab2('twice.c').click();
    await code2.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('// printed');
    await page.emulateMedia({media: 'print'});
    const listing = two.locator('.lesson-code .program-paper');
    assert.equal(await listing.isVisible(), true);
    assert.equal(await two.locator('.lesson-code .editor').isVisible(), false);
    assert.equal(await two.locator('.lesson-code .file-tabs').isVisible(), false);
    assert.deepEqual(await listing.locator('.file-listing-name').allTextContents(), ['main.c', 'twice.h', 'twice.c']);
    const files2 = (await code2.evaluate(node => node.value)).split(/^#file .*\n/m).slice(1).map(text => text.trimEnd());
    assert.deepEqual(await listing.locator('pre').allTextContents(), files2);
    assert.ok(files2[2].endsWith('// printed'), 'the listing has the change');
    const printed = () => page.evaluate(() => document.body.innerText);
    assert.ok(!(await printed()).includes('#file'), 'no #file line on paper');
    await page.emulateMedia({media: 'screen'});
    assert.equal(await listing.isVisible(), false);
    await openStep(page, '#lesson-2', 'fix');
    await page.emulateMedia({media: 'print'});
    const fixPaper = two.locator('.fix-paper');
    assert.equal(await fixPaper.isVisible(), true);
    assert.equal(await two.locator('[data-fix-source]').isVisible(), false);
    const faulty2 = await two.locator('[data-fix-source]').textContent();
    assert.deepEqual(await fixPaper.locator('.file-listing-name').allTextContents(), [...faulty2.matchAll(/^#file (.*)$/gm)].map(found => found[1]));
    assert.ok(!(await printed()).includes('#file'), 'no #file line on paper in the fix step');
    await page.emulateMedia({media: 'screen'});
    assert.equal(await fixPaper.isVisible(), false);
    console.log('PASS on paper each file stands under its name, without #file lines');
    assert.deepEqual(errors, []);
    console.log('PASS file-tabs-browser');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
