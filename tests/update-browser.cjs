// An update of the course while a learner has it: a new page never gets the
// earlier styles and scripts, although the site lets a browser use a file for
// ten minutes without asking, as GitHub Pages does. A tab that was open before
// the update loads a new page in full, and keeps the learner's work.
// Starts its own server. BROWSER=firefox or webkit.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const playwright = require('playwright');

const ENGINE = process.env.BROWSER || 'chromium';
const SITE = path.resolve(__dirname, '../site');
const TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml'};
const A = 'chapters/values/lesson-1/', B = 'chapters/values/lesson-2/', C = 'chapters/values/lesson-3/';

async function versions() {
  const {listCourseFiles} = await import(path.join(SITE, 'shell/course-files.mjs'));
  const now = Object.fromEntries(fs.readdirSync(SITE, {recursive: true}).map(String).filter(name => fs.statSync(path.join(SITE, name)).isFile())
    .map(name => [name, fs.readFileSync(path.join(SITE, name))]));
  now['runtime.json'] = fs.readFileSync(path.join(SITE, '../runtime.json'));
  const next = {...now};
  for (const name of Object.keys(next)) if (name.endsWith('.html')) next[name] = Buffer.from(String(next[name]).replace(/\?v=\w+"/g, '?v=0123456789ab"'));
  // A style, the first script, and a script that a script loads.
  next['c-foundry.css'] = Buffer.from(next['c-foundry.css'] + '\n:root { --update: 2; }\n');
  next['app.mjs'] = Buffer.from(next['app.mjs'] + "\ndocument.documentElement.dataset.first = '2';\n");
  next['router.mjs'] = Buffer.from(next['router.mjs'] + "\ndocument.documentElement.dataset.second = '2';\n");
  next['course-files.json'] = Buffer.from(JSON.stringify(await listCourseFiles(next)));
  return [now, next];
}

(async () => {
  const [now, next] = await versions();
  let files = now;
  const server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://x').pathname.replace(/^\/c-foundry\//, '').replace(/(^|\/)$/, '$1index.html');
    const body = files[name];
    if (!body) return response.writeHead(404).end();
    const tag = '"' + createHash('sha256').update(body).digest('hex').slice(0, 16) + '"';
    const head = {'Cache-Control': 'max-age=600', ETag: tag, 'Content-Type': TYPES[path.extname(name)] ?? 'text/plain'};
    if (request.headers['if-none-match'] === tag) return response.writeHead(304, head).end();
    return response.writeHead(200, head).end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const course = `http://127.0.0.1:${server.address().port}/c-foundry/`;
  const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' ? {executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome'} : {});
  const open = async () => {
    files = now;
    const page = await (await browser.newContext({viewport: {width: 390, height: 844}})).newPage();
    await page.goto(course + A);
    await page.waitForFunction(() => window.cFoundryOfflineReady, null, {timeout: 60_000});
    await page.goto(course + B);
    await page.waitForFunction(() => window.cFoundryOfflineReady, null, {timeout: 60_000});
    return page;
  };
  const seen = page => page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--update').trim(),
    document.documentElement.dataset.first ?? '', document.documentElement.dataset.second ?? ''].join('|'));
  const lesson = (page, id) => page.waitForSelector(`article[data-lesson="values-${id}"]`);
  try {
    // By its address.
    let page = await open();
    assert.equal(await seen(page), '||');
    files = next;
    await page.goto(course + C);
    await page.waitForFunction(() => window.cFoundryOfflineReady, null, {timeout: 60_000});
    assert.equal(await seen(page), '2|2|2', 'a page opened after the update');
    await page.context().close();

    // By a link in a tab that was open before the update.
    page = await open();
    await page.evaluate(() => { window.mark = 'same'; });
    await page.locator('[data-code]').focus();
    await page.keyboard.type('// mine');
    await page.locator('.pager a[rel=prev]').click();
    await lesson(page, 1);
    assert.equal(await page.evaluate(() => window.mark), 'same', 'without an update the document stays');
    await page.locator('.pager a[rel=next]').click();
    await lesson(page, 2);
    files = next;
    await page.locator('.pager a[rel=next]').click();
    await page.waitForFunction(() => document.documentElement.dataset.second === '2', null, {timeout: 60_000});
    await lesson(page, 3);
    assert.equal(await page.evaluate(() => window.mark), undefined, 'the new page came by a full load');
    assert.equal(await seen(page), '2|2|2', 'a page chosen in an open tab after the update');
    assert.equal(new URL(page.url()).pathname, '/c-foundry/' + C);
    // One full load is enough, and the work is here.
    await page.evaluate(() => { window.mark = 'new'; });
    await page.locator('.pager a[rel=prev]').click();
    await lesson(page, 2);
    assert.equal(await page.evaluate(() => window.mark), 'new');
    assert.match(await page.locator('[data-code]').inputValue(), /\/\/ mine/);
    await page.context().close();
    console.log('PASS an update of the course');
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
