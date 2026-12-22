// Builds every lesson's starter code, each Try it edit in tests/try-it-edits.json,
// an edit the lesson text describes, and each lesson's faulty program with every
// fix and wrong attempt in tests/fix-steps.json, with GCC and with TinyCC, in the
// real pinned runtime (see tests/runtime-browser.cjs). A lesson whose text
// depends on what GCC prints is marked data-compiler="gcc": there the check
// confirms that a TinyCC choice still builds with GCC. Elsewhere both
// compilers must give the same Output, apart from the differences listed in
// ACCEPTED, each with its reason. A fix step's programs are compared by what
// they print, not by the compiler's messages.
//
// Usage: CHROMIUM=... node tests/compiler-compare.cjs RUNTIME_ROOT [REPORT.json]
// Takes about fifteen minutes. Needs the playwright package (NODE_PATH).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {checkRelease, serve, build} = require('./runtime-browser.cjs');
const {PARTS} = require('./chapters.cjs');
const {edits} = require('./try-it-edits.json');
const steps = require('./fix-steps.json').lessons;

const PAGES = PARTS.map(part => part.replace(/-task$/, '/task').replace(/-(\d+)$/, '/lesson-$1'));
// A fix step's programs: the compilers warn about different things and word their
// errors differently, so only what the program printed counts, or that the build
// failed. lesson-form-real.cjs checks the verdict and hint with each compiler.
const printed = output => output.replace(/^Compiler warnings:\n[\s\S]*?\n\n/, '').replace(/(Compiler errors:)[\s\S]*$/, '$1');
const lessonId = page => page.replace('/lesson-', '-').replace('/task', '-task');
// An edit the lesson text describes but try-it-edits.json does not list,
// because it reads a value that is not defined. The fix steps' programs
// (tests/fix-steps.json) cover the warnings and build errors the lessons describe.
const DESCRIBED = {
  'values-2': [['read before it is set', [['    int count = 3;', '    int count;']]]],
};
// The faulty program, then each fix and wrong attempt, as whole programs.
const fixPrograms = id => {
  const step = steps.find(item => item.lesson === id);
  return step ? [['fix: faulty program', []], ...[...step.fixes, ...step.attempts].map(item => ['fix: ' + item.name, item.replace])] : [];
};
// Differences that need no GCC marking.
const ACCEPTED = {
  'first-program-task starter': 'The empty editor has no main. Each linker words it differently; the hint names the compiler.',
  'values-2 read before it is set': 'The value is not defined with either compiler. The lesson says GCC usually warns, as a fact about GCC.',
};

async function main() {
  const [root, reportFile] = process.argv.slice(2);
  if (!root) throw Error('Usage: node tests/compiler-compare.cjs RUNTIME_ROOT [REPORT.json]');
  checkRelease(path.resolve(root));
  const {server, origin} = await serve(path.resolve(root));
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'});
  const report = [];
  const problems = [];
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:1', '1'); } catch {} });
    for (const address of PAGES) {
      const id = lessonId(address);
      const lesson = `.pilot-lesson[data-lesson="${id}"]`;
      await page.goto(origin + '/c-foundry/chapters/' + address + '/');
      await page.locator(lesson + ' [data-compiler]').waitFor();
      const fixed = await page.locator(lesson).getAttribute('data-compiler') === 'gcc';
      assert.equal(await page.locator(lesson + ' [data-compiler]').isDisabled(), fixed, id + ' box');
      const starter = await page.locator(lesson + ' [data-code]').evaluate(node => node.defaultValue);
      const faulty = await page.locator(lesson + ' [data-fix-source]').textContent().catch(() => null);
      const variants = [['starter', []], ...edits.filter(edit => edit.lesson === id).map((edit, index) => ['edit ' + (index + 1), edit.replace]),
        ...(DESCRIBED[id] || []), ...fixPrograms(id)];
      for (const [name, replace] of variants) {
        let code = name.startsWith('fix: ') ? faulty + '\n' : starter;
        for (const [from, to] of replace) {
          assert.ok(code.includes(from), `${id} ${name}: the code lacks ${from}`);
          code = code.replace(from, to);
        }
        const row = {lesson: id, variant: name, fixed};
        for (const compiler of ['gcc', 'tinycc']) {
          // The course-wide setting, as the box in an unmarked lesson sets it.
          await page.evaluate(value => localStorage.setItem('c-foundry:compiler', value), compiler);
          await page.locator(lesson + ' [data-code]').fill(code);
          row[compiler] = await build(page, lesson);
          row[compiler].output = await page.textContent(lesson + ' [data-output]');
          row[compiler].hint = await page.locator(lesson + ' [data-hint]').evaluate(node => node.hidden ? '' : node.textContent).catch(() => '');
        }
        const view = name.startsWith('fix: ') ? printed : output => output;
        row.same = view(row.gcc.output) === view(row.tinycc.output) && row.gcc.status === row.tinycc.status;
        // In a marked lesson both builds use GCC. A value that is not defined
        // can still change from run to run, so long numbers are not compared.
        const masked = output => output.replace(/-?\d{5,}/g, 'N');
        if (fixed) row.same = masked(row.gcc.output) === masked(row.tinycc.output) && row.gcc.status === row.tinycc.status;
        const key = id + ' ' + name;
        if (fixed && !row.same) problems.push(key + ': a marked lesson built with TinyCC');
        if (!fixed && !row.same && !ACCEPTED[key]) problems.push(key + ': GCC and TinyCC differ in an unmarked lesson');
        if (ACCEPTED[key]) row.accepted = ACCEPTED[key];
        report.push(row);
        console.error(`${row.same ? 'same' : 'differs'}  ${key}  GCC ${row.gcc.ms} ms, TinyCC ${row.tinycc.ms} ms`);
      }
    }
    const task = report.find(row => row.lesson === 'first-program-task' && row.variant === 'starter');
    assert.match(task.gcc.hint, /^GCC found no function called main\./);
    assert.match(task.tinycc.hint, /^TinyCC found no function called main\./);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
  if (reportFile) fs.writeFileSync(reportFile, JSON.stringify(report, null, 1) + '\n');
  assert.deepEqual(problems, []);
  console.log(`${report.length} programs, ${report.filter(row => !row.same).length} with different Output, all marked or accepted.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
