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
  // The first-start introduction has its own test (tests/document-browser.cjs).
  await page.addInitScript(()=>{try{localStorage.setItem('c-foundry:code-runner-intro:1','1')}catch{}});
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
  // The header's Code runner panel replaces the page's Stop Linux button.
  const free = async () => {
    if (rc4) return click('stop');
    await page.locator('#code-runner-open').click();
    await page.locator('[data-runner-free]').click();
    await page.keyboard.press('Escape');
  };
  // A runtime that cannot start opens the recovery dialog. Stay on lesson closes it.
  const stay = async () => {
    if (rc4) return;
    await page.locator('#runtime-recovery-dialog').waitFor({state:'visible'});
    await page.locator('[data-runtime-stay]').click();
  };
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
  // One Source and licences block per page (shared HC-35, HC-36, SD-1, RRC-2).
  const block = page.locator('#source-and-licences');
  const controls = rc4 ? page.locator('#runtime a') : block.locator('ul.source-files a, a[href*="releases/tag/"]');
  assert.equal(await controls.count(),rc4 ? 5 : 3);
  if (!rc4) {
    assert.ok(await block.isVisible());
    assert.ok(await block.getByText('Use trusted code only. Keep secrets out of the guest.').isVisible());
    assert.equal(await page.getByText('Use trusted code only').count(),1);
    // Nothing sits between the editor, its controls and Output, apart from a short
    // link to the block after Build and run and Run last build.
    // Run last build is off until the first build, so Tab goes from Build and run to the link.
    await page.locator('#build').focus();
    const short = page.locator('.controls a[data-source-link]');
    await page.keyboard.press('Tab');
    assert.equal(await short.innerText(),'Source and licences');
    assert.ok(await short.evaluate(a=>a===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('#output').evaluate(node=>node===document.activeElement));
    assert.equal(await page.innerText('.workspace-notes p'),'GCC 12.2 builds your code and runs it on Linux in this browser.');
    // The short link moves to the block without starting Linux or changing the address.
    const address = page.url();
    await short.click();
    assert.ok(await block.evaluate(node=>node===document.activeElement));
    assert.equal(page.url(),address);
    assert.equal(await page.evaluate(()=>window.cFoundryCodeRunner.boots),0);
  }
  await controls.nth(0).focus();
  for(const link of (await controls.all()).slice(1)){
    await page.keyboard.press('Tab');
    if (!rc4) while (!(await link.evaluate(a=>a===document.activeElement))) await page.keyboard.press('Tab');
    assert.ok(await link.isVisible());
    assert.ok(await link.evaluate(a=>a===document.activeElement));
  }
  const [tar, gzip] = rc4 ? [1, 0] : [0, 1];
  assert.equal(await controls.nth(gzip).getAttribute('href'),sourcePath);
  assert.equal(await controls.nth(tar).getAttribute('href'),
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
  await free();
  assert.ok(await page.isDisabled('#run'));
  // The original RC.4 page keeps only the draft and resets without asking.
  if (!rc4) assert.match(await page.textContent('#earlier'),/Linux has stopped since this output/);
  // Leave and come back: the draft, the prediction and the last output return, marked as earlier.
  await page.reload();
  await wait('Choose Build');
  assert.equal(await page.inputValue('#code'),'int main( {');
  if (!rc4) {
    assert.equal(await page.isChecked('[value=North]'),true);
    assert.equal(await page.textContent('#output'),'South');
    assert.equal(await page.textContent('#earlier'),'This output is from an earlier visit. Choose Build and run to update it.');
    assert.ok(await page.isDisabled('#run'));
    // Reset asks first. Cancelled, nothing changes.
    page.once('dialog',dialog=>dialog.dismiss());
    await click('reset');
    assert.equal(await page.inputValue('#code'),'int main( {');
    page.once('dialog',dialog=>dialog.accept());
  }
  await click('reset');
  assert.equal(await page.inputValue('#code'),original);
  assert.equal(await page.textContent('#output'),'Waiting for your first build.');
  if (!rc4) assert.equal(await page.isVisible('#earlier'),false);
  await page.route('**/complete-corresponding-source.tar.gz',r=>r.fulfill({status:404}));
  await click('build');
  await wait('Linux stopped');
  await stay();
  assert.match(await page.textContent('#output'),/source unavailable/);
  await page.unroute('**/complete-corresponding-source.tar.gz');
  await click('build');
  await wait('Built and ran');
  assert.equal(await page.textContent('#output'),'North');
  await free();
  // A failure to start does not replace the last real output.
  if (!rc4) {
    await page.route('**/complete-corresponding-source.tar.gz',r=>r.fulfill({status:404}));
    await click('build');
    await wait('Linux stopped');
    await stay();
    assert.equal(await page.textContent('#output'),'North');
    assert.match(await page.textContent('#status'),/source unavailable\. Your text and output are still here/);
    assert.match(await page.textContent('#earlier'),/Linux has stopped since this output/);
    await page.unroute('**/complete-corresponding-source.tar.gz');
  }
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('denied')}}));
  await page.reload();
  await wait('Choose Build');
  await page.fill('#code',edited);
  assert.match(await page.textContent('#storage'),/unavailable/);
  assert.deepEqual(errors,[]);
  console.log('PASS real Linux, GCC, keyboard, touch, feedback, compiler failure, source gate, retry, saved prediction and earlier output, reset confirmation, kept output after a failed start and storage' +
    (rc4 ? ' on the original RC.4 page' : ''));
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true});
  try { await verify(browser); } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
