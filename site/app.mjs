// The course application: one reading document with the shared header. The
// header's Code runner owns one Linux guest for the whole course. Links between
// the course's pages swap the page content in place (router.mjs), so the guest
// keeps running across every lesson of every chapter and the home page's
// contents. Each lesson and each chapter task has its own page.
import { defineShell } from './shell/config.mjs';
import { mountCodeRunner } from './shell/code-runner-host.mjs';
import { machineBackend } from './shell/backends.mjs';
import { mountHeaderControls } from './shell/header-controls.mjs';
import { mountManuals } from './shell/manuals.mjs';
import { createMachine, environment, runtime } from './machine.mjs';
import { readRuntimePin } from './shell/runtime-frame.mjs';
import { mountRuntimeOffline } from './shell/runtime-offline.mjs';
import { createRouter, reveal } from './router.mjs';
import { mountAppStatus } from './status.mjs';
import * as chapter from './chapters/pilot.mjs';
import * as contents from './home.mjs';

const ROOT = new URL('./', import.meta.url);
const LESSONS = {
  'chapters/first-program/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/values/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/decisions-loops/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/functions/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/arrays-text/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
};
// Lesson 1.5 was Lesson 1.6 until 2026-12-21. Its old folder holds a page that
// leads here without scripts; links to it move in place.
const RENAMED = {'chapters/first-program/lesson-6/': 'chapters/first-program/lesson-5/'};
const CHAPTERS = Object.keys(LESSONS);
const ROUTES = ['', ...CHAPTERS.flatMap(chapter => [chapter, ...LESSONS[chapter].map(lesson => chapter + lesson)])];
const gcc = {tool: 'GCC', docs: 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/', version: 'GCC 12.2'};
const printf = {tool: 'printf (Linux man-pages)', docs: 'https://man7.org/linux/man-pages/man3/printf.3.html', version: 'GNU C Library 2.36 on this page'};

export const shell = defineShell({
  appId: 'c-foundry',
  appName: 'C Foundry',
  runner: {
    runLabel: 'Build and run',
    headerTargets: ['header .header-actions'],
    // Startup counts towards the limit, and a first start over a slow
    // connection takes minutes. Programs have their own 30 second limit.
    timeoutMs: 360_000,
    text: {
      memoryLabel: 'Emulator memory allocated',
      timeLabel: 'Last build and run',
      measureNote: 'Memory is the emulator’s WebAssembly memory, which holds the guest’s 256 MiB. It excludes the rest of the browser. Time is wall time on this device from Build and run to the result, including any start of Linux.',
      keepReady: 'Keep Linux ready between builds',
      timeoutHelp: 'Linux stops and frees its memory after this time without a build. Saved in this browser.',
      introPolicy: label => `Linux stops after <span data-intro-minutes></span> minutes without a build. Use <strong>${label}</strong> in the header to change the time or free memory sooner. Your code and results are kept.`,
      busyRestart: label => `Wait for the build to finish, or use Stop run in ${label}, then try again.`,
      introPurpose: 'Linux and the C compiler run in this browser tab, on your device’s processor and memory. Keeping Linux ready means later builds, in every lesson and chapter, do not start it again.',
      introPreparing: () => 'Starting Linux and the C compiler. This does not run your program.',
      introRunning: 'Your build continues while this dialog is open.',
      introReady: 'Linux is ready. Choose Back to lesson, then Build and run.',
      introAfterRun: 'Return to the lesson to see the output or the compiler’s messages.',
    },
    messages: {
      idle: 'Linux starts on your first Build and run. It can take a few minutes.',
      startFailed: error => 'Linux could not start. ' + String(error).slice(0, 400) + ' Choose Build and run to try again.',
      waiting: 'Waiting for Linux and the C compiler…',
      busy: 'Another build is running. Wait for it to finish, then try again.',
      idleStopped: minutes => `Linux stopped after ${minutes} minutes without a build. Your code and results are kept.`,
      released: 'Linux stopped and its memory is free. Build and run starts it again.',
      runStopped: 'Build stopped and Linux stopped. Your code and earlier results are kept.',
      failed: 'Linux stopped. Build and run starts it again.',
      prepared: () => 'Linux and the C compiler are ready.',
      ready: 'Ready for another build.',
      crashed: 'Linux stopped unexpectedly. Build and run starts it again.',
      crashError: 'Linux stopped unexpectedly.',
      timeLimit: 'Linux stopped after 6 minutes without a response.',
      timedOut: () => 'Linux stopped after 6 minutes without a response. Your code is kept. Choose Build and run to try again.',
      startTimedOut: () => 'Linux did not start within 6 minutes. Your code is kept. Choose Build and run to try again.',
      cannotStart: 'Linux could not start. Build and run tries again.',
    },
  },
  manuals: {
    headerTargets: ['header .header-actions'],
    // The printf page is from the Linux man-pages project, not the GNU C Library.
    text: {docs: 'Read the manual'},
    references: Object.fromEntries(ROUTES.map(route => [route, route ? [gcc, printf] : [gcc]])),
  },
});

let page = null;
const runner = mountCodeRunner({
  ...shell.runner,
  createBackend: machineBackend(createMachine, {stages: {booting: 'Starting Linux…', running: 'Working…'}}),
  // The recovery dialog saves before it reloads. A failure cancels the reload.
  save: async () => page?.save(),
});

// Source and licences: one block per page, in the footer, which page changes
// keep in place. It is one line, closed by default, in a <details> that opens
// without scripts. The header's link beside Code runner and the short links in
// the runner and App status panels open it and move to it without changing the
// page or its address, before Linux starts and while a program runs.
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-source-link]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const block = document.getElementById('source-and-licences');
  if (!block || block.closest('[hidden]')) return;
  event.preventDefault();
  // The runner panel covers the page on a phone, and App status makes the page
  // inert, so the link closes them first.
  link.closest('#code-runner-dialog')?.querySelector('[data-runner-close]')?.click();
  link.closest('#app-status-dialog')?.close();
  reveal(block);
  block.scrollIntoView({block: 'start'});
  block.focus({preventScroll: true});
}, true);
// An address that ends in the block's name opens it, where the browser does
// not. Printing opens it, then closes it again if it was closed.
const named = () => {
  const block = location.hash === '#source-and-licences' && document.getElementById('source-and-licences');
  if (!block || block.closest('details[open]')) return;
  reveal(block);
  block.scrollIntoView({block: 'start'});
};
named();
addEventListener('hashchange', named);
let printing = [];
addEventListener('beforeprint', () => {
  printing = [...document.querySelectorAll('details.source-details:not([open])')];
  for (const box of printing) box.open = true;
});
addEventListener('afterprint', () => {
  for (const box of printing.splice(0)) box.open = false;
});

// The runner panel can start Linux and covers a phone's screen, so it carries
// one short link to the block.
const panel = document.getElementById('code-runner-dialog');
if (panel) {
  const note = document.createElement('p');
  note.className = 'runner-setting-note runner-sources-link';
  note.innerHTML = 'Linux and GCC: <a href="#source-and-licences" data-source-link>Source and licences</a>';
  panel.append(note);
}

// The first-start introduction carries the block's links, so they are on
// screen the first time the browser fetches Linux.
const intro = document.getElementById('code-runner-intro-dialog');
if (intro) {
  const sources = document.createElement('section');
  sources.className = 'runner-sources';
  sources.setAttribute('aria-labelledby', 'runner-intro-sources');
  sources.innerHTML = '<h3 id="runner-intro-sources">Source and licences</h3><ul></ul>';
  intro.append(sources);
  const list = sources.querySelector('ul');
  const fill = () => {
    const links = [...document.querySelectorAll('#source-and-licences a[href]')].filter(link => !link.closest('[hidden]'));
    list.replaceChildren(...links.map(link => {
      const item = document.createElement('li');
      const copy = document.createElement('a');
      copy.href = link.href;
      if (link.hasAttribute('download')) copy.setAttribute('download', '');
      copy.textContent = link.textContent;
      item.append(copy);
      return item;
    }));
  };
  fill();
  new MutationObserver(() => { if (intro.open) fill(); }).observe(intro, {attributes: true, attributeFilter: ['open']});
  // The shell cycles Tab between its two actions. With the links after them,
  // the cycle runs Back to lesson, Runner settings, each link, then back.
  intro.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const back = intro.querySelector('[data-intro-back]'), settings = intro.querySelector('[data-intro-settings]');
    const links = [...list.querySelectorAll('a')], last = links.at(-1), active = document.activeElement;
    if (!last) return;
    let next = null;
    if (!event.shiftKey && active === settings) next = links[0];
    else if (!event.shiftKey && active === last) next = back;
    else if (event.shiftKey && (active === back || active === intro.querySelector('h2'))) next = last;
    else if (event.shiftKey && active === links[0]) next = settings;
    else if (links.includes(active)) {
      event.stopPropagation();
      return;
    }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus();
  }, true);
}

// The pinned runtime's full save for offline use (rc.1). Its size is the sum
// of the version's offline-manifest.json; the archive's size and SHA-256 are
// the release asset's. The runtime's address comes only from runtime_url.
// tests/test_runtime_pin.py ties these values to the tag in runtime.json.
const RUNTIME_OFFLINE = {
  bytes: 316_485_922,
  archive: {
    url: 'https://github.com/snowch-labs/runtime-linux/releases/download/runtime-linux-v0.2.0-rc.1/runtime-linux-v0.2.0-rc.1-offline.tar',
    size: 1_110_272_000,
    sha256: '3b02911da7f8a287733f2f6c4b8c77929fb674fe59f5724ca135772c91d39e3d',
  },
  report: 'https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md#report-a-concern',
};
// In the save panel, put the source files under the line the runtime release
// contract asks for (section 5), as the page's source block does. The panel's
// own code is a pinned shell copy, so this can go once shared adds the line.
function nameSourceFiles() {
  const files = new Set([...document.querySelectorAll('.runtime-sources .source-files a')].map(link => link.href));
  const rows = [...document.querySelectorAll('#runtime-sources > li')].filter(row => files.has(row.querySelector('a').href));
  if (!rows.length) return;
  const group = document.createElement('li');
  const line = document.createElement('p');
  line.id = 'runtime-source-files-title';
  line.textContent = 'Complete corresponding source for exactly this version:';
  const list = document.createElement('ul');
  list.id = 'runtime-source-files';
  list.setAttribute('aria-labelledby', line.id);
  rows[0].before(group);
  list.append(...rows);
  group.append(line, list);
}
const actions = document.querySelector('header .header-actions');
if (actions) {
  const dialog = mountAppStatus(actions, {
    runtime: 'Linux: runtime-linux, with GCC 12.2, TinyCC and the GNU C Library 2.36.',
    links: [
      ['Course MIT licence', new URL('LICENSE.txt', ROOT).href],
      ['Material Symbols licence', new URL('shell/header-controls.LICENSE.txt', ROOT).href],
      ['Course repository', 'https://github.com/snowch-labs/c-foundry'],
    ],
  });
  dialog.querySelector('#offline-status').textContent =
    'Lesson pages need a connection. Saving Linux below keeps it on this device, so it does not download again.';
  readRuntimePin(new URL('runtime.json', ROOT).href).then(pin => {
    const label = pin.tag.replace(/-(v\d.*)$/, ' $1');
    dialog.querySelector('[data-status-runtime]').textContent =
      `Linux: ${label}, with GCC 12.2, TinyCC and the GNU C Library 2.36.`;
    const list = dialog.querySelector('.status-links');
    for (const [text, name] of [['Runtime notices, build instructions and reporting', 'index.html'], ['Runtime licence texts', 'terms.html']]) {
      const link = document.createElement('a');
      link.href = new URL(name, pin.runtime_url).href;
      link.textContent = text;
      list.prepend(link, ' ');
    }
    mountRuntimeOffline({runtime, label, ...RUNTIME_OFFLINE, after: '#offline-status'});
    nameSourceFiles();
  }, () => {});
}

const router = createRouter({
  root: ROOT,
  routes: ROUTES,
  renamed: RENAMED,
  appId: shell.appId,
  leave() {
    page?.unmount();
    page = null;
  },
  enter() { page = mountPage(); },
});
mountManuals({...shell.manuals, getRoute: () => router.current ?? ''});
mountHeaderControls({baseMeta: 'c-foundry-base'});

function mountPage() {
  const main = document.querySelector('body > main');
  if (main?.querySelector('.pilot-lesson, .pilot-contents')) return chapter.mount(main, {runner, environment});
  if (main?.matches('[data-course-contents]')) return contents.mount(main);
  return null;
}
page = mountPage();
