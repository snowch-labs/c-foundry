// Lessons that run their example in GDB (data-debugger), through their pages on
// real Linux. For each such lesson of the chapter, Build and run in step 2 starts
// GDB, and the check types the commands that the step lists, one at a time. The
// whole transcript must be the one that What happened shows. Then GDB has ended,
// and the guess is marked. In the fix step, Run in GDB runs the program to fix in
// GDB: the check types the commands that the goal lists, and GDB's own output must
// show what the goal speaks of (FIX_SHOWS), and each value that the hint quotes must
// be in the hint and in that output (HINT_QUOTES). That run checks nothing, and a build
// that fails under it is not a try.
// Then Build and run checks the program to fix on its own, without GDB.
// The first start of GDB in a Linux says first that Linux downloads it.
//
// Usage: ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... CHAPTER=find-faults node tests/gdb-real.cjs
//   ROOT is a served course (tests/serve-runtime.cjs). Needs playwright (NODE_PATH).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const CHAPTER = process.env.CHAPTER || 'find-faults';
const WAIT = {timeout: 600_000};
const steps = JSON.parse(fs.readFileSync(path.join(__dirname, 'fix-steps.json'), 'utf8')).lessons;
const gdb = fs.readFileSync(path.join(__dirname, '../site/gdb.mjs'), 'utf8');
const DOWNLOAD = /GDB_DOWNLOAD = '([^']+)'/.exec(gdb)[1];
// A quoted value stands whole: mins=20 does not quote mins=2, and 0x000055... does not quote 0x0.
const quotes = (text, value) => new RegExp('(?<!\\w)' + value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\w)').test(text);
// A hint's statement about where GDB stops. FIX_SHOWS holds GDB to it.
const HINT_SAYS = {'find-faults-6': 'the watchpoint stops in start right after line 5'};
// The values that each fix-step hint quotes. Each must be in the hint and in GDB's live output.
const HINT_QUOTES = {
  'find-faults-3': ['hours=30', 'mins=2', '1800'],
  'find-faults-5': ['0x0'],
  'find-faults-6': ['start'],
};
// For each lesson, what GDB on the program to fix must show: the values that the fix
// step's hint quotes, never an address, which can differ.
const FIX_SHOWS = {
  'find-faults-3': [/^Breakpoint 1, minutes \(hours=30, mins=2\) at main\.c:5$/m, /^\$1 = 1800$/m],
  'find-faults-4': [/^Breakpoint 1, ticket \(age=2\) at main\.c:4$/m, /^6\t        price = 5;$/m, /^10\t    return price;$/m],
  'find-faults-5': [/^Program received signal SIGSEGV, Segmentation fault\.$/m, /in cut_at_space \(name=0x[0-9a-f]+ "Plato"\) at main\.c:7$/m,
    /^#1 .* in main \(\) at main\.c:14$/m, /^\$1 = 0x0$/m],
  'find-faults-6': [/^Hardware watchpoint 2: score$/m, /^Old value = 0\nNew value = 1$/m, /^start \(lives=0x[0-9a-f]+, level=0x[0-9a-f]+\) at main\.c:6$/m],
};

async function main() {
  const browser = await playwright.chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 740}, reducedMotion: 'reduce', hasTouch: true});
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(() => localStorage.setItem('c-foundry:code-runner-intro:2', '1'));
    // Every text of the lesson's status line from now on, as it changes.
    const listen = () => page.evaluate(() => {
      window.said = [];
      const status = document.querySelector('[data-status]');
      new MutationObserver(() => window.said.push(status.textContent)).observe(status, {childList: true, characterData: true, subtree: true});
    });
    const ended = () => page.waitForFunction(() => document.querySelector('.program-input').hidden &&
      document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
    // Addresses on the stack can differ with the environment of the program.
    const lines = text => text.split('\n').map(line => line.replace(/\s+$/, '').replace(/0x7fff[0-9a-f]{8}/g, '0x7fff...')).join('\n').trim();
    // Types each command into GDB, and waits for its answer.
    const type = async commands => {
      for (const command of commands) {
        const before = await page.textContent('[data-output]');
        await page.fill('.program-row input', command);
        await page.click('.program-enter');
        if (command === 'quit') break;
        // GDB has answered once its prompt stands at the end again, after the typed line.
        await page.waitForFunction(({before, command}) => {
          const now = document.querySelector('[data-output]').textContent;
          return document.querySelector('.program-input.is-waiting') && now.length > (before + command + '\n').length && now.endsWith('(gdb) ');
        }, {before, command}, WAIT);
        assert.equal(await page.textContent('.program-waiting'), 'GDB is waiting for a command.', command);
      }
    };
    let first = true, lessons = 0;
    // From lesson to lesson by the page's own links, so that Linux keeps running.
    await page.goto(`${ROOT}chapters/${CHAPTER}/lesson-1/`);
    for (let number = 1; ; number += 1) {
      if (number > 1) {
        const next = page.locator('nav.pager a[rel=next]');
        if (!/lesson-\d+\/$/.test(await next.getAttribute('href'))) break;
        await next.click();
        await page.waitForFunction(number => document.querySelector('article')?.id === 'lesson-' + number, number);
      }
      await page.waitForSelector('.step-title button');
      if (!await page.locator('article[data-debugger]').count()) continue;
      const id = `${CHAPTER}-${number}`;
      await listen();
      await page.click('[data-next=run]');
      await page.waitForTimeout(300);
      // The step names the download before the button.
      assert.match(await page.textContent('[data-step=run] .step-body'), /The first time, this downloads GDB: about 41 MB more\./);
      const commands = (await page.getAttribute('article', 'data-lines')).split(', then ');
      assert.ok((await page.textContent('[data-step=run] .step-body > p')).endsWith(commands.slice(0, -1).join(', ') + ' and quit.'));
      const expected = await page.locator('[data-step=why] pre.output.has-output').first().textContent();
      const started = Date.now();
      await page.click('[data-build]');
      await page.waitForSelector('.program-input.is-waiting', WAIT);
      const ready = (Date.now() - started) / 1000;
      assert.equal(await page.textContent('.program-waiting'), 'GDB is waiting for a command.');
      assert.match(await page.textContent('.program-input label'), /^Your GDB command/);
      assert.equal(await page.textContent('.program-lines'), 'Type ' + commands.join(', then ') + '.');
      const said = await page.evaluate(() => window.said);
      assert.ok(said.some(text => text.includes('Compiling main.c with GCC and -g')), said.join(' | '));
      // Only the first start of GDB in this Linux reads its files from the network.
      assert.equal(said.includes(DOWNLOAD), first, said.join(' | '));
      first = false;
      await type(commands);
      await ended();
      assert.equal(await page.textContent('[data-status]'), 'GDB ended.');
      // DUMP=folder keeps each transcript, for the page's own text.
      if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, id + '.txt'), await page.textContent('[data-output]'));
      // GDB's own words, in order, as What happened shows them.
      assert.equal(lines(await page.textContent('[data-output]')), lines(expected), id);
      // Step 3 now shows this session, not the one that the page came with (pilot.mjs, showYours).
      assert.deepEqual(await page.$eval('[data-step=why] [data-step-output]', node => ({text: node.textContent, shows: node.dataset.shows})),
        {text: (await page.textContent('[data-output]')).trimEnd(), shows: 'your-run'}, id);
      const record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
      assert.equal(record.marked, true, id);
      // In the fix step, the program to fix runs in GDB with the commands that the goal names.
      const step = steps.find(item => item.lesson === id);
      await page.click('#step-4');
      await page.waitForTimeout(300);
      const fixCommands = (await page.getAttribute('article', 'data-fix-lines')).split(', then ');
      assert.equal(fixCommands.at(-1), 'quit', id);
      assert.ok((await page.textContent('[data-fix-goal]')).endsWith('choose Run in GDB and type ' + fixCommands.slice(0, -1).join(', ') + ' and quit. ' +
        'The first start of GDB downloads about 41 MB.'), id);
      assert.equal(await page.isVisible('[data-gdb]'), true, id);
      // A build that fails under Run in GDB is not a try.
      const tries = async () => (await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}'), 'c-foundry:pilot:' + id)).tries ?? 0;
      const faulty = await page.inputValue('[data-code]');
      const triesBefore = await tries();
      await page.fill('[data-code]', faulty + '\nint broken(void) {\n');
      await page.click('[data-gdb]');
      await page.waitForFunction(() => /^Build failed\./.test(document.querySelector('[data-status]').textContent) &&
        document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
      assert.equal(await tries(), triesBefore, id + ': a failed build under Run in GDB counted as a try');
      assert.equal(await page.locator('[data-fix-feedback]').isHidden(), true, id);
      await page.fill('[data-code]', faulty);
      await page.click('[data-gdb]');
      await page.waitForSelector('.program-input.is-waiting', WAIT);
      assert.equal(await page.textContent('.program-lines'), 'Type ' + fixCommands.join(', then ') + '.');
      assert.equal(await page.isVisible('[data-gdb]'), false, id);
      await type(fixCommands);
      await ended();
      assert.equal(await page.textContent('[data-status]'), 'GDB ended. Build and run checks your fix.');
      const session = await page.textContent('[data-output]');
      if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, id + '-fix.txt'), session);
      assert.ok(FIX_SHOWS[id], 'No FIX_SHOWS for ' + id);
      for (const shows of FIX_SHOWS[id]) assert.match(session, shows, id);
      const hint = await page.locator('template[data-hint-general]').evaluate(node => node.content.textContent);
      for (const quote of HINT_QUOTES[id] ?? []) {
        assert.ok(quotes(hint, quote), id + ' hint: ' + quote);
        assert.ok(quotes(session, quote), id + ' GDB: ' + quote);
      }
      if (HINT_SAYS[id]) assert.ok(hint.includes(HINT_SAYS[id]), id + ' hint: ' + HINT_SAYS[id]);
      assert.equal(await tries(), triesBefore, id + ': Run in GDB counted as a try');
      // Each command was typed at a prompt, and GDB answered it.
      for (const command of fixCommands) assert.ok(session.includes('(gdb) ' + command + '\n'), id + ': ' + command);
      // Reading in GDB checks nothing.
      assert.equal(await page.locator('[data-fix-feedback]').isHidden(), true, id);
      // The program to fix runs on its own: no GDB, and the page checks it.
      await page.click('[data-build]');
      await page.waitForFunction(() => !document.querySelector('[data-fix-feedback]').hidden, null, WAIT);
      assert.equal(await page.locator('.program-input').isHidden(), true);
      assert.match(await page.textContent('[data-fix-feedback]'), /^Not fixed yet\. /);
      let fixed = await page.inputValue('[data-code]');
      for (const [old, now] of step.fixes[0].replace) fixed = fixed.replace(old, now);
      await page.fill('[data-code]', fixed);
      await page.click('[data-build]');
      await page.waitForFunction(() => /^Fixed\. /.test(document.querySelector('[data-fix-feedback]').textContent), null, WAIT);
      console.log(`${id}: GDB waited after ${ready.toFixed(1)} s, ${commands.length} commands, transcript as shown, program to fix read in GDB, fix checked without GDB`);
      lessons += 1;
    }
    assert.ok(lessons > 0, 'No lesson with GDB in ' + CHAPTER);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exit(1); });
