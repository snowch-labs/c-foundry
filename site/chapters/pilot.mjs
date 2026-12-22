import { buildHint, compareOutput, compilerLimitReached, COMPILER_LIMIT_OUTPUT, exitMessage, sizeMessage } from './messages.mjs';
import { chooseCompiler, chosenCompiler } from '../machine.mjs';

const EARLIER = 'This output is from an earlier visit. Choose Build and run to update it.';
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

// Mounts a lesson page, or a chapter's list of lessons, on the course's code
// runner. The runner owns the one Linux guest; each lesson keeps its draft,
// prediction, answer check, last output and done mark in this browser under its
// own key, so the chapter list and the other lessons can read them. unmount()
// detaches the page: a build still running for it stops, and Linux stays for
// the next page.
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
    id: article.dataset.lesson,
    code: article.querySelector('[data-code]'),
    prediction: article.querySelector('[data-prediction]'),
    build: article.querySelector('[data-build]'),
    run: article.querySelector('[data-run]'),
    reset: article.querySelector('[data-reset]'),
    status: article.querySelector('[data-status]'),
    output: article.querySelector('[data-output]'),
    predicted: article.querySelector('[data-predicted]'),
    stale: article.querySelector('[data-stale]'),
    hint: article.querySelector('[data-hint]'),
    position: article.querySelector('[data-position]'),
    target: article.querySelector('[data-target]'),
    variant: article.querySelector('[data-variant-target]'),
    storage: article.querySelector('[data-storage]'),
    compiler: article.querySelector('[data-compiler]'),
    key: 'c-foundry:pilot:' + article.dataset.lesson,
    busy: false,
    compiled: false,
    source: undefined,
    shown: undefined,
    isStale: false,
    lastOutput: '',
    warnings: '',
    // Kept in this browser with the draft: the last output and the code that made it,
    // the answer check and whether the lesson is done.
    saved: undefined,
    quiz: {selected: '', tried: [], checked: false, revealed: false},
    done: false,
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
  }

  function record(lesson) {
    return {code:lesson.code.value, prediction:lesson.prediction?.value ?? '', output:lesson.saved, quiz:lesson.quiz, done:lesson.done};
  }

  function save(lesson) {
    try {
      localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
      lesson.storage.textContent = 'Draft saved in this browser. Reset example clears it.';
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
      if (typeof draft.code === 'string') lesson.code.value = draft.code;
      if (typeof draft.prediction === 'string' && lesson.prediction) lesson.prediction.value = draft.prediction;
      const quiz = draft.quiz;
      if (quiz && typeof quiz === 'object')
        lesson.quiz = {selected:asText(quiz.selected), tried:Array.isArray(quiz.tried) ? quiz.tried.filter(value => typeof value === 'string') : [],
          checked:quiz.checked === true, revealed:quiz.revealed === true};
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
        lesson.output.textContent = lesson.saved.text;
        lesson.lastOutput = lesson.saved.last;
        if (lesson.compiled && lesson.saved.source === lesson.source) {
          lesson.shown = lesson.source;
          markStale(lesson, lesson.code.value !== lesson.shown);
        } else {
          markStale(lesson, true, EARLIER);
          if (!lesson.compiled) lesson.status.textContent = 'Not built on this visit.';
        }
      }
      lesson.storage.textContent = 'Draft restored in this browser.';
    } catch {
      lesson.storage.textContent = 'Browser storage unavailable or the saved draft could not be read. Copy your code before leaving.';
    }
  }

  // Each lesson is done when its answer check is answered correctly, and a chapter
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
      'A lesson is done when you answer its check correctly, and the task when your output matches the target.';
    progressText.hidden = false;
  }

  function complete(lesson) {
    if (lesson.done) return;
    lesson.done = true;
    save(lesson);
    progress();
  }

  function position(lesson) {
    const before = lesson.code.value.slice(0, lesson.code.selectionStart);
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    lesson.position.textContent = 'Line ' + line + ', column ' + column;
  }

  // Show the output and mark it current. The prediction is about the unchanged
  // example, so it is shown back only beside that example's output.
  function show(lesson, text, shownSource) {
    lesson.output.textContent = text;
    lesson.shown = shownSource;
    if (shownSource !== undefined) {
      lesson.saved = {text, source:shownSource, last:lesson.lastOutput};
      save(lesson);
    }
    markStale(lesson, shownSource !== undefined && lesson.code.value !== shownSource);
    echo(lesson, shownSource !== undefined && shownSource === lesson.code.defaultValue);
    overflow(lesson.output);
  }

  function echo(lesson, visible) {
    if (!lesson.predicted) return;
    const prediction = visible ? lesson.prediction?.value.trim() : '';
    lesson.predicted.hidden = !prediction;
    lesson.predicted.textContent = prediction ? 'You predicted: ' + prediction : '';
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
      block.after(note);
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

  function variantVerdict(lesson, variant) {
    const {variantFind, variantChange} = lesson.article.dataset;
    if (!variant || variant.missing)
      return ' The page could not find ' + variantFind + ', so it could not check that your numbers come from the variables.';
    if (variant.compile.status || variant.compile.expired || !variant.run)
      return ' The page could not build its changed copy of main.c, so it could not check that your numbers come from the variables.';
    if (!variant.run.status && !variant.run.expired && compareOutput(variant.run.out, lesson.variant.textContent).startsWith('Your output matches'))
      return ' The page also ran it with ' + variantChange + ', and it printed the right numbers for that too.';
    return ' But with ' + variantChange + ', your program did not print the right numbers. ' +
      'Work out every number from the variables instead of typing it.';
  }

  // The runner's final reply for a build or a run of the last build.
  function finish(lesson, build, text, timeout, reply) {
    if (build) {
      const result = reply.compile;
      const earlier = lesson.lastOutput ? 'Earlier output:\n' + lesson.lastOutput + '\n\n' : '';
      if (result.expired || result.status === 124) {
        show(lesson, earlier + 'Compilation timed out. Linux is still running; fix the code and build again.', text);
        lesson.status.textContent = lesson.compiled ? 'Compilation timed out. The last successful build is unchanged.' : 'Compilation timed out. Fix the code and build again.';
        return;
      }
      if (result.status && compilerLimitReached(result.err)) {
        show(lesson, earlier + COMPILER_LIMIT_OUTPUT, text);
        setHint(lesson, '');
        lesson.status.textContent = 'Build stopped: this program is too large for the compiler on this page.' +
          (lesson.compiled ? ' The last successful build is unchanged.' : '');
        return;
      }
      if (result.status) {
        show(lesson, earlier + 'Compiler errors:\n' + (result.err || 'Build failed.'), text);
        setHint(lesson, buildHint(text, result.err, reply.compiler));
        lesson.status.textContent = lesson.compiled ? 'Build failed. Fix the first error and build again. The last successful build is unchanged.' : 'Build failed. Fix the first error and build again.';
        return;
      }
      setHint(lesson, '');
      lesson.warnings = result.err.trimEnd();
      lesson.compiled = true;
      lesson.source = text;
      builds.set(lesson.id, {worker: runner.worker, source: text, warnings: lesson.warnings});
    }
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
    let verdict = lesson.target && !result.status ? ' ' + compareOutput(result.out, lesson.target.textContent) : '';
    if (lesson.variant && verdict.startsWith(' Your output matches the target'))
      verdict += variantVerdict(lesson, reply.variant);
    lesson.status.textContent = (result.status ? exitMessage(result.status) :
      build ? 'Built and ran the current source.' : 'Ran the last successful build.') + verdict;
    if (verdict.startsWith(' Your output matches the target') && (!lesson.variant || verdict.includes(' The page also ran it with ')))
      complete(lesson);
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
    controls(lesson);
    lesson.status.textContent = build ? 'Waiting for Linux and the C compiler…' : 'Waiting for the last successful build…';
    const {variantPattern, variantReplacement, variantChange} = lesson.article.dataset;
    const data = {type: 'run', task: 'chapter', runId: crypto.randomUUID?.() ?? String(Math.random()), lesson: lesson.id, build,
      source: text, timeout, compiler: compilerFor(lesson),
      variant: lesson.variant ? {source: build ? text : lesson.source, target: lesson.target.textContent,
        pattern: variantPattern, replacement: variantReplacement, change: variantChange} : null};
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
      if (reply.cancelled) lesson.status.textContent = reply.stage;
      else if (reply.error === runner.messages.busy) lesson.status.textContent = reply.error;
      // TinyCC needs the fast start. Not compiler output: the status says why.
      else if (reply.unavailable) lesson.status.textContent = reply.unavailable;
      // A start or load failure is not a result of the learner's code: it goes in the
      // status line, and the last genuine output stays, marked as older.
      else if (reply.error) lesson.status.textContent = stopMessage(reply.error);
      else finish(lesson, build, text, timeout, reply);
      controls(lesson);
    });
  }

  showCompiler();
  // Another tab changing the setting moves every box here too.
  listen(window, 'storage', event => { if (event.key === 'c-foundry:compiler' || event.key === null) showCompiler(); });
  for (const lesson of lessons) {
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
          echo(lesson, !stale && lesson.shown === lesson.code.defaultValue);
          lesson.status.textContent = stale ? 'main.c changed since this output.' : 'main.c matches the code that made this output.';
        }
      }
      save(lesson);
    });
    lesson.prediction?.addEventListener('input', () => save(lesson));
    lesson.build.addEventListener('click', () => request(lesson, true));
    lesson.run.addEventListener('click', () => request(lesson, false));
    lesson.reset.addEventListener('click', () => {
      if (lesson.busy) return;
      if ((lesson.code.value !== lesson.code.defaultValue || lesson.prediction?.value || lesson.saved) &&
          !confirm('Reset this example and clear its saved draft?')) return;
      lesson.code.value = lesson.code.defaultValue;
      if (lesson.prediction) lesson.prediction.value = '';
      lesson.compiled = false;
      lesson.source = undefined;
      builds.delete(lesson.id);
      lesson.lastOutput = '';
      lesson.warnings = '';
      lesson.saved = undefined;
      show(lesson, 'Waiting for your first build.', undefined);
      setHint(lesson, '');
      lesson.status.textContent = 'Example restored. Choose Build and run.';
      try {
        // The answer check and the done mark are not part of the example, so they stay.
        if (lesson.done || lesson.quiz.selected || lesson.quiz.tried.length)
          localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
        else localStorage.removeItem(lesson.key);
        lesson.storage.textContent = 'Draft cleared.';
      } catch {
        lesson.storage.textContent = 'Could not clear browser storage. An older draft may return.';
      }
      controls(lesson);
      lesson.code.focus();
      position(lesson);
    });
    const quiz = lesson.article.querySelector('.pilot-quiz');
    if (quiz) {
      const feedback = quiz.querySelector('[data-quiz-feedback]');
      const explanation = quiz.querySelector('[data-quiz-explanation]');
      const options = [...quiz.querySelectorAll('input[type=radio]')];
      const state = lesson.quiz;
      // Each option has its own feedback, which says why a wrong answer is wrong.
      // The explanation, which gives the answer, waits for the right answer or
      // until every wrong answer has been tried.
      const render = () => {
        const option = state.checked && quiz.querySelector(`template[data-feedback="${CSS.escape(state.selected)}"]`);
        if (option) {
          feedback.replaceChildren(option.content.cloneNode(true));
          if (state.selected !== quiz.dataset.answer && !state.revealed) feedback.append(' Choose another answer and check again.');
        } else feedback.textContent = '';
        explanation.hidden = !state.revealed;
      };
      for (const input of options) input.checked = input.value === state.selected;
      if (!options.some(input => input.checked)) state.selected = '';
      render();
      quiz.querySelector('[data-check]').addEventListener('click', () => {
        const selected = quiz.querySelector('input[type=radio]:checked');
        if (!selected) {
          feedback.textContent = 'Choose an answer before checking.';
          return;
        }
        const correct = selected.value === quiz.dataset.answer;
        state.selected = selected.value;
        state.checked = true;
        if (!correct && !state.tried.includes(selected.value)) state.tried.push(selected.value);
        if (correct || state.tried.length >= options.length - 1) state.revealed = true;
        render();
        save(lesson);
        if (correct) complete(lesson);
      });
      quiz.addEventListener('change', () => {
        state.selected = quiz.querySelector('input[type=radio]:checked')?.value ?? '';
        state.checked = false;
        render();
        save(lesson);
      });
    }
  }
  progress();

  return {
    // For the recovery dialog: write every lesson now, or say why it failed.
    save() {
      for (const lesson of lessons)
        if (lesson.code.value !== lesson.code.defaultValue || lesson.prediction?.value || lesson.saved || lesson.done || lesson.quiz.tried.length || lesson.quiz.selected)
          localStorage.setItem(lesson.key, JSON.stringify(record(lesson)));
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
