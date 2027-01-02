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
import { mountCourseReset } from './shell/course-reset.mjs';
import { mountWorkFile } from './shell/work-file.mjs';
import { mountSettingsChoice } from './shell/settings-choice.mjs';
import { mountSlowBuildOffer } from './shell/slow-build-offer.mjs';
import { chooseCompiler, chosenCompiler, COMPILER_KEY, createMachine, environment, runtime } from './machine.mjs';
import { readRuntimePin } from './shell/runtime-frame.mjs';
import { mountCourseCopy } from './shell/course-copy.mjs';
import { mountRuntimeOffline, roundMegabytes, sameRuntime } from './shell/runtime-offline.mjs';
import { createRouter, reveal } from './router.mjs';
import { REFERENCE } from './manuals.mjs';
import { mountAppStatus } from './status.mjs';
import { mountLinuxLine } from './linux-line.mjs';
import * as chapter from './chapters/pilot.mjs';
import * as contents from './home.mjs';

const ROOT = new URL('./', import.meta.url);
const LESSONS = {
  'chapters/first-program/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/values/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/decisions-loops/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'lesson-8/', 'lesson-9/', 'task/'],
  'chapters/functions/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/arrays-text/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/lines-text/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/pointers/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'lesson-8/', 'task/'],
  'chapters/number-limits/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/heap-memory/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/structs/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/more-pointers/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/bits-bytes/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/files/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/several-files/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/find-faults/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/counting-work/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/searching/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/recursion/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/sorting/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/strategies/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/lists/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/stacks-queues/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/hash-tables/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/search-trees/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'lesson-7/', 'task/'],
  'chapters/heaps/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/graphs/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/table/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/parsing/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/queries/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/saving/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/pages/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/index/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/query-plans/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/recovery/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/finish-database/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/lanes/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/processor-choice/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/columns/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/row-masks/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/column-totals/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/bit-packing/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/varints/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
  'chapters/byte-order/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/half-floats/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'task/'],
  'chapters/first-gpu/': ['lesson-1/', 'lesson-2/', 'lesson-3/', 'lesson-4/', 'lesson-5/', 'lesson-6/', 'task/'],
};
// Lesson 1.5 was Lesson 1.6 until 2026-12-21. Its old folder holds a page that
// leads here without scripts; links to it move in place.
const RENAMED = {'chapters/first-program/lesson-6/': 'chapters/first-program/lesson-5/'};
const CHAPTERS = Object.keys(LESSONS);
// The projects at the end of a part.
const PROJECTS = ['projects/list-you-can-ask/', 'projects/high-scores/', 'projects/list-in-order/', 'projects/list-that-is-fast/', 'projects/small-file/'];
// An optional page after each chapter's task: a whole program, from an empty file.
const WRITE = CHAPTERS.map(chapter => chapter + 'write/');
// A lesson after a chapter's task that nobody has to do, such as one with a slow build.
const OPTIONAL = ['chapters/processor-choice/lesson-7/'];
const ROUTES = ['', 'how-it-works/', ...PROJECTS, ...WRITE, ...OPTIONAL, ...CHAPTERS.flatMap(chapter => [chapter, ...LESSONS[chapter].map(lesson => chapter + lesson)])];

export const shell = defineShell({
  appId: 'c-foundry',
  appName: 'C Foundry',
  runner: {
    runLabel: 'Build and run',
    headerTargets: ['header .header-actions'],
    // Startup counts towards the limit, and a first start over a slow
    // connection takes minutes. Programs have their own 30 second limit.
    timeoutMs: 360_000,
    // The first-start introduction carries the two safety warnings and the links
    // of the page's source block. Raise the number when it says something new
    // that every learner must see once: 2, the warnings left the lessons.
    introVersion: 2,
    sources: true,
    text: {
      memoryLabel: 'Emulator memory allocated',
      timeLabel: 'Last build and run',
      measureNote: 'Memory is the emulator’s WebAssembly memory, which holds the guest’s 256 MiB. The memory figure excludes the rest of the browser. Time is wall time on this device from Build and run to the result, including any start of Linux.',
      keepReady: 'Keep Linux ready between builds',
      timeoutHelp: 'Linux stops and frees its memory after this time without a build. Saved in this browser.',
      introPolicy: label => `Linux stops after <span data-intro-minutes></span> minutes without a build. Use <strong>${label}</strong> in the header to change the time or free memory sooner. Your code and results are kept.`,
      busyRestart: label => `Wait for the build to finish, or use Stop run in ${label}, then try again.`,
      introPurpose: 'Linux and the C compiler run in this browser tab, on your device’s processor and memory. Keeping Linux ready means later builds, in every lesson and chapter, do not start Linux again.',
      // What the first start is doing, and how the first run really ended
      // (each reply's outcome, machine.mjs).
      introStatus: {
        preparing: () => 'Linux and the C compiler are starting. Starting Linux does not run your program.',
        starting: 'Linux is starting. The first start can take a few minutes.',
        done: 'Done. Go back to the lesson to see the output.',
        'no-compiler': 'Your program was not built. The compiler or the simulated GPU is not available. Go back to the lesson to see why.',
        'start-failed': 'Linux could not start. Go back to the lesson to see why.',
        failed: 'Linux stopped before your program finished. Go back to the lesson to see why.',
        prepared: 'Linux is ready. Choose Back to lesson, then Build and run.',
      },
      recoveryPlace: 'lesson',
    },
    messages: {
      idle: 'Linux starts on your first Build and run. The first start can take a few minutes.',
      // The runtime's own reason often says both already.
      startFailed: error => {
        const reason = String(error).slice(0, 400);
        return (/^Linux could not/.test(reason) ? '' : 'Linux could not start. ') + reason + (/again/.test(reason) ? '' : ' Choose Build and run to try again.');
      },
      waiting: 'Waiting for Linux and the C compiler…',
      busy: 'Another build is running. Wait for that build to finish, then try again.',
      idleStopped: minutes => `Linux stopped after ${minutes} minutes without a build. Your code and results are kept.`,
      released: 'Linux stopped and its memory is free. Build and run starts Linux again.',
      runStopped: 'Build stopped and Linux stopped. Your code and earlier results are kept.',
      failed: 'Linux stopped. Build and run starts Linux again.',
      prepared: () => 'Linux and the C compiler are ready.',
      ready: 'Ready for another build.',
      crashed: 'Linux stopped unexpectedly. Build and run starts Linux again.',
      crashError: 'Linux stopped unexpectedly.',
      timeLimit: 'Linux stopped after 6 minutes without a response.',
      timedOut: () => 'Linux stopped after 6 minutes without a response. Your code is kept. Choose Build and run to try again.',
      startTimedOut: () => 'Linux did not start within 6 minutes. Your code is kept. Choose Build and run to try again.',
      cannotStart: 'Linux could not start. Build and run tries again.',
    },
  },
  manuals: {
    headerTargets: ['header .header-actions'],
    // manuals.py writes the list from the lessons' own programs.
    reference: REFERENCE,
    // The manual pages the course ships (site/manuals/, built by manual_set.py): an entry
    // with a page opens it whole in the panel, with its licence at the end.
    set: {
      url: new URL('manuals/', ROOT),
      groups: [
        ['Library functions', page => page.section === '3'],
        ['Types and constants', page => /^3(?:type|const)$/.test(page.section)],
        ['Overviews', page => page.section === '7'],
        ['Other pages', () => true],
      ],
    },
    text: {
      which: 'Which entries', search: 'Search all entries',
      // A task and a chapter's page list what the whole chapter uses.
      here: route => /\/lesson-\d+\/$/.test(route) ? 'In this lesson' : route.startsWith('projects/') ? 'In this project' : 'In this chapter',
      found: count => count === 1 ? '1 entry found.' : `${count} entries found.`, none: 'Nothing found.',
    },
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
// without scripts. The link beside Build and run and the short links in
// the runner and Settings panels open it and move to it without changing the
// page or its address, before Linux starts and while a program runs.
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-source-link]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const block = document.getElementById('source-and-licences');
  if (!block || block.closest('[hidden]')) return;
  event.preventDefault();
  // The runner panel covers the page on a phone, and Settings makes the page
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

// The pinned runtime's full save for offline use (rc.5). Its size is the sum
// of the version's offline-manifest.json; the archive's size and SHA-256 are
// the release asset's. The runtime's address comes only from runtime_url.
// tests/test_runtime_pin.py ties these values to the tag in runtime.json.
const RUNTIME_OFFLINE = {
  bytes: 323_352_455,
  archive: {
    url: 'https://github.com/snowch-labs/runtime-linux/releases/download/runtime-linux-v0.2.0-rc.5/runtime-linux-v0.2.0-rc.5-offline.tar',
    size: 1_129_031_680,
    sha256: 'de5feed4ffce9c54723a6afe7f80fcee374415573846affcf3c9590d38fece06',
  },
  report: 'https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md#report-a-concern',
};
// An offer in a lesson goes after the hint that follows Output.
const afterOutput = () => document.querySelector('article[data-lesson] [data-hint]');
// The save panel's Linux part, once the pin is read.
let linux = null;
// In a lesson, only a learner who has an older version on this device is offered
// the new one. Linux keeps what a start downloads, so nobody needs to save it to
// start it again, and anyone can save it in Settings (owner, 2026-12-22). The
// shell keeps the answer.
const newer = missing => 'This course now uses a newer version of Linux than the one on this device. Save the new version? ' +
  `About ${roundMegabytes(missing)} MB more. The old version is then removed.`;
const LINUX = {
  clearing: 'Clearing this site’s data in the browser removes your work and every downloaded file, in every course. Export your work to keep a copy.',
  updateOffer: (label, missing) => newer(missing),
  offer: newer,
  offerAddons: () => '',
  updateSave: 'Save Linux',
  offerSave: 'Save Linux',
  offerSaving: 'Saving Linux. Settings in the header shows the progress. You can keep working.',
  offerDeclined: 'Nothing was saved. You can save this course in Settings.',
};
// The lessons on this device: pages kept from visits, and every lesson once the
// learner saves the course. The worker is site/sw.js.
const copy = mountCourseCopy({appId: shell.appId, root: ROOT});
// The checks wait for this: the copy has done its work for this visit. The pages
// of the visit are kept from then on, unless the list of files did not load.
copy.updated.then(() => { window.cFoundryOfflineReady = true; });
async function olderSaved() {
  if (!linux) return false;
  if (!linux.state.usage) await linux.refresh();
  const {base, usage} = linux.state;
  return Boolean(base && usage?.others.some(other => sameRuntime(base, other.base)));
}
// Reading localStorage itself throws when the browser blocks storage. The
// save panel then works without remembering an answer.
const storage = (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();
// A lesson says so when the browser does not keep the learner's code.
const workKept = () => !document.querySelector('main [data-storage].is-problem');
const actions = document.querySelector('header .header-actions');
if (actions) {
  const dialog = mountAppStatus(actions);
  // Export work and Import work. They need no Linux part.
  mountWorkFile({appId: shell.appId, name: 'C Foundry', isWork: chapter.isLessonWork, count: chapter.lessonsOf, workKept,
    after: '[data-status-missing]'});
  // The Linux part needs the pin. If it cannot be read, opening Settings tries
  // again, and says so until it works.
  const missing = dialog.querySelector('[data-status-missing]');
  let shown = null;
  const showLinux = () => shown ??= readRuntimePin(new URL('runtime.json', ROOT).href).then(pin => {
    const label = pin.tag.replace(/-(v\d.*)$/, ' $1');
    missing.hidden = true;
    linux = mountRuntimeOffline({runtime, label, ...RUNTIME_OFFLINE, appId: shell.appId, after: '[data-status-missing]', addons: false,
      offerAfter: afterOutput, text: LINUX, storage, course: copy, exportsWork: true, stop: () => runner.release()});
    // Next to the line on clearing the site's data.
    dialog.querySelector('.runtime-storage-note').after(dialog.querySelector('#work-file'));
  }, () => {
    shown = null;
    missing.hidden = false;
  });
  showLinux();
  document.getElementById('app-status-open').addEventListener('click', showLinux);
  mountCourseReset({
    appId: shell.appId,
    name: 'C Foundry',
    home: ROOT.href,
    isWork: chapter.isLessonWork,
    count: chapter.lessonsOf,
    // The mark by which another tab knows a restart (chapters/pilot.mjs).
    mark: key => key.endsWith(':kept') ? null : chapter.restartMark(),
  });
}

const router = createRouter({
  root: ROOT,
  routes: ROUTES,
  renamed: RENAMED,
  appId: shell.appId,
  leave() {
    page?.unmount();
    page = null;
    unline();
    unline = () => {};
  },
  enter() { page = mountPage(); },
  linuxRuns: () => Boolean(environment.current),
  workKept,
});
mountManuals({...shell.manuals, getRoute: () => router.current ?? ''});
// The line beside each program to mend or write. Its place is kept until this script is there.
document.documentElement.classList.add('has-manuals');
document.addEventListener('click', event => { if (event.target.closest('[data-open-manuals]')) document.getElementById('manuals-open').click(); });
mountHeaderControls({baseMeta: 'c-foundry-base'});

// The course-wide compiler, in Settings. A lesson marked data-compiler="gcc"
// always builds with GCC (chapters/pilot.mjs), and the line under the choice says so.
const lessonNeedsGcc = () => document.querySelector('article[data-lesson]')?.dataset.compiler === 'gcc';
const compiler = document.getElementById('app-status-dialog') && mountSettingsChoice({
  id: 'compiler',
  label: 'Compiler',
  options: [
    {value: 'gcc', label: 'GCC', description: 'The usual choice. Points out more mistakes in your code.'},
    {value: 'tinycc', label: 'TinyCC', description: 'Builds faster. Points out fewer mistakes.'},
  ],
  value: chosenCompiler(),
  onChange(value) {
    const kept = chooseCompiler(value);
    showCompiler();
    return kept;
  },
});
// Why a page always builds with GCC. The pages of the parts on SIMD and on compact columns say data-needs="simd".
const whyGcc = () => document.querySelector('article[data-lesson]')?.dataset.needs === 'simd' ? 'because TinyCC does not have the special instructions of this part' : 'because the lesson needs GCC’s messages';
function showCompiler() {
  const gpu = document.querySelector('article[data-lesson]')?.dataset.compiler === 'gpu';
  const fixed = lessonNeedsGcc();
  compiler?.note(gpu ? 'This lesson uses Clang, because its program has a part for the GPU. Your choice of compiler is for the other lessons.' : fixed ? 'This lesson always uses GCC, ' + whyGcc() + '. Your choice of compiler is for the other lessons.'
    : '');
  // A learner who chose TinyCC also reads it in the lesson, under the status line.
  document.querySelector('[data-uses-gcc]')?.remove();
  if (!fixed || chosenCompiler() !== 'tinycc') return;
  const line = document.createElement('p');
  line.className = 'page-note';
  line.dataset.usesGcc = '';
  line.textContent = 'This lesson uses GCC, not TinyCC, ' + whyGcc() + '.';
  document.querySelector('article[data-lesson] [data-status]')?.after(line);
}
// After three slow builds with GCC in a row, one offer to use TinyCC, after the
// hint that follows Output. TinyCC needs a fast start of Linux.
const slowBuilds = mountSlowBuildOffer({
  appId: shell.appId,
  after: afterOutput,
  available: () => Boolean(compiler) && environment.current?.restored === true && chosenCompiler() === 'gcc' && !document.querySelector('article[data-lesson][data-compiler]'),
  onSwitch() {
    const kept = chooseCompiler('tinycc');
    if (kept) compiler.set('tinycc');
    return kept;
  },
});

// Another tab may have changed the compiler. Then an open offer goes too.
addEventListener('storage', event => {
  if (event.key !== COMPILER_KEY && event.key !== null) return;
  compiler?.set(chosenCompiler());
  showCompiler();
  slowBuilds.check();
});

// After each build: a slow one with GCC may bring the offer of TinyCC, and a
// program that ran to its end the offer of the new version of Linux. Never both
// at once: an open offer of Linux makes way for TinyCC, and comes back later.
let tidied = null;
async function built({done, took}) {
  if (took !== null) {
    const open = document.querySelector('.runtime-offer:not(.slow-build-offer)[data-state="open"]');
    const place = open && !open.contains(document.activeElement) ? open.previousElementSibling : null;
    if (place) open.remove();
    if (!slowBuilds.built(took) && place) place.after(open);
  }
  // Linux works here in the version of now, so files that only an older version left can go.
  if (done && linux) await (tidied ??= linux.tidy().catch(() => []));
  if (done && !document.querySelector('.slow-build-offer[data-state="open"]') &&
      await olderSaved().catch(() => false)) await linux.built().catch(() => false);
}

// The line above a lesson's steps that says what Linux is doing (linux-line.mjs).
let unline = () => {};
function mountPage() {
  showCompiler();
  const main = document.querySelector('body > main');
  unline();
  unline = mountLinuxLine(main, runner, runtime);
  if (main?.querySelector('article[data-lesson]') || main?.matches('[data-chapter-lessons]')) return chapter.mount(main, {runner, environment, built});
  if (main?.matches('[data-course-contents]')) return contents.mount(main);
  return null;
}
page = mountPage();
