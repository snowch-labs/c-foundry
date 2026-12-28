// Runs shared's header check (platform/shell/tests/header-controls.cjs at the
// pinned revision) against the served course, unchanged. That check imports
// playwright/test for its expect() matchers. CI has only the shared locked
// harness, playwright-core, so this file supplies the few matchers it uses,
// with the same polling, and then loads the shared check.
// Usage: node tests/header-check.cjs URL...
const Module = require('node:module');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const TIMEOUT = 5000;
async function poll(check, message, timeout = TIMEOUT) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      if (await check()) return;
    } catch (error) {
      last = error;
    }
    if (Date.now() > end) throw Error(message + (last ? ': ' + last.message : ''));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
const matches = (actual, expected) => expected instanceof RegExp ? expected.test(actual) : actual === expected;

function expect(locator) {
  const describe = String(locator);
  return {
    toHaveCount: (count, { timeout } = {}) =>
      poll(async () => (await locator.count()) === count, `${describe} count ${count}`, timeout),
    toHaveAttribute: (name, value) =>
      poll(async () => matches(await locator.getAttribute(name), value), `${describe} ${name}=${value}`),
    toHaveText: (value) =>
      poll(async () => matches((await locator.textContent()).trim(), value), `${describe} text ${value}`),
    toBeChecked: () => poll(() => locator.isChecked(), `${describe} checked`),
    toBeVisible: () => poll(() => locator.isVisible(), `${describe} visible`),
    toBeHidden: () => poll(() => locator.isHidden(), `${describe} hidden`),
    toBeFocused: () =>
      poll(() => locator.evaluate((node) => node === document.activeElement), `${describe} focused`),
  };
}

// The shared check reads the header of a page whose code runner is idle. A C Foundry
// lesson starts Linux by itself (linux-line.mjs), unless the browser asks to save
// data, so every context it opens does.
const saveData = () => Object.defineProperty(navigator, 'connection', {configurable: true, value: {saveData: true}});
const quiet = {
  launch: async (...args) => {
    const browser = await chromium.launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...options) => {
      const context = await newContext(...options);
      await context.addInitScript(saveData);
      return context;
    };
    return browser;
  },
};
const shim = path.join(__dirname, 'playwright-test-shim.cjs');
require.cache[shim] = Object.assign(new Module(shim), { id: shim, filename: shim, loaded: true, exports: { chromium: quiet, expect } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'playwright/test' ? shim : resolve.call(this, request, ...rest);
};
assert(process.argv.length > 2, 'Pass one or more served course URLs.');
require(path.resolve(__dirname, '../.work/shared/platform/shell/tests/header-controls.cjs'));
