const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
// The original RC.4 home page, deployed from 886723c and still live until a
// later deployment. It has no warning or notices link beside the controls.
// rc6_release.py pins the same digest.
const ORIGINAL_RC4 = '778c2289262d7abcf7daec42eae8632837bc084baa3a7052dbb7af46a1a106f0';

async function verify(browser) {
  const hosted = process.argv.includes('--hosted');
  const root = hosted ? 'https://snowch-labs.github.io/c-foundry/' : 'http://127.0.0.1:8156/c-foundry/';
  const sourcePath = '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz';
  const page = await browser.newPage({viewport:{width:360,height:800},hasTouch:true});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error') console.log(m.text().slice(0,260));});
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === new URL(sourcePath,root).href || url.startsWith(root) || url.startsWith('blob:')) return route.continue();
    errors.push('Unexpected request '+url);
    return route.abort();
  });
  const click = id => page.locator('#'+id).click();
  const wait = async text => {
    await page.waitForFunction(value => {
      const status = document.querySelector('#status').textContent;
      return status.includes(value) || status.includes('Linux stopped.');
    },text,{timeout:370000});
    const actual = await page.textContent('#status');
    assert.ok(actual.includes(text), actual+' '+await page.textContent('#output'));
  };
  const home = await page.goto(root);
  const rc4 = hosted && createHash('sha256').update(await home.body()).digest('hex') === ORIGINAL_RC4;
  await wait('Choose Build');
  assert.ok(await page.isDisabled('#run'));
  for (const width of [320,390,820,1280]) {
    await page.setViewportSize({width,height:800});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  const controls = page.locator('#runtime a');
  assert.equal(await controls.count(),5);
  if (!rc4)
    assert.ok(await page.getByText('Use trusted code only. Keep secrets out of the guest.').isVisible());
  await page.locator('#build').focus();
  // The notices link sits beside the controls and comes next in tab order.
  if (!rc4) {
    const notices = page.locator('.controls a[href="linux/site/index.html"]');
    await page.keyboard.press('Tab');
    assert.ok(await notices.isVisible());
    assert.equal(await notices.innerText(),'Runtime source and notices');
    assert.ok(await notices.evaluate(a=>a===document.activeElement));
  }
  for(const link of await controls.all()){
    await page.keyboard.press('Tab');
    assert.ok(await link.isVisible());
    assert.ok(await link.evaluate(a=>a===document.activeElement));
  }
  assert.equal(await controls.nth(0).getAttribute('href'),sourcePath);
  assert.equal(await controls.nth(1).getAttribute('href'),
    'https://github.com/snowch-labs/course-and-lab-shared/releases/download/v0.1.0-rc.4/complete-corresponding-source.tar');
  assert.equal(await controls.nth(2).getAttribute('href'),
    'https://github.com/snowch-labs/course-and-lab-shared/releases/tag/v0.1.0-rc.4');
  const index = await page.evaluate(async () => (await fetch('linux/site/index.html')).text());
  for (const link of (await controls.all()).slice(0,3))
    assert.ok(index.includes('href="'+await link.getAttribute('href')+'"'));
  for(const link of await page.locator('a[href^="linux/"]').all()){
    await link.focus();
    assert.ok(await link.evaluate(a=>a===document.activeElement));
    const url = new URL(await link.getAttribute('href'),root);
    const status = await page.evaluate(async url=>(await fetch(url,{method:'HEAD',redirect:'error'})).status,url.href);
    assert.equal(status,200);
  }
  await page.locator('#build').focus();
  await page.keyboard.press('Enter');
  await wait('Built and ran');
  assert.equal(await page.textContent('#output'),'North');
  const original = await page.inputValue('#code');
  const edited = original.replace('North','South');
  await page.fill('#code',edited);
  await page.check('[value=South]');
  await click('run');
  await wait('Ran the last');
  assert.equal(await page.textContent('#output'),'North');
  assert.match(await page.textContent('#feedback'),/Compare/);
  await page.check('[value=North]');
  await page.locator('#run').tap();
  await wait('Ran the last');
  assert.match(await page.textContent('#feedback'),/Correct/);
  await click('build');
  await wait('Built and ran');
  assert.equal(await page.textContent('#output'),'South');
  await page.fill('#code','int main( {');
  await click('build');
  await wait('Build failed');
  assert.match(await page.textContent('#output'),/error:/);
  await click('run');
  await wait('Ran the last');
  assert.equal(await page.textContent('#output'),'South');
  await click('stop');
  assert.ok(await page.isDisabled('#run'));
  await page.reload();
  await wait('Choose Build');
  assert.equal(await page.inputValue('#code'),'int main( {');
  await click('reset');
  assert.equal(await page.inputValue('#code'),original);
  await page.route('**/complete-corresponding-source.tar.gz',r=>r.fulfill({status:404}));
  await click('build');
  await wait('Linux stopped');
  assert.match(await page.textContent('#output'),/source unavailable/);
  await page.unroute('**/complete-corresponding-source.tar.gz');
  await click('build');
  await wait('Built and ran');
  assert.equal(await page.textContent('#output'),'North');
  await click('stop');
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('denied')}}));
  await page.reload();
  await wait('Choose Build');
  await page.fill('#code',edited);
  assert.match(await page.textContent('#storage'),/unavailable/);
  assert.deepEqual(errors,[]);
  console.log('PASS real Linux, GCC, keyboard, touch, feedback, compiler failure, source gate, retry, reset and storage' +
    (rc4 ? ' on the original RC.4 page' : ''));
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true});
  try { await verify(browser); } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
