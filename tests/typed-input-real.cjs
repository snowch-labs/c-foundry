// Lessons whose program asks for input, through their pages on real Linux. It
// needs runtime-linux v0.2.0-rc.3 or later, so tests/check-browser.sh runs it
// only when runtime.json pins one.
//
// Usage: ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... node tests/typed-input-real.cjs
// COMPILER=tinycc runs them with TinyCC, whose own messages have no hints. LESSON=id runs one.
//   ROOT is a served course (tests/serve-runtime.cjs). Needs playwright (NODE_PATH).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');
const ENGINE = process.env.BROWSER || 'chromium';
const {lessons} = JSON.parse(fs.readFileSync(path.join(__dirname, 'typed-steps.json'), 'utf8'));
const COMPILER = process.env.COMPILER || 'gcc';
const WAIT = {timeout: 240_000};

async function main() {
  const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'} : {});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 740}, reducedMotion: 'reduce', hasTouch: true});
    const errors = [], rest = () => page.waitForTimeout(450);
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(compiler => {
      localStorage.setItem('c-foundry:code-runner-intro:2', '1');
      localStorage.setItem('c-foundry:compiler', compiler);
    }, COMPILER);
    const text = selector => page.textContent(selector), code = () => page.inputValue('[data-code]');
    const step = async id => { await page.click('#step-' + id); await rest(); };
    const waits = () => page.waitForSelector('.program-input.is-waiting', WAIT);
    const ended = () => page.waitForFunction(() => document.querySelector('.program-input').hidden &&
      document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
    // Until the program has answered the line: each answer writes the status line anew.
    const say = async line => {
      await page.evaluate(() => { window.before = document.querySelector('[data-status]').firstChild; });
      await page.fill('.program-row input', line);
      await page.click('.program-enter');
      await page.waitForFunction(() => document.querySelector('[data-status]').firstChild !== window.before, null, WAIT);
    };
    const inView = selector => page.locator(selector).evaluate(node => {
      const box = node.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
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
        await page.goto(`${process.env.ROOT}chapters/${chapter}/lesson-${number}/`);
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
      // Early in step 3: the way back leads to the field.
      await step(3);
      assert.deepEqual(await main(), ['Go to step 2: Type your answer']);
      await page.click('.step-need:not([hidden]) button');
      await rest();
      assert.ok(await inView('.program-enter'));
      // Stop leaves Linux running, and the next run starts anew.
      await page.click('[data-stop]');
      await ended();
      assert.equal(await text('[data-status]'), 'You stopped the program.');
      assert.deepEqual(await main(), ['Build and run']);
      for (const {lines, out} of example) {
        await page.click('[data-build]');
        for (const line of lines) { await waits(); await say(line); }
        await ended();
        const shown = await page.evaluate(() => [...document.querySelector('[data-output]').childNodes]
          .map(node => node.nodeType === 3 ? node.data : '').join(''));
        assert.equal(shown, out, lines.join());
      }
      await rest();
      assert.deepEqual(await main(), ['Next: what happened']);
      // Another step's program stops one that waits, and says so.
      await page.click('[data-build]');
      await waits();
      await step(4);
      assert.match(await text('[data-status]'), /^The program in step 2 was still waiting for you/);

      const faulty = await code(), {lines} = await page.evaluate(() => JSON.parse(document.querySelector('[data-fix-inputs]').textContent)[0]);
      for (const item of [...attempts, ...fixes]) {
        const changed = item.replace.reduce((source, [old, now]) => { assert.ok(source.includes(old)); return source.replace(old, () => now); }, faulty);
        await page.fill('[data-code]', changed);
        await page.click('[data-build]');
        await page.waitForFunction(() => document.querySelector('[data-build]').getAttribute('aria-disabled') === 'true');
        // Until it ends the learner answers whatever it asks.
        for (let turn = 0; ; turn += 1) {
          assert.ok(turn < 8, item.name);
          await page.waitForFunction(() => document.querySelector('.program-input.is-waiting') ||
            document.querySelector('.program-input').hidden && document.querySelector('[data-build]').getAttribute('aria-disabled') === 'false', null, WAIT);
          if (!await page.locator('.program-input.is-waiting').count()) break;
          await say(lines[turn] ?? '1');
        }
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
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exit(1); });
