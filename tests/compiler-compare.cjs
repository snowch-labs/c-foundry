// Builds every lesson's starter code, each Try it edit in tests/try-it-edits.json,
// an edit the lesson text describes, and each lesson's faulty program with every
// fix and wrong attempt in tests/fix-steps.json, with GCC and with TinyCC, in the
// real pinned runtime (see tests/runtime-browser.cjs). A lesson whose text
// depends on what GCC prints is marked data-compiler="gcc": there the check
// confirms that a TinyCC choice still builds with GCC. Elsewhere both
// compilers must give the same Output, apart from the differences listed in
// ACCEPTED, each with its reason.
//
// Usage: CHROMIUM=... node tests/compiler-compare.cjs RUNTIME_ROOT [REPORT.json]
// Takes about five minutes. Needs the playwright package (NODE_PATH).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {checkRelease, serve, build} = require('./runtime-browser.cjs');
const {edits} = require('./try-it-edits.json');
const steps = require('./fix-steps.json').lessons;

const PAGES = ['first-program/lesson-1', 'first-program/lesson-2', 'first-program/lesson-3', 'first-program/lesson-4',
  'first-program/lesson-5', 'first-program/task', 'values/lesson-1', 'values/lesson-2', 'values/lesson-3',
  'values/lesson-4', 'values/lesson-5', 'values/task', 'decisions-loops/lesson-9', 'functions/lesson-1', 'functions/lesson-2',
  'functions/lesson-3', 'functions/lesson-4', 'functions/lesson-5', 'functions/lesson-7',
  'arrays-text/lesson-1', 'arrays-text/lesson-2', 'arrays-text/lesson-3', 'arrays-text/lesson-4', 'arrays-text/lesson-5', 'arrays-text/lesson-6', 'arrays-text/lesson-7',
  'pointers/lesson-1', 'pointers/lesson-2', 'pointers/lesson-3', 'pointers/lesson-4', 'pointers/lesson-5', 'pointers/lesson-6', 'pointers/lesson-7', 'pointers/lesson-8',
  'number-limits/lesson-1', 'number-limits/lesson-2', 'number-limits/lesson-3', 'number-limits/lesson-4', 'number-limits/lesson-5', 'number-limits/lesson-6', 'number-limits/lesson-7',
  'heap-memory/lesson-1', 'heap-memory/lesson-2', 'heap-memory/lesson-3', 'heap-memory/lesson-4', 'heap-memory/lesson-5', 'heap-memory/lesson-6',
  'structs/lesson-1', 'structs/lesson-2', 'structs/lesson-3', 'structs/lesson-4', 'structs/lesson-5', 'structs/lesson-6', 'structs/lesson-7',
  'more-pointers/lesson-1', 'more-pointers/lesson-2', 'more-pointers/lesson-3', 'more-pointers/lesson-4', 'more-pointers/lesson-5', 'more-pointers/lesson-6',
  'bits-bytes/lesson-1', 'bits-bytes/lesson-2', 'bits-bytes/lesson-3', 'bits-bytes/lesson-4', 'bits-bytes/lesson-5', 'bits-bytes/lesson-6', 'bits-bytes/lesson-7',
  'files/lesson-1', 'files/lesson-2', 'files/lesson-3', 'files/lesson-4', 'files/lesson-5', 'files/lesson-6', 'files/lesson-7',
  'find-faults/lesson-1', 'find-faults/lesson-2', 'find-faults/lesson-3', 'find-faults/lesson-4', 'find-faults/lesson-5', 'find-faults/lesson-6',
  'counting-work/lesson-1', 'counting-work/lesson-2', 'counting-work/lesson-3', 'counting-work/lesson-4', 'counting-work/lesson-5', 'counting-work/lesson-6',
  'searching/lesson-1', 'searching/lesson-2', 'searching/lesson-3', 'searching/lesson-4', 'searching/lesson-5', 'searching/lesson-6',
  'recursion/lesson-1', 'recursion/lesson-2', 'recursion/lesson-3', 'recursion/lesson-4', 'recursion/lesson-5', 'recursion/lesson-6',
  'sorting/lesson-1', 'sorting/lesson-2', 'sorting/lesson-3', 'sorting/lesson-4', 'sorting/lesson-5', 'sorting/lesson-6', 'sorting/lesson-7',
  'strategies/lesson-1', 'strategies/lesson-2', 'strategies/lesson-3', 'strategies/lesson-4', 'strategies/lesson-5', 'strategies/lesson-6', 'strategies/lesson-7',
  'lists/lesson-1', 'lists/lesson-2', 'lists/lesson-3', 'lists/lesson-4', 'lists/lesson-5', 'lists/lesson-6', 'lists/lesson-7',
  'stacks-queues/lesson-1', 'stacks-queues/lesson-2', 'stacks-queues/lesson-3', 'stacks-queues/lesson-4', 'stacks-queues/lesson-5', 'stacks-queues/lesson-6',
  'hash-tables/lesson-1', 'hash-tables/lesson-2', 'hash-tables/lesson-3', 'hash-tables/lesson-4', 'hash-tables/lesson-5', 'hash-tables/lesson-6', 'hash-tables/lesson-7',
  'search-trees/lesson-1', 'search-trees/lesson-2', 'search-trees/lesson-3', 'search-trees/lesson-4', 'search-trees/lesson-5', 'search-trees/lesson-6', 'search-trees/lesson-7',
  'heaps/lesson-1', 'heaps/lesson-2', 'heaps/lesson-3', 'heaps/lesson-4', 'heaps/lesson-5', 'heaps/lesson-6',
  'graphs/lesson-1', 'graphs/lesson-2', 'graphs/lesson-3', 'graphs/lesson-4', 'graphs/lesson-5', 'graphs/lesson-6',
  'table/lesson-1', 'table/lesson-2', 'table/lesson-3', 'table/lesson-4', 'table/lesson-5', 'table/lesson-6',
  'parsing/lesson-1', 'parsing/lesson-2', 'parsing/lesson-3', 'parsing/lesson-4', 'parsing/lesson-5', 'parsing/lesson-6',
  'queries/lesson-1', 'queries/lesson-2', 'queries/lesson-3', 'queries/lesson-4', 'queries/lesson-5', 'queries/lesson-6',
  'saving/lesson-1', 'saving/lesson-2', 'saving/lesson-3', 'saving/lesson-4', 'saving/lesson-5', 'saving/lesson-6',
  'pages/lesson-1', 'pages/lesson-2', 'pages/lesson-3', 'pages/lesson-4', 'pages/lesson-5', 'pages/lesson-6',
  'index/lesson-1', 'index/lesson-2', 'index/lesson-3', 'index/lesson-4', 'index/lesson-5',
  'query-plans/lesson-1', 'query-plans/lesson-2', 'query-plans/lesson-3', 'query-plans/lesson-4', 'query-plans/lesson-5',
  'recovery/lesson-1', 'recovery/lesson-2', 'recovery/lesson-3', 'recovery/lesson-4', 'recovery/lesson-5', 'recovery/lesson-6',
  'finish-database/lesson-1', 'finish-database/lesson-2', 'finish-database/lesson-3', 'finish-database/lesson-4', 'finish-database/lesson-5', 'finish-database/lesson-6',
  'lanes/lesson-1', 'lanes/lesson-2', 'lanes/lesson-3', 'lanes/lesson-4', 'lanes/lesson-5',
  'processor-choice/lesson-1', 'processor-choice/lesson-2', 'processor-choice/lesson-3', 'processor-choice/lesson-4', 'processor-choice/lesson-5', 'processor-choice/lesson-6', 'processor-choice/lesson-7',
  'columns/lesson-1', 'columns/lesson-2', 'columns/lesson-3', 'columns/lesson-4', 'columns/lesson-5',
  'row-masks/lesson-1', 'row-masks/lesson-2', 'row-masks/lesson-3', 'row-masks/lesson-4', 'row-masks/lesson-5',
  'column-totals/lesson-1', 'column-totals/lesson-2', 'column-totals/lesson-3', 'column-totals/lesson-4', 'column-totals/lesson-5',
  'bit-packing/lesson-1', 'bit-packing/lesson-2', 'bit-packing/lesson-3', 'bit-packing/lesson-4', 'bit-packing/lesson-5', 'bit-packing/lesson-6',
  'varints/lesson-1', 'varints/lesson-2', 'varints/lesson-3', 'varints/lesson-4', 'varints/lesson-5', 'varints/lesson-6',
  'byte-order/lesson-1', 'byte-order/lesson-2', 'byte-order/lesson-3', 'byte-order/lesson-4', 'byte-order/lesson-5',
  'half-floats/lesson-1', 'half-floats/lesson-2', 'half-floats/lesson-3', 'half-floats/lesson-4', 'half-floats/lesson-5'];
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
  // Fix step programs. lesson-form-real.cjs checks that each gets the same verdict and hint with both compilers.
  'first-program-5 fix: count typed in': 'GCC warns that written is unused; TinyCC does not. The check ignores warnings here, and both fail the re-run.',
  'values-2 fix: sum printed': 'GCC warns that score is unused; TinyCC does not. Both pass the check.',
  'values-2 fix: line 6 copied with int': 'Each compiler words the error its own way. The hint matches both.',
  'values-4 fix: mean typed in': 'GCC warns that total and count are unused; TinyCC does not. Both fail the re-run.',
};
for (const key of ['first-program-5 fix: %ld for the count', 'values-2 fix: %ld for the score', 'values-3 fix: %zd and %lld',
  ...['%lu', '%ld', '%llu', '%zu', '%lx'].map(name => `values-5 fix: ${name}, a conversion for another type`)])
  ACCEPTED[key] = 'GCC warns about the size letter; TinyCC does not. The check refuses it with both.';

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
    await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
    for (const address of PAGES) {
      const id = lessonId(address);
      const lesson = `article[data-lesson="${id}"]`;
      await page.goto(origin + '/c-foundry/chapters/' + address + '/');
      await page.locator('#app-status-open:enabled').waitFor();
      const fixed = await page.locator(lesson).getAttribute('data-compiler') === 'gcc';
      assert.equal(/^This lesson always uses GCC/.test(await page.textContent('#settings-compiler .settings-note')), fixed, id + ' note');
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
          // The course-wide setting, as Settings keeps it.
          await page.evaluate(value => localStorage.setItem('c-foundry:compiler', value), compiler);
          await page.locator(lesson + ' [data-code]').fill(code);
          row[compiler] = await build(page, lesson);
          // The status line names TinyCC. That is not a difference between the programs.
          row[compiler].status = row[compiler].status.replace('Built with TinyCC and ran', 'Built and ran');
          row[compiler].output = await page.textContent(lesson + ' [data-output]');
          row[compiler].hint = await page.locator(lesson + ' [data-hint]').evaluate(node => node.hidden ? '' : node.textContent).catch(() => '');
        }
        row.same = row.gcc.output === row.tinycc.output && row.gcc.status === row.tinycc.status;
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
