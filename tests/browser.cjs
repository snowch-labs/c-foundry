// The home page: the course's contents, where to start or continue, how
// much is done from the work each lesson keeps in this browser, and the page's one
// Source and licences block. Nothing here starts Linux. Runs on the local build
// (tests/check-browser.sh). ROOT names another address of the course.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const WARNINGS = 'Use trusted code only. Keep secrets out of the guest.';
const PREFIX = 'c-foundry:pilot:';
const LESSONS = ['first-program-1', 'first-program-2', 'first-program-3', 'first-program-4', 'first-program-5', 'first-program-task',
  'values-1', 'values-2', 'values-3', 'values-4', 'values-5', 'values-task',
  'decisions-loops-1', 'decisions-loops-2', 'decisions-loops-3', 'decisions-loops-4', 'decisions-loops-5', 'decisions-loops-6', 'decisions-loops-7', 'decisions-loops-8', 'decisions-loops-9', 'decisions-loops-task',
  'functions-1', 'functions-2', 'functions-3', 'functions-4', 'functions-5', 'functions-6', 'functions-7', 'functions-task',
  'arrays-text-1', 'arrays-text-2', 'arrays-text-3', 'arrays-text-4', 'arrays-text-5', 'arrays-text-6', 'arrays-text-7', 'arrays-text-task',
  'lines-text-1', 'lines-text-2', 'lines-text-3', 'lines-text-4', 'lines-text-5', 'lines-text-6', 'lines-text-7', 'lines-text-task',
  'pointers-1', 'pointers-2', 'pointers-3', 'pointers-4', 'pointers-5', 'pointers-6', 'pointers-7', 'pointers-8', 'pointers-task',
  'number-limits-1', 'number-limits-2', 'number-limits-3', 'number-limits-4', 'number-limits-5', 'number-limits-6', 'number-limits-7', 'number-limits-task',
  'heap-memory-1', 'heap-memory-2', 'heap-memory-3', 'heap-memory-4', 'heap-memory-5', 'heap-memory-6', 'heap-memory-task',
  'structs-1', 'structs-2', 'structs-3', 'structs-4', 'structs-5', 'structs-6', 'structs-7', 'structs-task',
  'more-pointers-1', 'more-pointers-2', 'more-pointers-3', 'more-pointers-4', 'more-pointers-5', 'more-pointers-6', 'more-pointers-task',
  'bits-bytes-1', 'bits-bytes-2', 'bits-bytes-3', 'bits-bytes-4', 'bits-bytes-5', 'bits-bytes-6', 'bits-bytes-7', 'bits-bytes-task',
  'files-1', 'files-2', 'files-3', 'files-4', 'files-5', 'files-6', 'files-7', 'files-task',
  'several-files-1', 'several-files-2', 'several-files-3', 'several-files-4', 'several-files-5', 'several-files-6', 'several-files-task',
  'find-faults-1', 'find-faults-2', 'find-faults-3', 'find-faults-4', 'find-faults-5', 'find-faults-6', 'find-faults-task',
  'counting-work-1', 'counting-work-2', 'counting-work-3', 'counting-work-4', 'counting-work-5', 'counting-work-6', 'counting-work-task',
  'searching-1', 'searching-2', 'searching-3', 'searching-4', 'searching-5', 'searching-6', 'searching-task',
  'recursion-1', 'recursion-2', 'recursion-3', 'recursion-4', 'recursion-5', 'recursion-6', 'recursion-task',
  'sorting-1', 'sorting-2', 'sorting-3', 'sorting-4', 'sorting-5', 'sorting-6', 'sorting-7', 'sorting-task',
  'strategies-1', 'strategies-2', 'strategies-3', 'strategies-4', 'strategies-5', 'strategies-6', 'strategies-7', 'strategies-task',
  'lists-1', 'lists-2', 'lists-3', 'lists-4', 'lists-5', 'lists-6', 'lists-7', 'lists-task',
  'stacks-queues-1', 'stacks-queues-2', 'stacks-queues-3', 'stacks-queues-4', 'stacks-queues-5', 'stacks-queues-6', 'stacks-queues-task',
  'hash-tables-1', 'hash-tables-2', 'hash-tables-3', 'hash-tables-4', 'hash-tables-5', 'hash-tables-6', 'hash-tables-7', 'hash-tables-task',
  'search-trees-1', 'search-trees-2', 'search-trees-3', 'search-trees-4', 'search-trees-5', 'search-trees-6', 'search-trees-7', 'search-trees-task',
  'heaps-1', 'heaps-2', 'heaps-3', 'heaps-4', 'heaps-5', 'heaps-6', 'heaps-task',
  'graphs-1', 'graphs-2', 'graphs-3', 'graphs-4', 'graphs-5', 'graphs-6', 'graphs-task',
  'table-1', 'table-2', 'table-3', 'table-4', 'table-5', 'table-6', 'table-task',
  'parsing-1', 'parsing-2', 'parsing-3', 'parsing-4', 'parsing-5', 'parsing-6', 'parsing-task',
  'queries-1', 'queries-2', 'queries-3', 'queries-4', 'queries-5', 'queries-6', 'queries-task',
  'saving-1', 'saving-2', 'saving-3', 'saving-4', 'saving-5', 'saving-6', 'saving-task',
  'pages-1', 'pages-2', 'pages-3', 'pages-4', 'pages-5', 'pages-6', 'pages-task',
  'index-1', 'index-2', 'index-3', 'index-4', 'index-5', 'index-task',
  'query-plans-1', 'query-plans-2', 'query-plans-3', 'query-plans-4', 'query-plans-5', 'query-plans-task',
  'recovery-1', 'recovery-2', 'recovery-3', 'recovery-4', 'recovery-5', 'recovery-6', 'recovery-task',
  'finish-database-1', 'finish-database-2', 'finish-database-3', 'finish-database-4', 'finish-database-5', 'finish-database-6', 'finish-database-task',
  'lanes-1', 'lanes-2', 'lanes-3', 'lanes-4', 'lanes-5', 'lanes-task',
  'processor-choice-1', 'processor-choice-2', 'processor-choice-3', 'processor-choice-4', 'processor-choice-5', 'processor-choice-6', 'processor-choice-task',
  'columns-1', 'columns-2', 'columns-3', 'columns-4', 'columns-5', 'columns-task',
  'row-masks-1', 'row-masks-2', 'row-masks-3', 'row-masks-4', 'row-masks-5', 'row-masks-task',
  'column-totals-1', 'column-totals-2', 'column-totals-3', 'column-totals-4', 'column-totals-5', 'column-totals-task',
  'bit-packing-1', 'bit-packing-2', 'bit-packing-3', 'bit-packing-4', 'bit-packing-5', 'bit-packing-6', 'bit-packing-task',
  'varints-1', 'varints-2', 'varints-3', 'varints-4', 'varints-5', 'varints-6', 'varints-task',
  'byte-order-1', 'byte-order-2', 'byte-order-3', 'byte-order-4', 'byte-order-5', 'byte-order-task',
  'half-floats-1', 'half-floats-2', 'half-floats-3', 'half-floats-4', 'half-floats-5', 'half-floats-task',
  'first-gpu-1', 'first-gpu-2', 'first-gpu-3', 'first-gpu-4', 'first-gpu-5', 'first-gpu-6', 'first-gpu-task'];
const CHAPTERS = [...new Set(LESSONS.map(id => id.replace(/-[^-]*$/, '')))];
const UNTOUCHED = CHAPTERS.slice(1).map(() => '');
const meter = done => Math.round(100 * done / LESSONS.length) + '%';
const WIDTHS = [320, 360, 390, 820, 1280];
const KEPT = 'Your progress is kept in this browser.';

async function open(browser, {width = 390, records = null, javaScriptEnabled = true, blocked = false} = {}) {
  const origin = new URL(root).origin;
  // Saved work, as the lessons write it, before the page loads.
  const storageState = records ? {cookies: [], origins: [{origin, localStorage:
    Object.entries(records).map(([id, record]) => ({name: PREFIX + id, value: JSON.stringify(record)}))}]} : undefined;
  const context = await browser.newContext({viewport: {width, height: 800}, javaScriptEnabled, storageState, hasTouch: true});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text().slice(0, 260)); });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(root) || url.startsWith('blob:')) return route.continue();
    errors.push('Unexpected request ' + url);
    return route.abort();
  });
  // These pages load nothing but the course. The browser asks to save data, so a lesson
  // starts no Linux by itself (linux-line.mjs); without it a lesson would (pilot-real-browser.cjs).
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}}));
  if (blocked) await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
  await page.goto(root);
  if (javaScriptEnabled) await page.locator('header #code-runner-open').waitFor();
  return {context, page, errors};
}

// The card and each chapter's row, as a reader sees them.
async function state(page) {
  return page.evaluate(() => {
    const card = document.querySelector('.home-next');
    const link = card.querySelector('[data-next-link]');
    const visible = node => !node.hidden && !node.closest('[hidden]');
    return {
      label: card.querySelector('[data-next-label]').textContent,
      title: card.querySelector('[data-next-title]').textContent,
      action: link.textContent + ' | ' + link.getAttribute('aria-label'),
      href: link.getAttribute('href'),
      progress: card.querySelector('[data-next-progress]').textContent,
      meter: visible(card.querySelector('[data-next-meter]')) ? card.querySelector('[data-next-meter]').style.getPropertyValue('--part') : null,
      rows: [...document.querySelectorAll('.home-rows [data-chapter] [data-state]')].map(node => node.textContent),
      done: [...document.querySelectorAll('.home-rows .is-done')].map(row => row.dataset.chapter),
    };
  });
}

const fresh = {label: 'Start', title: '1.1 Run your first C program', action: 'Start | Start: 1.1 Run your first C program',
  href: 'chapters/first-program/lesson-1/', progress: KEPT, meter: null, rows: ['', ...UNTOUCHED], done: []};

async function noOverflow(page) {
  for (const width of WIDTHS) {
    await page.setViewportSize({width, height: 800});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, width + ' px');
    // Each link in the page's main content is at least a 44 px target.
    const small = await page.locator('main a').evaluateAll(links => links.filter(a => a.getBoundingClientRect().height < 44)
      .map(a => a.textContent));
    assert.deepEqual(small, [], width + ' px');
  }
  await page.setViewportSize({width: 390, height: 800});
}

async function verify(browser) {
  // A new visitor: the contents, and Start leads to Lesson 1.1.
  {
    const {context, page, errors} = await open(browser);
    assert.equal(await page.textContent('main h1'), 'Learn C by running it');
    assert.deepEqual(await state(page), fresh);
    assert.equal(await page.getByRole('link', {name: 'Start: 1.1 Run your first C program'}).count(), 1);
    // The question under the description leads to its answer in the same window, and back.
    await page.evaluate(() => { window.sameWindow = true; });
    await page.click('main .how-link a');
    await page.waitForURL(root + 'how-it-works/');
    await page.waitForFunction(() => document.querySelector('main h1').textContent === 'How can a browser run real C programs?');
    await noOverflow(page);
    await page.click('main a.button');
    await page.waitForFunction(() => document.querySelector('main h1').textContent === 'Learn C by running it');
    assert.equal(await page.evaluate(() => window.sameWindow), true);
    // The page lists chapters and no lessons. It has them as data, in order, and each is
    // a link on its chapter's page, to a page whose heading matches the entry.
    assert.equal(await page.locator('main a[href*="/lesson-"]').count(), 1, 'Start');
    const course = JSON.parse(await page.locator('main [data-course]').textContent());
    const entries = course.flatMap(chapter => chapter.lessons);
    assert.deepEqual(entries.map(entry => entry.id), LESSONS);
    for (const {folder, lessons} of course) {
      const listed = await page.evaluate(async url => [...new DOMParser().parseFromString(await (await fetch(url)).text(), 'text/html')
        .querySelectorAll('.lessons li:not([data-optional]) > a')].map(a => a.getAttribute('href')), `chapters/${folder}/`);
      assert.deepEqual(lessons.map(lesson => lesson.href), listed.map(href => `chapters/${folder}/${href}`));
    }
    for (const {href, text} of entries) {
      const html = await page.evaluate(async url => {
        const response = await fetch(url, {redirect: 'error'});
        return response.status === 200 ? response.text() : 'HTTP ' + response.status;
      }, href);
      const heading = /<h1[^>]*>(.*?)<\/h1>/.exec(html)?.[1];
      assert.equal(heading, text, href);
    }
    for (const href of ['chapters/first-program/', 'chapters/values/'])
      assert.equal(await page.locator(`main .home-rows a[href="${href}"]`).count(), 1);
    // The first part is open, the others are closed. A planned chapter is text: it says so to
    // a screen reader too, nothing in it takes the focus, and Tab goes past it.
    const parts = page.locator('main details.home-part');
    assert.deepEqual(await parts.evaluateAll(all => all.map(part => part.open)), [true, ...Array(await parts.count() - 1).fill(false)]);
    assert.match(await parts.first().ariaSnapshot(), /link "Chapter 1 Your first C program"[^]*Chapter 6 Lines of text"/);
    // Every part is in one list. Opened, the last one says what its chapters are.
    assert.equal(await page.locator('main > details.home-part').count(), await parts.count());
    assert.match(await parts.last().locator('> summary').innerText(), /^Part\s*\d+\s+A larger database$/);
    await parts.evaluateAll(all => all.forEach(part => { part.open = true; }));
    // Parts 2 and 3 are written to their ends, Chapters 15 and 20, and end with their projects.
    const second = await parts.nth(1).ariaSnapshot();
    assert.match(second, /link "Chapter 15 Finding faults"/);
    assert.doesNotMatch(second, /Planned/);
    const third = await parts.nth(2).ariaSnapshot();
    assert.match(third, /link "Chapter 16 Counting work"[^]*link "Chapter 17 Searching"[^]*link "Chapter 18 Recursion"[^]*link "Chapter 19 Sorting"[^]*link "Chapter 20 Trying, choosing, remembering"[^]*link "Project: a list in order Optional"/);
    // Parts 2, 3 and 4 end with their project, a link.
    assert.match(second, /link "Project: high scores in a file Optional"'?:\s*- \/url: projects\/high-scores\/\s*$/);
    assert.match(third, /link "Project: a list in order Optional"'?:\s*- \/url: projects\/list-in-order\/\s*$/);
    // Part 4 has Chapters 21 to 26, and its project.
    const fourth = await parts.nth(3).ariaSnapshot();
    assert.match(fourth, /link "Chapter 21 Growing arrays and linked lists"[^]*link "Chapter 22 Stacks and queues"[^]*link "Chapter 23 Hash tables"[^]*link "Chapter 24 Search trees"[^]*link "Chapter 25 Heaps"[^]*link "Chapter 26 Graphs"/);
    assert.doesNotMatch(fourth, /Planned/);
    assert.match(fourth, /link "Project: a list that is fast Optional"'?:\s*- \/url: projects\/list-that-is-fast\/\s*$/);
    // Part 8 has Chapters 41 to 44, and its project.
    const eighth = await parts.nth(7).ariaSnapshot();
    assert.match(eighth, /link "Chapter 41 Packing numbers into bits"[^]*link "Chapter 44 Half-size floats"/);
    assert.match(eighth, /link "Project: a table in a small file Optional"'?:\s*- \/url: projects\/small-file\/\s*$/);
    // No part plans a project now: each one has its page, or the part has none.
    assert.doesNotMatch(await page.locator('main').innerText(), /Optional project/);
    assert.equal(await page.locator('main [data-project]').count(), 5);
    const planned = page.locator('.home-rows li:not(:has(a))');
    assert.equal(await planned.locator('button, input, [tabindex], [role]').count(), 0);
    assert.equal(await planned.count(), await planned.filter({hasText: 'Planned'}).count());
    const summaries = await parts.locator('> summary').count();
    // From the last chapter that is ready on.
    const ready = page.locator('main .home-rows a').last();
    const from = await ready.evaluate(link => [...document.querySelectorAll('main details.home-part')].indexOf(link.closest('details')));
    await ready.focus();
    for (let n = from + 1; n < summaries; n++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('main details.home-part')].indexOf(document.activeElement.closest('details'))), n);
      assert.equal(await page.evaluate(() => document.activeElement.localName), 'summary');
    }
    await noOverflow(page);
    await parts.evaluateAll(all => all.forEach((part, index) => { part.open = !index; }));
    await noOverflow(page);

    // The page's one Source and licences block is a closed line in the footer, as
    // on every page. The warnings are the first line in it, and the first-start
    // introduction has them, but nothing in the reading path does.
    assert.equal(await page.locator('main').getByText('Use trusted code only').count(), 0);
    assert.equal(await page.locator('#source-and-licences > :first-child').textContent(), WARNINGS);
    assert.equal(await page.locator('#code-runner-intro-dialog #runner-intro-warnings').textContent(), WARNINGS);
    const block = page.locator('footer #source-and-licences');
    const summary = page.locator('footer .source-details > summary');
    assert.equal(await block.count(), 1);
    assert.equal(await summary.innerText(), 'Source and licences');
    assert.equal(await block.isVisible(), false);
    // The home page has no Build and run, so no link beside it. The link in the Code
    // runner panel opens the block without starting Linux or changing the address.
    const address = page.url();
    assert.equal(await page.locator('main a[data-source-link], header a[data-source-link]').count(), 0);
    await page.locator('header #code-runner-open').click();
    await page.locator('#code-runner-dialog a[data-source-link]').click();
    assert.ok(await block.isVisible());
    assert.ok(await block.evaluate(node => node === document.activeElement));
    assert.equal(page.url(), address);
    await noOverflow(page);
    // Each source file and the release page can be reached by Tab.
    const sources = block.locator('ul.source-files a, a[href*="/releases/tag/"]');
    assert.ok(await sources.count() >= 2);
    await block.focus();
    for (const link of await sources.all()) {
      for (let n = 0; n < 20 && !(await link.evaluate(a => a === document.activeElement)); n++) await page.keyboard.press('Tab');
      assert.ok(await link.evaluate(a => a === document.activeElement), await link.getAttribute('href'));
      assert.ok(await link.isVisible());
    }
    await summary.click();
    assert.equal(await block.isVisible(), false);

    // Lesson 1.1 from the chapter's page, in place, after its fix step passed: the
    // lesson shows it as fixed, and the home page then counts it and
    // continues at 1.2. tests/lesson-form-real.cjs passes the fix steps in Linux.
    await page.evaluate(() => localStorage.setItem('c-foundry:pilot:first-program-1', JSON.stringify({done: true})));
    await page.locator('main .home-rows a[href="chapters/first-program/"]').click();
    await page.waitForURL(root + 'chapters/first-program/');
    await page.locator('.lessons a[href="lesson-1/"]').click();
    await page.waitForURL(root + 'chapters/first-program/lesson-1/');
    // With Save-Data Linux is stopped and the line offers "Start it now". Even at 320 px it
    // fits the line's two reserved lines, so the steps do not move when Linux starts.
    await page.setViewportSize({width: 320, height: 800});
    assert.equal(await page.locator('[data-linux-start]').isVisible(), true);
    assert.ok(await page.locator('.linux-line-text').evaluate(p => p.getBoundingClientRect().height <= parseFloat(getComputedStyle(p).minHeight) + 0.5),
      'the stopped line fits its reserved height');
    await page.setViewportSize({width: 390, height: 800});
    await page.locator('#lesson-1 [data-step=fix] .step-title button').click();
    await page.locator('#lesson-1 [data-donebar]').waitFor();
    assert.match(await page.textContent('#lesson-1 [data-donebar]'), /Lesson 1\.1 done\./);
    await page.locator('header [data-home]').click();
    await page.waitForURL(root);
    await page.locator('.home-next').waitFor();
    assert.deepEqual(await state(page), {label: 'Continue:', title: 'Lesson 1.2 Statements in main run in order',
      action: 'Continue | Continue: Lesson 1.2 Statements in main run in order', href: 'chapters/first-program/lesson-2/',
      progress: `1 of ${LESSONS.length} lessons and chapter tasks done · your progress is kept in this browser`, meter: meter(1),
      rows: ['1 of 6 done', ...UNTOUCHED], done: []});
    // With Save-Data the lesson started nothing.
    assert.equal(await page.evaluate(() => window.cFoundryCodeRunner.boots), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // The part with the lesson to continue with is open. The last chapter is in the ninth part.
  {
    const last = LESSONS.at(-1).replace('-task', ''), part = 8;
    const {context, page, errors} = await open(browser, {records: Object.fromEntries(LESSONS.filter(id => !id.startsWith(last)).map(id => [id, {done: true}]))});
    await page.goto(root);
    await page.locator('main > details.home-part').nth(part).locator(`[data-chapter="${last}"]`).waitFor();
    assert.equal((await state(page)).href, `chapters/${last}/lesson-1/`);
    assert.deepEqual(await page.locator('main > details.home-part').evaluateAll(all => all.map(item => item.open)), [...Array(part).fill(false), true, ...Array(await page.locator('main > details.home-part').count() - part - 1).fill(false)]);
    assert.ok(await page.locator(`[data-chapter="${last}"]`).isVisible());
    assert.deepEqual(errors, []);
    await context.close();
  }

  // A returning learner, as in the design: 1.1 and 1.2 done.
  {
    const {context, page, errors} = await open(browser, {records: {'first-program-1': {done: true}, 'first-program-2': {done: true}}});
    assert.deepEqual(await state(page), {label: 'Continue:', title: 'Lesson 1.3 Printing with printf',
      action: 'Continue | Continue: Lesson 1.3 Printing with printf', href: 'chapters/first-program/lesson-3/',
      progress: `2 of ${LESSONS.length} lessons and chapter tasks done · your progress is kept in this browser`, meter: meter(2),
      rows: ['2 of 6 done', ...UNTOUCHED], done: []});
    // The count is read out with the chapter's link.
    assert.equal(await page.getByRole('link', {name: 'Chapter 1 Your first C program 2 of 6 done'}).count(), 1);
    await noOverflow(page);
    // Very large text wraps, also in the longest names on a phone.
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await noOverflow(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    // Work saved in another tab shows here too. Continue goes to the first lesson not done.
    await page.evaluate(prefix => {
      localStorage.setItem(prefix + 'first-program-4', JSON.stringify({done: true}));
      dispatchEvent(new StorageEvent('storage', {key: prefix + 'first-program-4'}));
    }, PREFIX);
    const later = await state(page);
    assert.equal(later.title, 'Lesson 1.3 Printing with printf');
    assert.equal(later.rows[0], '3 of 6 done');
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Lesson 1.5's work saved under its old key counts, and moves to the new key.
  {
    const {context, page, errors} = await open(browser, {records: {'first-program-6': {code: 'x', done: true}}});
    assert.equal((await state(page)).rows[0], '1 of 6 done');
    assert.equal((await state(page)).title, 'Lesson 1.1 Run your first C program');
    assert.equal(await page.evaluate(prefix => localStorage.getItem(prefix + 'first-program-6'), PREFIX), null);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Everything done: the card leads back to the last chapter.
  {
    const {context, page, errors} = await open(browser, {records: Object.fromEntries(LESSONS.map(id => [id, {done: true}]))});
    const done = await state(page);
    // It names the next planned chapter, and the last chapter's part is open.
    assert.equal(done.label, 'Every lesson so far is done');
    assert.equal(done.title, 'Chapter 46 is planned');
    assert.equal(done.action, 'Review Chapter 45 | Review Chapter 45: Your first GPU program');
    assert.equal(done.href, 'chapters/first-gpu/');
    assert.ok(await page.locator('main .home-rows a[href="chapters/first-gpu/"]').isVisible());
    assert.equal(done.progress, `${LESSONS.length} of ${LESSONS.length} lessons and chapter tasks done · your progress is kept in this browser`);
    assert.deepEqual([done.rows, done.done], [CHAPTERS.map(() => 'Done'), CHAPTERS]);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Start the course again, from Settings in a lesson: the work goes, also in a
  // lesson that is open in another tab, and Undo brings it back.
  {
    const before = {'first-program-1': {done: true}, 'first-program-2': {code: 'int main(void) { return 0; }'}};
    const {context, page, errors} = await open(browser, {records: before});
    const read = () => page.evaluate(ids => ids.map(id => JSON.parse(localStorage.getItem('c-foundry:pilot:' + id))), Object.keys(before));
    const other = await context.newPage();
    await other.goto(root + 'chapters/first-program/lesson-1/');
    await other.locator('article[data-lesson]').first().waitFor();
    await page.goto(root + 'chapters/first-program/lesson-2/');
    const work = await read();
    await page.locator('#app-status-open:enabled').click();
    await page.locator('#course-reset-start').click();
    assert.equal(await page.textContent('#course-reset-question'), 'Start C Foundry again? This clears your code, your answers and the done marks in 2 lessons. ' +
      'Your settings, the saved files and other courses stay.');
    await page.locator('#course-reset-confirm').click();
    await page.locator('.course-reset-notice').waitFor();
    assert.equal(page.url(), root);
    assert.equal(await page.textContent('[data-next-label]'), 'Start');
    // Back shows the lesson as new, not the text that the browser filled in.
    await page.goBack();
    await page.locator('[data-build]').first().waitFor({state: 'attached'});
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => { const code = document.querySelector('[data-code]'); return code.value === code.defaultValue; }), true);
    await page.goto(root);
    await page.locator('#app-status-open:enabled').click();
    assert.equal(await page.textContent('#course-reset-start'), 'Bring my work back');
    await other.bringToFront();
    await other.waitForTimeout(500);
    await other.close();
    assert.deepEqual((await read()).map(record => Object.keys(record)), [['started'], ['started']], 'no tab writes the old work back');
    await page.locator('#course-reset-start').click();
    await page.waitForFunction(() => document.querySelector('[data-next-label]')?.textContent === 'Continue:');
    assert.deepEqual(await read(), work);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Export work writes a file, and after the site's data is cleared Import work
  // brings it back: the code in the lesson, the answers and the done marks.
  {
    const {context, page, errors} = await open(browser, {records: {'first-program-1': {done: true}}});
    await page.goto(root + 'chapters/first-program/lesson-2/');
    await page.locator('[data-code]').first().waitFor();
    await page.locator('[data-code]').first().focus();
    await page.keyboard.type('// mine');
    await page.locator('#app-status-open:enabled').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#work-file-export').click()]);
    assert.match(download.suggestedFilename(), /^c-foundry-work-/);
    const file = await download.path();
    const work = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('c-foundry:pilot:'))));
    const before = await work();
    assert.equal(Object.keys(before).length, 2);
    await page.evaluate(() => localStorage.clear());
    await page.goto(root + 'chapters/first-program/lesson-2/');
    await page.locator('#app-status-open:enabled').click();
    await page.locator('#work-file-input').setInputFiles({name: 'work.json', mimeType: 'application/json', buffer: require('node:fs').readFileSync(file)});
    await page.locator('.work-file-notice').waitFor();
    assert.equal(await page.textContent('.work-file-notice'), 'The work in 2 lessons came in from the file.');
    assert.deepEqual(await work(), before);
    assert.match(await page.locator('[data-code]').first().inputValue(), /\/\/ mine/);
    assert.equal(new URL(page.url()).pathname, new URL(root + 'chapters/first-program/lesson-2/').pathname);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Without scripts the contents and Start still work, with no counts. Blocked storage reads as a new visitor.
  for (const options of [{javaScriptEnabled: false, records: {'first-program-1': {done: true}}}, {blocked: true}]) {
    const {context, page, errors} = await open(browser, options);
    // Settings still has the whole Linux part when the browser blocks storage.
    if (options.blocked) await page.locator('#runtime-status').waitFor({state: 'attached'});
    assert.deepEqual(await state(page), fresh);
    assert.deepEqual(await page.locator('.home-rows a[data-chapter]').evaluateAll(all => all.map(a => a.getAttribute('href'))), CHAPTERS.map(folder => `chapters/${folder}/`));
    // The Source and licences line opens without scripts too, and the warnings start it.
    await page.locator('footer .source-details > summary').click();
    assert.ok(await page.locator('#source-and-licences').getByText(WARNINGS, {exact: true}).isVisible());
    assert.ok(await page.locator('#source-and-licences ul.source-files a').first().isVisible());
    if (options.javaScriptEnabled === false) await noOverflow(page);
    await page.locator('[data-next-link]').click();
    await page.waitForURL(root + 'chapters/first-program/lesson-1/');
    await page.locator('#lesson-1').waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS home page contents, Start and Continue, what is done from saved work, other tabs, renamed work, ' +
    'no sideways scrolling from 320 px, without scripts, blocked storage and the Source and licences block');
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM, headless: true});
  try { await verify(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
