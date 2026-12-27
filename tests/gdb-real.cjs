// Lessons that run their example in GDB (data-debugger), through their pages on
// real Linux. For each such lesson of the chapter, Build and run in step 2 starts
// GDB, and the check types the commands that the step lists, one at a time. The
// whole transcript must be the one that What happened shows. Then GDB has ended,
// the guess is marked, and the program to fix runs on its own, without GDB.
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
      assert.match(await page.textContent('[data-step=run] .step-body'), /The first time, Linux first downloads GDB: about 41 MB more\./);
      const commands = (await page.getAttribute('article', 'data-lines')).split(', then ');
      assert.ok((await page.textContent('[data-step=run] .step-body > p')).endsWith(commands.slice(0, -1).join(', ') + ' and quit.'));
      const expected = await page.locator('[data-step=why] pre.output.has-output').first().textContent();
      const started = Date.now();
      await page.click('[data-build]');
      await page.waitForSelector('.program-input.is-waiting', WAIT);
      const ready = (Date.now() - started) / 1000;
      assert.equal(await page.textContent('.program-waiting'), 'GDB is waiting for a command.');
      assert.match(await page.textContent('.program-input label'), /^Your command for GDB/);
      assert.equal(await page.textContent('.program-lines'), 'Type ' + commands.join(', then ') + '.');
      const said = await page.evaluate(() => window.said);
      assert.ok(said.some(text => text.includes('Compiling main.c with GCC and -g')), said.join(' | '));
      // Only the first start of GDB in this Linux reads its files from the network.
      assert.equal(said.includes(DOWNLOAD), first, said.join(' | '));
      first = false;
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
      await ended();
      assert.equal(await page.textContent('[data-status]'), 'GDB ended.');
      // DUMP=folder keeps each transcript, for the page's own text.
      if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, id + '.txt'), await page.textContent('[data-output]'));
      // GDB's own words, in order, as What happened shows them.
      assert.equal(lines(await page.textContent('[data-output]')), lines(expected), id);
      const record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
      assert.equal(record.marked, true, id);
      // The program to fix runs on its own: no GDB, and the page checks it.
      const step = steps.find(item => item.lesson === id);
      await page.click('#step-4');
      await page.waitForTimeout(300);
      await page.click('[data-build]');
      await page.waitForFunction(() => !document.querySelector('[data-fix-feedback]').hidden, null, WAIT);
      assert.equal(await page.locator('.program-input').isHidden(), true);
      assert.match(await page.textContent('[data-fix-feedback]'), /^Not fixed yet\. /);
      let fixed = await page.inputValue('[data-code]');
      for (const [old, now] of step.fixes[0].replace) fixed = fixed.replace(old, now);
      await page.fill('[data-code]', fixed);
      await page.click('[data-build]');
      await page.waitForFunction(() => /^Fixed\. /.test(document.querySelector('[data-fix-feedback]').textContent), null, WAIT);
      console.log(`${id}: GDB waited after ${ready.toFixed(1)} s, ${commands.length} commands, transcript as shown, fix checked without GDB`);
      lessons += 1;
    }
    assert.ok(lessons > 0, 'No lesson with GDB in ' + CHAPTER);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exit(1); });
