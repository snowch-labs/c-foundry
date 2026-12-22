import { buildHint, compareOutput, compilerLimitReached, COMPILER_LIMIT_OUTPUT, endMessage, exitMessage, fixVerdict, inputFailure,
  inputHint, judgeInputs, sizeMessage } from './messages.mjs';
import { chooseCompiler, chosenCompiler } from '../machine.mjs';
import { clip, mountProgramInput, transcript } from '../shell/program-input.mjs';

const EARLIER = 'This output is from an earlier visit. Choose Build and run to update it.';
const EMPTY = 'Output appears here after you build and run.';
// The fix step compares output with what the program should print.
const EXPECTED = 'the expected output';
const STOPPED = 'Linux has stopped since this output. Choose Build and run to update it.';
const asText = value => typeof value === 'string' ? value : '';
// Each lesson's last successful build, with the Linux that holds it. A lesson
// keeps its build when the learner leaves the page and comes back while the
// same Linux runs.
const builds = new Map();

// Lesson 1.5 was Lesson 1.6 until 2026-12-21. Work saved under its old key
// moves to the new key once. If the new key already holds other work, the
// records carry no time, so nothing tells which is newer: the new key's work
// stays in use and keeps a done mark from either, and the old record is kept
// apart under a backup key, not deleted. If storage fails, the old key stays
// for the next visit.
const RENAMED = [['first-program-6', 'first-program-5']];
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
    feedback: box?.querySelector('[data-predict-feedback]'),
    explain: article.querySelector('[data-explain]'),
    announce: article.querySelector('[data-announce]'),
    answer: box?.dataset.answer,
    answerText: box?.dataset.answerText,
    oldStarters: [...article.querySelectorAll('template[data-old-starter]')].map(item => item.content.textContent),
    codeStep: article.querySelector('.lesson-code .lesson-step'),
    goal: section.querySelector('[data-fix-goal]'),
    load: section.querySelector('[data-fix-load]'),
    back: section.querySelector('[data-fix-back]'),
    source: section.querySelector('[data-fix-source]'),
    fixFeedback: article.querySelector('[data-fix-feedback]'),
    check: article.querySelector('[data-check]'),
    guessAgain: article.querySelector('[data-guess-again]'),
    pass: section.querySelector('template[data-fix-pass]'),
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
    target: section.querySelector('[data-fix-target]')?.textContent ?? '',
    noun: EXPECTED,
    noWarnings: 'fixNoWarnings' in data,
    // A program that asks for input: what the page types, and what it should show.
    inputs: JSON.parse(section.querySelector('[data-fix-inputs]')?.textContent ?? 'null'),
    // The changed-value re-run. It may change a second line too (data-fix-variant-also-*).
    variant: data.fixVariantPattern ? {pattern: data.fixVariantPattern, replacement: data.fixVariantReplacement,
      target: variantTarget, find: data.fixVariantFind, change: data.fixVariantChange,
      also: data.fixVariantAlsoPattern ? {pattern: data.fixVariantAlsoPattern, replacement: data.fixVariantAlsoReplacement,
        find: data.fixVariantAlsoFind} : null} : null,
    // Each hint applies when its phase and its data-when-* patterns match.
    hints: hints.map(item => ({phase: item.dataset.phase, error: item.dataset.whenError, output: item.dataset.whenOutput,
      warning: item.dataset.whenWarning, source: item.dataset.whenSource, sourceNot: item.dataset.whenSourceNot})),
  };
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
export function mount(main, {runner, environment}) {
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
  const lessons = [...main.querySelectorAll('.pilot-lesson')].map(article => ({
    article,
    form: formOf(article),
    id: article.dataset.lesson,
    code: article.querySelector('[data-code]'),
    build: article.querySelector('[data-build]'),
    run: article.querySelector('[data-run]'),
    reset: article.querySelector('[data-reset]'),
    status: article.querySelector('[data-status]'),
    output: article.querySelector('[data-output]'),
    stale: article.querySelector('[data-stale]'),
    hint: article.querySelector('[data-hint]'),
    position: article.querySelector('[data-position]'),
    target: article.querySelector('[data-target]'),
    variant: article.querySelector('[data-variant-target]'),
    storage: article.querySelector('[data-storage]'),
    compiler: article.querySelector('[data-compiler]'),
    stop: article.querySelector('[data-stop]'),
    again: article.querySelector('[data-again]'),
    key: 'c-foundry:pilot:' + article.dataset.lesson,
    busy: false,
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
    mode: 'example',
    example: undefined,
    fix: null,
    choice: '',
    marked: false,
    // A lesson whose program asks for input (data-typed), its field and
    // transcript, and the program that is running or waiting.
    typed: article.dataset.typed,
    input: null,
    session: null,
  }));

  // The course-wide compiler setting. A lesson marked data-compiler="gcc"
  // builds with GCC and its box is disabled, with the reason beside it.
  function compilerFor(lesson) {
    return lesson.article.dataset.compiler === 'gcc' ? 'gcc' : chosenCompiler();
  }
  function showCompiler() {
    const tinycc = chosenCompiler() === 'tinycc';
    for (const lesson of lessons) {
      if (!lesson.compiler) continue;
      const fixed = lesson.article.dataset.compiler === 'gcc';
      lesson.compiler.checked = tinycc && !fixed;
      lesson.compiler.disabled = fixed;
    }
  }

  function controls(lesson) {
    lesson.code.readOnly = lesson.busy;
    // Busy buttons stay focusable, so a keyboard user keeps their place.
    lesson.build.setAttribute('aria-disabled', String(lesson.busy));
    lesson.run.disabled = !lesson.compiled;
    lesson.run.setAttribute('aria-disabled', String(lesson.busy || !lesson.compiled));
    lesson.reset.disabled = lesson.busy;
    lesson.form?.check?.setAttribute('aria-disabled', String(lesson.busy));
    lesson.form?.guessAgain?.setAttribute('aria-disabled', String(lesson.busy));
    if (lesson.again) {
      lesson.again.setAttribute('aria-disabled', String(lesson.busy));
      lesson.again.closest('[data-again-row]').hidden = !worthKeeping(lesson);
    }
    if (lesson.form) {
      lesson.form.load.setAttribute('aria-disabled', String(lesson.busy));
      if (lesson.form.back) lesson.form.back.setAttribute('aria-disabled', String(lesson.busy));
    }
  }

  function record(lesson) {
    if (!lesson.form) return {code:lesson.code.value, output:lesson.saved, done:lesson.done};
    keepDraft(lesson);
    return {form:2, mode:lesson.mode, code:lesson.example, fix:lesson.fix, choice:lesson.choice, marked:lesson.marked,
      output:lesson.saved, done:lesson.done};
  }

  // Whether the lesson holds anything worth keeping.
  function worthKeeping(lesson) {
    keepDraft(lesson);
    return lesson.done || lesson.saved || lesson.code.value !== lesson.code.defaultValue ||
      (lesson.form && (lesson.marked || lesson.choice || lesson.fix !== null || lesson.example !== lesson.code.defaultValue));
  }

  function save(lesson) {
    try {
      localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
      if (lesson.again) lesson.again.closest('[data-again-row]').hidden = !worthKeeping(lesson);
      lesson.storage.textContent = lesson.mode === 'fix' ? 'Draft saved in this browser. Reset faulty program clears it.' : 'Draft saved in this browser. Reset example clears it.';
    } catch {
      lesson.storage.textContent = 'Browser storage unavailable. Copy your code before leaving.';
    }
  }

  function restore(lesson) {
    try {
      const saved = localStorage.getItem(lesson.key);
      if (saved === null) {
        lesson.status.textContent = 'Not built yet.';
        lesson.storage.textContent = 'Edits are saved in this browser.';
        return;
      }
      const draft = JSON.parse(saved);
      if (lesson.form) restoreForm(lesson, draft);
      else if (typeof draft.code === 'string') lesson.code.value = draft.code;
      lesson.done = draft.done === true;
      lesson.status.textContent = 'Not built yet.';
      // The same Linux still holds this lesson's last build, so Run last build works.
      const kept = builds.get(lesson.id);
      if (kept && runner.worker && kept.worker === runner.worker) {
        lesson.compiled = true;
        lesson.source = kept.source;
        lesson.warnings = kept.warnings;
        lesson.status.textContent = 'Built before you left this page. Linux still has this build.';
      }
      // Otherwise the program that made this output is gone from Linux, so the
      // output is marked as earlier and Run last build stays off until the next build.
      if (draft.output && typeof draft.output.text === 'string') {
        lesson.saved = {text:draft.output.text, source:asText(draft.output.source), last:asText(draft.output.last)};
        lesson.lastOutput = lesson.saved.last;
        // The lesson form keeps output from an earlier visit hidden until the
        // learner runs the program on this visit or has answered the prediction.
        if (lesson.form && !lesson.marked) {
          if (!lesson.compiled) lesson.status.textContent = 'Not built yet.';
        } else if (lesson.compiled && lesson.saved.source === lesson.source) {
          lesson.output.textContent = lesson.saved.text;
          lesson.output.classList.remove('is-empty');
          lesson.shown = lesson.source;
          markStale(lesson, lesson.code.value !== lesson.shown);
        } else {
          lesson.output.textContent = lesson.saved.text;
          lesson.output.classList.remove('is-empty');
          markStale(lesson, true, EARLIER);
          if (!lesson.compiled) lesson.status.textContent = 'Not built on this visit.';
        }
      }
      lesson.storage.textContent = 'Draft restored in this browser.';
      // Records from before the lesson form also held a typed prediction and a
      // quiz answer. Both are dropped; the draft, the output and the done mark stay.
      if (lesson.form && draft.form !== 2 && ('prediction' in draft || 'quiz' in draft))
        localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
    } catch {
      lesson.storage.textContent = 'Browser storage unavailable or the saved draft could not be read. Copy your code before leaving.';
    }
  }

  // Each lesson is done when its Fix this code step passes, and a chapter
  // task when its output matches the target. The marks are kept in this browser.
  // A lesson on another page is read from its saved record.
  const progressText = main.querySelector('[data-progress]');
  const chapterIds = progressText?.dataset.lessons?.split(' ').filter(Boolean) ?? lessons.map(lesson => lesson.id);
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
    for (const mark of main.querySelectorAll('[data-done]')) mark.hidden = !isDone(mark.dataset.done);
    if (!progressText) return;
    const count = chapterIds.filter(isDone).length;
    progressText.textContent = count === chapterIds.length ? progressText.dataset.finished :
      'You have done ' + count + ' of the ' + chapterIds.length + ' parts of this chapter. ' +
      'A lesson is done when you fix the program in its Fix this code step, and the task when your output matches the target.';
    progressText.hidden = false;
  }

  function complete(lesson) {
    if (lesson.done) return;
    lesson.done = true;
    save(lesson);
    progress();
    renderDone(lesson);
  }

  function position(lesson) {
    const before = lesson.code.value.slice(0, lesson.code.selectionStart);
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    lesson.position.textContent = 'Line ' + line + ', column ' + column;
  }

  // Show the output and mark it current.
  function show(lesson, text, shownSource) {
    lesson.output.textContent = text;
    lesson.output.classList.toggle('is-empty', text === EMPTY);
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
      note.className = 'pilot-scroll-note';
      note.textContent = 'This block is wider than the screen. Scroll it sideways to see the ends of the lines.';
      // The field for typed input stays directly under its output.
      (block.nextElementSibling?.classList.contains('program-input') ? block.nextElementSibling : block).after(note);
      notes.set(block, note);
    }
    note.hidden = !wide;
    if (block.classList.contains('pilot-snippet')) {
      if (wide) block.tabIndex = 0;
      else block.removeAttribute('tabindex');
    }
  }
  const resized = new ResizeObserver(entries => entries.forEach(entry => overflow(entry.target)));
  main.querySelectorAll('pre.pilot-snippet, pre.pilot-output').forEach(block => resized.observe(block));
  cleanup.push(() => resized.disconnect());

  function markStale(lesson, stale, message = 'You have edited main.c since this output. Choose Build and run to update it.') {
    lesson.isStale = stale;
    lesson.output.classList.toggle('pilot-stale', stale);
    if (!lesson.stale) return;
    lesson.stale.hidden = !stale;
    lesson.stale.textContent = stale ? message : '';
  }

  function setHint(lesson, text) {
    if (!lesson.hint) return;
    lesson.hint.hidden = !text;
    lesson.hint.textContent = text;
  }

  // Linux stopped: from the header, after the idle time, or after a failure.
  // Every build is gone with it; the outputs stay, marked as older.
  function stopped() {
    builds.clear();
    for (const lesson of lessons) {
      if (lesson.session) endSession(lesson);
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
    if (lesson.warnings) sections.push('Compiler warnings:\n' + lesson.warnings);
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
    if (!variant || variant.missing)
      return ' The page could not find ' + find + ', so it could not check ' + what + '.';
    if (variant.compile.status || variant.compile.expired || !variant.run)
      return ' The page could not build its changed copy of main.c, so it could not check ' + what + '.';
    if (!variant.run.status && !variant.run.expired && compareOutput(variant.run.out, spec.variant.target).startsWith('Your output matches'))
      return ' The page also ran it with ' + change + ', and it printed the right ' + (spec.task ? 'numbers' : 'output') + ' for that too.';
    return spec.task ? ' But with ' + change + ', your program did not print the right numbers. ' +
      'Work out every number from the variables instead of typing it.' :
      ' But with ' + change + ', your program did not print the right output.';
  }

  // The changed-value re-run the runner makes when the output matches. A second
  // change (also) is made here, so the runner makes one as before. When the
  // line for either change is missing, the runner reports the re-run as missing,
  // and the status line names the line it could not find.
  function variantRequest(lesson, spec, source) {
    lesson.variantFind = undefined;
    if (!spec?.variant) return null;
    const {also} = spec.variant;
    let changed = source;
    let {pattern, replacement} = spec.variant;
    if (also) {
      const rule = new RegExp(also.pattern, 'g');
      if (rule.test(source)) changed = source.replace(rule, also.replacement);
      else {
        lesson.variantFind = also.find;
        [pattern, replacement] = ['(?!)', ''];
      }
    }
    return {source: changed, target: spec.target, pattern, replacement, change: spec.variant.change};
  }

  // The compiler's part of a reply. Returns whether there is a program to run.
  function compiled(lesson, build, text, reply) {
    if (build) {
      const result = reply.compile;
      const earlier = lesson.lastOutput ? 'Earlier output:\n' + lesson.lastOutput + '\n\n' : '';
      if (result.expired || result.status === 124) {
        show(lesson, earlier + 'Compilation timed out. Linux is still running; fix the code and build again.', text);
        lesson.status.textContent = lesson.compiled ? 'Compilation timed out. The last successful build is unchanged.' : 'Compilation timed out. Fix the code and build again.';
        return false;
      }
      if (result.status && compilerLimitReached(result.err)) {
        show(lesson, earlier + COMPILER_LIMIT_OUTPUT, text);
        setHint(lesson, '');
        lesson.status.textContent = 'Build stopped: this program is too large for the compiler on this page.' +
          (lesson.compiled ? ' The last successful build is unchanged.' : '');
        return false;
      }
      if (result.status) {
        show(lesson, earlier + 'Compiler errors:\n' + (result.err || 'Build failed.'), text);
        setHint(lesson, buildHint(text, result.err, reply.compiler));
        lesson.status.textContent = lesson.compiled ? 'Build failed. Fix the first error and build again. The last successful build is unchanged.' : 'Build failed. Fix the first error and build again.';
        return false;
      }
      setHint(lesson, '');
      lesson.warnings = result.err.trimEnd();
      lesson.compiled = true;
      lesson.source = text;
      builds.set(lesson.id, {worker: runner.worker, source: text, warnings: lesson.warnings});
    }
    return true;
  }

  // The runner's final reply for a build or a run of the last build.
  function finish(lesson, build, text, timeout, reply) {
    if (!compiled(lesson, build, text, reply)) return;
    const result = reply.run;
    if (result.expired || result.status === 124) {
      const output = programOutput(lesson, result);
      const message = 'Program timed out after ' + timeout + (timeout === 1 ? ' second' : ' seconds') + '. Linux is still running; edit the code and build again.';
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
    lesson.status.textContent = (result.status ? exitMessage(result.status) :
      build ? 'Built and ran the current source.' : 'Ran the last successful build.') + verdict;
    if (spec?.task && verdict.startsWith(' Your output matches the target') && (!spec.variant || verdict.includes(' The page also ran it with ')))
      complete(lesson);
  }

  // A program that asks for input. It runs on a terminal in Linux. While it
  // waits, nothing is busy: the learner may type, edit, or build again. Each
  // line is a short job of its own for the runner, so neither the program's
  // time limit nor the runner's counts the time the learner takes.
  function openSession(lesson, build, text, timeout) {
    const session = lesson.session = {build, text, timeout, mode: lesson.mode, stopping: false};
    session.warnings = lesson.warnings;
    session.built = compile => { if (compile) session.warnings = compile.err.trimEnd(); };
    session.heard = (out, running) => {
      if (left || lesson.session !== session) return;
      if (!session.begun) beginTranscript(lesson, session);
      lesson.input.wrote(out);
      if (running) lesson.input.running();
    };
    return session;
  }
  function beginTranscript(lesson, session) {
    session.begun = true;
    lesson.output.classList.add('program-transcript');
    lesson.output.classList.remove('is-empty');
    overflow(lesson.output);
    lesson.input.begin(session.from);
    if (session.warnings) lesson.input.note('Compiler warnings:\n' + session.warnings + '\n\n');
    setHint(lesson, '');
    lesson.shown = session.build ? session.text : lesson.source;
    markStale(lesson, lesson.code.value !== lesson.shown);
  }
  function endSession(lesson) {
    lesson.input.ended(lesson.run);
    lesson.session = null;
  }
  function turned(lesson, turn) {
    const session = lesson.session;
    if (!session.begun) beginTranscript(lesson, session);
    if (turn.state === 'wait') {
      const asked = lesson.input.ask();
      if (asked) {
        const spoken = document.createElement('span');
        // The words stand above the field, so here they are only announced.
        spoken.className = 'visually-hidden';
        spoken.textContent = asked.words + (asked.question ? ' It says: ' + asked.question : '');
        lesson.status.replaceChildren(spoken);
      }
      return;
    }
    const mode = session.mode;
    endSession(lesson);
    if (!lesson.input.text) lesson.input.note('(no output)');
    lesson.lastOutput = lesson.input.text.trimEnd();
    lesson.saved = {text: lesson.lastOutput, source: lesson.source, last: lesson.lastOutput};
    lesson.status.textContent = endMessage(turn, session.timeout);
    save(lesson);
    if (mode !== lesson.mode) return;
    if (mode === 'fix') lesson.status.textContent += ' Choose Check my fix to test it with the page’s inputs.';
    if (mode === 'fix' || lesson.marked) return;
    if (lesson.source === lesson.code.defaultValue) mark(lesson);
    else if (lesson.form.box) lesson.status.textContent += ' Your guess is about the program as given. Choose Reset example, then Build and run, to see the answer.';
  }
  // Type a line, end the input or stop the program.
  function act(lesson, action, line) {
    const session = lesson.session;
    if (!session) return;
    if (lesson.busy) {
      if (action === 'close') session.stopping = true;
      return;
    }
    lesson.busy = true;
    controls(lesson);
    runner.execute(client, '', {type: 'run', task: 'turn', runId: crypto.randomUUID?.() ?? String(Math.random()), lesson: lesson.id,
      action, line, heard: session.heard, stopping: () => session.stopping}, reply => {
      if (left || reply.stage && !reply.cancelled) return;
      lesson.busy = false;
      if (lesson.session !== session) { /* Linux stopped: stopped() has said so. */ }
      else if (reply.cancelled || reply.error) {
        endSession(lesson);
        lesson.status.textContent = reply.cancelled ? reply.stage : stopMessage(reply.error);
      } else turned(lesson, reply.turn);
      controls(lesson);
    });
  }

  // Check my fix: the page builds the program and types its own inputs.
  function checkFix(lesson) {
    const spec = lesson.form.fix, text = lesson.code.value;
    if (lesson.busy) return;
    const refusal = sizeMessage(text) || (runner.busy ? runner.messages.busy : '');
    if (refusal) {
      lesson.status.textContent = refusal;
      return;
    }
    if (lesson.session) endSession(lesson);
    lesson.busy = true;
    controls(lesson);
    lesson.form.fixFeedback.hidden = true;
    lesson.status.textContent = 'Waiting for Linux and the C compiler…';
    const timeout = Number(lesson.article.dataset.timeout || 10);
    runner.execute(client, '', {type: 'run', task: 'inputs', runId: crypto.randomUUID?.() ?? String(Math.random()), lesson: lesson.id,
      source: text, timeout, compiler: compilerFor(lesson), sets: spec.inputs.map(({lines, end}) => ({lines, end: Boolean(end)}))}, reply => {
      if (left) return;
      if (reply.stage && !reply.cancelled) {
        lesson.status.textContent = reply.stage;
        return;
      }
      lesson.busy = false;
      if (reply.cancelled) lesson.status.textContent = reply.stage;
      else if (reply.unavailable) lesson.status.textContent = reply.unavailable;
      else if (reply.error) lesson.status.textContent = stopMessage(reply.error);
      else judged(lesson, text, reply);
      controls(lesson);
    });
  }
  function judged(lesson, text, reply) {
    const {form} = lesson, spec = form.fix, box = form.fixFeedback;
    const element = (tag, words, name) => Object.assign(document.createElement(tag), {textContent: words ?? '', className: name ?? ''});
    const nodes = [];
    let verdict, printed = '';
    if (reply.compile.status || reply.compile.expired) {
      compiled(lesson, true, text, reply);
      verdict = {pass: false, phase: 'build'};
    } else {
      verdict = judgeInputs(spec.inputs, reply.results);
      if (verdict.pass && spec.noWarnings && reply.compile.err.trim()) verdict = {...verdict, pass: false, phase: 'warning'};
      const count = verdict.passed.filter(Boolean).length;
      lesson.status.textContent = 'Checked your program with ' + spec.inputs.length + ' sets of input. ' +
        (count === spec.inputs.length ? 'All of them passed.' : count + ' passed.');
      if (verdict.first >= 0) {
        const set = spec.inputs[verdict.first], result = reply.results[verdict.first];
        printed = result.turns[verdict.turn] ?? '';
        nodes.push(element('p', inputFailure(set, result, verdict)));
        const parts = turns => turns.flatMap((out, turn) => [{kind: 'out', text: clip(out, 600)},
          {kind: 'in', text: turn < turns.length - 1 ? (set.lines[turn] ?? '(end of input)') + '\n' : ''}]);
        const views = element('div', '', 'check-views');
        for (const [title, turns] of [['Your program', result.turns], ['It should show', set.turns]]) {
          const view = element('div'), pre = element('pre', '', 'program-transcript');
          pre.tabIndex = 0;
          pre.append(...transcript(parts(turns)));
          pre.setAttribute('aria-label', title);
          view.append(element('p', title, 'check-title'), pre);
          views.append(view);
        }
        nodes.push(views, element('p', 'To see it yourself, choose Build and run and type the same. The underlined text is what the check typed.', 'check-note'));
      }
      const list = element('ul', '', 'check-list');
      spec.inputs.forEach((set, index) => {
        const passed = verdict.passed[index], item = element('li', '', passed === false ? 'is-wrong' : '');
        item.append(element('span', passed ? '✓ Passed: ' : passed === null ? '– Not run: ' : '✗ Failed: '), set.lines.map(line => line || '(empty line)').join(', then ') + (set.end ? ', then the end of input' : ''));
        list.append(item);
      });
      nodes.push(list);
    }
    box.hidden = false;
    box.classList.toggle('is-wrong', !verdict.pass);
    const heading = element('strong', verdict.pass ? 'Fixed.' : 'Not fixed yet.');
    if (verdict.pass) {
      box.replaceChildren(heading, form.pass ? form.pass.content.cloneNode(true) : 'Your program works for every input.', ...nodes);
      complete(lesson);
      renderDone(lesson);
    } else {
      const hint = text.trim() === spec.faulty.trim() ? -1 : inputHint(spec.hints, verdict.phase, printed, text);
      box.replaceChildren(heading, hint >= 0 || verdict.phase !== 'build' ? (hint >= 0 ? form.hints[hint] : form.general).content.cloneNode(true) :
        'The program did not build. The first error is in Output.', ...nodes);
    }
    box.scrollIntoView?.({block: 'nearest'});
  }

  // The runtime's sentences already say what to do next (reload, start
  // again, App status, connect), so the usual next step is added only to
  // a reason that names none.
  function stopMessage(error) {
    const reason = String(error || 'Linux did not respond.').trim();
    const next = /reload|again|App status|internet/i.test(reason) ? '' : ' Choose Build and run to try again.';
    return 'Linux stopped. ' + reason + (/[.!?]$/.test(reason) ? '' : '.') + ' Your code and output are kept.' + next;
  }

  function request(lesson, build) {
    if (lesson.busy) return;
    const text = lesson.code.value;
    if (build) {
      const refusal = sizeMessage(text);
      if (refusal) {
        lesson.status.textContent = refusal;
        return;
      }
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
        controls(lesson);
        if (runner.worker) request(lesson, build);
        else lesson.status.textContent = reply?.error && !reply.programError ? stopMessage(reply.error) : reply?.stage || runner.reason;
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
    // A program that still waits ends when the next one starts.
    if (lesson.session) endSession(lesson);
    const session = lesson.typed === undefined ? null : openSession(lesson, build, text, timeout);
    if (session) session.from = document.activeElement;
    controls(lesson);
    lesson.status.textContent = build ? 'Waiting for Linux and the C compiler…' : 'Waiting for the last successful build…';
    const spec = check(lesson);
    const data = {type: 'run', task: 'chapter', runId: crypto.randomUUID?.() ?? String(Math.random()), lesson: lesson.id, build,
      source: text, timeout, compiler: compilerFor(lesson), variant: session ? null : variantRequest(lesson, spec, build ? text : lesson.source),
      ...(session ? {typed: true, built: session.built, heard: session.heard, stopping: () => session.stopping} : {})};
    const mode = lesson.mode;
    let settled = false, done;
    const run = running = {runId: data.runId, settled: new Promise(resolve => { done = resolve; })};
    runner.execute(client, '', data, reply => {
      if (settled) return;
      if (reply.stage && !reply.cancelled) {
        if (!left) lesson.status.textContent = reply.stage;
        return;
      }
      settled = true;
      if (running === run) running = null;
      done(reply);
      if (left) return;
      lesson.busy = false;
      if (session && lesson.session === session && !reply.turn) endSession(lesson);
      if (reply.cancelled) lesson.status.textContent = reply.stage;
      else if (reply.error === runner.messages.busy) lesson.status.textContent = reply.error;
      // TinyCC needs the fast start. Not compiler output: the status says why.
      else if (reply.unavailable) lesson.status.textContent = reply.unavailable;
      // A start or load failure is not a result of the learner's code: it goes in the
      // status line, and the last genuine output stays, marked as older.
      else if (reply.error) lesson.status.textContent = stopMessage(reply.error);
      else if (session) {
        if (compiled(lesson, build, text, reply) && lesson.session === session) turned(lesson, reply.turn);
      } else {
        finish(lesson, build, text, timeout, reply);
        if (lesson.form) afterRun(lesson, mode, build, text, reply);
      }
      controls(lesson);
    });
  }

  // The program the editor starts from in the current mode.
  function startOf(lesson) {
    return lesson.mode === 'fix' ? lesson.form.fix.faulty : lesson.code.defaultValue;
  }

  // The build in Linux and the output belong to the program that made them.
  function forget(lesson) {
    if (lesson.session) endSession(lesson);
    lesson.output.classList.remove('program-transcript');
    lesson.compiled = false;
    lesson.source = undefined;
    builds.delete(lesson.id);
    lesson.lastOutput = '';
    lesson.warnings = '';
    lesson.saved = undefined;
    setHint(lesson, '');
  }

  // The editor holds the draft of the current mode.
  function keepDraft(lesson) {
    if (!lesson.form) return;
    if (lesson.mode === 'fix') lesson.fix = lesson.code.value;
    else lesson.example = lesson.code.value;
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
      lesson.mode = draft.mode === 'fix' && lesson.marked && lesson.fix !== null ? 'fix' : 'example';
    }
    lesson.code.value = lesson.mode === 'fix' ? lesson.fix : lesson.example;
  }

  // The prediction: a radio group, or one typed number. It never blocks Build
  // and run. Before the first run the box cannot be collapsed. After it, the
  // choices hide and the box shows the marked choice and why, then the
  // walkthrough. Loading the faulty program closes it to a short summary.
  function renderPredict(lesson) {
    const {form} = lesson;
    if (!form.box) return;
    const marked = lesson.marked;
    form.box.classList.toggle('is-marked', marked);
    if (!marked) form.box.open = true;
    form.summary.tabIndex = marked ? 0 : -1;
    if (marked) form.summary.removeAttribute('aria-disabled');
    else form.summary.setAttribute('aria-disabled', 'true');
    form.choices.hidden = marked;
    if (form.skip) form.skip.hidden = marked;
    form.step.textContent = marked ? 'Your guess' : 'Before you run it';
    for (const input of form.radios) input.checked = input.value === lesson.choice;
    if (form.guess) form.guess.value = lesson.choice;
    if (form.explain) {
      form.explain.hidden = !marked;
      form.explain.classList.toggle('is-shown', marked);
    }
    if (form.guessAgain) form.guessAgain.hidden = !marked;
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

  // The first run of the unchanged example marks the choice, once.
  function mark(lesson) {
    const {form} = lesson;
    lesson.marked = true;
    renderPredict(lesson);
    renderFix(lesson);
    if (form.announce) form.announce.textContent = form.feedback.textContent.replace(/\s+/g, ' ').trim();
    save(lesson);
  }

  function renderFix(lesson) {
    const {form} = lesson;
    const shown = lesson.marked;
    form.section.hidden = !shown;
    form.section.classList.toggle('is-shown', shown);
    form.load.firstChild.textContent = lesson.mode === 'fix' ? 'Load the faulty program again' :
      lesson.fix !== null ? 'Back to the faulty program' : 'Load the faulty program';
    if (form.back) form.back.hidden = lesson.mode !== 'fix';
    if (form.check) form.check.hidden = lesson.mode !== 'fix';
    // While the faulty program is in the editor, the guess is about the example, not the code shown.
    if (form.step && lesson.marked) form.step.textContent = lesson.mode === 'fix' ? 'Earlier: your guess' : 'Your guess';
    lesson.reset.firstChild.textContent = lesson.mode === 'fix' ? 'Reset faulty program' : 'Reset example';
    renderGoal(lesson);
    renderDone(lesson);
  }

  // In fix mode the editor's card names the task and repeats the fix
  // instruction above the program, so on a phone the goal is next to the code.
  function renderGoal(lesson) {
    const {form} = lesson;
    if (!form.codeStep || !form.goal) return;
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
    const position = lesson.code.getAttribute('aria-describedby').split(' ').filter(id => id !== form.goalCopy.id);
    lesson.code.setAttribute('aria-describedby', (fixing ? [form.goalCopy.id, ...position] : position).join(' '));
  }

  function renderDone(lesson) {
    if (lesson.form?.donebar) lesson.form.donebar.hidden = !lesson.done;
  }

  // Puts a program in the editor: the faulty program, or back to the example.
  function switchTo(lesson, mode, text, status) {
    keepDraft(lesson);
    lesson.mode = mode;
    lesson.code.value = text;
    keepDraft(lesson);
    forget(lesson);
    show(lesson, EMPTY, undefined);
    lesson.status.textContent = status;
    lesson.form.fixFeedback.hidden = true;
    lesson.form.fixFeedback.replaceChildren();
    renderFix(lesson);
    save(lesson);
    controls(lesson);
    position(lesson);
  }

  function loadFix(lesson) {
    if (lesson.busy) return;
    const {faulty} = lesson.form.fix;
    if (lesson.mode === 'fix') {
      if (lesson.code.value !== faulty && !confirm('Load the faulty program again and clear your changes to it?')) return;
      switchTo(lesson, 'fix', faulty, 'Faulty program loaded again. Not built yet.');
    } else if (lesson.fix !== null) switchTo(lesson, 'fix', lesson.fix, 'Your work on the faulty program is back. Not built yet.');
    else switchTo(lesson, 'fix', faulty, 'Faulty program loaded. Not built yet.');
    // The question box closes to its summary, so the code, Build and run and
    // the instruction are close together. It reopens with a tap.
    if (lesson.form.box) lesson.form.box.open = false;
    if (lesson.form.explain) lesson.form.explain.open = false;
    lesson.code.focus();
  }

  // Answer the question again. The choices come back, and what gives the answer
  // away goes: the output, the walkthrough and the fix step, until the example
  // runs again. The done mark and the work on the faulty program stay.
  function guessAgain(lesson) {
    if (lesson.busy) return;
    const {form} = lesson;
    if (lesson.session) endSession(lesson);
    if (lesson.mode === 'fix') switchTo(lesson, 'example', lesson.example, '');
    lesson.choice = '';
    lesson.marked = false;
    lesson.saved = undefined;
    lesson.lastOutput = '';
    lesson.output.classList.remove('program-transcript');
    show(lesson, EMPTY, undefined);
    form.announce?.replaceChildren();
    renderPredict(lesson);
    renderFix(lesson);
    save(lesson);
    controls(lesson);
    lesson.status.textContent = lesson.code.value === lesson.code.defaultValue ? 'Choose an answer, then choose Build and run.' :
      'Choose an answer. The question is about the program as given, so choose Reset example, then Build and run.';
    (form.guess ?? form.radios[0])?.focus();
  }

  // Start this lesson again: the page as on a first visit. It clears this
  // lesson's own record and nothing else. Linux keeps running, and other
  // lessons, the compiler setting and a saved copy of Linux are not touched.
  function startAgain(lesson) {
    if (lesson.busy) return;
    if (!confirm('Start this lesson again? This clears your guess, your code and your results for this lesson.')) return;
    const {form} = lesson;
    try {
      localStorage.removeItem(lesson.key);
    } catch {
      lesson.status.textContent = 'Could not clear browser storage. Your earlier work may return.';
      return;
    }
    if (form) {
      lesson.mode = 'example';
      lesson.example = lesson.code.defaultValue;
      lesson.fix = null;
      lesson.choice = '';
      lesson.marked = false;
    }
    lesson.code.value = lesson.code.defaultValue;
    lesson.code.setSelectionRange(0, 0);
    lesson.code.scrollTop = 0;
    lesson.done = false;
    forget(lesson);
    lesson.input?.reset();
    show(lesson, lesson.form ? EMPTY : 'Waiting for your first build.', undefined);
    if (form) {
      form.fixFeedback.hidden = true;
      form.fixFeedback.replaceChildren();
      if (form.explain) form.explain.open = true;
      renderPredict(lesson);
      renderFix(lesson);
    }
    progress();
    controls(lesson);
    position(lesson);
    lesson.status.textContent = 'Not built yet.';
    lesson.storage.textContent = 'Edits are saved in this browser.';
    const heading = lesson.article.querySelector('h1, h2');
    heading.tabIndex = -1;
    heading.focus({preventScroll: true});
    heading.scrollIntoView({block: 'start'});
    if (form?.announce) form.announce.textContent = 'This lesson is at its start again.';
  }

  // After each build or run that reached Linux and back.
  function afterRun(lesson, mode, build, text, reply) {
    if (left || mode !== lesson.mode) return;
    const {form} = lesson;
    const compile = reply.compile;
    if (mode === 'example') {
      if (lesson.marked || !build || !compile || compile.expired || compile.status === 124 || compilerLimitReached(compile.err ?? '')) return;
      // The prediction is about the program as given.
      if (text !== lesson.code.defaultValue) {
        if (form.box) lesson.status.textContent += ' Your guess is about the program as given. Choose Reset example, then Build and run, to see the answer.';
        return;
      }
      if (compile.status || reply.run) mark(lesson);
      return;
    }
    const spec = form.fix;
    const verdict = fixVerdict({compile: build ? compile : null, run: reply.run ?? null, variant: reply.variant,
      warnings: lesson.warnings, source: build ? text : lesson.source ?? ''}, spec);
    const box = form.fixFeedback;
    box.hidden = false;
    box.classList.toggle('is-wrong', !verdict.pass);
    const heading = document.createElement('strong');
    if (verdict.pass) {
      heading.textContent = 'Fixed.';
      box.replaceChildren(heading, ' ', form.pass ? form.pass.content.cloneNode(true) : 'Your program prints the expected output.');
      complete(lesson);
      renderDone(lesson);
      form.donebar?.scrollIntoView?.({block: 'nearest'});
    } else {
      heading.textContent = 'Not fixed yet.';
      // The status line may already say the output matches: say why it is not fixed.
      if (verdict.phase === 'source') lesson.status.textContent += ' But the program uses something this step does not accept yet. See Fix this code.';
      const hint = verdict.hint >= 0 ? form.hints[verdict.hint] : form.general;
      box.replaceChildren(heading, ' ', hint.content.cloneNode(true));
    }
  }

  function mountForm(lesson) {
    const {form} = lesson;
    if (lesson.example === undefined) lesson.example = lesson.code.value;
    // Without scripts the faulty program is shown as text. Here it loads into the editor.
    if (form.source) form.source.hidden = true;
    renderPredict(lesson);
    renderFix(lesson);
    if (lesson.mode === 'fix') {
      if (form.box) form.box.open = false;
      if (form.explain) form.explain.open = false;
    }
    if (form.box) {
      // Before the first run the box stays open: there is nothing to hide yet.
      form.summary.addEventListener('click', event => { if (!lesson.marked) event.preventDefault(); });
      form.box.addEventListener('toggle', () => { if (!lesson.marked && !form.box.open) form.box.open = true; });
      form.choices.addEventListener('change', () => {
        lesson.choice = form.guess ? form.guess.value.trim() : form.radios.find(input => input.checked)?.value ?? '';
        save(lesson);
      });
      form.guess?.addEventListener('input', () => {
        lesson.choice = form.guess.value.trim();
        save(lesson);
      });
    }
    form.load.addEventListener('click', () => loadFix(lesson));
    form.check?.addEventListener('click', () => checkFix(lesson));
    form.guessAgain?.addEventListener('click', () => guessAgain(lesson));
    form.back?.addEventListener('click', () => {
      if (lesson.busy) return;
      switchTo(lesson, 'example', lesson.example, 'The example is back in the editor. Your work on the faulty program is kept.');
      lesson.code.focus();
    });
  }

  showCompiler();
  // Another tab changing the setting moves every box here too.
  listen(window, 'storage', event => { if (event.key === 'c-foundry:compiler' || event.key === null) showCompiler(); });
  for (const lesson of lessons) {
    if (lesson.typed !== undefined) {
      lesson.input = mountProgramInput(lesson.output, {name: 'lesson ' + (lesson.article.dataset.number ?? ''), keyboard: lesson.typed,
        end: 'typedEnd' in lesson.article.dataset, stop: lesson.stop, onLine: line => act(lesson, 'type', line), onEnd: () => act(lesson, 'end'),
        onStop: () => act(lesson, 'close')});
      cleanup.push(() => lesson.input.remove());
    }
    restore(lesson);
    controls(lesson);
    position(lesson);
    lesson.compiler?.addEventListener('change', () => {
      if (!chooseCompiler(lesson.compiler.checked ? 'tinycc' : 'gcc'))
        lesson.status.textContent = 'Browser storage unavailable. Builds use GCC.';
      showCompiler();
    });
    for (const type of ['keyup', 'click', 'select', 'focus'])
      lesson.code.addEventListener(type, () => position(lesson));
    lesson.code.addEventListener('input', () => {
      position(lesson);
      // Announce only a change of state, not every keystroke.
      if (lesson.shown !== undefined) {
        const stale = lesson.code.value !== lesson.shown;
        if (stale !== lesson.isStale) {
          markStale(lesson, stale);
          lesson.status.textContent = stale ? 'main.c changed since this output.' : 'main.c matches the code that made this output.';
        }
      }
      save(lesson);
    });
    lesson.build.addEventListener('click', () => request(lesson, true));
    lesson.run.addEventListener('click', () => request(lesson, false));
    lesson.again?.addEventListener('click', () => startAgain(lesson));
    lesson.reset.addEventListener('click', () => {
      if (lesson.busy) return;
      const original = startOf(lesson);
      if ((lesson.code.value !== original || lesson.saved) &&
          !confirm(lesson.mode === 'fix' ? 'Reset the faulty program and clear your changes to it?' : 'Reset this example and clear its saved draft?')) return;
      lesson.code.value = original;
      if (lesson.mode === 'fix') lesson.fix = original;
      else lesson.example = original;
      forget(lesson);
      show(lesson, lesson.form ? EMPTY : 'Waiting for your first build.', undefined);
      lesson.status.textContent = lesson.mode === 'fix' ? 'Faulty program restored. Choose Build and run.' : 'Example restored. Choose Build and run.';
      try {
        // The choice, the fix and the done mark are not part of the example, so they stay.
        if (worthKeeping(lesson)) localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
        else localStorage.removeItem(lesson.key);
        lesson.storage.textContent = 'Draft cleared.';
      } catch {
        lesson.storage.textContent = 'Could not clear browser storage. An older draft may return.';
      }
      controls(lesson);
      lesson.code.focus();
      position(lesson);
    });
    if (lesson.form) mountForm(lesson);
  }
  progress();

  return {
    // For the recovery dialog: write every lesson now, or say why it failed.
    save() {
      for (const lesson of lessons)
        if (worthKeeping(lesson)) localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
    },
    unmount() {
      left = true;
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
