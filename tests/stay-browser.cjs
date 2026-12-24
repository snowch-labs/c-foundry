// A page that does not load leaves the open lesson as it is: the same document,
// the code, the address and the history, with a message that says so. No Linux
// here; tests/document-browser.cjs checks that a running Linux stays.
// BROWSER chooses chromium, firefox or webkit. Set SHOTS to save pictures.
const playwright = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = process.env.ROOT || 'http://127.0.0.1:8156/c-foundry/';
const ch1 = root + 'chapters/first-program/', L2 = ch1 + 'lesson-2/', L3 = ch1 + 'lesson-3/';
const ENGINE = process.env.BROWSER || 'chromium';
const TRY = 'The page you chose did not load, so this page stays open. Your work is still here. Check your connection, then try again.';
const LATER = TRY.replace('Check your connection, then try again.', 'Try again in a minute.');
const GONE = 'The page you chose was not found, so this page stays open. Your work is still here. The page may have moved.';
const OTHER = 'Something else came in place of the page you chose, so this page stays open. Your work is still here. Your network may want you to sign in first.';
const ANYWAY = ' A link in the message opens the page anyway.';
const LOADING = 'Loading the page you chose. This page stays open until the new page is ready.';
const html = {status: 200, contentType: 'text/html'};

// What the learner's network or the site does with the next page.
const FAULTS = {
  'no connection': [route => route.abort('internetdisconnected'), TRY],
  'an error of the site': [route => route.fulfill({...html, status: 500, body: 'Error'}), LATER],
  'nothing for 8 seconds': [() => {}, TRY],
  'a sign-in page elsewhere': [route => route.fulfill({status: 302, headers: {location: 'http://sign-in.invalid/'}}), TRY],
  'no such page': [route => route.fulfill({...html, status: 404, body: 'Not found'}), GONE],
  'another page in its place': [route => route.fulfill({...html, body: '<!doctype html><title>Sign in</title><p>Sign in'}), OTHER],
};
// Playwright's WebKit cannot answer a request with a redirect.
if (ENGINE === 'webkit') delete FAULTS['a sign-in page elsewhere'];

(async () => {
  const browser = await playwright[ENGINE].launch({headless: true, ...(ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM} : {})});
  const errors = [];
  const box = page => page.locator('[data-not-loaded]');
  const open = async (width = 390) => {
    // Without the service worker, because the faults below are put between the page and the site.
    // tests/offline-browser.cjs has the worker, with a server that ends every connection.
    const context = await browser.newContext({viewport: {width, height: 844}, reducedMotion: 'reduce', serviceWorkers: 'block'});
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(L2);
    await page.locator('header #code-runner-open').waitFor();
    await page.locator('.is-steps').waitFor();
    await page.evaluate(() => { window.mark = 'same'; });
    return page;
  };
  const type = async page => {
    await page.locator('[data-code]').focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('// mine');
  };
  const same = async (page, name, url = L2) => {
    assert.equal(await page.evaluate(() => window.mark), 'same', name + ': the document stays');
    assert.equal(page.url(), url, name + ': the address');
    assert.match(await page.locator('[data-code]').inputValue(), /\/\/ mine/, name + ': the code');
  };
  const arrives = async (page, url, heading) => {
    await page.waitForURL(url);
    await page.waitForFunction(text => document.querySelector('main h1').textContent.startsWith(text), heading);
    assert.equal(await box(page).count(), 0, 'the message goes when a page loads');
    assert.equal(await page.evaluate(() => window.mark), 'same');
  };
  try {
    for (const [name, [fault, words]] of Object.entries(FAULTS)) {
      const page = await open();
      await type(page);
      const next = page.locator('.pager a[rel=next]');
      await page.route(L3, fault);
      const length = await page.evaluate(() => history.length), start = Date.now();
      await next.focus();
      await page.keyboard.press('Enter');
      if (name.startsWith('nothing')) {
        await page.locator('[data-loading]').waitFor();
        assert.equal(await page.textContent('[data-loading]'), LOADING);
        assert.ok(Date.now() - start >= 900, 'a quick page shows no such line');
      }
      await box(page).waitFor();
      assert.equal(await page.locator('[data-loading]').count(), 0);
      if (name.startsWith('nothing')) assert.ok(Date.now() - start >= 7900, 'waits 8 seconds');
      await same(page, name);
      assert.equal(await page.evaluate(() => history.length), length, name + ': no new entry');
      assert.equal(await box(page).locator('p').first().textContent(), words, name);
      assert.equal(await next.evaluate(node => node === document.activeElement), true, name + ': the focus stays on the link');
      await page.waitForFunction(text => document.querySelector('[data-route-announcer]').textContent === text, words + (words === GONE || words === OTHER ? ANYWAY : ''));
      // Right under the link, in view, and no wider than the page.
      assert.equal(await box(page).evaluate(node => node.previousElementSibling.matches('.pager')), true, name);
      const seen = await box(page).boundingBox();
      assert.ok(seen.x >= 0 && seen.x + seen.width <= 390 && seen.y >= 0 && seen.y + seen.height <= 845, name + ': in view');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name);
      assert.equal(await box(page).locator('a').count(), words === GONE || words === OTHER ? 1 : 0, name);
      if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, `${ENGINE}-${name.replaceAll(' ', '-')}.png`)});
      // A second try takes the old message away, and fails with one message. Then
      // the page is there again.
      await next.evaluate(node => { node.click(); window.left = document.querySelectorAll('[data-not-loaded]').length; });
      assert.equal(await page.evaluate(() => window.left), 0, name + ': a new try looks new');
      await box(page).waitFor();
      assert.equal(await box(page).count(), 1, name);
      await page.unroute(L3);
      await next.click();
      await arrives(page, L3, '1.3');
      await page.goBack();
      await arrives(page, L2, '1.2');
      await same(page, name + ', then back');
      await page.context().close();
    }

    // The learner may load the address of a page that was not found.
    {
      const page = await open();
      await type(page);
      await page.route(L3, FAULTS['no such page'][0]);
      await page.locator('.pager a[rel=next]').click();
      await box(page).locator('a').click();
      await page.waitForFunction(() => window.mark === undefined && document.body.textContent.includes('Not found'));
      assert.equal(page.url(), L3);
      await page.context().close();
    }

    // Back and Forward, also over the entries that the steps make.
    for (const width of [390, 1280]) {
      const page = await open(width);
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, L3, '1.3');
      await type(page);
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, ch1 + 'lesson-4/', '1.4');
      await page.goBack();
      await arrives(page, L3, '1.3');
      // A step of lesson 1.3 is an entry of its own.
      const length = await page.evaluate(() => history.length);
      await page.locator('[data-next]:visible').first().click();
      await page.waitForFunction(() => location.hash);
      const at = page.url(), step = await page.evaluate(() => document.querySelector('.steps').dataset.current);
      await page.context().route('**/lesson-2/', FAULTS['no connection'][0]);
      await page.evaluate(() => history.go(-2));
      await box(page).waitFor();
      await page.waitForURL(at);
      await same(page, 'back at ' + width, at);
      assert.equal(await page.evaluate(() => document.querySelector('.steps').dataset.current), step, 'the step stays');
      assert.equal(await box(page).evaluate(node => getComputedStyle(node).position), 'fixed');
      if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, `${ENGINE}-back-${width}.png`)});
      const seen = await box(page).boundingBox();
      assert.ok(seen.y >= 0 && seen.y + seen.height <= 844, 'in view');
      await box(page).getByRole('button', {name: 'Close this message'}).click();
      assert.equal(await box(page).count(), 0);
      assert.ok(await page.evaluate(() => history.length) <= length, 'no entry is added');
      // Again, and this time it loads: the history is as it was.
      await page.context().unroute('**/lesson-2/');
      await page.evaluate(() => history.go(-2));
      await arrives(page, L2, '1.2');
      await page.goForward();
      await arrives(page, L3, '1.3');
      await page.goForward();
      await page.waitForURL(at);
      // Forward to a page that does not load.
      await page.goto(L3);
      await page.evaluate(() => { window.mark = 'same'; });
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, ch1 + 'lesson-4/', '1.4');
      await page.goBack();
      await arrives(page, L3, '1.3');
      // A reload forgets the pages that came before, and keeps the history.
      await page.reload();
      await page.locator('.is-steps').waitFor();
      await page.evaluate(() => { window.mark = 'same'; });
      await page.context().route('**/lesson-4/', FAULTS['an error of the site'][0]);
      await page.evaluate(() => history.forward());
      await box(page).waitFor();
      await page.waitForURL(L3);
      await same(page, 'forward', L3);
      await page.context().unroute('**/lesson-4/');
      await page.goForward();
      await arrives(page, ch1 + 'lesson-4/', '1.4');
      await page.context().close();
    }

    // A learner who goes back to the open page before the other one came stays there.
    {
      const page = await open();
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, L3, '1.3');
      await type(page);
      let answer;
      await page.route(L2, route => { answer = () => route.continue(); });
      await page.evaluate(() => history.back());
      while (!answer) await page.waitForTimeout(20);
      // The address is that of the open page while the other one is on its way.
      await page.waitForURL(L3);
      await page.locator('[data-next]:visible').first().click();
      await page.waitForFunction(() => location.hash);
      const at = page.url();
      await answer();
      await page.waitForTimeout(500);
      await same(page, 'changed mind', at);
      assert.match(await page.textContent('main h1'), /^1\.3/);
      assert.equal(await box(page).count() + await page.locator('[data-loading]').count(), 0);
      // The history is whole: Back to the first step of 1.3, then to 1.2.
      await page.goBack();
      await page.waitForURL(L3);
      await page.unroute(L2);
      await page.goBack();
      await arrives(page, L2, '1.2');
      await page.context().close();
    }

    // A link or a step that is chosen while Back is on its way (code look at 2f4ec18).
    for (const fails of [false, true]) {
      const page = await open();
      await page.locator('header [data-home]').click();
      await arrives(page, root, 'Learn C');
      await page.reload();
      await page.locator('[data-next-link]').waitFor();
      await page.evaluate(() => { window.mark = 'same'; });
      await page.route(L2, async route => {
        await new Promise(resolve => setTimeout(resolve, 1500));
        await (fails ? route.abort('internetdisconnected') : route.continue()).catch(() => {});
      });
      // At once, before the browser has come back to the open page's entry.
      await page.evaluate(() => {
        addEventListener('popstate', () => document.querySelector('main li a[href="chapters/values/"]').click(), {once: true});
        history.back();
      });
      await arrives(page, root + 'chapters/values/', 'Chapter 2');
      await page.waitForTimeout(2000);
      assert.equal(page.url(), root + 'chapters/values/');
      assert.equal(await page.evaluate(() => window.mark), 'same', 'a link during Back keeps the document');
      assert.equal(await box(page).count(), 0);
      await page.goBack();
      await arrives(page, root, 'Learn C');
      await page.context().close();
    }
    {
      const page = await open();
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, L3, '1.3');
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, ch1 + 'lesson-4/', '1.4');
      await page.reload();
      await page.locator('.is-steps').waitFor();
      await page.evaluate(() => { window.mark = 'same'; });
      let tries = 0;
      await page.route(L3, async route => {
        tries += 1;
        await new Promise(resolve => setTimeout(resolve, 1500));
        await route.abort('internetdisconnected').catch(() => {});
      });
      await page.evaluate(() => {
        addEventListener('popstate', () => document.querySelector('[data-step=run] .step-title button').click(), {once: true});
        history.back();
      });
      await page.waitForTimeout(2500);
      assert.equal(tries, 1);
      assert.equal(new URL(page.url()).pathname, new URL(ch1 + 'lesson-4/').pathname, 'the address is that of the open page');
      assert.match(page.url(), /#step-2$/);
      assert.match(await page.textContent('main h1'), /^1\.4/);
      await page.goBack();
      await page.waitForURL(ch1 + 'lesson-4/');
      await page.unroute(L3);
      await page.goBack();
      await arrives(page, L3, '1.3');
      await page.goBack();
      await arrives(page, L2, '1.2');
      await page.context().close();
    }

    // A step that is opened while Next is on its way ends the wait, and its line.
    {
      const page = await open();
      await page.route(L3, async route => {
        await new Promise(resolve => setTimeout(resolve, 3000));
        await route.continue().catch(() => {});
      });
      await page.locator('.pager a[rel=next]').click();
      await page.locator('[data-loading]').waitFor();
      await page.locator('[data-step=run] .step-title button').click();
      assert.equal(await page.locator('[data-loading]').count(), 0, 'no line about a page that is not wanted any more');
      await page.waitForTimeout(3000);
      assert.match(await page.textContent('main h1'), /^1\.2/);
      assert.equal(await box(page).count(), 0);
      await page.context().close();
    }

    // A slow page that keeps sending loads, however long it takes.
    {
      const page = await open();
      const body = await (await page.request.get(L3)).text(), parts = 5, size = Math.ceil(body.length / parts);
      await page.evaluate(({url, body, parts, size}) => {
        const before = window.fetch;
        window.fetch = (input, options) => String(input) !== url ? before(input, options) : Promise.resolve(new Response(new ReadableStream({
          async start(stream) {
            for (let i = 0; i < parts; i += 1) {
              await new Promise(resolve => setTimeout(resolve, 2500));
              if (options.signal.aborted) return stream.error(Error('Aborted'));
              stream.enqueue(new TextEncoder().encode(body.slice(i * size, (i + 1) * size)));
            }
            stream.close();
          },
        }), {headers: {'content-type': 'text/html'}}));
      }, {url: L3, body, parts, size});
      await page.locator('.pager a[rel=next]').click();
      await arrives(page, L3, '1.3');
      await page.context().close();
    }

    // At the foot of a phone's window: the end of the page is free, the button is
    // in view with large text, and Escape closes the message.
    for (const [width, height] of [[390, 740], [320, 740], [740, 360]]) {
      const page = await open(width);
      await page.setViewportSize({width, height});
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await page.route(root, FAULTS['no such page'][0]);
      await page.locator('header [data-home]').click();
      await box(page).waitFor();
      const button = await box(page).getByRole('button').boundingBox(), whole = await box(page).boundingBox();
      assert.ok(button.y >= whole.y && button.y + button.height <= whole.y + whole.height && button.y + button.height <= height, `the button at ${width}`);
      await page.evaluate(() => scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'}));
      const end = await page.locator('body > footer').boundingBox(), foot = await box(page).boundingBox();
      assert.ok(end.y + end.height <= foot.y, `the end of the page is free at ${width}`);
      if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, `${ENGINE}-large-${width}.png`)});
      await page.keyboard.press('Escape');
      assert.equal(await box(page).count(), 0);
      assert.equal(await page.evaluate(() => document.body.style.paddingBottom), '');
      await page.context().close();
    }

    // With storage blocked, the message does not say that the work is kept.
    {
      const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'});
      const page = await context.newPage();
      await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {get() { throw Error('denied'); }}));
      await page.goto(L2);
      await page.locator('.is-steps').waitFor();
      await page.route(L3, FAULTS['no such page'][0]);
      await page.locator('.pager a[rel=next]').click();
      assert.equal(await box(page).locator('p').nth(1).textContent(), 'Open the page anyway. Copy your code first: this browser does not keep your code.');
      await context.close();
    }

    // A link in the header, which stays when the page changes: the message is at the foot.
    {
      const page = await open();
      await type(page);
      await page.route(root, FAULTS['no connection'][0]);
      await page.locator('header [data-home]').click();
      await box(page).waitFor();
      await same(page, 'the home link');
      assert.equal(await box(page).evaluate(node => getComputedStyle(node).position), 'fixed');
      await page.unroute(root);
      await page.locator('header [data-home]').click();
      await arrives(page, root, 'Learn C');
      // And a chapter in the list of the home page.
      await page.route(root + 'chapters/values/', FAULTS['no connection'][0]);
      await page.locator('main .home-rows a[href="chapters/values/"]').click();
      await box(page).waitFor();
      assert.equal(await box(page).evaluate(node => getComputedStyle(node).position), 'fixed');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, `${ENGINE}-home.png`)});
      await page.context().close();
    }
    assert.deepEqual(errors, []);
    console.log(`PASS a page that does not load, in ${ENGINE}: ${Object.keys(FAULTS).join(', ')}; the document, the code, the address, the history and the focus stay, the message is said once and goes when a page loads; Back and Forward; a link or a step during Back; a slow page; large text; blocked storage; the header`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
