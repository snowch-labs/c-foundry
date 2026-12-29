// Each lesson's form in the real pinned runtime (see tests/runtime-browser.cjs).
// For every lesson: the first run of the unchanged example marks the choice
// and shows the walkthrough and Fix this code; the faulty program loads; every
// wrong attempt in tests/fix-steps.json fails with its hint, typed-in answers
// included, which fail the re-run with one value changed; every fix passes,
// sets the done mark, and the home page counts the lesson.
//
// Usage: CHROMIUM=... node tests/lesson-form-real.cjs RUNTIME_ROOT [REPORT.json]
// LESSONS=first-program-2,values-2 runs some lessons only. COMPILER=tinycc
// builds the lessons not marked for GCC with TinyCC. Takes about ten minutes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {checkRelease, serve, build, openStep} = require('./runtime-browser.cjs');
const steps = require('./fix-steps.json').lessons;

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
      try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); localStorage.setItem('c-foundry:compiler', value); } catch {}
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
      const inSteps = await openStep(page, lesson, 'run');

      // The first run of the unchanged example marks the choice.
      const first = await build(page, lesson);
      report.push({lesson: id, case: 'first run', compiler: usesGcc ? 'gcc' : compiler, ...first});
      if ('starterBuildFails' in step) {
        assert.match(first.status, inSteps ? /^The build failed, as this lesson planned\./ : /^Build failed/, id);
        assert.ok((await page.textContent(lesson + ' [data-output]')).includes(step.starterBuildFails) || compiler !== 'gcc', id);
      } else if (step.starterStatus) {
        // Lesson 4.7's program stops itself, and the system's message is all of its output.
        assert.match(first.status, new RegExp('^Program exited with status ' + step.starterStatus + ':'), id);
        const said = (await page.textContent(lesson + ' [data-output]')).trimEnd();
        if (step.starterWarns) assert.ok(said.includes(step.starterWarns) && said.endsWith('\n\n' + step.starterError), id + ': ' + said);
        else assert.equal(said, step.starterError, id);
      } else {
        assert.match(first.status, /^Built (with TinyCC )?and ran/, id);
        assert.equal((await page.textContent(lesson + ' [data-output]')).replace(/\n+$/, ''), step.starter, id);
      }
      await page.locator(lesson + ' [data-predict].is-opened').waitFor({state: 'attached'});
      if (inSteps) {
        assert.equal(await shown('[data-explain]'), false, id + ': a step opens only by a tap');
        await openStep(page, lesson, 'why');
      }
      assert.equal(await text('[data-predict-result]'), `${guess ? 'You typed' : 'You chose'} ${choice}. Answer: ${answerText}.`, id);
      const feedback = await text('[data-predict-feedback]');
      assert.ok(feedback.length > 20, id);
      // A screen reader hears the result, or where it is when another step is open.
      const heard = await text('[data-announce]');
      if (inSteps && heard !== feedback) assert.match(heard, guess ? /^Your guess was (not )?right\. Step 2 says why\.$/ : /^The answer is in step 2\.$/, id);
      assert.equal(await shown('[data-choices]'), false, id);
      assert.equal(await shown('[data-explain]'), true, id);
      assert.equal(await shown('[data-fix]'), !inSteps, id);
      let record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
      assert.deepEqual([record.choice, record.marked, record.done], [choice, true, false], id);

      // Fix this code.
      if (inSteps) await openStep(page, lesson, 'fix');
      else await page.locator(lesson + ' [data-fix-load]').click();
      const faulty = await page.locator(lesson + ' [data-fix-source]').textContent() + '\n';
      assert.equal(await page.inputValue(lesson + ' [data-code]'), faulty, id);
      if (!inSteps) assert.equal(await box.evaluate(node => node.open), false, id);
      const variant = await page.locator(lesson + ' [data-fix]').getAttribute('data-fix-variant-pattern') !== null;
      const general = flat(await page.locator(lesson + ' template[data-hint-general]').evaluate(node => node.content.textContent));
      const cases = [{name: 'faulty program as loaded', replace: [], hint: general, pass: false},
        ...step.attempts.map(item => ({...item, hint: item.hint || general, pass: false})),
        ...step.fixes.map(item => ({...item, pass: true}))];
      for (const item of cases) {
        await page.fill(lesson + ' [data-code]', apply(faulty, item.replace, `${id} ${item.name}`));
        const result = await build(page, lesson);
        await page.locator(lesson + ' [data-fix-feedback]').waitFor();
        // In steps the check's result is said once, in the step.
        const says = (words, label) => inSteps ? assert.doesNotMatch(result.status, /with|could not|accept/, label) : assert.match(result.status, words, label);
        const verdict = await text('[data-fix-feedback]');
        report.push({lesson: id, case: item.name, pass: item.pass, ...result, verdict});
        console.error(`${item.pass ? 'fix    ' : 'attempt'}  ${id}  ${item.name}  ${result.ms} ms  ${verdict.slice(0, 70)}`);
        if (item.pass) {
          assert.match(verdict, /^Fixed\. /, `${id} ${item.name}`);
          assert.equal(await shown('[data-donebar]'), true, id);
          // Where the page re-runs with a changed value, the status line says so.
          if (variant) says(/The page also ran your program with .*, and the output was right again\./, id);
        } else {
          // A needed line that never runs (issue 148): the page says so before the hint.
          const after = item.after ? `A line after ${item.after} never runs, so the page does not count it.` : '';
          assert.ok(verdict.startsWith('Not fixed yet. ' + (after && after + ' ') + item.hint), `${id} ${item.name}: ${verdict}`);
          if (item.phase === 'variant-fail') says(/But with .*, your program did not print the right output\./, `${id} ${item.name}`);
          if (item.phase === 'variant-missing') says(after ? new RegExp(`The page found .* only after ${item.after}, where it never runs, so it could not check `) : /The page could not find /, `${id} ${item.name}`);
          // A source rule's refusal says so in the status line too, not only in the box.
          if (item.phase === 'source') says(after ? new RegExp(`But a line after ${item.after} never runs, so the page does not count it\\. See Fix this code\\.`) :
            /But the program uses something this step does not accept yet\./, `${id} ${item.name}`);
        }
      }
      record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), 'c-foundry:pilot:' + id);
      assert.deepEqual([record.done, record.mode], [true, 'fix'], id);
      // The home page counts the lesson.
      await page.goto(origin + '/c-foundry/');
      await page.locator(`main [data-chapter="${id.replace(/-(\d+|task)$/, '')}"] [data-state]`, {hasText: /done/i}).waitFor({timeout: 5000});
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
