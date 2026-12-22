// Each lesson's form in the real pinned runtime (see tests/runtime-browser.cjs).
// For every lesson: the first run of the unchanged example marks the choice
// and shows the walkthrough and Fix this code; the faulty program loads; every
// wrong attempt in tests/fix-steps.json fails with its hint, typed-in answers
// included, which fail the re-run with one value changed; every fix passes,
// sets the done mark, and the home page ticks the lesson. Then the chapter
// tasks from Chapter 3 on: the solutions in tests/task-programs.json pass and
// its wrong programs are refused.
//
// Usage: CHROMIUM=... node tests/lesson-form-real.cjs RUNTIME_ROOT [REPORT.json]
// LESSONS=first-program-2,values-2 runs some lessons only. COMPILER=tinycc
// builds the lessons not marked for GCC with TinyCC. Takes about ten minutes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {checkRelease, serve, build} = require('./runtime-browser.cjs');
const steps = require('./fix-steps.json').lessons;
const {tasks} = require('./task-programs.json');

const flat = text => text.replace(/\s+/g, ' ').trim();
const apply = (code, replace, label) => {
  for (const [from, to] of replace) {
    assert.equal(code.split(from).length, 2, `${label}: the program has ${from} once`);
    code = code.replace(from, to);
  }
  return code;
};

async function main() {
  const [root, reportFile] = process.argv.slice(2);
  if (!root) throw Error('Usage: node tests/lesson-form-real.cjs RUNTIME_ROOT [REPORT.json]');
  checkRelease(path.resolve(root));
  const only = process.env.LESSONS ? process.env.LESSONS.split(',') : null;
  const compiler = process.env.COMPILER || 'gcc';
  const {server, origin} = await serve(path.resolve(root));
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
  const report = [];
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(value => {
      try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); localStorage.setItem('c-foundry:compiler', value); } catch {}
    }, compiler);
    for (const step of steps) {
      const id = step.lesson;
      if (only && !only.includes(id)) continue;
      const [chapter, number] = [id.replace(/-\d+$/, ''), id.split('-').at(-1)];
      const lesson = `#lesson-${number}`;
      const text = async selector => flat(await page.textContent(lesson + ' ' + selector));
      const shown = selector => page.locator(lesson + ' ' + selector).isVisible();
      await page.goto(origin + `/c-foundry/chapters/${chapter}/lesson-${number}/`);
      await page.waitForFunction(selector => document.querySelector(selector + ' [data-build]')?.getAttribute('aria-disabled') === 'false', lesson);
      const usesGcc = await page.locator(lesson).getAttribute('data-compiler') === 'gcc';
      const box = page.locator(lesson + ' [data-predict]');
      const answerText = await box.getAttribute('data-answer-text');
      const guess = await page.locator(lesson + ' [data-guess]').count();
      // A wrong choice, so the feedback shows the answer is given either way.
      const choice = guess ? '5' : await page.locator(lesson + ' input[type=radio]').first().getAttribute('value');
      if (guess) await page.fill(lesson + ' [data-guess]', choice);
      else await page.check(`${lesson} input[value="${choice}"]`);
      assert.equal(await shown('[data-explain]'), false, id);
      assert.equal(await shown('[data-fix]'), false, id);

      // The first run of the unchanged example marks the choice.
      const first = await build(page, lesson);
      report.push({lesson: id, case: 'first run', compiler: usesGcc ? 'gcc' : compiler, ...first});
      if ('starterBuildFails' in step) {
        assert.match(first.status, /^Build failed/, id);
        assert.ok((await page.textContent(lesson + ' [data-output]')).includes(step.starterBuildFails) || compiler !== 'gcc', id);
      } else {
        assert.match(first.status, step.starterStatus ? RegExp('^Program exited with status ' + step.starterStatus + '\\b') : /^Built and ran/, id);
        const printed = (await page.textContent(lesson + ' [data-output]')).replace(/\n+$/, '');
        // A program that stops with an error also shows what it wrote to stderr.
        if (step.starterStatus) assert.ok(printed.startsWith(step.starter) && printed.includes(step.starterError), id + ': ' + printed);
        else assert.equal(printed, step.starter, id);
      }
      await page.locator(lesson + ' [data-predict].is-marked').waitFor();
      assert.equal(await text('[data-predict-result]'), `${guess ? 'You typed' : 'You chose'} ${choice}. Answer: ${answerText}.`, id);
      const feedback = await text('[data-predict-feedback]');
      assert.ok(feedback.length > 20, id);
      assert.equal(await text('[data-announce]'), feedback, id);
      assert.equal(await shown('[data-choices]'), false, id);
      assert.equal(await shown('[data-explain]'), true, id);
      assert.equal(await shown('[data-fix]'), true, id);
      let record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
      assert.deepEqual([record.choice, record.marked, record.done], [choice, true, false], id);

      // Fix this code.
      await page.locator(lesson + ' [data-fix-load]').click();
      const faulty = await page.locator(lesson + ' [data-fix-source]').textContent() + '\n';
      assert.equal(await page.inputValue(lesson + ' [data-code]'), faulty, id);
      assert.equal(await box.evaluate(node => node.open), false, id);
      const variant = await page.locator(lesson + ' [data-fix]').getAttribute('data-fix-variant-pattern') !== null;
      const general = flat(await page.locator(lesson + ' template[data-hint-general]').evaluate(node => node.content.textContent));
      const cases = [{name: 'faulty program as loaded', replace: [], hint: general, pass: false},
        ...step.attempts.map(item => ({...item, hint: item.hint || general, pass: false})),
        ...step.fixes.map(item => ({...item, pass: true}))];
      for (const item of cases) {
        await page.fill(lesson + ' [data-code]', apply(faulty, item.replace, `${id} ${item.name}`));
        const result = await build(page, lesson);
        await page.locator(lesson + ' [data-fix-feedback]').waitFor();
        const verdict = await text('[data-fix-feedback]');
        report.push({lesson: id, case: item.name, pass: item.pass, ...result, verdict});
        console.error(`${item.pass ? 'fix    ' : 'attempt'}  ${id}  ${item.name}  ${result.ms} ms  ${verdict.slice(0, 70)}`);
        if (item.pass) {
          assert.match(verdict, /^Fixed\. /, `${id} ${item.name}`);
          assert.equal(await shown('[data-donebar]'), true, id);
          // Where the page re-runs with a changed value, the status line says so.
          if (variant) assert.match(result.status, /The page also ran it with .*, and it printed the right output (for that too|each time)\./, id);
        } else {
          assert.ok(verdict.startsWith('Not fixed yet. ' + item.hint), `${id} ${item.name}: ${verdict}`);
          if (item.phase === 'variant-fail') assert.match(result.status, /But with .*, your program did not print the right output\./, `${id} ${item.name}`);
          if (item.phase === 'variant-missing') assert.match(result.status, /The page could not find /, `${id} ${item.name}`);
          // A source rule's refusal says so in the status line too, not only in the box.
          if (item.phase === 'source') assert.match(result.status, /But the program uses something this step does not accept yet\./, `${id} ${item.name}`);
        }
      }
      record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
      assert.deepEqual([record.done, record.mode], [true, 'fix'], id);
      // The home page ticks the lesson.
      await page.goto(origin + '/c-foundry/');
      await page.locator(`.home-lessons li[data-lesson="${id}"].is-done`).waitFor({timeout: 5000});
    }
    for (const [chapter, programs] of Object.entries(tasks)) {
      const id = chapter + '-task';
      if (only && !only.includes(id)) continue;
      const task = '#chapter-task';
      await page.goto(origin + `/c-foundry/chapters/${chapter}/task/`);
      await page.waitForFunction(selector => document.querySelector(selector + ' [data-build]')?.getAttribute('aria-disabled') === 'false', task);
      for (const [code, pass] of [...programs.wrong.map(text => [text, false]), ...programs.solutions.map(text => [text, true])]) {
        await page.fill(task + ' [data-code]', code);
        const result = await build(page, task);
        report.push({lesson: id, pass, ...result});
        console.error(`${pass ? 'task   ' : 'wrong  '}  ${id}  ${result.ms} ms  ${result.status.slice(0, 150)}`);
        const accepted = /and it printed the right numbers (for that too|each time)\./.test(result.status);
        assert.equal(accepted, pass, `${id}: ${result.status}\n${code}`);
        const done = await page.evaluate(key => JSON.parse(localStorage.getItem(key))?.done === true, 'c-foundry:pilot:' + id);
        assert.equal(done, pass, id);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
  if (reportFile) fs.writeFileSync(reportFile, JSON.stringify(report, null, 1) + '\n');
  console.log(`PASS ${report.length} builds in the guest: first runs, wrong attempts with their hints, typed-in answers refused by the re-run, and fixes that mark the lesson done and tick it on the home page.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
