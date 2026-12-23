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
const GONE = 'The page you chose was not found, so this page stays open. Your work is still here. The page may have moved.';
const html = {status: 200, contentType: 'text/html'};

// What the learner's network or the site does with the next page.
const FAULTS = {
  'no connection': [route => route.abort('internetdisconnected'), TRY],
  'an error of the site': [route => route.fulfill({...html, status: 500, body: 'Error'}), TRY],
  'nothing for 8 seconds': [() => {}, TRY],
  'a sign-in page elsewhere': [route => route.fulfill({status: 302, headers: {location: 'http://sign-in.invalid/'}}), TRY],
  'no such page': [route => route.fulfill({...html, status: 404, body: 'Not found'}), GONE],
  'another page in its place': [route => route.fulfill({...html, body: '<!doctype html><title>Sign in</title><p>Sign in'}), GONE],
};

(async () => {
  const browser = await playwright[ENGINE].launch({headless: true, ...(ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM} : {})});
  const errors = [];
  const box = page => page.locator('[data-not-loaded]');
  const open = async (width = 390) => {
    const context = await browser.newContext({viewport: {width, height: 844}, reducedMotion: 'reduce'});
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
      const next = page.locator('.lesson-pager a[rel=next]');
      await page.route(L3, fault);
      const length = await page.evaluate(() => history.length), start = Date.now();
      await next.focus();
      await page.keyboard.press('Enter');
      await box(page).waitFor();
      if (name.startsWith('nothing')) assert.ok(Date.now() - start >= 7900, 'waits 8 seconds');
      await same(page, name);
      assert.equal(await page.evaluate(() => history.length), length, name + ': no new entry');
      assert.equal(await box(page).locator('p').first().textContent(), words, name);
      assert.equal(await next.evaluate(node => node === document.activeElement), true, name + ': the focus stays on the link');
      await page.waitForFunction(text => document.querySelector('[data-route-announcer]').textContent === text, words);
      // Right under the link, in view, and no wider than the page.
      assert.equal(await box(page).evaluate(node => node.previousElementSibling.matches('.lesson-pager')), true, name);
      const seen = await box(page).boundingBox();
      assert.ok(seen.x >= 0 && seen.x + seen.width <= 390 && seen.y >= 0 && seen.y + seen.height <= 845, name + ': in view');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name);
      assert.equal(await box(page).locator('a').count(), words === GONE ? 1 : 0, name);
      if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, `${ENGINE}-${name.replaceAll(' ', '-')}.png`)});
      // A second failure has one message. Then the page is there again.
      await next.click();
      await page.waitForTimeout(name.startsWith('nothing') ? 8500 : 300);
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
      await page.locator('.lesson-pager a[rel=next]').click();
      await box(page).locator('a').click();
      await page.waitForFunction(() => window.mark === undefined && document.body.textContent.includes('Not found'));
      assert.equal(page.url(), L3);
      await page.context().close();
    }

    // Back and Forward, also over the entries that the steps make.
    for (const width of [390, 1280]) {
      const page = await open(width);
      await page.locator('.lesson-pager a[rel=next]').click();
      await arrives(page, L3, '1.3');
      await type(page);
      await page.locator('.lesson-pager a[rel=next]').click();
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
      await page.locator('.lesson-pager a[rel=next]').click();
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
      await page.locator('.lesson-pager a[rel=next]').click();
      await arrives(page, L3, '1.3');
      await type(page);
      let answer;
      await page.route(L2, route => { answer = () => route.continue(); });
      await page.evaluate(() => history.back());
      await page.waitForURL(L2);
      await page.waitForFunction(() => true);
      await page.evaluate(() => history.forward());
      await page.waitForURL(L3);
      while (!answer) await page.waitForTimeout(20);
      await answer();
      await page.waitForTimeout(500);
      await same(page, 'changed mind', L3);
      assert.match(await page.textContent('main h1'), /^1\.3/);
      assert.equal(await box(page).count(), 0);
      await page.context().close();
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
      // And a lesson in the list of the home page.
      await page.route(L3, FAULTS['no connection'][0]);
      await page.locator('main li a[href$="lesson-3/"]').first().click();
      await box(page).waitFor();
      assert.equal(await box(page).evaluate(node => getComputedStyle(node).position), 'fixed');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, `${ENGINE}-home.png`)});
      await page.context().close();
    }
    assert.deepEqual(errors, []);
    console.log(`PASS a page that does not load, in ${ENGINE}: ${Object.keys(FAULTS).join(', ')}; the document, the code, the address, the history and the focus stay, the message is said once and goes when a page loads; Back and Forward; a changed mind; the header`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
