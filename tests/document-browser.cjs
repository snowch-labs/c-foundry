// One reading document and one Linux guest for the whole course, with real
// Linux and GCC over HTTP. Each lesson has its own page. Links between pages
// swap the page in place, so the guest started in Lesson 1.1 builds the next
// lesson and Chapter 2 without a new boot. Also covers one lesson per page,
// focus and announcements on a lesson change, Next during start-up, old
// chapter links, Lesson 1.5's
// old address, pages
// without scripts, leaving during a build, back and forward, direct loads of
// each page's address, saved work, idle release, the header's Start,
// the first-start introduction, the recovery dialog, and keyboard focus.
// Set SHOTS to a folder to save 390 px and 1280 px screenshots for review.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const ch1 = root + 'chapters/first-program/';
const ch2 = root + 'chapters/values/';
const LESSONS1 = ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'];
const LESSONS2 = ['lesson-1', 'lesson-2', 'lesson-3', 'lesson-4', 'lesson-5', 'task'];
const LOOP = '#include <stdio.h>\n\nint main(void)\n{\n    for (;;) {\n    }\n}\n';
const BOOT = 370000;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM, headless: true});
  const errors = [];
  const watch = page => {
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      const expected = /\/favicon\.ico$/.test(response.url()) && response.status() === 404;
      if (response.status() >= 400 && !expected) errors.push(response.status() + ' ' + response.url());
    });
  };
  const shot = async (page, name) => {
    if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, name + '.png')});
  };
  try {
    // Each address loads on its own, with the header: the home page, the chapter
    // lists and every lesson page.
    const addresses = [
      [root, /Learn C by running it/], [root + 'index.html', /Learn C by running it/],
      [ch1, /first C program/], [ch1 + 'index.html', /first C program/],
      [ch2, /Values, types/], [ch2 + 'index.html', /Values, types/],
    ];
    for (const [chapter, folders] of [[ch1, LESSONS1], [ch2, LESSONS2]])
      for (const folder of folders) addresses.push([chapter + folder + '/', folder === 'task' ? /task/ : /^\d\.\d /]);
    for (const [url, heading] of addresses) {
      const page = await browser.newPage();
      watch(page);
      const response = await page.goto(url);
      assert.equal(response.status(), 200, url);
      assert.match(await page.textContent('main h1'), heading, url);
      await page.locator('header #code-runner-open').waitFor();
      assert.equal(await page.locator('header #app-status-open, header #manuals-open').count(), 2, url);
      // One lesson on screen at most.
      assert.equal(await page.locator('article[data-lesson]').count(), url.startsWith(ch1 + 'l') || url.startsWith(ch1 + 't') ||
        url.startsWith(ch2 + 'l') || url.startsWith(ch2 + 't') ? 1 : 0, url);
      await page.close();
    }
    // An old link to a lesson's part of a chapter page opens the lesson's own
    // page, in place of the old address in history, with focus on its heading.
    for (const [old, url, heading] of [[ch2 + '#lesson-3', ch2 + 'lesson-3/', '2.3 Integer division and remainder'],
      [ch1 + '#lesson-5', ch1 + 'lesson-5/', '1.5 What printf returns'],
      // Lesson 1.5 was Lesson 1.6 until 2026-12-21. Its old anchor still leads to it.
      [ch1 + '#lesson-6', ch1 + 'lesson-5/', '1.5 What printf returns'], [ch1 + '#chapter-task', ch1 + 'task/', 'Chapter 1 task: write a program']]) {
      const page = await browser.newPage({viewport: {width: 390, height: 844}});
      watch(page);
      await page.goto(old);
      await page.waitForURL(url);
      await page.waitForFunction(text => document.activeElement?.matches('main h1') && document.activeElement.textContent === text, heading);
      assert.equal(await page.locator('article[data-lesson]').count(), 1);
      assert.equal(await page.evaluate(() => history.length), 2, old);
      await page.goBack();
      assert.equal(page.url(), 'about:blank');
      await page.close();
    }
    // Lesson 1.5's old folder holds a short page that moves on to 1.5, with
    // and without scripts.
    for (const javaScriptEnabled of [true, false]) {
      const context = await browser.newContext({javaScriptEnabled});
      const page = await context.newPage();
      watch(page);
      await page.goto(ch1 + 'lesson-6/');
      await page.waitForURL(ch1 + 'lesson-5/');
      await page.waitForFunction(() => document.querySelector('main h1')?.textContent === '1.5 What printf returns');
      assert.equal(await page.locator('article[data-lesson]').count(), 1);
      await context.close();
    }
    // Without scripts each page still reads. The chapter page lists the lessons,
    // an old link lands on the lesson's entry, and each lesson opens from a
    // plain link with the next one after it.
    {
      const context = await browser.newContext({javaScriptEnabled: false});
      const page = await context.newPage();
      await page.goto(ch1 + '#lesson-6');
      assert.equal(await page.evaluate(() => document.querySelector(':target')?.closest('li')?.id), 'lesson-5');
      await page.goto(ch1 + '#lesson-3');
      assert.equal(await page.locator('article[data-lesson]').count(), 0);
      assert.equal(await page.locator('.lessons li:not([data-optional]) > a').count(), 6);
      await page.click('#lesson-3 > a');
      await page.waitForURL(ch1 + 'lesson-3/');
      assert.equal(await page.locator('article[data-lesson]').count(), 1);
      assert.equal(await page.textContent('#lesson-3 [data-status]'), 'JavaScript is required to build and run C.');
      assert.equal(await page.textContent('.place'), 'Chapter 1: Your first C program Lesson 3 of 5');
      await page.click('.pager a[rel=next]');
      await page.waitForURL(ch1 + 'lesson-4/');
      await page.click('.place a');
      await page.waitForURL(ch1);
      await page.click('.place a');
      await page.click('a[href="chapters/values/"]');
      await page.waitForURL(ch2);
      assert.match(await page.textContent('main h1'), /Values, types/);
      await context.close();
    }

    // Next while Linux starts for a build drops only that build. Linux finishes
    // starting, and the next lesson builds on it without a new start. A build
    // asked for during the start waits for it.
    {
      const context = await browser.newContext({viewport: {width: 1280, height: 900}});
      const page = await context.newPage();
      watch(page);
      await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
      const state = () => page.evaluate(() => ({state: window.cFoundryCodeRunner.state, boots: window.cFoundryCodeRunner.boots}));
      const status = id => page.textContent(`#${id} [data-status]`);
      const built = id => page.waitForFunction(id => document.querySelector(`#${id} [data-status]`).textContent.includes('Built and ran'), id, {timeout: BOOT});
      const next = async folder => {
        await page.locator('.pager a[rel=next]').click();
        await page.waitForURL(ch1 + folder + '/');
        await page.locator(`#${folder} [data-build]`).waitFor();
      };
      await page.goto(ch1 + 'lesson-1/');
      await page.locator('#lesson-1 [data-build]').click();
      await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'starting');
      await next('lesson-2');
      assert.deepEqual(await state(), {state: 'starting', boots: 1});
      await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'ready', null, {timeout: BOOT});
      assert.equal(await page.evaluate(() => window.cFoundryCodeRunner.reason), 'Ready for another build.');
      const start = Date.now();
      await page.locator('#lesson-2 [data-build]').click();
      await built('lesson-2');
      const afterStartMs = Date.now() - start;
      assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
      assert.deepEqual(await state(), {state: 'ready', boots: 1});
      assert(afterStartMs < 30000, 'Lesson 1.2 build after a start begun in 1.1 took ' + afterStartMs + ' ms');
      // Stop Linux, then Next during the next start and Build at once.
      await page.evaluate(() => window.cFoundryCodeRunner.release());
      await next('lesson-3');
      await page.locator('#lesson-3 [data-build]').click();
      await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'starting');
      await next('lesson-4');
      await page.locator('#lesson-4 [data-build]').click();
      assert.equal(await status('lesson-4'), 'Waiting for Linux and the C compiler…');
      assert.equal(await page.getAttribute('#lesson-4 [data-build]', 'aria-disabled'), 'true');
      await page.waitForFunction(() => document.querySelector('#lesson-4 [data-build]').getAttribute('aria-disabled') === 'false', null, {timeout: BOOT});
      assert.doesNotMatch(await status('lesson-4'), /^(Linux stopped|Another build)/);
      assert.notEqual(await page.textContent('#lesson-4 [data-output]'), 'Output appears here after you build and run.');
      assert.deepEqual(await state(), {state: 'ready', boots: 2});
      // Stop in the Code runner panel while a build waits for that start: Linux
      // stops and stays stopped, and the waiting build ends with the reason (SE-13).
      await page.evaluate(() => window.cFoundryCodeRunner.release());
      await page.locator('#lesson-4 [data-build]').click();
      await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'starting');
      await next('lesson-5');
      await page.locator('#lesson-5 [data-build]').click();
      assert.equal(await status('lesson-5'), 'Waiting for Linux and the C compiler…');
      await page.locator('#code-runner-open').click();
      await page.locator('[data-runner-stop]').click();
      await page.waitForFunction(() => document.querySelector('#lesson-5 [data-build]').getAttribute('aria-disabled') === 'false');
      assert.equal(await status('lesson-5'), 'Build stopped and Linux stopped. Your code and earlier results are kept.');
      await page.waitForTimeout(1500);
      assert.deepEqual(await state(), {state: 'stopped', boots: 3});
      console.log(`Lesson 1.2 build after Next during start-up ${afterStartMs} ms; boots 1`);
      await context.close();
    }
    // A start that fails after its page was left: the waiting build on the next
    // page ends with the error, and Linux does not start again.
    {
      const context = await browser.newContext({viewport: {width: 1280, height: 900}});
      const page = await context.newPage();
      watch(page);
      await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
      let open, held = false;
      const gate = new Promise(resolve => { open = resolve; });
      await context.route(new URL('/runtime-linux/', ch1).href + '**', async route => {
        held = true;
        await gate;
        await route.abort();
      });
      await page.goto(ch1 + 'lesson-1/');
      await page.locator('#lesson-1 [data-build]').click();
      for (let i = 0; !held; i++) {
        assert(i < 600, 'Linux start did not ask for its runtime');
        await page.waitForTimeout(100);
      }
      await page.locator('.pager a[rel=next]').click();
      await page.waitForURL(ch1 + 'lesson-2/');
      await page.locator('#lesson-2 [data-build]').click();
      assert.equal(await page.textContent('#lesson-2 [data-status]'), 'Waiting for Linux and the C compiler…');
      open();
      await page.waitForFunction(() => document.querySelector('#lesson-2 [data-build]').getAttribute('aria-disabled') === 'false', null, {timeout: 60000});
      assert.equal(await page.textContent('#lesson-2 [data-status]'),
        'Linux could not be loaded. Check your connection, then try again. Your code and output are kept.');
      await page.waitForTimeout(1500);
      assert.deepEqual(await page.evaluate(() => [window.cFoundryCodeRunner.state, window.cFoundryCodeRunner.boots]), ['stopped', 1]);
      await context.close();
    }
    // The home page has no editor. The header's Code runner can still start
    // Linux there. Leaving the home page while Linux starts keeps the start:
    // Lesson 1.1, opened from Start, builds on it.
    {
      const context = await browser.newContext({viewport: {width: 1280, height: 900}});
      const page = await context.newPage();
      watch(page);
      await page.addInitScript(() => { try { localStorage.setItem('c-foundry:code-runner-intro:2', '1'); } catch {} });
      await page.goto(root);
      await page.locator('header #code-runner-open').click();
      await page.locator('[data-runner-start]').click();
      await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'starting');
      await page.keyboard.press('Escape');
      await page.locator('[data-next-link]').click();
      await page.waitForURL(ch1 + 'lesson-1/');
      await page.locator('#lesson-1 [data-build]').click();
      await page.waitForFunction(() => document.querySelector('#lesson-1 [data-status]').textContent.includes('Built and ran'), null, {timeout: BOOT});
      assert.deepEqual(await page.evaluate(() => [window.cFoundryCodeRunner.state, window.cFoundryCodeRunner.boots]), ['ready', 1]);
      await context.close();
    }

    const context = await browser.newContext({viewport: {width: 1280, height: 900}, reducedMotion: 'reduce'});
    const page = await context.newPage();
    watch(page);
    const runner = () => page.evaluate(() => {
      const r = window.cFoundryCodeRunner;
      return {state: r.state, boots: r.boots, guest: r.worker?.mark ?? null, reason: r.reason, document: window.documentMark ?? null};
    });
    const wait = async (id, text) => {
      await page.waitForFunction(({id, text}) => {
        const article = document.getElementById(id);
        return article.querySelector('[data-build]').getAttribute('aria-disabled') !== 'true' && article.querySelector('[data-status]').textContent.includes(text);
      }, {id, text}, {timeout: BOOT});
    };
    const build = async (id, text = 'Built and ran') => {
      const start = Date.now();
      await page.locator(`#${id} [data-build]`).click();
      await wait(id, text);
      return Date.now() - start;
    };
    const focused = () => page.evaluate(() => {
      const node = document.activeElement;
      return node.id || node.getAttribute('data-runner-close') !== null && 'runner-close' || node.tagName + ':' + node.textContent.trim().slice(0, 40);
    });
    const follow = async (selector, url) => {
      await page.locator(selector).first().click();
      await page.waitForURL(url);
      await page.waitForFunction(() => document.activeElement?.matches('main h1, main [id]'));
    };
    // A lesson change: one lesson on the page, focus on its heading, and the
    // new page announced.
    const arrived = async heading => {
      assert.equal(await page.locator('article[data-lesson]').count(), 1);
      assert.equal(await page.evaluate(() => document.activeElement.matches('main h1')), true);
      assert.equal(await page.textContent('main h1'), heading);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-describedby')), 'lesson-place');
      assert.equal(await page.textContent('[data-route-announcer]'), await page.title());
      assert.equal(await page.getAttribute('[data-route-announcer]', 'aria-live'), 'polite');
    };

    // Source and licences (shared HC-35, HC-36, RRC-10): from a deep lesson link,
    // before Linux starts, the link beside Build and run is visible at both
    // widths, and it moves to the page's one block without changing the address.
    const sources = async (url) => {
      const link = page.locator('.lesson-run .controls a[data-source-link]');
      // On a phone it is in the step that has Build and run. No step before it starts Linux.
      if (!await link.isVisible()) await page.locator('.step[data-step=run] .step-title button').click();
      assert.equal(await link.innerText(), 'Source and licences');
      const box = await link.boundingBox();
      assert(box.height >= 44 && box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'link in view');
      const address = page.url();
      assert.equal(address.split('#')[0], url);
      await link.click();
      assert.equal(page.url(), address);
      assert.equal(await focused(), 'source-and-licences');
      // The link opened the closed block.
      assert.ok(await page.locator('#source-and-licences').isVisible());
      // The block's top is in the upper half of the view, or the whole block is in view.
      const [top, bottom, height] = await page.evaluate(() => {
        const box = document.getElementById('source-and-licences').getBoundingClientRect();
        return [box.top, box.bottom, innerHeight];
      });
      assert(top > -2 && (top < height / 2 || bottom <= height + 1), 'block in view, top ' + top + ', bottom ' + bottom);
    };
    // No row of source links after any lesson's Output; one block per page.
    const oneBlock = async () => {
      assert.equal(await page.locator('#source-and-licences').count(), 1);
      assert.equal(await page.locator('main a[href*="linux-base-source"]').count(), 0);
      assert.ok(await page.locator('footer .source-details > summary').isVisible());
    };
    for (const [width, height] of [[390, 844], [1280, 900]]) {
      await page.setViewportSize({width, height});
      await page.goto(ch2 + 'lesson-3/');
      await page.locator('header #code-runner-open').waitFor();
      await oneBlock();
      assert.equal(await page.locator('#source-and-licences').isVisible(), false);
      // Printing opens the block, then closes it again.
      await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
      assert.ok(await page.locator('#source-and-licences').isVisible());
      await page.evaluate(() => dispatchEvent(new Event('afterprint')));
      assert.equal(await page.locator('#source-and-licences').isVisible(), false);
      // The lesson starts Linux by itself (linux-line.mjs); the link starts no other.
      await page.waitForFunction(() => window.cFoundryCodeRunner.boots === 1);
      await sources(ch2 + 'lesson-3/');
      assert.equal((await runner()).boots, 1);
      // An address that names the block opens it.
      await page.goto('about:blank');
      await page.goto(ch2 + 'lesson-3/#source-and-licences');
      await page.locator('#source-and-licences').waitFor();
    }

    // First start in Lesson 1.1: the introduction opens once, focused on its
    // heading. Escape acknowledges it and returns focus to Build and run.
    await page.goto(ch1);
    await page.evaluate(() => {
      window.documentMark = 'one document';
      window.blockMark = document.getElementById('source-and-licences');
    });
    await page.setViewportSize({width: 390, height: 844});
    await shot(page, 'ch1-390');
    await page.setViewportSize({width: 1280, height: 900});
    await shot(page, 'ch1-1280');
    await follow('.lessons a[href="lesson-1/"]', ch1 + 'lesson-1/');
    await arrived('1.1 Run your first C program');
    // The lesson starts Linux by itself, quietly: no dialog covers the page, the line
    // says what Linux is doing and offers no start (linux-line.mjs).
    await page.waitForFunction(() => window.cFoundryCodeRunner.boots === 1);
    assert.equal(await page.locator('#code-runner-intro-dialog[open]').count(), 0);
    assert.match(await page.textContent('[data-linux-line] [role=status]'), /^Linux and the C compiler are starting\./);
    assert.equal(await page.locator('[data-linux-start]').isVisible(), false);
    await shot(page, 'lesson-1280');
    await page.setViewportSize({width: 390, height: 844});
    await shot(page, 'lesson-390');
    await page.setViewportSize({width: 1280, height: 900});
    const firstStart = Date.now();
    await page.locator('#lesson-1 [data-build]').click();
    await page.locator('#code-runner-intro-dialog').waitFor({state: 'visible'});
    assert.equal(await focused(), 'runner-intro-title');
    // It says what Linux is doing, and carries both warnings in plain sight.
    assert.match(await page.textContent('[data-intro-status]'), /^(Linux is starting\.|Building your program|Running your program)/);
    assert.equal(await page.textContent('#runner-intro-warnings'), 'Use trusted code only. Keep secrets out of the guest.');
    assert.ok(await page.locator('#runner-intro-warnings').isVisible());
    // It carries the block's links (HC-37, RRC-11) in one closed line, reachable by Tab.
    const introLinks = await page.locator('#code-runner-intro-dialog [data-intro-sources] a').evaluateAll(links => links.map(a => a.href));
    const blockLinks = await page.locator('#source-and-licences a').evaluateAll(links => links.map(a => a.href));
    assert.deepEqual(introLinks, blockLinks);
    assert.ok(introLinks.some(href => href.endsWith('/linux-base-source.tar')));
    await page.focus('[data-intro-settings]');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.matches('[data-intro-sources] > summary')), true);
    assert.equal(await page.locator('[data-intro-sources] a').first().isVisible(), false);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('[data-intro-sources] a')), true);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.matches('[data-intro-settings]')), true);
    await page.setViewportSize({width: 390, height: 844});
    await shot(page, 'intro-390');
    await page.setViewportSize({width: 1280, height: 900});
    // Build and run is in a closed step at 390 px, and back beside the steps a moment later.
    await page.locator('.is-steps.is-wide').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#code-runner-intro-dialog').waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => localStorage.getItem('c-foundry:code-runner-intro:2')), '1');
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#lesson-1 [data-build]')), true);
    await wait('lesson-1', 'Built and ran');
    const firstMs = Date.now() - firstStart;
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Hello, C!');
    await page.evaluate(() => { window.cFoundryCodeRunner.worker.mark = 'guest one'; });
    assert.deepEqual(await runner(), {state: 'ready', boots: 1, guest: 'guest one', reason: 'Ready for another build.', document: 'one document'});

    // Without a connection, Next does not load (issue 33). The lesson and its
    // running Linux stay, and the program builds again.
    await context.setOffline(true);
    await page.locator('.pager a[rel=next]').click();
    await page.locator('[data-not-loaded]').waitFor();
    assert.equal(await page.textContent('[data-not-loaded]'), 'The page you chose did not load, so this page stays open. ' +
      'Your work is still here, and Linux is still running. Check your connection, then try again.');
    assert.equal(page.url(), ch1 + 'lesson-1/');
    await build('lesson-1');
    assert.deepEqual(await runner(), {state: 'ready', boots: 1, guest: 'guest one', reason: 'Ready for another build.', document: 'one document'});
    await context.setOffline(false);

    // Next leads to Lesson 1.2 in the same document. Its first build needs no new boot.
    await follow('.pager a[rel=next]', ch1 + 'lesson-2/');
    await arrived('1.2 Statements in main run in order');
    assert.equal(await page.textContent('.place'), 'Chapter 1: Your first C program Lesson 2 of 5');
    assert.equal(await page.evaluate(() => document.getElementById('source-and-licences') === window.blockMark), true);
    await page.check('#lesson-2 input[value="Yes"]');
    const nextMs = await build('lesson-2');
    assert.equal(await page.textContent('#lesson-2 [data-output]'), 'First\nSecond');
    assert.deepEqual(await runner(), {state: 'ready', boots: 1, guest: 'guest one', reason: 'Ready for another build.', document: 'one document'});
    assert(nextMs < 30000, 'Lesson 1.2 build without a boot took ' + nextMs + ' ms');

    // The way to Chapter 2 keeps the document and the guest. Its list leads to
    // Lesson 2.1, whose first build needs no new boot.
    await follow('.place a', ch1);
    await follow('.place a', root);
    await follow('a[href="chapters/values/"]', ch2);
    assert.match(await page.title(), /Values/);
    // The block stays in place across the page change, and visible.
    assert.equal(await page.evaluate(() => document.getElementById('source-and-licences') === window.blockMark), true);
    await oneBlock();
    assert.equal(await page.locator('#source-and-licences a[href="../../LICENSE.txt"]').count(), 1);
    // The page has the shared style sheet and the course's own on.
    assert.deepEqual(await page.evaluate(() => [...document.styleSheets].filter(sheet => sheet.media.mediaText !== 'not all').map(sheet => sheet.href.split('/').at(-1).split('?')[0]).filter(name => ['course-parts.css', 'c-foundry.css'].includes(name))),
      ['course-parts.css', 'c-foundry.css']);
    await follow('.lessons a[href="lesson-1/"]', ch2 + 'lesson-1/');
    await arrived('2.1 Basic types and their printf formats');
    assert.equal(await page.locator('#source-and-licences a[href="../../../LICENSE.txt"]').count(), 1);
    const secondMs = await build('lesson-1');
    const after = await runner();
    assert.deepEqual(after, {state: 'ready', boots: 1, guest: 'guest one', reason: 'Ready for another build.', document: 'one document'});
    assert(secondMs < 30000, 'Chapter 2 build without a boot took ' + secondMs + ' ms');
    console.log(`First Lesson 1.1 build with boot ${firstMs} ms; Lesson 1.2 after Next ${nextMs} ms; Lesson 2.1 after the links ${secondMs} ms; boots ${after.boots}`);
    await page.setViewportSize({width: 390, height: 844});
    await shot(page, 'ch2-after-link-390');
    await page.setViewportSize({width: 1280, height: 900});
    await shot(page, 'ch2-after-link-1280');

    // Back and forward swap pages in the same document. Saved work returns.
    await page.goBack();
    await page.waitForURL(ch2);
    for (const url of [root, ch1, ch1 + 'lesson-2/']) {
      await page.goBack();
      await page.waitForURL(url);
    }
    // The choice made before the build was marked by it, and is kept.
    await page.locator('#lesson-2 [data-predict-result]').waitFor({state: 'attached'});
    assert.equal(await page.textContent('#lesson-2 [data-predict-result]'), 'You chose Yes. Answer: no third line.');
    await page.goBack();
    await page.waitForURL(ch1 + 'lesson-1/');
    await page.locator('#lesson-1 [data-output]').waitFor();
    assert.equal(await page.textContent('#lesson-1 [data-output]'), 'Hello, C!');
    assert.equal((await runner()).document, 'one document');
    // The same Linux still runs, so lesson 1.1's output is current: nothing calls it old.
    assert.equal(await page.textContent('#lesson-1 [data-status]'), '');
    assert.equal(await page.locator('#lesson-1 [data-stale]').isHidden(), true);
    assert.equal((await runner()).boots, 1);
    for (const url of [ch1 + 'lesson-2/', ch1, root, ch2, ch2 + 'lesson-1/']) {
      await page.goForward();
      await page.waitForURL(url);
    }
    await page.locator('#lesson-1 [data-output]').waitFor();
    assert.notEqual(await page.textContent('#lesson-1 [data-output]'), 'Output appears here after you build and run.');
    assert.deepEqual(await runner(), after);
    // A link from a chapter's last page to a lesson in another chapter opens that lesson's page.
    await follow('.place a', ch2);
    await follow('.place a', root);
    await follow('a[href="chapters/first-program/"]', ch1);
    await follow('.lessons a[href="task/"]', ch1 + 'task/');
    await follow('.pager a[rel=next]', ch2 + 'lesson-1/');
    await arrived('2.1 Basic types and their printf formats');
    // An old chapter link followed in the page also leads to the lesson, with one history entry.
    const entries = await page.evaluate(() => history.length);
    await page.evaluate(href => {
      const link = Object.assign(document.createElement('a'), {href});
      document.body.append(link);
      link.click();
      link.remove();
    }, ch2 + '#lesson-4');
    await page.waitForURL(ch2 + 'lesson-4/');
    await page.waitForFunction(() => document.activeElement?.matches('main h1'));
    await arrived('2.4 Keeping the fraction with a cast');
    assert.equal(await page.evaluate(() => history.length), entries + 1);
    assert.equal((await runner()).document, 'one document');
    // A link to Lesson 1.5's old folder, followed in the page, opens 1.5 in
    // place, at its new address, with the same Linux.
    await page.evaluate(href => {
      const link = Object.assign(document.createElement('a'), {href});
      document.body.append(link);
      link.click();
      link.remove();
    }, ch1 + 'lesson-6/');
    await page.waitForURL(ch1 + 'lesson-5/');
    await page.waitForFunction(() => document.activeElement?.matches('main h1'));
    await arrived('1.5 What printf returns');
    assert.equal(await page.evaluate(() => history.length), entries + 2);
    assert.deepEqual(await runner(), after);

    // The home page keeps the same guest. Its contents count the lessons whose
    // checks passed above, and Continue leads to the first one not done.
    await follow('header [data-home]', root);
    assert.match(await page.textContent('header [data-home]'), /^C\s+C Foundry$/);
    assert.equal(await page.locator('main .home-rows [data-state]').evaluateAll(all => all.reduce((sum, node) => sum + (/^(\d+) of/.exec(node.textContent) ? parseInt(node.textContent) : 0), 0)), await page.evaluate(() =>
      Object.keys(localStorage).filter(key => key.startsWith('c-foundry:pilot:') && JSON.parse(localStorage.getItem(key)).done === true).length));
    assert.deepEqual(await runner(), after);

    // Leaving a lesson while its build runs stops that job and Linux, and
    // keeps the code. The next build starts Linux again.
    await follow('a[href="chapters/first-program/"]', ch1);
    await follow('.lessons a[href="lesson-1/"]', ch1 + 'lesson-1/');
    await page.fill('#lesson-1 [data-code]', LOOP);
    await page.locator('#lesson-1 [data-build]').click();
    await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'running', null, {timeout: 60000});
    // Reduced motion: the busy badge does not spin.
    assert.equal(await page.locator('#code-runner-open .lab-header-badge > svg').evaluate(node => getComputedStyle(node).animationName), 'none');
    // While the program runs, the link beside Build and run keeps the lesson, the address and the job.
    await sources(ch1 + 'lesson-1/');
    assert.equal((await runner()).state, 'running');
    await follow('.pager a[rel=next]', ch1 + 'lesson-2/');
    const left = await runner();
    assert.deepEqual(left, {state: 'stopped', boots: 1, guest: null, reason: 'Build stopped and Linux stopped. Your code and earlier results are kept.', document: 'one document'});
    assert.match(await page.textContent('#lesson-2 [data-stale]'), /^(This output is from an earlier visit|Linux has stopped since this output)\./);
    await build('lesson-2');
    assert.equal((await runner()).boots, 2);
    await page.goBack();
    await page.waitForURL(ch1 + 'lesson-1/');
    await page.locator('#lesson-1 [data-code]').waitFor();
    assert.equal(await page.inputValue('#lesson-1 [data-code]'), LOOP);
    await page.goForward();
    await page.waitForURL(ch1 + 'lesson-2/');
    await oneBlock();

    // The runner panel covers a phone's screen, so it carries a short link that
    // closes it and moves to the block.
    await page.locator('#code-runner-open').click();
    await page.locator('#code-runner-dialog .runner-sources-link a').click();
    await page.locator('#code-runner-dialog').waitFor({state: 'hidden'});
    assert.equal(await focused(), 'source-and-licences');
    assert.equal(page.url(), ch1 + 'lesson-2/');
    // Settings has the source items beside Save, in one closed line.
    await page.locator('.source-details > summary').click();
    assert.equal(await page.locator('#source-and-licences').isVisible(), false);
    await page.locator('#app-status-open').click();
    // Beside Save, the source files sit under the contract's line, with the
    // same links, sizes and SHA-256 as the block. The other links stay outside.
    const saved = await page.evaluate(() => {
      const rows = selector => [...document.querySelectorAll(selector)].map(row => [row.querySelector('a').href, row.textContent]);
      return {block: rows('.runtime-sources .source-files > li'), panel: rows('#runtime-source-files > li'),
        line: document.querySelector('#runtime-source-files').previousElementSibling.textContent,
        all: [...document.querySelectorAll('#runtime-sources a')].map(link => link.href),
        links: [...document.querySelectorAll('.runtime-sources a')].map(link => link.href)};
    });
    assert.equal(saved.line, 'Complete corresponding source for exactly this version:');
    assert.equal(await page.locator('#runtime-source-files-title').isVisible(), false);
    await page.locator('#runtime-sources-line > summary').click();
    assert.equal(await page.locator('#runtime-source-files-title').isVisible(), true);
    assert.equal(await page.getByText('Complete corresponding source for exactly this version:').count(), 2, 'once in the block, once here');
    assert.equal(saved.block.length, 11);
    assert.deepEqual(saved.panel, saved.block);
    assert.deepEqual(saved.all.slice(0, -1), saved.links);
    assert.match(saved.all.at(-1), /-offline\.tar$/);
    await page.setViewportSize({width: 390, height: 844});
    await shot(page, 'settings-390');
    assert.equal(await page.evaluate(() => { const panel = document.querySelector('#app-status-dialog');
      return panel.scrollWidth <= panel.clientWidth; }), true);
    await page.setViewportSize({width: 1280, height: 900});
    // The compiler is chosen here, for every lesson. A choice in another tab shows here.
    assert.equal(await page.textContent('#app-status-title'), 'Settings');
    assert.equal(await page.isChecked('#settings-compiler input[value="gcc"]'), true);
    assert.equal(await page.locator('#settings-compiler .settings-note').first().textContent(), '', 'the two choices say enough');
    await page.check('#settings-compiler input[value="tinycc"]');
    assert.equal(await page.evaluate(() => localStorage.getItem('c-foundry:compiler')), 'tinycc');
    await page.evaluate(() => {
      localStorage.removeItem('c-foundry:compiler');
      dispatchEvent(new StorageEvent('storage', {key: 'c-foundry:compiler', newValue: null}));
    });
    assert.equal(await page.isChecked('#settings-compiler input[value="gcc"]'), true);
    await page.locator('[data-status-close]').click();
    await page.locator('#app-status-dialog').waitFor({state: 'hidden'});
    await follow('.pager a[rel=next]', ch1 + 'lesson-3/');
    // This lesson always uses GCC. A learner who chose TinyCC reads that in the lesson.
    const usesGcc = page.locator('article[data-lesson] [data-status] + [data-uses-gcc]');
    assert.equal(await usesGcc.count(), 0);
    for (const [compiler, lines] of [['tinycc', 1], ['gcc', 0]]) {
      await page.locator('#app-status-open').click();
      await page.check(`#settings-compiler input[value="${compiler}"]`);
      await page.locator('[data-status-close]').click();
      assert.equal(await usesGcc.count(), lines);
    }
    // Lesson 1.3 builds with GCC whatever the choice, and Settings says so.
    assert.match(await page.textContent('#settings-compiler .settings-note'), /^This lesson always uses GCC/);

    // Keep ready 5 minutes: after 5 idle minutes Linux stops and frees its
    // memory. The header's Start then prepares it without running anything.
    await page.locator('#code-runner-open').click();
    assert.equal(await focused(), 'runner-close');
    await page.selectOption('#code-runner-timeout', '5');
    assert.notEqual(await page.textContent('[data-runner-memory]'), '0.0 MiB');
    await page.setViewportSize({width: 390, height: 844});
    await shot(page, 'panel-390');
    await page.setViewportSize({width: 1280, height: 900});
    await shot(page, 'panel-1280');
    await page.keyboard.press('Escape');
    assert.equal(await focused(), 'code-runner-open');
    assert.equal(await page.evaluate(() => localStorage.getItem('c-foundry:code-runner-idle-minutes')), '5');
    await page.evaluate(() => {
      window.cFoundryCodeRunner.idleSince -= 6 * 60_000;
      dispatchEvent(new Event('focus'));
    });
    assert.deepEqual(await runner(), {state: 'stopped', boots: 2, guest: null, reason: 'Linux stopped after 5 minutes without a build. Your code and results are kept.', document: 'one document'});
    assert.equal(await page.getAttribute('#code-runner-open .lab-header-badge', 'data-badge'), 'neutral');
    await page.locator('#code-runner-open').click();
    assert.equal(await page.textContent('[data-runner-memory]'), '0.0 MiB');
    const outputs = await page.locator('[data-output]').allTextContents();
    await page.locator('[data-runner-start]').click();
    await page.waitForFunction(() => window.cFoundryCodeRunner.state === 'ready', null, {timeout: BOOT});
    assert.equal((await runner()).boots, 3);
    assert.deepEqual(await page.locator('[data-output]').allTextContents(), outputs);
    await page.keyboard.press('Escape');
    const preparedMs = await build('lesson-3');
    assert.equal((await runner()).boots, 3);
    console.log(`Build after the header's Start ${preparedMs} ms`);

    // Keyboard: each header dialog opens from the keyboard, focuses inside,
    // and returns focus to its control on Escape.
    for (const [control, dialog, inside] of [
      ['#code-runner-open', '#code-runner-dialog', '[data-runner-close]'],
      ['#app-status-open', '#app-status-dialog', '#app-status-dialog button'],
      ['#manuals-open', '#manuals-dialog', '[data-manuals-close]'],
    ]) {
      await page.focus(control);
      await page.keyboard.press('Enter');
      await page.locator(dialog).waitFor({state: 'visible'});
      assert.equal(await page.evaluate(selector => document.activeElement === document.querySelector(selector), inside), true, control);
      if (control === '#app-status-open') {
        await page.setViewportSize({width: 390, height: 844});
        await shot(page, 'status-390');
        await page.setViewportSize({width: 1280, height: 900});
      }
      await page.keyboard.press('Escape');
      await page.locator(dialog).waitFor({state: 'hidden'});
      assert.equal(await focused(), control.slice(1));
    }
    // The Settings panel's close event comes in a later task. It must not take focus back
    // from a control the learner has moved to (the cause of a flaky Manuals check).
    await page.locator('#app-status-open').click();
    assert.equal(await page.evaluate(() => new Promise(resolve => {
      document.getElementById('app-status-dialog').close();
      document.getElementById('manuals-open').focus();
      setTimeout(() => resolve(document.activeElement.id), 50);
    })), 'manuals-open');
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
    await page.locator('#app-status-open').click();
    await page.check(`#settings-theme input[value="${theme === 'dark' ? 'light' : 'dark'}"]`);
    await page.keyboard.press('Escape');
    assert.notEqual(await page.evaluate(() => document.documentElement.dataset.theme ?? ''), theme);
    await shot(page, 'ch2-theme-1280');
    // Tab from the top reaches the home link, then the header controls in order.
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
    await page.focus('header [data-home]');
    const order = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      order.push(await focused());
    }
    assert.deepEqual(order, ['code-runner-open', 'manuals-open', 'app-status-open']);
    // Forced colours: controls keep a visible focus outline.
    await page.emulateMedia({forcedColors: 'active'});
    await page.focus('#code-runner-open');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    assert.notEqual(await page.locator('#code-runner-open').evaluate(node => getComputedStyle(node).outlineStyle), 'none');
    await page.emulateMedia({forcedColors: 'none'});

    // The recovery dialog: Escape keeps the lesson and returns focus. Reload
    // saves first; if saving fails, the page does not reload.
    await page.focus('#lesson-3 [data-build]');
    await page.evaluate(() => window.cFoundryCodeRunner.showRuntimeRecovery());
    await page.locator('#runtime-recovery-dialog').waitFor({state: 'visible'});
    assert.equal(await focused(), 'runtime-recovery-title');
    await page.keyboard.press('Escape');
    await page.locator('#runtime-recovery-dialog').waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#lesson-3 [data-build]')), true);
    await page.evaluate(() => {
      window.keepSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = () => { throw Error('Storage is full.'); };
      window.cFoundryCodeRunner.showRuntimeRecovery();
    });
    await page.locator('[data-runtime-reload]').click();
    await page.locator('#runtime-recovery-dialog-error').waitFor({state: 'visible'});
    assert.match(await page.textContent('#runtime-recovery-dialog-error'), /^Reload cancelled: Storage is full\./);
    assert.equal((await runner()).document, 'one document');
    await page.evaluate(() => { Storage.prototype.setItem = window.keepSetItem; });
    await Promise.all([page.waitForEvent('load'), page.locator('[data-runtime-reload]').click()]);
    await page.waitForURL(ch1 + 'lesson-3/');
    await page.locator('#lesson-3 [data-output]').waitFor();
    assert.equal((await runner()).document, null);
    assert.notEqual(await page.textContent('#lesson-3 [data-output]'), 'Output appears here after you build and run.');

    assert.deepEqual(errors, []);
    console.log('PASS one document and one Linux across the course');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
