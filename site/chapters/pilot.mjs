import { projectOf } from './project.mjs';
import { asGiven, buildHint, compareOutput, curlyQuotes, errorFiles, errorPlace, firstError, compilerLimitReached, COMPILER_LIMIT_OUTPUT, endMessage, exitMessage, failedRun, fixVerdict, inputFailure, neverRuns, sizeMessage, typedSets, unreachedVariant, where, files } from './messages.mjs';
import { clip, mountProgramInput, transcript } from '../shell/program-input.mjs';
import { mountChapterEnd } from '../shell/chapter-end.mjs';
import { mountPictures } from './pictures.mjs';
import { mountSteps, placeOf } from './steps.mjs';
import { chosenCompiler } from '../machine.mjs';
import { gpuBuildEnded, gpuClosed, GPU_LATE, markGpuBuild } from '../gpu.mjs';
import { mountProgramTabs } from './program-tabs.mjs';

const EARLIER = 'This output is from an earlier visit. Choose Build and run to update the output.';
// So many tries that came back not fixed bring the answer.
const TRIES = 3;
const EMPTY = 'Output appears here after you build and run.';
// Lessons with GDB: what stands above the field.
const GDB_WORDS = {waiting: 'GDB is waiting for a command.', running: 'GDB is working. What you enter now waits until GDB asks.'};
const EMPTY_TASK = 'Waiting for your first build.';
const FOLLOWED = 'Started again in another tab. Not built yet.';
const NEWER = 'You changed this program in another tab. This tab now shows the newer version.';
const EDITS = 'Edits are saved in this browser.';
// Set once a lesson in steps has said so in this browser.
const EDITS_KEY = 'c-foundry:edits-said';
// The fix step compares output with what the program should print.
const EXPECTED = 'the expected output';
const PLANNED = 'The build failed, as this lesson planned. Step 2 says why.';
const STOPPED = 'Linux has stopped since this output. Choose Build and run to update the output.';
const asText = value => typeof value === 'string' ? value : '';
// Step 3 after a run of a changed example: the block holds the output of the program as given.
const CHANGED = 'You changed the example. The given program prints:';
// A short mark of a text (FNV-1a), so that a record can say which example it speaks of.
const digest = text => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
};
// Each lesson's last successful build, with the Linux that made it. While that
// Linux runs, a learner who comes back to the lesson finds its output current.
const builds = new Map();

// What a restart leaves in a lesson's record: an id alone, with no work.
export const restartMark = () => JSON.stringify({started: crypto.randomUUID?.() ?? String(Math.random())});
const isMark = saved => Boolean(saved) && Object.keys(saved).join() === 'started';

// Whether an entry in the browser's storage is work in a lesson of this course.
export function isLessonWork(key, value) {
  if (!key.startsWith('c-foundry:pilot:')) return false;
  try { return !isMark(JSON.parse(value)); } catch { return true; }
}

// Lesson 1.5 was Lesson 1.6 until 2026-12-21. Work saved under its old key
// moves to the new key once. If the new key already holds other work, the
// records carry no time, so nothing tells which is newer: the new key's work
// stays in use and keeps a done mark from either, and the old record is kept
// apart under a backup key, not deleted. If storage fails, the old key stays
// for the next visit.
const RENAMED = [['first-program-6', 'first-program-5']];
// How many lessons these entries are of. A record kept apart counts with its lesson.
export function lessonsOf(keys) {
  const now = new Map(RENAMED);
  return new Set(keys.map(key => key.replace('c-foundry:pilot:', '').replace(/:kept$/, '')).map(id => now.get(id) ?? id)).size;
}
export function moveRenamedWork(store) {
  const prefix = 'c-foundry:pilot:';
  for (const [from, to] of RENAMED) {
    try {
      // Reading localStorage itself can throw when storage is blocked.
      const storage = store ?? globalThis.localStorage;
      const saved = storage.getItem(prefix + from);
      if (saved === null) continue;
      const current = storage.getItem(prefix + to);
      if (current === null) storage.setItem(prefix + to, saved);
      else if (current !== saved) {
        storage.setItem(prefix + from + ':kept', saved);
        let older, newer;
        try { [older, newer] = [JSON.parse(saved), JSON.parse(current)]; } catch { /* Not a record. */ }
        if (older?.done === true && newer && typeof newer === 'object' && newer.done !== true)
          storage.setItem(prefix + to, JSON.stringify({...newer, done: true}));
      }
      storage.removeItem(prefix + from);
    } catch {
      // Storage is unavailable or full.
    }
  }
}

// Reads a lesson's form from its page, or null for a chapter task.
function formOf(article) {
  const section = article.querySelector('[data-fix]');
  if (!section) return null;
  const box = article.querySelector('[data-predict]');
  const text = selector => section.querySelector(selector)?.textContent;
  const hints = [...section.querySelectorAll('template[data-fix-hint]')];
  const variantTarget = text('[data-fix-variant-target]');
  return {
    box, section,
    summary: box?.querySelector('summary'),
    step: box?.querySelector('[data-predict-step]'),
    result: box?.querySelector('[data-predict-result]'),
    choices: box?.querySelector('[data-choices]'),
    radios: box ? [...box.querySelectorAll('input[type=radio]')] : [],
    guess: box?.querySelector('[data-guess]'),
    skip: box?.querySelector('[data-skip]'),
    // In a lesson in steps the feedback is in another step than the question.
    feedback: article.querySelector('[data-predict-feedback]'),
    explain: article.querySelector('[data-explain]'),
    announce: article.querySelector('[data-announce]'),
    question: box?.dataset.questionVersion,
    answer: box?.dataset.answer,
    answerText: box?.dataset.answerText,
    oldStarters: [...article.querySelectorAll('template[data-old-starter]')].map(item => item.content.textContent),
    // Earlier programs of the fix step, as given: not the learner's work either.
    oldFaulty: [...article.querySelectorAll('template[data-old-faulty]')].map(item => item.content.textContent),
    codeStep: article.querySelector('.lesson-code .lesson-step'),
    goal: section.querySelector('[data-fix-goal]'),
    wanted: section.querySelector('[data-fix-wanted]'),
    load: section.querySelector('[data-fix-load]'),
    back: section.querySelector('[data-fix-back]'),
    source: section.querySelector('[data-fix-source]'),
    fixFeedback: section.querySelector('[data-fix-feedback]'),
    pass: section.querySelector('template[data-fix-pass]:not([data-when-code])'),
    // Words for a program that is right in another way than the page's answer.
    passes: [...section.querySelectorAll('template[data-fix-pass][data-when-code]')],
    general: section.querySelector('template[data-hint-general]'),
    hints,
    donebar: article.querySelector('[data-donebar]'),
    fix: fixSpec(section, hints, variantTarget),
  };
}

// The fix step's check, as data from the page. tests/test_pilot.py reads the
// same attributes.
function fixSpec(section, hints, variantTarget) {
  const data = section.dataset;
  return {
    // The page shows the program without its final newline; the editor holds it with one.
    faulty: section.querySelector('[data-fix-source]').textContent + '\n',
    version: data.fixVersion,
    target: section.querySelector('[data-fix-target]')?.textContent ?? '',
    // A program that asks for input: the lines that the page types, and what it should show.
    inputs: JSON.parse(section.querySelector('[data-fix-inputs]')?.textContent ?? 'null'),
    noun: EXPECTED,
    // A GPU lesson: a message of the simulated GPU is a mistake, also beside the right output.
    gpu: section.closest('article')?.dataset.compiler === 'gpu',
    noWarnings: 'fixNoWarnings' in data,
    // The changed-value re-run. It may change a second line too (data-fix-variant-also-*).
    variant: data.fixVariantPattern ? {pattern: data.fixVariantPattern, replacement: data.fixVariantReplacement,
      target: variantTarget, find: data.fixVariantFind, change: data.fixVariantChange,
      also: data.fixVariantAlsoPattern ? {pattern: data.fixVariantAlsoPattern, replacement: data.fixVariantAlsoReplacement,
        find: data.fixVariantAlsoFind} : null} : null,
    hints: hintRules(hints),
    passes: [...section.querySelectorAll('template[data-fix-pass][data-when-code]')].map(item => item.dataset.whenCode),
  };
}

// Each hint applies when its phase and its data-when-* patterns match.
function hintRules(hints) {
  return hints.map(item => ({phase: item.dataset.phase, error: item.dataset.whenError, output: item.dataset.whenOutput,
    warning: item.dataset.whenWarning, source: item.dataset.whenSource, code: item.dataset.whenCode, turn: item.dataset.whenTurn, sourceNot: item.dataset.whenSourceNot}));
}

// A chapter task whose program asks for input. It has no steps: after each run the
// page types its own lines, and the result stands below Output. Null for any other page.
function taskOf(article) {
  const inputs = article.querySelector('[data-task-inputs]');
  if (!inputs) return null;
  const hints = [...article.querySelectorAll('template[data-task-hint]')];
  return {hints, feedback: article.querySelector('[data-task-feedback]'), general: article.querySelector('template[data-hint-general]'),
    pass: article.querySelector('template[data-task-pass]'),
    check: {inputs: JSON.parse(inputs.textContent), faulty: article.querySelector('[data-code]').defaultValue, hints: hintRules(hints)}};
}

// Mounts a lesson page, or a chapter's list of lessons, on the course's code
// runner. The runner owns the one Linux guest; each lesson keeps its drafts,
// its prediction, its last output and its done mark in this browser under its
// own key, so the chapter list and the other lessons can read them. unmount()
// detaches the page: a build still running for it stops, and Linux stays for
// the next page.
//
// A lesson page has the lesson form (the shared course design guide, "The
// lesson form"): the program, an optional prediction by choice, Build and run,
// the marked choice with its reason and the walkthrough, then "Fix this code".
// Its content is data in the page: the choices and their feedback, the faulty
// program, the expected output, the changed-value re-run and the hints. Passing
// the fix step marks the lesson done. A chapter task keeps its own check.
//
// A page that lists its parts in <ol class="steps"> shows the same form as four
// steps (steps.mjs). Its record is the same, with the learner's place added.
//
// built({done, took}) hears, after each result, whether the program ran to its end
// and how many milliseconds a build with GCC took (null for TinyCC), for the offers.
export function mount(main, {runner, environment, built}) {
  moveRenamedWork();
  const client = {};
  const cleanup = [];
  // The build this page asked for and that has not finished, and whether the page was left.
  let running = null;
  let left = false;
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    cleanup.push(() => target.removeEventListener(type, handler, options));
  };
  const lessons = [...main.querySelectorAll('article[data-lesson]')].map(article => ({
    article,
    form: formOf(article),
    // A chapter task, or a project: a task in steps, all on one program.
    project: projectOf(article, hintRules),
    task: taskOf(article),
    // Where a chapter task says whether the program is right.
    result: article.querySelector('[data-task-feedback]'),
    // A lesson in steps: where the learner is, from its record, then the steps
    // themselves, and what each program last showed, kept while the other is in the editor.
    stepped: article.querySelector('.steps:not(.project-steps)') !== null,
    place: placeOf(null),
    steps: null,
    parked: {},
    tries: 0,
    answer: answerBox(article),
    id: article.dataset.lesson,
    code: article.querySelector('[data-code]'),
    build: article.querySelector('[data-build]'),
    reset: article.querySelector('[data-reset]'),
    status: article.querySelector('[data-status]'),
    output: article.querySelector('[data-output]'),
    stale: article.querySelector('[data-stale]'),
    hint: article.querySelector('[data-hint]'),
    position: article.querySelector('[data-position]'),
    numbers: article.querySelector('[data-numbers]'),
    // An empty program still has room for one.
    rows: article.querySelector('[data-code]').defaultValue ? 1 : article.querySelector('[data-code]').rows,
    target: article.querySelector('[data-target]'),
    variant: article.querySelector('[data-variant-target]'),
    storage: article.querySelector('[data-storage]'),
    key: 'c-foundry:pilot:' + article.dataset.lesson,
    // The last "Start this lesson again" this work comes after: a made-up id,
    // kept in the record, or undefined before the first one.
    started: undefined,
    busy: false,
    // The last build, if it ended without a result, as when Linux stopped: of which program, and why.
    missed: null,
    // A lesson whose program asks for input: the shared typing area, and the program that runs or waits.
    input: null,
    lines: null,
    session: null,
    // Started again in another tab during a build: the reply is dropped.
    dropped: false,
    compiled: false,
    source: undefined,
    shown: undefined,
    isStale: false,
    lastOutput: '',
    warnings: '',
    // Kept in this browser with the draft: the last output and the code that made it,
    // and whether the lesson is done.
    saved: undefined,
    done: false,
    // The lesson form's state: which program is in the editor ('example' or
    // 'fix'), the two drafts, the learner's choice and whether it is marked.
    // opened: the example has been run once, so the walkthrough and the fix step
    // are there. It stays true while the learner answers the question again.
    mode: 'example',
    example: undefined,
    fix: null,
    choice: '',
    marked: false,
    opened: false,
    // When Try again last asked the question again, on the page's clock.
    asked: -Infinity,
    // What step 3 shows in place of its block as given, and the block as given (showYours).
    yours: null,
    given: null,
  }));
  for (const lesson of lessons) lesson.task ??= lesson.project;
  // A lesson whose programs have several files (data-files) shows one tab for each file.
  // Before anything puts a program into the editor: from then on the editor's value is
  // the whole program, as one text, and the tabs show its files.
  for (const lesson of lessons)
    lesson.tabs = lesson.article.hasAttribute('data-files') ? mountProgramTabs(lesson.code, {changed: () => position(lesson), first: lesson.article.dataset.files || 0}) : null;
  // The file in view, which the line numbers and the caret's place are about.
  const inView = lesson => lesson.tabs ? lesson.tabs.raw.get() : lesson.code.value;
  // A page that starts from empty files, as the optional page of Chapter 14 does.
  const emptyFiles = text => Boolean(files.split(text)?.every(file => !file.text.trim()));
  // What the page calls the program in its sentences.
  const programName = lesson => lesson.tabs?.several ? 'the program' : usesGpu(lesson) ? 'main.cu' : 'main.c';
  // A lesson that teaches GPU programs builds main.cu for the simulated GPU (site/gpu.mjs).
  const usesGpu = lesson => lesson.article.dataset.compiler === 'gpu';

  // The course-wide compiler, which the learner chooses in Settings. A lesson
  // marked data-compiler="gcc" always builds with GCC, and Settings says so.
  function compilerFor(lesson) {
    return usesGpu(lesson) ? 'gpu' : lesson.article.dataset.compiler === 'gcc' ? 'gcc' : chosenCompiler();
  }

  // The status line of a lesson in steps is for news. What the learner can see
  // anyway goes to a screen reader only.
  function calm(lesson, words, speak = true) {
    lesson.status.textContent = lesson.stepped ? '' : words;
    if (lesson.stepped && speak && lesson.form.announce) lesson.form.announce.textContent = words;
  }
  // Where the work is kept. In steps it shows after the first edit in this
  // browser, once, and whenever something is wrong.
  function kept(lesson, words, problem = false) {
    lesson.storage.classList.toggle('is-problem', problem);
    if (!lesson.stepped || problem) lesson.storage.textContent = words;
    else if (lesson.storage.textContent !== EDITS) lesson.storage.textContent = '';
  }
  function firstEdit(lesson) {
    if (!lesson.stepped || lesson.storage.classList.contains('is-problem')) return;
    try {
      if (localStorage.getItem(EDITS_KEY)) return;
      localStorage.setItem(EDITS_KEY, '1');
      lesson.storage.textContent = EDITS;
    } catch {
      // save() has said so.
    }
  }

  // Folds or opens a part of the long form. In steps these parts do not fold.
  function fold(box, open) {
    if (box?.matches('details')) box.open = open;
  }

  function controls(lesson) {
    lesson.code.readOnly = lesson.busy;
    // Busy buttons stay focusable, so a keyboard user keeps their place.
    lesson.build.setAttribute('aria-disabled', String(lesson.busy));
    // Run in GDB belongs to the fix step, and gives way to Stop program as Build and run does.
    if (lesson.gdb) {
      lesson.gdb.hidden = lesson.mode !== 'fix' || Boolean(lesson.session?.begun);
      lesson.gdb.setAttribute('aria-disabled', String(lesson.busy));
    }
    lesson.reset.disabled = lesson.busy;
    showReset(lesson);
    if (lesson.form) {
      lesson.form.load?.setAttribute('aria-disabled', String(lesson.busy));
      if (lesson.form.back) lesson.form.back.setAttribute('aria-disabled', String(lesson.busy));
    }
    for (const button of lesson.article.querySelectorAll('[data-again]')) button.setAttribute('aria-disabled', String(lesson.busy));
    if (!lesson.busy && lesson.wait) lesson.wait.textContent = '';
    // The steps bring the result into view, and the answer that is offered with it.
    offerAnswer(lesson);
    lesson.steps?.changed();
    if (!lesson.project || lesson.busy || lesson.session) return;
    // What waited for the build to end: a step from another tab, and the way on from a step that passed.
    if (behind(lesson)) catchUp(lesson);
    else if (lesson.project.next && lesson.result.hidden) tellPassed(lesson);
  }

  // In steps, Reset shows only when there is something to reset.
  function showReset(lesson) {
    lesson.reset.classList.add('reset-button');
    if (lesson.stepped) lesson.reset.classList.toggle('no-reset', lesson.code.value === startOf(lesson));
  }

  function record(lesson) {
    if (!lesson.form) return {code:lesson.code.value, output:lesson.saved, done:lesson.done, started:lesson.started, tries:lesson.tries || undefined, ...lesson.project?.record()};
    keepDraft(lesson);
    return {form:2, mode:lesson.mode, code:lesson.example, fix:lesson.fix, fixVersion:lesson.form.fix.version, choice:lesson.choice, marked:lesson.marked,
      opened:lesson.opened, output:lesson.saved, yours:lesson.yours ?? undefined, done:lesson.done, started:lesson.started,
      tries:lesson.tries || undefined, questionVersion:lesson.form.question, newQuestion:lesson.unasked || undefined, newFix:lesson.unread || undefined, oldFix:lesson.oldFix || undefined, ...lesson.steps?.record()};
  }

  // Whether the lesson holds anything worth keeping.
  function worthKeeping(lesson) {
    keepDraft(lesson);
    return lesson.done || lesson.saved || (!lesson.form && lesson.code.value !== lesson.code.defaultValue) ||
      (lesson.form && (lesson.oldFix || lesson.opened || lesson.choice || lesson.example !== lesson.code.defaultValue ||
        // In steps the faulty program loads with its step, so there it is not work.
        (lesson.fix !== null && !(lesson.stepped && lesson.fix === lesson.form.fix.faulty))));
  }

  // Whether another tab started this lesson again since this tab read it. Then
  // the record holds an id this tab does not know. A record that is only gone,
  // because the learner cleared browser data, is not a restart.
  function restarted(lesson) {
    try {
      const {started} = JSON.parse(localStorage.getItem(lesson.key)) ?? {};
      return typeof started === 'string' && started !== lesson.started;
    } catch {
      return false;
    }
  }

  // Whether this browser holds work for the lesson, from this tab or another.
  function workSaved(lesson) {
    try {
      const saved = localStorage.getItem(lesson.key);
      return saved !== null && !isMark(JSON.parse(saved));
    } catch (error) {
      // A record that cannot be read may still be work. Blocked storage holds none.
      return error instanceof SyntaxError;
    }
  }

  // Whether another tab saved work here since this tab last read or wrote it.
  function newerWork(lesson) {
    try {
      return workSaved(lesson) && localStorage.getItem(lesson.key) !== lesson.known;
    } catch {
      return false;
    }
  }

  // Whether another tab went on to another step of this project, which this tab has not taken in.
  function behind(lesson) {
    if (!lesson.project || !newerWork(lesson)) return false;
    try {
      const [now, before] = [localStorage.getItem(lesson.key), lesson.known].map(text => JSON.parse(text) ?? {}), own = lesson.project.record();
      const same = (a, b) => (a.stage ?? 0) === (b.stage ?? 0) && a.base === b.base;
      return (now.stage ?? 0) > own.stage || lesson.project.next && now.done === true || same(before, own) && !same(now, own);
    } catch {
      return false;
    }
  }

  // What a record says of each part of the lesson, as this page would show it.
  function partsOf(lesson, saved) {
    const {form} = lesson, given = lesson.code.defaultValue;
    const code = typeof saved?.code === 'string' && !form?.oldStarters.includes(saved.code) ? saved.code : given;
    if (!form) return {code};
    const fix = typeof saved?.fix === 'string' && saved.fixVersion === form.fix.version && saved.fix !== form.fix.faulty ? saved.fix : null;
    return {code, fix, fixed: fix !== null && placeOf(saved).fixed, yours: JSON.stringify(yoursOf(lesson, saved?.yours)),
      ...saved?.questionVersion === form.question ? {choice: asText(saved?.choice), marked: saved?.marked === true} : {choice: '', marked: false}};
  }

  // Takes in what another tab saved here since this tab last read or wrote the
  // record: the done mark, and each part that this tab has not changed itself. So
  // no tab writes an older copy over newer work. The step stays the one that is
  // open here. Returns whether the program in the editor is another one now.
  // A tab that still shows an earlier version of the page takes nothing in: it writes
  // its own copy over a newer fix or done mark. Both are put back at once, so they are
  // there also when the learner leaves this page next.
  function catchUp(lesson) {
    if (restarted(lesson)) {
      follow(lesson);
      return true;
    }
    if (!newerWork(lesson)) return false;
    // A build or a program that runs is for the step on this page. The page follows when it has ended.
    const moved = behind(lesson);
    if (moved && (lesson.busy || lesson.session)) return false;
    let now, before;
    const text = localStorage.getItem(lesson.key);
    try {
      now = JSON.parse(text) ?? {};
      before = lesson.known === null ? null : JSON.parse(lesson.known);
    } catch {
      return false;
    }
    const {form} = lesson, was = partsOf(lesson, before), theirs = partsOf(lesson, now), mine = partsOf(lesson, record(lesson));
    const theirsIsNew = (...names) => names.some(name => theirs[name] !== was[name]) && names.every(name => mine[name] === was[name]);
    const shown = lesson.code.value, {top, bottom} = lesson.code.getBoundingClientRect(), seen = bottom > 0 && top < innerHeight;
    // Records from before the steps have no field "fixed".
    const lost = form && !('fixed' in now) && theirs.fix === null && was.fix !== null;
    lesson.known = text;
    lesson.done ||= now.done === true;
    if (lesson.project && lesson.done && !lesson.project.done) {
      lesson.project.done = true;
      lesson.project.render();
      if (!lesson.busy && !lesson.session) tellPassed(lesson);
    }
    if ((!form || now.fixVersion === form.fix.version) && triesOf(now) !== triesOf(before)) lesson.tries = triesOf(now);
    if (form && now.questionVersion === form.question) lesson.unasked &&= now.newQuestion === true;
    if (form && now.fixVersion === form.fix.version) {
      lesson.unread &&= now.newFix === true;
      lesson.oldFix ||= asText(now.oldFix);
    } else if (lesson.stepped && typeof now.fix === 'string' && !form.oldFaulty.includes(now.fix)) lesson.oldFix = now.fix;
    if (theirsIsNew('code')) {
      lesson.example = theirs.code;
      if (lesson.mode === 'example') lesson.code.value = theirs.code;
    }
    if (form && theirsIsNew('yours')) {
      lesson.yours = yoursOf(lesson, now.yours);
      showYours(lesson);
    }
    if (moved) {
      // The editor goes to another place on the page, and keeps the learner's cursor there.
      const {code} = lesson, typing = document.activeElement === code, {selectionStart, selectionEnd} = code;
      forget(lesson);
      lesson.input?.reset();
      show(lesson, EMPTY_TASK, undefined);
      lesson.tries = triesOf(now);
      atStep(lesson, now);
      if (typing) {
        code.focus({preventScroll: true});
        code.setSelectionRange(selectionStart, selectionEnd);
        code.scrollIntoView({block: 'nearest', behavior: 'instant'});
      }
      lesson.status.textContent = '';
      if (lesson.project.done) tellPassed(lesson);
      if (lesson.code.value === shown) lesson.newer.textContent = 'You went on in another tab, so this page did too.';
    }
    // A tab that still shows an earlier version of the page has another program to
    // fix. Work on it was kept above, as on a visit after the change.
    if (form && now.fixVersion === form.fix.version && !lost && theirsIsNew('fix', 'fixed')) {
      lesson.fix = theirs.fix ?? form.fix.faulty;
      if (lesson.mode === 'fix') {
        lesson.code.value = lesson.fix;
        clearFixResult(lesson);
      }
      delete lesson.parked.fix;
      lesson.steps?.passed(theirs.fixed ? lesson.fix : null);
    }
    if (form && now.questionVersion === form.question && theirsIsNew('choice', 'marked')) {
      Object.assign(lesson, {choice: theirs.choice, marked: theirs.marked});
      if (lesson.marked) lesson.opened = true;
      // A guess alone says nothing about a run, so Output stays as it is here.
      if (theirs.marked !== was.marked) {
        lesson.steps?.answered(placeOf(now).ran);
        delete lesson.parked.example;
        // The output of a program that waits for the learner stays.
        if (lesson.mode === 'example' && !lesson.session) {
          forget(lesson);
          show(lesson, EMPTY, undefined);
          putBack(lesson, answer(lesson, 'example'));
        }
      }
      renderPredict(lesson);
    }
    const changed = lesson.code.value !== shown;
    if (changed) {
      if (lesson.shown !== undefined) markStale(lesson, lesson.code.value !== lesson.shown);
      position(lesson);
    }
    if (form) renderFix(lesson);
    offerAnswer(lesson);
    progress();
    controls(lesson);
    // At the editor, where the learner looks when the program changes. A done step
    // opens again above it, which can push the editor and these words off the screen.
    if (changed) {
      lesson.newer.textContent = NEWER;
      if (seen || document.activeElement === lesson.code) lesson.newer.scrollIntoView({block: 'nearest', behavior: 'instant'});
    }
    if (lost || lesson.done && now.done !== true) {
      try {
        write(lesson);
      } catch {
        // The next save says that storage is unavailable.
      }
    }
    return changed;
  }

  // The learner is about to change the program here. What another tab wrote for a later step counts
  // more than a program that waits for a line, so that program ends first.
  function takeIn(lesson) {
    if (!lesson.busy && lesson.session && behind(lesson)) forget(lesson);
    return catchUp(lesson);
  }

  // Every write of a record goes through here, so work from before a restart
  // in another tab is never written over it, and newer work there is taken in
  // first. Returns false when it was not written.
  function write(lesson) {
    if (restarted(lesson)) {
      follow(lesson);
      return false;
    }
    takeIn(lesson);
    if (behind(lesson)) return false;
    const text = JSON.stringify(record(lesson));
    localStorage.setItem(lesson.key, text);
    lesson.known = text;
    return true;
  }

  function save(lesson) {
    try {
      if (!write(lesson)) return;
      kept(lesson, lesson.mode === 'fix' ? 'Draft saved in this browser. Reset faulty program clears the draft.' : lesson.project ? 'Your program is saved in this browser.' : lesson.code.defaultValue && !emptyFiles(lesson.code.defaultValue) ? 'Draft saved in this browser. Reset example clears the draft.' : 'Your program is saved in this browser.');
      lesson.steps?.render();
    } catch {
      kept(lesson, 'Browser storage unavailable. Copy your code before leaving.', true);
      lesson.steps?.render();
    }
  }

  // A fix step whose program has changed since this record was written. Work on
  // the old program would be checked against the new one, so the new program takes
  // its place, and the work is kept apart (oldFix), for the learner to read and
  // copy. The rest of the record stays, and so does the done mark. The record says
  // that there is news (newFix) until the learner has seen it in step 4.
  function renewed(lesson, draft) {
    const changed = lesson.stepped && typeof draft?.fix === 'string' && draft.fixVersion !== lesson.form.fix.version;
    lesson.renewed = lesson.unread = changed || draft?.newFix === true;
    lesson.oldFix = asText(draft?.oldFix);
    if (!changed) return draft;
    if (!lesson.form.oldFaulty.includes(draft.fix)) lesson.oldFix = draft.fix;
    return {...draft, fix: null, fixed: false, tries: 0, output: draft.mode === 'fix' ? undefined : draft.output};
  }

  // The same for a question that has changed with its program: a guess was about
  // the old one. It is asked again, and the done mark stays.
  function asked(lesson, draft) {
    const guessed = draft?.form === 2 && (asText(draft.choice) !== '' || draft.marked === true);
    const changed = lesson.stepped && guessed && draft.questionVersion !== lesson.form.question;
    lesson.newQuestion = lesson.unasked = changed || draft?.newQuestion === true;
    if (!changed) return draft;
    return {...draft, choice: '', marked: false, opened: draft.marked === true || draft.opened === true, ran: '', told: false, walked: false,
      step: draft.step === 'run' || draft.step === 'why' ? 'read' : draft.step, output: draft.mode === 'fix' ? draft.output : undefined};
  }

  function restore(lesson) {
    // First, because reading storage throws when the browser blocks it.
    calm(lesson, 'Not built yet.', false);
    try {
      const saved = localStorage.getItem(lesson.key);
      lesson.known = saved;
      // The record has the learner's text. On Back the browser would fill in what
      // stood here before, also after a restart.
      lesson.code.autocomplete = 'off';
      const draft = asked(lesson, renewed(lesson, JSON.parse(saved)));
      // Text only: a file changed by hand can bring anything.
      lesson.started = typeof draft?.started === 'string' ? draft.started : undefined;
      lesson.place = placeOf(draft);
      if (saved === null || isMark(draft)) {
        kept(lesson, EDITS);
        return;
      }
      if (lesson.form) {
        restoreForm(lesson, draft);
        lesson.yours = yoursOf(lesson, draft.yours);
        showYours(lesson);
      } else if (typeof draft.code === 'string') lesson.code.value = draft.code;
      lesson.done = draft.done === true;
      lesson.tries = triesOf(draft);
      if (lesson.project) atStep(lesson, draft);
      // The same Linux made this lesson's last build, so its output is current.
      const held = builds.get(lesson.id);
      if (held && runner.worker && held.worker === runner.worker) {
        lesson.compiled = true;
        lesson.source = held.source;
        lesson.warnings = held.warnings;
        calm(lesson, 'Built before you left this page.' + (lesson.result && !lesson.done ? ' To check your program again, choose Build and run.' : ''), false);
      }
      // Otherwise the output is from an earlier Linux, and is marked as earlier.
      if (draft.output && typeof draft.output.text === 'string') {
        lesson.saved = {text:draft.output.text, source:asText(draft.output.source), last:asText(draft.output.last)};
        lesson.lastOutput = lesson.saved.last;
        // The lesson form keeps output from an earlier visit hidden until the
        // learner runs the program on this visit or has answered the prediction.
        // The faulty program's output does not answer it.
        if (lesson.form && !lesson.marked && lesson.mode !== 'fix') {
          if (!lesson.compiled) calm(lesson, 'Not built yet.', false);
        } else if (lesson.compiled && lesson.saved.source === lesson.source) {
          setOutput(lesson, lesson.saved.text);
          lesson.shown = lesson.source;
          markStale(lesson, lesson.code.value !== lesson.shown);
        } else {
          setOutput(lesson, lesson.saved.text);
          markStale(lesson, true, EARLIER);
          if (!lesson.compiled) calm(lesson, 'Not built on this visit.', false);
        }
      }
      tellPassed(lesson);
      kept(lesson, 'Draft restored in this browser.');
      // Records from before the lesson form also held a typed prediction and a
      // quiz answer. Both are dropped; the draft, the output and the done mark stay.
      if (lesson.form && draft.form !== 2 && ('prediction' in draft || 'quiz' in draft))
        write(lesson);
    } catch {
      kept(lesson, 'Browser storage unavailable or the saved draft could not be read. Copy your code before leaving.', true);
    }
  }

  // Each lesson is done when its fix step passes, and a chapter
  // task when its output matches the target. The marks are kept in this browser.
  // A lesson on another page is read from its saved record.
  const progressText = main.querySelector('[data-progress]');
  const chapterIds = progressText?.dataset.lessons?.split(' ').filter(Boolean) ?? lessons.map(lesson => lesson.id);
  // The last page of a chapter asks what was unclear and, once every part is done, for a star.
  // Both stand last in the End of Chapter box, after the optional practice.
  const closeBox = progressText?.closest('.chapter-close');
  const chapterEnd = progressText?.dataset.finished ? mountChapterEnd({appId: 'c-foundry', repository: 'https://github.com/snowch-labs/c-foundry',
    chapter: main.querySelector('.place a').textContent, after: closeBox?.lastElementChild ?? progressText, finished: () => chapterIds.every(isDone)}) : null;
  function isDone(id) {
    const lesson = lessons.find(item => item.id === id);
    if (lesson) return lesson.done;
    try {
      return JSON.parse(localStorage.getItem('c-foundry:pilot:' + id))?.done === true;
    } catch {
      return false;
    }
  }
  function progress() {
    // The rows of a chapter page: done, and the first that is not done once one is.
    const rows = [...main.querySelectorAll('.lessons > [data-lesson]')], done = rows.map(row => isDone(row.dataset.lesson));
    // An optional row is never the next one.
    const next = done.includes(true) ? rows.findIndex((row, i) => !done[i] && !('optional' in row.dataset)) : -1;
    for (const [i, row] of rows.entries()) {
      row.classList.toggle('is-done', done[i]);
      row.classList.toggle('is-next', i === next);
      row.querySelector('[data-state]').textContent = done[i] ? 'Done' : i === next ? 'Next' : 'optional' in row.dataset ? 'Optional' : '';
    }
    if (!progressText) return;
    const count = chapterIds.filter(isDone).length;
    progressText.textContent = count === chapterIds.length ? progressText.dataset.finished :
      'You have done ' + count + ' of the ' + chapterIds.length + ' parts of this chapter. ' +
      'A lesson is done when you fix the program in its last step, and the task when your program passes its check.';
    progressText.hidden = false;
    closeBox?.classList.toggle('is-finished', count === chapterIds.length);
    chapterEnd?.show();
  }

  // Opens the step of a project that a record names, with the answer that belongs to it.
  function atStep(lesson, draft) {
    lesson.project.enter(draft);
    const box = answerBox(lesson.project.step.item);
    lesson.answer?.replaceWith(box);
    lesson.answer = box;
  }
  // The learner goes on with the same program.
  function nextStep(lesson) {
    if (lesson.busy) return;
    const {project} = lesson;
    forget(lesson);
    lesson.input?.reset();
    show(lesson, EMPTY_TASK, undefined);
    lesson.tries = 0;
    atStep(lesson, {stage: project.stage + 1, base: project.passed, done: lesson.done});
    save(lesson);
    controls(lesson);
    lesson.status.textContent = '';
    project.step.button.focus({preventScroll: true});
    project.step.item.scrollIntoView({block: 'start', behavior: 'instant'});
  }
  const doneWords = ({project}) => project ? 'Project done.' : 'Task done.';
  const notYet = lesson => lesson.project?.next ? 'Step ' + (lesson.project.stage + 1) + ' is done, but this program does not pass its check.' : lesson.done ? 'This program does not pass the check.' : 'Not finished yet.';
  // Says in the task's own box whether the program is right.
  function tell(lesson, right, words) {
    const heading = document.createElement('strong');
    heading.textContent = right ? doneWords(lesson) : notYet(lesson);
    lesson.result.classList.toggle('is-wrong', !right);
    lesson.result.replaceChildren(heading, ' ', words);
    lesson.result.hidden = false;
  }
  function clearResult(lesson) {
    if (!lesson.result) return;
    lesson.result.hidden = true;
    lesson.result.classList.remove('is-wrong');
    lesson.result.replaceChildren();
  }
  // A task that was done stays done, also after a later program that does not pass.
  function tellPassed(lesson) {
    if (lesson.result && lesson.done) tell(lesson, true, lesson.project ? 'You finished this project before.' : 'You passed this task before.');
    else if (lesson.project?.next) {
      tell(lesson, true, 'You can go on.');
      lesson.result.firstChild.textContent = stepDone(lesson);
      offerNext(lesson);
    }
  }
  const stepDone = ({project}) => 'Step ' + (project.stage + 1) + ' done.';
  // The way to the next step of a project, for as long as the learner has not taken it.
  function offerNext(lesson) {
    if (!lesson.project?.next) return;
    const on = document.createElement('button'), line = document.createElement('p');
    on.type = 'button';
    on.className = 'primary';
    on.textContent = 'Go to step ' + (lesson.project.stage + 2);
    on.addEventListener('click', () => nextStep(lesson));
    line.className = 'step-next';
    line.append(on);
    lesson.result.append(line);
  }

  function complete(lesson) {
    if (lesson.done) return;
    lesson.done = true;
    save(lesson);
    progress();
    renderDone(lesson);
  }

  // The editor is as tall as its program, so that no line is out of sight, and each
  // line has its number.
  function number(lesson) {
    const lines = inView(lesson).split('\n').length, rows = Math.max(lines, lesson.rows);
    if (lesson.code.rows !== rows) lesson.code.rows = rows;
    if (lesson.numbers && lesson.numbers.textContent.split('\n').length !== lines)
      lesson.numbers.textContent = Array.from({length: lines}, (_, i) => i + 1).join('\n');
  }

  function position(lesson) {
    number(lesson);
    const before = inView(lesson).slice(0, lesson.code.selectionStart);
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    lesson.position.textContent = 'Line ' + line + ', column ' + column;
  }

  // Real output keeps its columns and scrolls sideways when it is wide. The
  // sentence that stands there before a run is not output, so it wraps.
  function setOutput(lesson, text, real = true) {
    lesson.output.textContent = text;
    lesson.output.classList.toggle('has-output', real);
  }

  // Show the output and mark it current.
  function show(lesson, text, shownSource) {
    setOutput(lesson, text, shownSource !== undefined);
    lesson.shown = shownSource;
    if (shownSource !== undefined) {
      lesson.saved = {text, source:shownSource, last:lesson.lastOutput};
      save(lesson);
    }
    markStale(lesson, shownSource !== undefined && lesson.code.value !== shownSource);
    overflow(lesson.output);
  }

  // Long lines in code and messages scroll sideways rather than wrap, so GCC's
  // carets stay under the right column. A note says when a block is wider than
  // the screen, and the block can then be scrolled from the keyboard.
  const notes = new WeakMap();
  function overflow(block) {
    let note = notes.get(block);
    const wide = block.scrollWidth > block.clientWidth + 1;
    if (!note) {
      if (!wide) return;
      note = document.createElement('p');
      note.className = 'scroll-note';
      note.textContent = 'This block is wider than the screen. Scroll it sideways to see the ends of the lines.';
      // The field for typed input stays right under its output.
      (block.nextElementSibling?.classList.contains('program-input') ? block.nextElementSibling : block).after(note);
      notes.set(block, note);
    }
    note.hidden = !wide;
    if (block.classList.contains('code-block')) {
      if (wide) block.tabIndex = 0;
      else block.removeAttribute('tabindex');
    }
  }
  const resized = new ResizeObserver(entries => entries.forEach(entry => overflow(entry.target)));
  main.querySelectorAll('pre.code-block, pre.output').forEach(block => resized.observe(block));
  cleanup.push(() => resized.disconnect());

  // While a program runs, Stop program stands in the place of Build and run.
  const edited = lesson => lesson.session ? 'You have edited ' + programName(lesson) + ', but the program from before your edit is still running. To run your new program, stop the running program first.' :
    'You have edited ' + programName(lesson) + ' since this output. Choose Build and run to update the output.';
  function markStale(lesson, stale, message = edited(lesson)) {
    lesson.isStale = stale;
    lesson.output.classList.toggle('is-stale', stale);
    if (!lesson.stale) return;
    lesson.stale.hidden = !stale;
    lesson.stale.textContent = stale ? message : '';
  }

  function setHint(lesson, text) {
    if (!lesson.hint) return;
    lesson.hint.hidden = !text;
    lesson.hint.textContent = text;
  }

  // A build of several files failed. The tabs of the files with an error get a mark,
  // and the note under Output names the first error's file and line, with a button that
  // opens that file there.
  function showPlace(lesson, errors) {
    lesson.tabs.mark(errorFiles(errors));
    const place = errorPlace(errors);
    if (!place || !lesson.hint) return;
    const words = 'The first error is on ' + where(place.line, place.file) + '.';
    lesson.hint.hidden = false;
    lesson.hint.append(lesson.hint.textContent ? ' ' + words + ' ' : words + ' ', openButton(lesson, place));
  }
  function openButton(lesson, {file, line}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'lesson-quiet open-file';
    button.textContent = 'Show ' + where(line, file);
    button.addEventListener('click', () => lesson.tabs.open(file, line));
    return button;
  }

  // Linux stopped: from the header, after the idle time, or after a failure.
  // Every build is gone with it; the outputs stay, marked as older.
  function stopped() {
    builds.clear();
    for (const lesson of lessons) {
      if (lesson.session) {
        endSession(lesson);
        lesson.missed = {mode: lesson.mode, why: 'Linux stopped. Build again to run this program.'};
      }
      if (!lesson.compiled && lesson.shown === undefined) continue;
      if (lesson.compiled && !lesson.busy) lesson.status.textContent = 'Linux stopped. Build again to run this example.';
      if (lesson.shown !== undefined) {
        markStale(lesson, true, STOPPED);
        lesson.shown = undefined;
      }
      lesson.compiled = false;
      lesson.source = undefined;
      controls(lesson);
    }
  }
  listen(runner, 'change', () => {
    if (!runner.worker) stopped();
  });

  function programOutput(lesson, result) {
    const sections = [];
    if (lesson.warnings) sections.push((lesson.tinycc ? 'TinyCC warnings:\n' : 'Compiler warnings:\n') + lesson.warnings);
    // Keep a message from the system, such as a crash, on its own line.
    const gap = result.out && result.err && !result.out.endsWith('\n') ? '\n' : '';
    const output = (result.out + gap + result.err).trimEnd();
    if (output) sections.push(output);
    return sections.join('\n\n');
  }

  // What the page checks for the program in the editor: a chapter task's target,
  // or in the fix step the expected output, each with its changed-value re-run.
  function check(lesson) {
    if (lesson.form) return lesson.mode === 'fix' ? lesson.form.fix : null;
    if (!lesson.target) return null;
    const {variantPattern, variantReplacement, variantFind, variantChange} = lesson.article.dataset;
    return {target: lesson.target.textContent, noun: 'the target', task: true,
      variant: lesson.variant ? {pattern: variantPattern, replacement: variantReplacement, target: lesson.variant.textContent,
        find: variantFind, change: variantChange} : null};
  }

  function variantVerdict(spec, variant, lesson) {
    const {change} = spec.variant;
    const find = lesson.variantFind ?? spec.variant.find;
    const what = spec.task ? 'that your numbers come from the variables' : 'your fix with another value';
    if (lesson.variantAfter)
      return ' The page found ' + find + ' only after ' + lesson.variantAfter + ', where it never runs, so it could not check ' + what + '.';
    if (!variant || variant.missing)
      return ' The page could not find ' + find + ', so it could not check ' + what + '.';
    if (variant.compile.status || variant.compile.expired || !variant.run)
      return ' The page could not build its changed copy of ' + programName(lesson) + ', so it could not check ' + what + '.';
    if (!variant.run.status && !variant.run.expired && compareOutput(variant.run.out, spec.variant.target).startsWith('Your output matches'))
      return ' The page also ran your program with ' + change + ', and the ' + (spec.task ? 'numbers were' : 'output was') + ' right again.';
    return spec.task ? ' But with ' + change + ', your program did not print the right numbers. ' +
      'Work out every number from the variables instead of typing the number.' :
      ' But with ' + change + ', your program did not print the right output.';
  }

  // The changed-value re-run the runner makes when the output matches. A second
  // change (also) is made here, so the runner makes one as before. When the
  // line for either change is missing, the runner reports the re-run as missing,
  // and the status line names the line it could not find. A line that stands only
  // after a return never runs, so a change to it proves nothing: it counts as missing.
  function variantRequest(lesson, spec, source) {
    lesson.variantFind = lesson.variantAfter = undefined;
    if (!spec?.variant) return null;
    const {also} = spec.variant;
    let changed = source;
    let {pattern, replacement} = spec.variant;
    const unreached = unreachedVariant(spec.variant, source);
    if (unreached) {
      [lesson.variantFind, lesson.variantAfter] = [unreached.find, unreached.word];
      [pattern, replacement] = ['(?!)', ''];
    } else if (also) {
      const rule = new RegExp(also.pattern, 'g');
      if (rule.test(source)) changed = source.replace(rule, also.replacement);
      else {
        lesson.variantFind = also.find;
        [pattern, replacement] = ['(?!)', ''];
      }
    }
    return {source: changed, target: spec.target, pattern, replacement, change: spec.variant.change};
  }

  // The compiler accepted this program.
  function accepted(lesson, text, compile, compiler) {
    setHint(lesson, '');
    lesson.warnings = compile.err.trimEnd();
    lesson.tinycc = compiler === 'tinycc';
    lesson.compiled = true;
    lesson.source = text;
    builds.set(lesson.id, {worker: runner.worker, source: text, warnings: lesson.warnings});
  }

  // A program that asks for input (data-typed). It runs on a terminal in Linux.
  // While it waits nothing is busy, and no time limit runs. The learner may type,
  // edit, open another step or build again. lesson.session is the program that
  // runs or waits. Each line is a short job of its own for the runner.
  function openSession(lesson, data, text, timeout) {
    const session = lesson.session = {text, timeout, mode: lesson.mode, compiler: data.compiler, from: document.activeElement,
      begun: false, waiting: false, turning: false, stopping: false};
    data.typed = true;
    data.built = compile => { session.compile = compile; };
    session.debug = data.debug === true;
    data.heard = session.heard = (out, running) => {
      if (left || lesson.session !== session) return;
      begin(lesson, session);
      lesson.input.wrote(out);
      if (!running) return;
      lesson.input.running();
      if (session.debug) say(lesson, GDB_WORDS.running);
      if (!lesson.status.textContent) spoken(lesson, session.debug ? GDB_WORDS.running : 'The program is running.');
    };
    data.stopping = () => session.stopping;
    return session;
  }
  // The check of a program that asks for input, with the lines that the page types.
  // Null for a program that the page does not check.
  function typedCheck(lesson, mode) {
    if (lesson.form) return mode === 'fix' ? lesson.form.fix : null;
    return lesson.task?.check ?? null;
  }
  // In a task the page itself shows Stop program in the place of Build and run. In steps, steps.mjs does.
  function asking(lesson) {
    if (lesson.task) lesson.article.classList.toggle('is-asking', Boolean(lesson.session?.begun));
  }
  function begin(lesson, session) {
    if (session.begun) return;
    session.begun = true;
    accepted(lesson, session.text, session.compile, session.compiler);
    setOutput(lesson, '');
    lesson.input.begin(session.from);
    if (lesson.lines) lesson.lines.textContent = 'Type ' + lesson.article.dataset[session.mode === 'fix' ? 'fixLines' : 'lines'] + '.';
    if (lesson.warnings) lesson.input.note((lesson.tinycc ? 'TinyCC warnings:\n' : 'Compiler warnings:\n') + lesson.warnings + '\n\n');
    // What it prints is kept when it ends.
    lesson.saved = undefined;
    lesson.shown = session.text;
    markStale(lesson, lesson.code.value !== lesson.shown);
    lesson.status.textContent = '';
    // The last check was about another build.
    if (session.mode === 'fix') clearFixResult(lesson);
    asking(lesson);
    controls(lesson);
  }
  // The program ended, or the page has no use for it now. One that still runs is
  // stopped at its next answer. One that waits takes no time, and goes when the
  // next program starts.
  function endSession(lesson) {
    lesson.session.stopping = true;
    lesson.session = null;
    if (lesson.isStale) markStale(lesson, true);
    // Build and run is back before it takes the focus from the field.
    lesson.steps?.render();
    asking(lesson);
    lesson.input.ended(lesson.build);
  }
  // In a lesson with GDB the field takes GDB's commands, and GDB is what waits.
  function say(lesson, words) {
    lesson.input.form.querySelector('.program-waiting').textContent = words;
  }
  function gdbEnd(turn, timeout) {
    if (turn.state === 'exit') return turn.status ? exitMessage(turn.status).replace('Program', 'GDB') : 'GDB ended.';
    if (turn.state === 'time') return 'GDB and the program ran for ' + timeout + ' seconds in all, so the page stopped GDB. The time you take to type does not count. ' +
      'Look for a loop that never ends: while the program runs, GDB takes no command, and Stop program ends both.';
    if (turn.state === 'output') return 'The program kept printing, so the page stopped GDB. Look for a loop that never ends.';
    if (turn.state === 'stop') return 'You stopped GDB.';
    return 'GDB is no longer running. Choose Build and run to start GDB again.';
  }
  // The words stand on the page beside the field, so in the status line a screen reader alone gets them.
  function spoken(lesson, words) {
    const line = document.createElement('span');
    line.className = 'visually-hidden';
    line.textContent = words;
    lesson.status.replaceChildren(line);
  }
  // The program's answer: it waits for a line, or it ended.
  function turned(lesson, session, turn) {
    session.waiting = turn.state === 'wait';
    // Stop program was used while the program worked on the last line.
    if (session.waiting && session.stopping) return act(lesson, 'close');
    if (session.waiting) {
      const asked = lesson.input.ask();
      if (session.debug) say(lesson, asked ? GDB_WORDS.waiting : GDB_WORDS.running);
      if (!asked) return;
      if (session.debug) return spoken(lesson, GDB_WORDS.waiting);
      spoken(lesson, asked.words + (asked.question ? ' It says: ' + asked.question : ''));
      return;
    }
    const {text, timeout, mode} = session;
    endSession(lesson);
    if (!lesson.input.text) lesson.input.note('(no output)');
    lesson.lastOutput = lesson.input.text.trimEnd();
    lesson.saved = {text: lesson.lastOutput, source: text, last: lesson.lastOutput};
    const stage = lesson.project?.stage;
    save(lesson);
    // The learner is at another step by now. This program was for the step before.
    if (lesson.project?.stage !== stage) return;
    const message = session.debug ? gdbEnd(turn, timeout) : endMessage(turn, timeout);
    // GDB on the program to fix was for reading. Build and run checks the fix.
    if (session.debug && mode === 'fix') {
      if (turn.state === 'stop' || turn.state === 'gone') return ended(lesson, message);
      lesson.status.textContent = message + ' Build and run checks your fix.';
      return;
    }
    if (turn.state === 'stop' || turn.state === 'gone') return ended(lesson, message + (typedCheck(lesson, mode) && turn.state === 'stop' ? ' To check your ' + (lesson.task ? 'program' : 'fix') + ', let the program end.' : ''));
    lesson.status.textContent = message;
    if (typedCheck(lesson, mode)) checkInputs(lesson, session, turn);
    else afterRun(lesson, mode, text, {compile: session.compile, run: {status: turn.status, out: turn.out, err: ''},
      parts: lesson.input.parts.map(part => [part.kind === 'in' ? 'in' : 'out', part.text])});
  }
  // Type a line, end the input, or stop the program.
  function act(lesson, action, line) {
    const {session} = lesson;
    if (!session) return;
    if (lesson.busy || session.turning) {
      if (action === 'close') session.stopping = true;
      return;
    }
    session.turning = true;
    // It no longer waits.
    if (action !== 'close') lesson.status.textContent = '';
    job(lesson, {task: 'turn', action, line, heard: session.heard, stopping: () => session.stopping}, reply => {
      session.turning = false;
      // Linux stopped, or the learner left this program: that was said there.
      if (lesson.session !== session) return;
      if (reply.turn) turned(lesson, session, reply.turn);
      else {
        endSession(lesson);
        ended(lesson, reply.cancelled ? reply.stage : stopMessage(reply.error));
      }
      controls(lesson);
    });
  }
  // The learner's own run has ended. Now the page types its lines into the same program.
  function checkInputs(lesson, session, turn) {
    const sets = typedCheck(lesson, session.mode).inputs;
    lesson.busy = true;
    lesson.status.textContent = 'Checking your program with other input…';
    job(lesson, {task: 'inputs', timeout: session.timeout, sets: sets.map(({lines, end}) => ({lines, end: Boolean(end)}))}, reply => {
      lesson.busy = false;
      if (!dropped(lesson)) {
        lesson.status.textContent = turn.state === 'exit' && !turn.status ? '' : endMessage(turn, session.timeout);
        const checked = {compile: session.compile, results: reply.results};
        if (reply.results && lesson.task) afterTask(lesson, session.text, checked);
        else if (reply.results) afterRun(lesson, 'fix', session.text, checked);
        else ended(lesson, reply.cancelled ? reply.stage : stopMessage(reply.error));
      }
      controls(lesson);
    });
  }
  // A short job for the Linux that already runs.
  function job(lesson, data, done) {
    let settled = false;
    runner.execute(client, '', {type: 'run', runId: crypto.randomUUID?.() ?? String(Math.random()), lesson: lesson.id, ...data}, reply => {
      if (settled || left || (reply.stage && !reply.cancelled)) return;
      settled = true;
      done(reply);
    });
  }

  // The runner's final reply. TinyCC is not the usual compiler, so Output and the
  // status line name it.
  function finish(lesson, text, timeout, reply) {
    const compile = reply.compile;
    const earlier = lesson.lastOutput ? 'Earlier output:\n' + lesson.lastOutput + '\n\n' : '';
    if (compile.expired || compile.status === 124) {
      // The first GPU build waits for its compiler to download. That is not the learner's fault.
      if (reply.firstGpu) {
        show(lesson, earlier + GPU_LATE, text);
        lesson.status.textContent = GPU_LATE;
        return;
      }
      show(lesson, earlier + 'Compilation timed out. Fix the code and build again.', text);
      lesson.status.textContent = 'Compilation timed out. Fix the code and build again.';
      return;
    }
    if (compile.status && compilerLimitReached(compile.err)) {
      show(lesson, earlier + COMPILER_LIMIT_OUTPUT, text);
      setHint(lesson, '');
      lesson.status.textContent = 'Build stopped: this program is too large for the compiler on this page.';
      return;
    }
    if (compile.status) {
      show(lesson, earlier + (reply.compiler === 'tinycc' ? 'TinyCC errors:\n' : 'Compiler errors:\n') + (compile.err || 'Build failed.'), text);
      setHint(lesson, buildHint(text, compile.err, reply.compiler));
      // In steps, a program as given that does not build is there to be read, not fixed.
      const planned = lesson.stepped && lesson.mode === 'example' && text === lesson.code.defaultValue;
      // Its tabs show where the errors are; step 3 explains them, so no button to the line.
      if (lesson.tabs?.several && planned) lesson.tabs.mark(errorFiles(compile.err));
      else if (lesson.tabs?.several) showPlace(lesson, compile.err);
      lesson.status.textContent = planned ? PLANNED : 'Build failed. Fix the first error and build again.';
      return;
    }
    accepted(lesson, text, compile, reply.compiler);
    lesson.tabs?.mark([]);
    const result = reply.run;
    if (result.expired || result.status === 124) {
      const output = programOutput(lesson, result);
      const message = 'Program timed out after ' + timeout + (timeout === 1 ? ' second' : ' seconds') + '. Edit the code and build again.';
      lesson.lastOutput = output ? output + '\n\n' + message : message;
      show(lesson, lesson.lastOutput, lesson.source);
      lesson.status.textContent = message;
      return;
    }
    lesson.lastOutput = programOutput(lesson, result) || '(no output)';
    show(lesson, lesson.lastOutput, lesson.source);
    const spec = check(lesson);
    let verdict = spec && !result.status ? ' ' + compareOutput(result.out, spec.target, spec.noun) : '';
    if (spec?.variant && verdict.startsWith(' Your output matches'))
      verdict += variantVerdict(spec, reply.variant, lesson);
    if (spec && !spec.task && spec.noWarnings && lesson.warnings && verdict.startsWith(' Your output matches'))
      verdict += ' GCC printed warnings, and this step needs a program with none.';
    const ended = result.status ? exitMessage(result.status) :
      lesson.tinycc ? 'Built with TinyCC and ran the current source.' : 'Built and ran the current source.';
    // In steps the result of a check stands with the fix, and the status line does not repeat it.
    lesson.status.textContent = lesson.stepped && spec && !result.status ? '' : ended;
    lesson.compared = verdict.trim();
    if (!spec?.task) return;
    const right = verdict.startsWith(' Your output matches the target') && (!spec.variant || verdict.includes(' The page also ran your program with '));
    tell(lesson, right, verdict.trim() || failedRun(result.status));
    if (right) complete(lesson);
  }

  // The runtime's sentences already say what to do next (reload, start
  // again, Settings, connect), so the usual next step is added only to
  // a reason that names none.
  function stopMessage(error) {
    const reason = String(error || 'Linux did not respond.').trim();
    const next = /reload|again|Settings|internet/i.test(reason) ? '' : ' Choose Build and run to try again.';
    return (/^Linux (stopped|could not)/.test(reason) ? '' : 'Linux stopped. ') + reason + (/[.!?]$/.test(reason) ? '' : '.') +
      (/\bkept\b/.test(reason) ? '' : ' Your code and output are kept.') + next;
  }

  // gdb: in the fix step of a lesson with data-debugger, run the program to fix in GDB.
  // That run shows GDB's own output for the learner to read, and checks nothing.
  function request(lesson, gdb = false) {
    if (lesson.busy) return;
    const text = lesson.code.value;
    // A wrong name or a stray #file line: words, not a build. The work is saved as it is.
    const refusal = lesson.tabs?.problems().join(' ') || sizeMessage(text, lesson.tabs?.files ?? (usesGpu(lesson) ? [{name: 'main.cu', text}] : null));
    if (refusal) {
      lesson.status.textContent = refusal;
      return;
    }
    const timeout = Number(lesson.article.dataset.timeout || 30);
    if (!Number.isInteger(timeout) || timeout <= 0) {
      lesson.status.textContent = 'Invalid program timeout.';
      return;
    }
    // Linux is still starting for a build from a page that was left. This build
    // waits for that start rather than starting Linux again. If the start was
    // stopped or failed, this build ends with the reason, as a queued build does.
    if (environment.draining) {
      lesson.busy = true;
      controls(lesson);
      lesson.status.textContent = runner.messages.waiting;
      environment.draining.then(reply => {
        if (left) return;
        lesson.busy = false;
        if (dropped(lesson)) {
          controls(lesson);
          return;
        }
        // The same program goes on to its build, so the controls wait for that.
        if (runner.worker) request(lesson);
        else ended(lesson, reply?.error && !reply.programError ? stopMessage(reply.error) : reply?.stage || runner.reason);
        if (!lesson.busy) controls(lesson);
      });
      return;
    }
    if (runner.busy && !(runner.job?.preparing && !runner.pending)) {
      lesson.status.textContent = runner.messages.busy;
      return;
    }
    // The chapters need GCC. A Linux started for the home lesson's TinyCC
    // snapshot is stopped first, and this build starts it again with GCC.
    if (environment.current && environment.current.kind !== 'gcc' && !runner.busy)
      runner.release('Linux restarts with GCC for the chapters. Your code and results are kept.');
    lesson.busy = true;
    lesson.missed = null;
    controls(lesson);
    lesson.status.textContent = 'Waiting for Linux and the C compiler…';
    const spec = check(lesson);
    const data = {type: 'run', task: 'chapter', runId: crypto.randomUUID?.() ?? String(Math.random()), lesson: lesson.id, source: text,
      several: Boolean(lesson.tabs), timeout, compiler: compilerFor(lesson), variant: variantRequest(lesson, spec, text)};
    const mode = lesson.mode;
    // The last check of a task was about another build.
    clearResult(lesson);
    // A program that still waits goes when the next one starts.
    if (lesson.session) endSession(lesson);
    // A lesson with data-debugger runs its example in GDB, which the learner types into.
    // Build and run checks its program to fix alone, as in other lessons; Run in GDB runs
    // that program in GDB, as the example ran, and checks nothing.
    const debug = lesson.article.dataset.debugger !== undefined;
    const inGdb = debug && (mode !== 'fix' || gdb);
    if (inGdb) data.debug = true;
    const session = lesson.input && (!debug || inGdb) ? openSession(lesson, data, text, timeout) : null;
    let settled = false, done, compiling = null, took = null;
    if (usesGpu(lesson)) markGpuBuild(true);
    const run = running = {runId: data.runId, settled: new Promise(resolve => { done = resolve; })};
    runner.execute(client, '', data, reply => {
      if (settled) return;
      // The build alone: from the compiler's start to the program's, or to a failed build's reply.
      if (reply.phase === 'compiling') compiling ??= performance.now();
      else if (compiling !== null && data.compiler === 'gcc' && (reply.phase === 'running' || reply.compile)) {
        took = performance.now() - compiling;
        compiling = null;
      }
      if (reply.stage && !reply.cancelled) {
        if (!left && !session?.begun) lesson.status.textContent = reply.stage;
        return;
      }
      settled = true;
      if (usesGpu(lesson)) markGpuBuild(false);
      if (running === run) running = null;
      done(reply);
      if (left) return;
      lesson.busy = false;
      if (session && lesson.session === session && !reply.turn) endSession(lesson);
      if (dropped(lesson)) {
        controls(lesson);
        return;
      }
      if (reply.cancelled) ended(lesson, reply.stage);
      else if (reply.error === runner.messages.busy) ended(lesson, reply.error);
      // TinyCC needs the fast start. Not compiler output: the status says why.
      else if (reply.unavailable) ended(lesson, reply.unavailable);
      // A start or load failure is not a result of the learner's code: it goes in the
      // status line, and the last genuine output stays, marked as older.
      else if (reply.error) ended(lesson, stopMessage(reply.error));
      else if (reply.turn) {
        if (lesson.session === session) turned(lesson, session, reply.turn);
      } else {
        finish(lesson, text, timeout, reply);
        // Run in GDB on the program to fix is for reading: it is neither a check nor a try.
        const gdbFix = inGdb && mode === 'fix';
        if (lesson.form && !gdbFix) afterRun(lesson, mode, text, reply, timeout);
        else if (!lesson.done && !gdbFix) wrongTry(lesson, reply);
      }
      controls(lesson);
      // After the result is on the page, so that an offer goes under it.
      if (reply.compile) built?.({done: reply.outcome === 'done', took});
    });
  }

  // A build that ended without a result, and why.
  function ended(lesson, why) {
    lesson.status.textContent = why;
    lesson.missed = {mode: lesson.mode, why};
  }

  // The program the editor starts from in the current mode.
  function startOf(lesson) {
    return lesson.mode === 'fix' ? lesson.form.fix.faulty : lesson.project?.start ?? lesson.code.defaultValue;
  }

  // The build in Linux and the output belong to the program that made them.
  function forget(lesson) {
    if (lesson.session) endSession(lesson);
    lesson.compiled = false;
    lesson.source = undefined;
    builds.delete(lesson.id);
    lesson.lastOutput = '';
    lesson.warnings = '';
    lesson.saved = undefined;
    lesson.missed = null;
    clearResult(lesson);
    setHint(lesson, '');
  }

  // The editor holds the draft of the current mode.
  function keepDraft(lesson) {
    if (!lesson.form) return;
    if (lesson.mode !== 'fix') {
      lesson.example = lesson.code.value;
      return;
    }
    lesson.fix = lesson.code.value;
    // In steps the fix may come before the first run of the example. Work on it is kept all the same.
    if (lesson.saved || lesson.fix !== lesson.form.fix.faulty) lesson.opened = true;
  }

  function restoreForm(lesson, draft) {
    const {form} = lesson;
    let example = typeof draft.code === 'string' ? draft.code : lesson.code.defaultValue;
    // A starter that changed with the lesson form: an untouched copy of the old
    // starter is not the learner's work, so the new starter replaces it.
    if (form.oldStarters.includes(example)) example = lesson.code.defaultValue;
    lesson.example = example;
    if (draft.form === 2) {
      lesson.fix = typeof draft.fix === 'string' ? draft.fix : null;
      lesson.choice = asText(draft.choice);
      lesson.marked = draft.marked === true;
      // Records from before "Try again" have no opened: a marked choice says the same.
      lesson.opened = lesson.marked || draft.opened === true;
      lesson.mode = draft.mode === 'fix' && lesson.opened && lesson.fix !== null ? 'fix' : 'example';
    }
    lesson.code.value = lesson.mode === 'fix' ? lesson.fix : lesson.example;
  }

  // The prediction: a radio group, or one typed number. It never blocks Build
  // and run. Before the first run the box cannot be collapsed. After it, outside
  // a lesson in steps, the choices hide and the box shows the marked choice and why, then the
  // walkthrough. Loading the faulty program closes it to a short summary.
  // "Try again" shows the choices again (askAgain).
  function renderPredict(lesson) {
    const {form} = lesson;
    if (!form.box) return;
    const {marked, opened} = lesson;
    form.box.classList.toggle('is-opened', opened);
    if (!marked) fold(form.box, true);
    if (form.summary) {
      form.summary.tabIndex = opened ? 0 : -1;
      if (opened) form.summary.removeAttribute('aria-disabled');
      else form.summary.setAttribute('aria-disabled', 'true');
    }
    // In steps the choices stay, and say which one was the answer (steps.mjs). Then
    // the line that says the same is not needed.
    const kept = lesson.stepped && form.radios.length > 0;
    form.choices.hidden = marked && !kept;
    form.result.hidden = kept;
    if (form.skip) form.skip.hidden = marked;
    for (const input of form.radios) input.checked = input.value === lesson.choice;
    if (form.guess) form.guess.value = lesson.choice;
    if (form.explain) {
      // In steps it has a step of its own, which is empty until the guess is marked.
      const shown = lesson.stepped ? marked : opened;
      form.explain.hidden = !shown;
      form.explain.classList.toggle('is-shown', shown);
      form.explain.hidden = lesson.stepped && !shown;
    }
    for (const button of form.again) button.parentNode.hidden = !marked;
    form.feedback.hidden = !marked;
    if (!marked) {
      form.feedback.replaceChildren();
      form.result.textContent = '';
      return;
    }
    const choice = lesson.choice;
    const template = feedbackFor(form, choice);
    form.feedback.replaceChildren(template ? template.content.cloneNode(true) : '');
    for (const slot of form.feedback.querySelectorAll('[data-n]')) slot.textContent = choice;
    const right = !choice || isRight(form, choice);
    form.feedback.classList.toggle('is-wrong', !right);
    form.result.textContent = (choice ? (form.guess ? 'You typed ' : 'You chose ') + choice + '. ' : '') + 'Answer: ' + form.answerText + '.';
  }

  function isRight(form, choice) {
    return form.guess ? Number(choice) === Number(form.answer) && /^\s*-?\d+\s*$/.test(choice) : choice === form.answer;
  }

  function feedbackFor(form, choice) {
    const templates = [...form.box.querySelectorAll('template[data-feedback]')];
    if (!choice) return templates.find(item => item.dataset.feedback === '');
    if (!form.guess) return templates.find(item => item.dataset.feedback === choice);
    // A whole number is matched by its value, so 04 is 4.
    const value = /^\s*-?\d+\s*$/.test(choice) ? String(Number(choice)) : choice.trim();
    return templates.find(item => item.dataset.feedback !== '' && item.dataset.feedback !== '*' && item.dataset.feedback.split(' ').includes(value)) ??
      templates.find(item => item.dataset.feedback === '*');
  }

  // The first run of the unchanged example marks the choice, once for each guess.
  function mark(lesson) {
    const {form} = lesson;
    lesson.marked = true;
    lesson.opened = true;
    renderPredict(lesson);
    renderFix(lesson);
    fold(form.box, true);
    fold(form.explain, true);
    lesson.steps?.answered(lesson.output.textContent);
    // Heard where it is seen: in steps the result stands in the step of the run.
    if (form.announce) form.announce.textContent = lesson.steps && lesson.steps.current !== 'run' ? !lesson.choice ? 'The answer is in step 2.' :
      `Your guess was ${form.feedback.classList.contains('is-wrong') ? 'not ' : ''}right. Step 2 says why.` :
      form.feedback.textContent.replace(/\s+/g, ' ').trim();
    save(lesson);
  }

  // Step 3 shows what the example prints, in a block (data-step-output) that the tests hold
  // equal to a live run. Once the learner has run the example as given, the block holds the
  // output of that run instead. After a run of a changed example it holds the given output
  // again, and the line above it says so. Before any run it is as the page came, which is
  // also what a page without scripts and a printed page show. The record keeps which (yours),
  // so a reload shows the same. A program that asks for input, or GDB, fills the block only
  // when the learner typed the lines that the block shows. (CDG-203, issue #192.)
  function outputPlace(lesson) {
    const block = lesson.stepped ? lesson.form?.explain?.querySelector('[data-step-output]') : null;
    if (!block) return null;
    if (!lesson.given) {
      const lead = block.previousElementSibling?.matches('p') ? block.previousElementSibling : null, into = block.querySelector('code') ?? block;
      const debug = lesson.article.dataset.debugger !== undefined;
      lesson.given = {block, lead, into, nodes: [...into.childNodes].map(node => node.cloneNode(true)),
        words: lead ? [...lead.childNodes].map(node => node.cloneNode(true)) : [],
        typed: debug ? asText(lesson.article.dataset.lines).split(', then ') : [...into.querySelectorAll('.program-typed')].map(node => node.textContent)};
    }
    return lesson.given;
  }
  function showYours(lesson) {
    const place = outputPlace(lesson);
    if (!place) return;
    const {block, lead, into} = place, {parts, changed} = lesson.yours ?? {}, was = block.dataset.shows;
    const typed = text => Object.assign(document.createElement('b'), {className: 'program-typed', textContent: text});
    into.replaceChildren(...parts ? parts.flatMap(([kind, text]) => kind !== 'in' ? [text] : text.endsWith('\n') ? [typed(text.slice(0, -1)), '\n'] : [typed(text)]) :
      place.nodes.map(node => node.cloneNode(true)));
    lead?.replaceChildren(...changed ? [lead.dataset.changed ?? CHANGED] : place.words.map(node => node.cloneNode(true)));
    // As the page came, the block has no mark: a page seen again is the same as on a first visit.
    if (parts || changed) block.dataset.shows = parts ? 'your-run' : 'given-changed';
    else delete block.dataset.shows;
    // The page measures the block as it came when it is laid out (resized). Other text can be wider.
    if (parts || changed || was) overflow(block);
  }
  // What a record says of step 3. Text only: a file changed by hand can bring anything. A
  // record about another example, from before the lesson changed, says nothing.
  function yoursOf(lesson, value) {
    if (!value || typeof value !== 'object' || value.of !== digest(lesson.code.defaultValue)) return null;
    if (value.changed === true) return {of: value.of, changed: true};
    const fine = Array.isArray(value.parts) && value.parts.length > 0 && value.parts.every(part =>
      Array.isArray(part) && part.length === 2 && (part[0] === 'in' || part[0] === 'out') && typeof part[1] === 'string');
    return fine ? {of: value.of, parts: value.parts} : null;
  }
  // After a run of the example that ended. parts: the transcript of a program that asked for input.
  function yourRun(lesson, text, {compile, run, parts: transcript}) {
    const place = outputPlace(lesson);
    if (!place || !compile || compile.expired || compile.status === 124 || compilerLimitReached(compile.err ?? '') ||
        run && (run.expired || run.status === 124)) return;
    const given = lesson.code.defaultValue, of = digest(given);
    if (text !== given) lesson.yours = {of, changed: true};
    else {
      // What the compiler or the program wrote. Compiler warnings stand in Output, not in step 3.
      const note = lesson.warnings ? (lesson.tinycc ? 'TinyCC warnings:\n' : 'Compiler warnings:\n') + lesson.warnings + '\n\n' : '';
      let parts = compile.status ? [['out', asText(compile.err)]] : transcript ? transcript.map(part => [...part]) :
        [['out', programOutput({warnings: ''}, run ?? {out: '', err: ''}) || '(no output)']];
      if (note && parts[0]?.[0] === 'out' && parts[0][1].startsWith(note)) parts[0][1] = parts[0][1].slice(note.length);
      parts = parts.filter(([, words]) => words);
      if (parts.length) parts.at(-1)[1] = parts.at(-1)[1].trimEnd();
      const typed = parts.filter(([kind]) => kind === 'in').map(([, line]) => line.replace(/\n$/, ''));
      const length = parts.reduce((sum, [, words]) => sum + words.length, 0);
      lesson.yours = parts.length && length <= 20_000 && JSON.stringify(typed) === JSON.stringify(place.typed) ? {of, parts} : null;
    }
    showYours(lesson);
    save(lesson);
  }

  function renderFix(lesson) {
    const {form} = lesson;
    // In steps nothing is locked, and the step itself loads the faulty program.
    const shown = lesson.opened || lesson.stepped;
    form.section.hidden = !shown;
    form.section.classList.toggle('is-shown', shown);
    if (form.load) form.load.firstChild.textContent = lesson.mode === 'fix' ? 'Load the faulty program again' :
      lesson.fix === null ? 'Load the faulty program' :
      lesson.fix === form.fix.faulty ? 'Back to the faulty program' : 'Back to your fix';
    if (form.back) form.back.hidden = lesson.mode !== 'fix';
    // With the example in the editor, a changed fix can still be started afresh.
    if (form.reload) form.reload.hidden = lesson.mode === 'fix' || lesson.fix === null || lesson.fix === form.fix.faulty;
    // While the faulty program is in the editor, the guess is about the example, not the code shown.
    if (form.step) form.step.textContent = lesson.mode === 'fix' ? (lesson.marked ? 'Earlier: your guess' : 'About the example') :
      lesson.marked ? 'Your guess' : 'Before you run it';
    lesson.reset.firstChild.textContent = lesson.mode === 'fix' ? 'Reset faulty program' : 'Reset example';
    renderGoal(lesson);
    renderDone(lesson);
  }

  // In fix mode the editor's card names the task and repeats the fix
  // instruction above the program, so on a phone the goal is next to the code.
  function renderGoal(lesson) {
    const {form} = lesson;
    if (!form.goal || !form.codeStep || lesson.stepped) return;
    const fixing = lesson.mode === 'fix';
    form.codeStep.textContent = fixing ? 'Fix this program' : 'Read this program';
    if (!form.goalCopy) {
      form.goalCopy = document.createElement('p');
      form.goalCopy.className = 'lesson-goal';
      form.goalCopy.id = 'goal-' + lesson.id;
      form.goalCopy.append(...[...form.goal.childNodes].map(node => node.cloneNode(true)));
      form.codeStep.after(form.goalCopy);
    }
    form.goalCopy.hidden = !fixing;
    describe(lesson, form.goalCopy.id, fixing);
  }

  // While the learner fixes, a screen reader reads the goal with the editor.
  function describe(lesson, goal, fixing) {
    const position = lesson.code.getAttribute('aria-describedby').split(' ').filter(id => id !== goal);
    lesson.code.setAttribute('aria-describedby', (fixing ? [goal, ...position] : position).join(' '));
  }

  function renderDone(lesson) {
    if (lesson.form?.donebar) lesson.form.donebar.hidden = !lesson.done;
  }

  // Puts a program in the editor: the faulty program, or back to the example.
  function switchTo(lesson, mode, text, status) {
    keepDraft(lesson);
    lesson.newer.textContent = '';
    lesson.mode = mode;
    lesson.code.value = text;
    keepDraft(lesson);
    forget(lesson);
    show(lesson, EMPTY, undefined);
    calm(lesson, status);
    clearFixResult(lesson);
    renderFix(lesson);
    if (!lesson.stepped) save(lesson);
    controls(lesson);
    position(lesson);
  }

  // In steps the open step says which program is in the editor. Each one comes
  // back with its last output and result, so a look at another step costs nothing.
  function bring(lesson, mode) {
    if (lesson.mode === mode) return;
    const {form} = lesson;
    keepDraft(lesson);
    // A program that waits for the learner belongs to the step that was left.
    if (lesson.session) {
      endSession(lesson);
      lesson.missed = {mode: lesson.mode, why: 'The program in step ' + (lesson.mode === 'fix' ? 4 : 2) + ' was still waiting for you, so the page stopped it.'};
    }
    lesson.parked[lesson.mode] = {code: lesson.code.value, text: lesson.output.textContent, nodes: [...lesson.output.childNodes], saved: lesson.saved, last: lesson.lastOutput,
      warnings: lesson.warnings, shown: lesson.shown, stale: lesson.isStale && lesson.stale.textContent, hint: lesson.hint.textContent,
      result: [...form.fixFeedback.childNodes], hidden: form.fixFeedback.hidden, wrong: form.fixFeedback.classList.contains('is-wrong')};
    const text = mode === 'fix' ? lesson.fix ?? form.fix.faulty : lesson.example;
    // Why a build ended without a result is news in every step.
    const {missed} = lesson;
    switchTo(lesson, mode, text, '');
    lesson.missed = missed;
    lesson.status.textContent = missed?.why ?? '';
    const back = lesson.parked[mode] ?? answer(lesson, mode);
    if (!putBack(lesson, back) || mode !== 'fix' || back.hidden) return;
    form.fixFeedback.replaceChildren(...back.result);
    form.fixFeedback.classList.toggle('is-wrong', back.wrong);
    form.fixFeedback.hidden = false;
    form.redo.parentNode.hidden = back.wrong;
  }

  // The output that belongs to the program in the editor, as it was.
  function putBack(lesson, back) {
    if (!back?.saved || back.code !== lesson.code.value) return false;
    lesson.saved = back.saved;
    lesson.lastOutput = back.last;
    lesson.warnings = back.warnings;
    lesson.shown = back.shown;
    setOutput(lesson, back.text);
    // With what the learner typed marked as such.
    if (back.nodes) lesson.output.replaceChildren(...back.nodes);
    markStale(lesson, Boolean(back.stale), back.stale || '');
    setHint(lesson, back.hint);
    return true;
  }

  // On a later visit only the output of the example as given is there, from the record.
  function answer(lesson, mode) {
    const text = lesson.steps?.ran, code = lesson.code.defaultValue;
    if (mode !== 'example' || !lesson.marked || !text) return null;
    return {code, text, saved: {text, source: code, last: text}, last: text, warnings: '', shown: code, stale: '', hint: ''};
  }

  // The learner moved to another step. That is not work, so it is saved only
  // beside work.
  function saveMove(lesson) {
    // Said once, where the learner was typing.
    if (lesson.storage.textContent === EDITS) lesson.storage.textContent = '';
    catchUp(lesson);
    if (worthKeeping(lesson)) save(lesson);
  }

  function clearFixResult(lesson) {
    lesson.form.fixFeedback.hidden = true;
    lesson.form.fixFeedback.replaceChildren();
    lesson.form.redo.parentNode.hidden = true;
  }

  // Loads the faulty program, or goes back to the learner's work on it. afresh
  // always loads the faulty program as given. The done mark stays either way.
  function loadFix(lesson, afresh = lesson.mode === 'fix', again = false) {
    if (lesson.busy) return;
    const {faulty} = lesson.form.fix;
    if (afresh) {
      const work = lesson.mode === 'fix' ? lesson.code.value : lesson.fix;
      if (work !== faulty && !confirm('Load the faulty program again and clear your changes to it?' +
        (lesson.done ? ' The lesson stays done.' : ''))) return;
      if (again) lesson.tries = 0;
      switchTo(lesson, 'fix', faulty, lesson.stepped ? 'Faulty program loaded again.' : 'Faulty program loaded again. Not built yet.');
    } else if (lesson.fix !== null) switchTo(lesson, 'fix', lesson.fix, 'Your work on the faulty program is back. Not built yet.');
    else switchTo(lesson, 'fix', faulty, 'Faulty program loaded. Not built yet.');
    // The question box closes to its summary, so the code, Build and run and
    // the instruction are close together. It reopens with a tap.
    fold(lesson.form.box, false);
    fold(lesson.form.explain, false);
    if (lesson.stepped) save(lesson);
    toEditor(lesson);
  }

  // Back to the editor after a change to it. In steps the button that was used
  // has gone, and the title of the step takes the focus: a phone's keyboard
  // stays closed until the learner taps the code.
  function toEditor(lesson) {
    if (lesson.steps) lesson.steps.focus();
    else lesson.code.focus();
  }

  // After each build or run that reached Linux and back.
  function afterRun(lesson, mode, text, reply, timeout) {
    if (left || mode !== lesson.mode) return;
    const {form} = lesson;
    const compile = reply.compile;
    if (mode === 'example') {
      yourRun(lesson, text, reply);
      if (lesson.marked || !compile || compile.expired || compile.status === 124 || compilerLimitReached(compile.err ?? '')) return;
      // The prediction is about the program as given.
      if (text !== lesson.code.defaultValue) {
        if (form.box && !lesson.stepped) lesson.status.textContent += ' Your guess is about the program as given. Choose Reset example, then Build and run, to see the answer.';
        return;
      }
      // A program that the page stopped for time has not shown its answer.
      if (compile.status || reply.run && !reply.run.expired && reply.run.status !== 124) mark(lesson);
      return;
    }
    const spec = form.fix;
    const verdict = fixVerdict({compile, run: reply.run ?? null, variant: reply.variant,
      warnings: lesson.warnings, source: text, results: reply.results}, spec);
    const box = form.fixFeedback;
    box.hidden = false;
    box.classList.toggle('is-wrong', !verdict.pass);
    form.redo.parentNode.hidden = !verdict.pass;
    const heading = document.createElement('strong');
    if (verdict.pass) {
      heading.textContent = 'Fixed.';
      const words = form.passes[verdict.praise] ?? form.pass;
      box.replaceChildren(heading, ' ', words ? words.content.cloneNode(true) : 'Your program prints the expected output.');
      if (verdict.judged) box.append(' ', typedSets(spec.inputs));
      lesson.steps?.passed(text);
      // A later change to the right program gets three tries of its own.
      lesson.tries = 0;
      if (lesson.done && lesson.steps) save(lesson);
      complete(lesson);
      renderDone(lesson);
      if (!lesson.stepped) form.donebar?.scrollIntoView?.({block: 'nearest'});
    } else {
      heading.textContent = 'Not fixed yet.';
      // The status line may already say the output matches: say why it is not fixed.
      if (verdict.phase === 'source') lesson.status.textContent += lesson.stepped ? '' : verdict.after ? ' But ' + neverRuns(verdict.after).replace(/^A/, 'a') + ' See Fix this code.' :
        ' But the program uses something this step does not accept yet. See Fix this code.';
      const hint = verdict.hint >= 0 ? form.hints[verdict.hint] : form.general;
      // Output is below the code, out of sight on a phone. When none of the
      // lesson's hints knows the mistake, the box itself says why the build failed.
      // Curly quotation marks cause errors that a hint would take for another mistake.
      const unknown = lesson.stepped && verdict.phase === 'build' && (verdict.hint < 0 && !asGiven(text, spec) || curlyQuotes(text));
      const endless = lesson.stepped && verdict.phase === 'timeout' && verdict.hint < 0;
      // The general hint is about the output. A program that crashed has another problem first.
      // The faulty program as given crashes in lesson 3.1, and there the general hint is about the crash.
      const failed = lesson.stepped && verdict.phase === 'status' && verdict.hint < 0 && !asGiven(text, spec);
      const several = lesson.tabs?.several, place = several ? errorPlace(compile?.err) : null;
      box.replaceChildren(heading, ' ', unknown ? 'The program did not build. ' + (place ? firstError(compile, true) : lesson.hint.textContent || firstError(compile)) :
        endless ? 'Your program did not end, so the page stopped it after ' + timeout + ' seconds. Look for what keeps the program running.' :
        failed ? (verdict.judged ? '' : failedRun(reply.run.status)) : hint.content.cloneNode(true));
      if (verdict.after) heading.after(' ' + neverRuns(verdict.after));
      if (unknown) setHint(lesson, '');
      if (unknown && place) box.append(' ', openButton(lesson, place));
      if (verdict.judged && !verdict.judged.pass) box.append(' ', ...failedInput(spec, reply.results, verdict.judged, verdict.hint < 0));
      else if (lesson.stepped && !['build', 'timeout'].includes(verdict.phase) && lesson.compared) box.append(comparison(lesson, reply.run?.out ?? '', verdict.hint < 0));
      wrongTry(lesson, reply);
    }
  }

  // After the page has typed its lines into a task's program.
  function afterTask(lesson, text, reply) {
    if (behind(lesson)) {
      catchUp(lesson);
      return;
    }
    const {project} = lesson, {check, feedback, general, hints, pass} = lesson.task;
    const verdict = fixVerdict({...reply, warnings: lesson.warnings, source: text}, check);
    const heading = document.createElement('strong');
    if (verdict.pass && project) {
      project.passed = text;
      if (project.last) project.done = true;
      project.render();
    }
    const more = verdict.pass && project?.next;
    heading.textContent = more ? stepDone(lesson) : verdict.pass ? doneWords(lesson) : notYet(lesson);
    feedback.classList.toggle('is-wrong', !verdict.pass);
    feedback.hidden = false;
    feedback.replaceChildren(heading, ' ', ...verdict.after ? [neverRuns(verdict.after), ' '] : [],
      (verdict.pass ? pass : hints[verdict.hint] ?? general).content.cloneNode(true), ' ',
      // A program can be right for every line and still do what the task asks the learner not to do.
      ...verdict.pass ? [project ? 'The page also typed ' + check.inputs.length + ' rows of commands of its own, and your program was right each time.' : typedSets(check.inputs)] : verdict.judged.pass ? [] : failedInput(check, reply.results, verdict.judged, verdict.hint < 0));
    offerNext(lesson);
    if (more) save(lesson);
    else if (verdict.pass) complete(lesson);
    else if (!lesson.done) wrongTry(lesson, reply);
    // Below Output, which a phone may show alone.
    feedback.scrollIntoView?.({block: 'nearest'});
  }

  // The lines that the page typed when the program went wrong, and one tap away
  // what it showed beside what it should show.
  function failedInput(spec, results, judged, open) {
    const set = spec.inputs[judged.first], result = results[judged.first] ?? {turns: ['']};
    const [more, name, views] = ['details', 'summary', 'div'].map(tag => document.createElement(tag));
    more.className = 'step-more';
    more.open = open;
    views.className = 'check-views';
    name.textContent = 'Compare with the expected output';
    for (const [title, turns] of [['Your program', result.turns], ['Expected output', set.turns]]) {
      const view = document.createElement('div'), words = document.createElement('p'), pre = document.createElement('pre');
      words.textContent = title;
      pre.className = 'output has-output';
      pre.append(...transcript(turns.flatMap((text, turn) => [{kind: 'out', text: clip(text, 600)},
        {kind: 'in', text: turn < turns.length - 1 ? (set.lines[turn] ?? '(end of input)') + '\n' : ''}])));
      view.append(words, pre);
      views.append(view);
    }
    more.append(name, views);
    return [inputFailure(set, result, judged), more];
  }

  // A try is a build of the learner's program that came back not fixed, also when it
  // did not build. After three of them the page offers the answer: the lines that
  // change and why. It never changes the learner's program, so the step still passes
  // only when the learner runs a right one. The count is in the lesson's record.
  function wrongTry(lesson, {compile}) {
    // A compiler that ran out of time says nothing about the program.
    if (!compile || compile.expired || compile.status === 124 || lesson.project?.next) return;
    lesson.tries += 1;
    save(lesson);
  }
  const triesOf = saved => Number.isSafeInteger(saved?.tries) && saved.tries > 0 ? saved.tries : 0;
  function offerAnswer(lesson) {
    if (!lesson.answer) return;
    lesson.answer.hidden = lesson.tries < TRIES || (lesson.steps ? lesson.steps.finished() : lesson.form ? lesson.form.redo?.parentNode.hidden === false : lesson.done);
    if (lesson.answer.hidden) lesson.answer.open = false;
  }
  function answerBox(article) {
    const answer = article.querySelector('template[data-answer]');
    if (!answer) return null;
    const box = document.createElement('details'), name = document.createElement('summary');
    box.className = 'step-more';
    box.dataset.answerBox = '';
    box.hidden = true;
    name.textContent = 'Show the answer';
    box.append(name, answer.content.cloneNode(true));
    box.querySelector('pre').classList.add('answer-lines');
    if (article.querySelector('[data-fix-source]')) {
      const rest = document.createElement('p');
      rest.textContent = 'Keep the other lines as the page gave them. “Reset faulty program” brings all of them back.';
      box.append(rest);
    }
    // Its end is in view when it opens, as far as the box fits.
    box.addEventListener('toggle', () => { if (box.open) box.scrollIntoView({block: 'nearest'}); });
    return box;
  }

  // In steps the hint stands alone, and how the output differs is one tap away.
  // The general hint knows nothing about this output, so the comparison is open.
  // The expected output stands at the top of the step, and Output may be a screen
  // away, so the comparison shows what the program printed, unless that is long.
  function comparison(lesson, out, open) {
    const more = document.createElement('details');
    more.open = open;
    more.className = 'step-more';
    const [name, words, lead, printed] = ['summary', 'p', 'p', 'pre'].map(tag => document.createElement(tag));
    name.textContent = 'Compare with the expected output';
    words.textContent = lesson.compared;
    lead.textContent = 'Your program printed:';
    printed.textContent = out.trimEnd();
    more.append(name, words);
    if (out.trim() && out.length <= 400 && printed.textContent.split('\n').length <= 12) more.append(lead, printed);
    return more;
  }

  // The page can be repeated without clearing browser data: a quiet "Try again"
  // on an answered question and on a passed fix, and "Start this lesson again"
  // at the end. They need scripts, so they are made here and no page holds them.
  function quietButton(name, more, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'lesson-quiet';
    button.dataset.again = '';
    button.setAttribute('aria-disabled', 'false');
    button.textContent = name;
    if (more) {
      const rest = document.createElement('span');
      rest.className = 'visually-hidden';
      rest.textContent = more;
      button.append(rest);
    }
    button.addEventListener('click', action);
    return button;
  }
  function againLine(button) {
    const line = document.createElement('p');
    line.className = 'lesson-again';
    line.append(button);
    return line;
  }

  // Clears the answer to the question and its feedback, and asks it again. The
  // example goes back in the editor as given, because the question is about it,
  // and its output goes, because it shows the answer. The walkthrough closes for
  // the same reason. The fix draft and the done mark stay.
  function askAgain(lesson) {
    if (lesson.busy) return;
    const {form} = lesson;
    keepDraft(lesson);
    const given = lesson.code.defaultValue;
    if (lesson.example !== given && !confirm('Answer this question again? Your changes to the example will be cleared.')) return;
    lesson.choice = '';
    lesson.marked = false;
    switchTo(lesson, 'example', given, 'Your guess is cleared. Guess again, then choose Build and run.');
    renderPredict(lesson);
    fold(form.explain, false);
    // Step 3 shows the answer, so it is as given again.
    lesson.yours = null;
    showYours(lesson);
    if (lesson.steps) {
      delete lesson.parked.example;
      lesson.steps.ask();
      save(lesson);
    }
    if (form.announce) form.announce.textContent = '';
    lesson.asked = performance.now();
    (form.guess ?? form.radios[0])?.focus();
  }

  // Puts the page as on a first visit: this lesson's answer, code, output, fix
  // and done mark. Linux, the compiler choice and every other lesson stay as they are.
  function toStart(lesson) {
    lesson.newer.textContent = '';
    forget(lesson);
    lesson.input?.reset();
    lesson.done = false;
    lesson.mode = 'example';
    lesson.choice = '';
    lesson.marked = lesson.opened = false;
    lesson.fix = null;
    lesson.renewed = lesson.unread = lesson.newQuestion = lesson.unasked = false;
    lesson.oldFix = '';
    lesson.tries = 0;
    if (lesson.project) atStep(lesson, null);
    lesson.code.value = lesson.example = lesson.code.defaultValue;
    lesson.code.setSelectionRange(0, 0);
    lesson.code.scrollTop = 0;
    show(lesson, lesson.form ? EMPTY : EMPTY_TASK, undefined);
    lesson.parked = {};
    lesson.place = placeOf(null);
    lesson.yours = null;
    if (lesson.form) {
      showYours(lesson);
      clearFixResult(lesson);
      if (lesson.form.announce) lesson.form.announce.textContent = '';
      fold(lesson.form.explain, true);
      renderForm(lesson);
    }
    kept(lesson, EDITS);
    // Before controls(), which brings the open step's program.
    lesson.steps?.restart(lesson.place);
    progress();
    controls(lesson);
    position(lesson);
  }

  // Follows a restart made in another tab: the start, or the work saved there
  // since. The learner confirmed it there. A build still running here ends as
  // usual in Linux, and its result is dropped.
  function follow(lesson) {
    lesson.dropped = lesson.busy;
    toStart(lesson);
    restore(lesson);
    if (lesson.form) renderForm(lesson);
    progress();
    lesson.steps?.restart(lesson.place);
    controls(lesson);
    lesson.status.textContent = FOLLOWED;
    lesson.steps?.say(FOLLOWED);
  }
  // Whether a reply belongs to work from before such a restart.
  function dropped(lesson) {
    if (restarted(lesson)) follow(lesson);
    else if (!lesson.dropped) return false;
    lesson.dropped = false;
    lesson.status.textContent = FOLLOWED;
    lesson.steps?.say(FOLLOWED);
    return true;
  }

  // Back to the page's first visit, on demand: "Start this lesson again".
  function startAgain(lesson) {
    if (lesson.busy) {
      // Beside its button, so the status line still says what Linux is doing. A
      // first start can stall, and Stop run is the way out.
      lesson.wait.textContent = 'Wait for the build to finish, then start again. To stop the build, use Code runner at the top of the page.';
      return;
    }
    // Work saved from another tab counts too, though this tab does not show it.
    if ((worthKeeping(lesson) || workSaved(lesson)) && !confirm(!lesson.form ?
      'Start ' + (lesson.project ? 'this project' : 'this task') + ' again? Your code, its output and the tick on the contents page will be cleared. Other lessons stay as they are.' :
      'Start this lesson again? Your guess, your code, its output and the tick on the contents page will be cleared. Other lessons stay as they are.')) return;
    toStart(lesson);
    calm(lesson, (lesson.form ? 'This lesson' : lesson.project ? 'This project' : 'This task') + ' is back at the start.' + (lesson.stepped ? '' : ' Not built yet.'));
    try {
      // A mark takes the place of the work, so other tabs can tell a restart
      // from cleared browser data. If it does not fit, the work still goes.
      if (workSaved(lesson)) {
        const mark = restartMark();
        localStorage.removeItem(lesson.key);
        localStorage.setItem(lesson.key, mark);
        lesson.started = JSON.parse(mark).started;
      }
    } catch {
      if (workSaved(lesson)) kept(lesson, 'Could not clear browser storage. An older draft may return.', true);
    }
    // This tab holds no work now, so what another tab saves from here on is newer.
    if (!workSaved(lesson)) lesson.known = null;
    // To the top, as on arrival at the page (router.mjs).
    const title = lesson.article.querySelector('h1');
    title.tabIndex = -1;
    title.focus({preventScroll: true});
    scrollTo(0, 0);
    lesson.steps?.reserve();
  }

  function renderForm(lesson) {
    const {form} = lesson;
    renderPredict(lesson);
    renderFix(lesson);
    if (lesson.mode === 'fix') fold(form.box, false);
    // The walkthrough gives the answer, so it stays closed while the question is asked again.
    if (lesson.mode === 'fix' || (lesson.opened && !lesson.marked)) fold(form.explain, false);
  }

  function mountForm(lesson) {
    const {form} = lesson;
    if (form.box) {
      // In steps, also beside the question, which is in another step than its answer.
      form.again = (lesson.stepped ? [form.feedback, form.result] : [form.feedback]).map(place => {
        const button = quietButton('Try again', ' with this question', () => askAgain(lesson));
        place.after(againLine(button));
        return button;
      });
    }
    // After the feedback, not in it: a screen reader reads the feedback out when it changes.
    form.redo = quietButton('Try again', lesson.stepped ? ' with this program' : ' with Fix this code', () => loadFix(lesson, true, true));
    form.fixFeedback.after(againLine(form.redo));
    if (lesson.answer) form.fixFeedback.after(lesson.answer);
    form.redo.parentNode.hidden = true;
    if (form.load) {
      form.reload = quietButton('Load the faulty program again', '', () => loadFix(lesson, true));
      form.load.parentNode.append(form.reload);
    }
    if (lesson.example === undefined) lesson.example = lesson.code.value;
    if (lesson.stepped) {
      form.goal.id = 'goal-' + lesson.id;
      if (form.wanted) form.wanted.id = 'wanted-' + lesson.id;
      lesson.describe = fixing => [form.wanted, form.goal].forEach(part => part && describe(lesson, part.id, fixing));
    }
    // Without scripts the faulty program is shown as text. Here it loads into the editor.
    if (form.source) form.source.hidden = true;
    renderForm(lesson);
    if (form.box) {
      // Before the first run the box stays open: there is nothing to hide yet.
      form.summary?.addEventListener('click', event => { if (!lesson.opened) event.preventDefault(); });
      if (form.summary) form.box.addEventListener('toggle', () => { if (!lesson.opened && !form.box.open) form.box.open = true; });
      // The second tap of a double tap on Try again would land on a choice. A key press has no detail.
      form.choices.addEventListener('click', event => {
        if (event.detail && event.timeStamp - lesson.asked < 500) event.preventDefault();
      });
      form.choices.addEventListener('change', () => {
        lesson.choice = form.guess ? form.guess.value.trim() : form.radios.find(input => input.checked)?.value ?? '';
        save(lesson);
      });
      form.guess?.addEventListener('input', () => {
        lesson.choice = form.guess.value.trim();
        save(lesson);
      });
    }
    form.load?.addEventListener('click', () => loadFix(lesson));
    form.back?.addEventListener('click', () => {
      if (lesson.busy) return;
      switchTo(lesson, 'example', lesson.example, 'The example is back in the editor. Your work on the faulty program is kept.');
      // The question is about the code shown again, so it opens, with Try again in reach.
      fold(form.box, true);
      lesson.code.focus();
    });
    lesson.walk = mountPictures(lesson.article);
    if (!lesson.stepped) return;
    lesson.steps = mountSteps(lesson, {bring: mode => bring(lesson, mode), moved: () => saveMove(lesson)});
    cleanup.push(() => lesson.steps.remove());
    lesson.steps.start(lesson.place);
  }

  for (const lesson of lessons) {
    // In a lesson with GDB the program to fix can run in GDB too (request).
    if (lesson.form && lesson.article.dataset.debugger !== undefined && lesson.article.dataset.typed !== undefined) {
      lesson.gdb = document.createElement('button');
      lesson.gdb.type = 'button';
      lesson.gdb.className = 'gdb-button';
      lesson.gdb.dataset.gdb = '';
      lesson.gdb.textContent = 'Run in GDB';
      lesson.gdb.hidden = true;
      lesson.build.after(' ', lesson.gdb);
      lesson.gdb.addEventListener('click', () => request(lesson, true));
    }
    if (lesson.project) atStep(lesson, null);
    // Step 3's block as the page came, before anything changes it.
    outputPlace(lesson);
    restore(lesson);
    controls(lesson);
    position(lesson);
    for (const type of ['keyup', 'click', 'select', 'focus'])
      lesson.code.addEventListener(type, () => position(lesson));
    // A key pressed in an older copy would make it look like the newer one. The
    // newer one comes instead, and the key is not typed into it.
    lesson.code.addEventListener('beforeinput', event => {
      if (takeIn(lesson)) event.preventDefault();
    });
    lesson.newer = document.createElement('p');
    lesson.newer.className = 'code-news';
    lesson.newer.setAttribute('role', 'status');
    (lesson.code.closest('.editor') ?? lesson.code).before(lesson.newer);
    lesson.code.addEventListener('input', () => {
      lesson.newer.textContent = '';
      position(lesson);
      // Announce only a change of state, not every keystroke.
      if (lesson.shown !== undefined) {
        const stale = lesson.code.value !== lesson.shown;
        if (stale !== lesson.isStale) {
          markStale(lesson, stale);
          const name = programName(lesson);
          calm(lesson, stale ? name[0].toUpperCase() + name.slice(1) + ' changed since this output.' : name[0].toUpperCase() + name.slice(1) + ' matches the code that made this output.');
        }
      }
      save(lesson);
      firstEdit(lesson);
      showReset(lesson);
    });
    lesson.build.addEventListener('click', () => request(lesson));
    if (lesson.article.dataset.typed !== undefined) {
      const stop = lesson.article.querySelector('[data-stop]');
      lesson.input = mountProgramInput(lesson.output, {name: lesson.project ? 'the project' : lesson.task ? 'the task' : 'lesson ' + lesson.article.querySelector('h1').textContent.split(' ')[0],
        keyboard: lesson.article.dataset.typed || 'text', stop,
        onLine: line => act(lesson, 'type', line), onEnd: () => act(lesson, 'end'), onStop: () => act(lesson, 'close')});
      // GDB takes commands, not answers.
      if (lesson.article.dataset.debugger !== undefined) lesson.input.form.querySelector('label').firstChild.textContent = 'Your GDB command';
      // Several lines to type: the step that names them is out of sight on a phone, so they stand above the field too.
      if (lesson.article.dataset.lines) {
        lesson.lines = document.createElement('p');
        lesson.lines.className = 'program-lines';
        lesson.lines.id = 'lines-' + lesson.id;
        lesson.input.form.querySelector('.program-waiting').after(lesson.lines);
        lesson.input.field.setAttribute('aria-describedby', lesson.lines.id + ' ' + lesson.input.field.getAttribute('aria-describedby'));
      }
      cleanup.push(() => {
        if (lesson.session) lesson.session.stopping = true;
        lesson.input.remove();
      });
    }
    lesson.reset.addEventListener('click', () => {
      if (lesson.busy) return;
      // What another tab saved shows first: the question is about that program.
      if (takeIn(lesson)) return;
      const original = startOf(lesson);
      if ((lesson.code.value !== original || lesson.saved) &&
          !confirm(lesson.project ? 'Bring back your program as it was when ' + (lesson.project.next ? 'it passed?' : 'this step began?') : lesson.mode === 'fix' ? 'Reset the faulty program and clear your changes to it?' : emptyFiles(original) ? 'Empty the files and delete the program you wrote?' : original ? 'Reset this example and clear its saved draft?' : 'Empty the file and delete the program you wrote?')) return;
      lesson.code.value = original;
      if (lesson.mode === 'fix') lesson.fix = original;
      else lesson.example = original;
      forget(lesson);
      show(lesson, lesson.form ? EMPTY : EMPTY_TASK, undefined);
      if (lesson.stepped && lesson.mode === 'fix') clearFixResult(lesson);
      calm(lesson, (lesson.project ? 'Your program is back as it was when ' + (lesson.project.next ? 'it passed.' : 'this step began.') : lesson.mode === 'fix' ? 'Faulty program restored.' : emptyFiles(original) ? 'The files are empty.' : original ? 'Example restored.' : 'The file is empty.') + (lesson.stepped || !original || emptyFiles(original) ? '' : ' Choose Build and run.'));
      tellPassed(lesson);
      try {
        // The choice, the fix and the done mark are not part of the example, so they stay.
        // A record with no work is written too, so that another tab follows the reset.
        const work = worthKeeping(lesson);
        try {
          if ((work || localStorage.getItem(lesson.key) !== null) && !write(lesson)) return;
        } catch (error) {
          // Full storage has no room for it, but the old record can still go.
          if (work) throw error;
          localStorage.removeItem(lesson.key);
          lesson.known = null;
        }
        kept(lesson, 'Draft cleared.');
      } catch {
        kept(lesson, 'Could not clear browser storage. An older draft may return.', true);
      }
      controls(lesson);
      toEditor(lesson);
      position(lesson);
    });
    if (lesson.form) mountForm(lesson);
    else if (lesson.answer) (lesson.task?.feedback ?? lesson.hint).after(lesson.answer);
    const last = againLine(quietButton(lesson.form ? 'Start this lesson again' : lesson.project ? 'Start this project again' : 'Start this task again', '', () => startAgain(lesson)));
    last.classList.add('lesson-restart');
    lesson.wait = document.createElement('p');
    lesson.wait.className = 'page-note';
    lesson.wait.dataset.wait = '';
    lesson.wait.setAttribute('role', 'status');
    lesson.article.append(last, lesson.wait);
    // The page was closed in the middle of the last GPU build (site/gpu.mjs).
    if (usesGpu(lesson) && gpuBuildEnded()) {
      const closed = document.createElement('p');
      closed.className = 'page-note';
      closed.dataset.gpuClosed = '';
      closed.setAttribute('role', 'status');
      closed.textContent = gpuClosed(lesson.stepped);
      lesson.article.querySelector('.lesson-form').before(closed);
    }
    offerAnswer(lesson);
  }
  progress();
  // A lesson worked on, finished or started again in another tab shows here too.
  // The editor never changes during a build or while a program waits: then the next
  // save takes it in.
  const refresh = list => list.filter(lesson => !lesson.busy && !lesson.session || restarted(lesson)).forEach(catchUp);
  listen(window, 'storage', event => {
    refresh(lessons.filter(lesson => event.key === lesson.key));
    if (event.key === null || event.key.startsWith('c-foundry:pilot:')) progress();
  });
  // A page the browser kept while it was away heard no storage events.
  listen(window, 'pageshow', event => {
    if (!event.persisted) return;
    refresh(lessons);
    progress();
  });
  // Nor did a tab that a phone had put to sleep.
  listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh(lessons);
  });

  return {
    // For the recovery dialog: write every lesson now, or say why it failed.
    save() {
      for (const lesson of lessons)
        if (worthKeeping(lesson)) write(lesson);
    },
    unmount() {
      left = true;
      // The learner left the lesson. Its build no longer counts.
      markGpuBuild(false);
      // Leaving while Linux starts for this page's build drops only the build:
      // the start goes on, and the next page's builds use it. Leaving during a
      // build proper stops that build, and with it Linux, because the runner
      // cannot yet stop one build alone. Linux stays otherwise.
      const ours = runner.job?.client === client || runner.pending?.client === client;
      if (ours && running && runner.state === 'starting') environment.drop(running.runId, running.settled);
      else runner.detach(client);
      cleanup.forEach(undo => undo());
    },
  };
}
