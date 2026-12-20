// The course application: one reading document with the shared header. The
// header's Code runner owns one Linux guest for the whole course. Links between
// the course's pages swap the page content in place (router.mjs), so the guest
// keeps running from the home lesson to Chapter 1 and Chapter 2.
import { defineShell } from './shell/config.mjs';
import { mountCodeRunner } from './shell/code-runner-host.mjs';
import { machineBackend } from './shell/backends.mjs';
import { mountHeaderControls } from './shell/header-controls.mjs';
import { mountManuals } from './shell/manuals.mjs';
import { createMachine, environment } from './machine.mjs';
import { createRouter } from './router.mjs';
import { mountAppStatus } from './status.mjs';
import * as chapter from './chapters/pilot.mjs';
import * as home from './chapters/first-program/lesson.mjs';

const ROOT = new URL('./', import.meta.url);
const ROUTES = ['', 'chapters/first-program/', 'chapters/values/'];
const SHARED = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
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
    references: {'': [gcc], 'chapters/first-program/': [gcc, printf], 'chapters/values/': [gcc, printf]},
  },
});

let page = null;
const runner = mountCodeRunner({
  ...shell.runner,
  createBackend: () => {
    const plan = environment.take();
    return machineBackend(() => createMachine(plan), {stages: {booting: 'Starting Linux…', running: 'Working…'}})();
  },
  // The recovery dialog saves before it reloads. A failure cancels the reload.
  save: async () => page?.save(),
});

// The panel's Start is a launch control, so the runtime's name and version,
// both warnings and the source links sit beside it, as beside each Build and run.
const panel = document.getElementById('code-runner-dialog');
if (panel) {
  const notes = document.createElement('div');
  notes.className = 'runner-directions';
  notes.innerHTML = `<p class="runner-setting-note">GCC 12.2 builds your code, and it runs in Browser Linux v0.1.0-rc.4. Use trusted code only. Keep secrets out of the guest.</p>
<p class="runner-setting-note runner-links"></p>`;
  const links = notes.querySelector('.runner-links');
  for (const [text, href, download] of [
    ['RC.4 base source (gzip, 790 MB)', '/course-and-lab-shared/linux/complete-corresponding-source.tar.gz', true],
    ['Same source on GitHub (tar, 817 MB)', SHARED + 'download/v0.1.0-rc.4/complete-corresponding-source.tar'],
    ['RC.4 release and offline bundle', SHARED + 'tag/v0.1.0-rc.4'],
    ['Notices, build instructions and reporting', new URL('linux/site/index.html', ROOT).href],
    ['Licence texts', new URL('linux/site/terms.html', ROOT).href],
  ]) {
    const link = document.createElement('a');
    link.href = new URL(href, ROOT).href;
    if (download) link.download = '';
    link.textContent = text;
    links.append(link, ' ');
  }
  panel.append(notes);
}

const actions = document.querySelector('header .header-actions');
if (actions) {
  mountAppStatus(actions, {
    runtime: 'Runtime: Browser Linux v0.1.0-rc.4, the shared v64 c-dev guest, with GCC 12.2 and the GNU C Library 2.36.',
    links: [
      ['Notices, build instructions and reporting', new URL('linux/site/index.html', ROOT).href],
      ['Licence texts', new URL('linux/site/terms.html', ROOT).href],
      ['Course MIT licence', new URL('LICENSE.txt', ROOT).href],
      ['Material Symbols licence', new URL('shell/header-controls.LICENSE.txt', ROOT).href],
      ['Course repository', 'https://github.com/snowch-labs/c-foundry'],
    ],
  });
}

const router = createRouter({
  root: ROOT,
  routes: ROUTES,
  appId: shell.appId,
  leave() {
    page?.unmount();
    page = null;
  },
  enter() { page = mountPage(); },
});
mountManuals({...shell.manuals, getRoute: () => router.current ?? ''});
mountHeaderControls({statusOnly: true, baseMeta: 'c-foundry-base'});

function mountPage() {
  const main = document.querySelector('body > main');
  if (main?.querySelector('.pilot-lesson')) return chapter.mount(main, {runner, environment});
  if (main?.querySelector('#code')) return home.mount(main, {runner, environment});
  return null;
}
page = mountPage();
