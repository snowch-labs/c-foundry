// A chapter task's reply to a right program fits a phone's screen, without Linux. The reply names
// the lines that the page typed, so a task with many lines has a tall one (messages.mjs). On real
// Linux tests/typed-input-real.cjs looks at the same box, but only in the slow parts. Here a stand-in
// answers for Linux: the program ends at once, and gives the right turns to the page's own lines.
//
// Usage: ROOT=http://127.0.0.1:8156/c-foundry/ CHROMIUM=... node tests/reply-browser.cjs [LESSON...]
const {chromium} = require('playwright'), assert = require('node:assert/strict');
const ROOT = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
// The page brings the box into view, and its foot then stands at the foot of the screen. Fonts
// differ from computer to computer, so a box this much lower than the screen must be enough.
const VIEW = {width: 390, height: 740}, SPARE = 50;
const {tasks} = require('./typed-steps.json');
const wanted = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
  try {
    const context = await browser.newContext({viewport: VIEW, hasTouch: true, reducedMotion: 'reduce'}), errors = [];
    // The browser asks to save data, so no page starts Linux by itself (linux-line.mjs).
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}});
      try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {}
    });
    const page = await context.newPage(), tight = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const {lesson, solutions} of tasks.filter(task => !wanted.length || wanted.includes(task.lesson))) {
      await page.goto(ROOT + 'chapters/' + lesson.replace(/-task$/, '/task/'));
      await page.waitForFunction(() => document.querySelector('[data-build]')?.getAttribute('aria-disabled') === 'false');
      await page.evaluate(source => {
        const right = JSON.parse(document.querySelector('[data-task-inputs]').textContent), ok = {status: 0, err: ''};
        window.cFoundryCodeRunner.execute = (client, label, data, done) => {
          if (data.task === 'inputs') return done({results: right.map(({turns}) => ({turns, state: 'exit', status: 0, err: ''}))});
          data.built?.({...ok});
          data.heard?.(right[0].turns.join(''), false);
          done({compile: {...ok}, turn: {state: 'exit', status: 0, out: right[0].turns.join('')}});
        };
        const code = document.querySelector('[data-code]');
        code.value = source;
        code.dispatchEvent(new Event('input', {bubbles: true}));
      }, solutions[0]);
      await page.click('[data-build]');
      await page.waitForFunction(() => !document.querySelector('[data-task-feedback]').hidden);
      await page.waitForTimeout(150);
      const box = await page.evaluate(() => {
        const node = document.querySelector('[data-task-feedback]'), {top, bottom, height} = node.getBoundingClientRect();
        return {said: node.textContent, top: Math.round(top), bottom: Math.round(bottom), height: Math.round(height)};
      });
      assert.match(box.said, /^Task done\. /, lesson + ': ' + box.said.slice(0, 200));
      console.log(`${lesson}: ${box.height} px, from ${box.top} to ${box.bottom} of ${VIEW.height}`);
      if (box.top < 0 || box.bottom > VIEW.height + 1 || box.height > VIEW.height - SPARE) tight.push(lesson);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(tight, [], 'The reply is out of view, or has less than ' + SPARE + ' px to spare. Shorten its words, type fewer lines, or keep the lines of Output narrow.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
