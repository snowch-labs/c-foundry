// The pictures of the lessons: at a phone's, a small phone's and a tablet's
// width, light and dark, with scripts and without. Needs the server of
// tests/check-browser.sh. SHOTS=DIR writes a picture of each.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const ROOT = process.env.URL || 'http://127.0.0.1:8156/c-foundry/';
const SITE = path.resolve(__dirname, '../site/chapters');
const LESSONS = fs.readdirSync(SITE, {recursive: true}).map(String).filter(name => name.endsWith('index.html') &&
  fs.readFileSync(path.join(SITE, name), 'utf8').includes('class="lesson-figure"')).map(name => path.dirname(name)).sort();

(async () => {
  assert.ok(LESSONS.length >= 9, 'every lesson with a picture is found');
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const options of [{width: 390, height: 844}, {width: 320, height: 640, colorScheme: 'dark'}, {width: 820, height: 1180}, {width: 390, height: 844, javaScriptEnabled: false}]) {
      const {width, height, ...rest} = options;
      const context = await browser.newContext({viewport: {width, height}, ...rest});
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      for (const lesson of LESSONS) {
        const scripts = options.javaScriptEnabled !== false;
        await page.goto(ROOT + 'chapters/' + lesson + '/');
        if (scripts) {
          // The picture stands in step 3, which explains once a program has run. This is the work of a learner who is there.
          await page.evaluate(() => {
            const {lesson} = document.querySelector('[data-lesson]').dataset;
            localStorage.setItem('c-foundry:pilot:' + lesson, JSON.stringify({form: 2, mode: 'example', code: document.querySelector('[data-code]').defaultValue,
              fix: null, choice: '', marked: true, opened: true, done: false, step: 'why', ran: '', told: true, fixed: false,
              // A record made now carries the question's version, as a page that changed its question gives one.
              questionVersion: document.querySelector('[data-predict]')?.dataset.questionVersion}));
          });
          await page.goto(ROOT + 'chapters/' + lesson + '/#step-3');
          await page.reload();
        }
        const figure = page.locator('.lesson-figure');
        await figure.waitFor();
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const label = `${lesson} at ${width}${scripts ? '' : ' without scripts'}`;
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ': no sideways scrolling');
        // Every word of a picture stays inside it and reads at 11 px or more, and no two names meet.
        const wrong = await figure.locator('svg').evaluateAll(all => all.filter(svg => svg.checkVisibility({visibilityProperty: true})).flatMap(svg => {
          const box = svg.getBoundingClientRect(), scale = box.width / svg.viewBox.baseVal.width;
          const words = [...svg.querySelectorAll('text')].map(text => ({text: text.textContent, size: parseFloat(getComputedStyle(text).fontSize) * scale, at: text.getBoundingClientRect()}));
          const meet = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 3 && b.top < a.bottom - 3;
          return [...words.filter(word => word.at.left < box.left || word.at.right > box.right || word.at.bottom > box.bottom || word.size < 11).map(word => word.text + ' ' + word.size),
            ...words.flatMap((one, index) => words.slice(index + 1).filter(two => meet(one.at, two.at)).map(two => one.text + ' meets ' + two.text))];
        }));
        assert.deepEqual(wrong, [], label);
        assert.ok(await figure.locator('svg').evaluateAll(all => all.every(svg => svg.getAttribute('aria-label')?.length > 20)), 'words for a screen reader');
        const frames = await figure.locator('.fig-frames > li').count();
        const shown = () => figure.locator('.fig-frames > li').evaluateAll(all => all.map(frame => frame.checkVisibility({visibilityProperty: true})));
        if (frames && !scripts) {
          assert.ok((await shown()).every(Boolean), 'all frames stand on the page');
          assert.equal(await figure.locator('[data-frames-go]').isVisible(), false);
        }
        if (frames && scripts) {
          const next = figure.locator('[data-frames-next]'), back = figure.locator('[data-frames-back]');
          // Its place in the picture: the page itself may still be scrolling to the step.
          const place = () => figure.evaluate(node => { const a = node.getBoundingClientRect(), b = node.querySelector('[data-frames-next]').getBoundingClientRect(); return [Math.round(b.x - a.x), Math.round(b.y - a.y), Math.round(a.height)]; });
          await next.scrollIntoViewIfNeeded();
          const first = await place();
          // One text at a time: what belongs to the frame. The rest of the step waits for the last frame.
          const others = () => figure.evaluate(node => [...node.parentElement.children].slice([...node.parentElement.children].indexOf(node) + 1)
            .concat(...node.closest('.step-body').querySelectorAll(':scope > .lesson-try, :scope > .step-next')).map(part => part.checkVisibility()));
          const skip = figure.locator('[data-frames-skip]');
          assert.equal(await skip.isVisible(), frames > 2);
          assert.equal(await back.getAttribute('aria-disabled'), 'true');
          for (let at = 0; at < frames; at++) {
            assert.deepEqual(await shown(), Array.from({length: frames}, (_, index) => index === at));
            assert.equal(await figure.locator('[data-frames-at]').textContent(), `${at + 1} of ${frames}`);
            // At the last frame the line with Skip goes from below the buttons.
            const kept = at === frames - 1 ? 2 : 3;
            assert.deepEqual((await place()).slice(0, kept), first.slice(0, kept), label + ': Next stays in its place');
            if (process.env.SHOTS) await figure.screenshot({path: path.join(process.env.SHOTS, `${lesson.replace('/', '-')}-${width}-${at}.png`)});
            // The program, the picture, the words and the buttons are in sight together.
            if (height >= 800) assert.ok((await figure.boundingBox()).height < height, label);
            if (at) assert.ok((await figure.locator('[role=status]').textContent()).startsWith(`${at + 1} of ${frames}. `), 'the change is read out');
            assert.ok((await others()).every(part => part === (at === frames - 1)), `${label}: the rest of the text at frame ${at + 1}`);
            assert.equal(await figure.locator('.primary').count(), at === frames - 1 ? 0 : 1, 'one main button');
            await next.focus();
            await page.keyboard.press('Enter');
          }
          assert.equal(await next.getAttribute('aria-disabled'), 'true');
          assert.ok(await next.evaluate(button => document.activeElement === button), 'the focus stays');
          await back.click();
          assert.equal(await figure.locator('[data-frames-at]').textContent(), `${frames - 1} of ${frames}`);
          assert.ok((await others()).every(Boolean), 'going back takes nothing away');
          await page.reload();
          await figure.waitFor();
          assert.ok((await others()).every(Boolean), 'and the text is there on the next visit');
          await page.emulateMedia({media: 'print'});
          assert.ok((await shown()).every(Boolean), 'paper has every frame');
          await page.emulateMedia({media: 'screen'});
          // Skip shows the last frame and the rest at once.
          await page.evaluate(() => { const name = 'c-foundry:pilot:' + document.querySelector('[data-lesson]').dataset.lesson; const old = JSON.parse(localStorage.getItem(name)); localStorage.setItem(name, JSON.stringify({...old, walked: undefined})); });
          await page.reload();
          await figure.waitFor();
          assert.ok((await others()).every(part => !part), 'it waits again');
          if (frames > 2) {
            await skip.click();
            // What sums up the program has a box of its own, as wide as the box of the picture.
            assert.deepEqual(await figure.evaluate(node => {
              const box = node.parentNode.querySelector(':scope>.whole-program'), [a, b] = [node, box].map(part => part.getBoundingClientRect());
              return [Boolean(box.querySelector('.whole-label').textContent), node.contains(box), Math.abs(a.left - b.left) < 1, Math.abs(a.right - b.right) < 1, a.bottom <= b.top, [...node.parentNode.children].at(-1) === box];
            }), [true, false, true, true, true, true], 'two boxes');
            assert.ok((await others()).every(Boolean) && (await shown()).at(-1), 'Skip');
            assert.ok(await next.evaluate(button => document.activeElement === button), 'the focus stays in the picture');
          }
        } else if (process.env.SHOTS && scripts) await figure.screenshot({path: path.join(process.env.SHOTS, `${lesson.replace('/', '-')}-${width}.png`)});
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(`PASS pictures of ${LESSONS.length} lessons at 320, 390 and 820 px, light and dark, by keyboard, and without scripts`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
