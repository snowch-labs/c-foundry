import { connect } from '../linux/guest.mjs';
import { bootGcc, checkBaseSource } from './base-runtime.mjs';
import { COMPILER_FILE_KB, COMPILER_LIMIT_OUTPUT, buildHint, compareOutput, compilerLimitReached, exitMessage, sizeMessage } from './messages.mjs';

const lessons = [...document.querySelectorAll('.pilot-lesson')].map(article => ({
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
  mark: undefined
}));
const EARLIER = 'This output is from an earlier visit. Choose Build and run to update it.';
const runtimeStatus = document.querySelector('#runtime-status');
const stopButton = document.querySelector('#stop-runtime');
const source = document.querySelector('[data-source]');
let owner;
let generation = 0;
let queue = Promise.resolve();
let pending = 0;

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

const asText = value => typeof value === 'string' ? value : '';

function restore(lesson) {
  try {
    const saved = localStorage.getItem(lesson.key);
    if (saved === null) {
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
    // The program that made this output no longer exists in Linux, so the output is
    // marked as earlier and Run last build stays off until the next build.
    if (draft.output && typeof draft.output.text === 'string') {
      lesson.saved = {text:draft.output.text, source:asText(draft.output.source), last:asText(draft.output.last)};
      lesson.output.textContent = lesson.saved.text;
      lesson.lastOutput = lesson.saved.last;
      markStale(lesson, true, EARLIER);
      lesson.status.textContent = 'Not built on this visit.';
    }
    lesson.storage.textContent = 'Draft restored in this browser.';
  } catch {
    lesson.storage.textContent = 'Browser storage unavailable or the saved draft could not be read. Copy your code before leaving.';
  }
}

// Each lesson is done when its answer check is answered correctly, and a chapter
// task when its output matches the target. The marks are kept in this browser.
const progressText = document.querySelector('[data-progress]');
function progress() {
  const count = lessons.filter(lesson => lesson.done).length;
  for (const lesson of lessons) if (lesson.mark) lesson.mark.hidden = !lesson.done;
  if (!progressText) return;
  progressText.textContent = count === lessons.length ? progressText.dataset.finished :
    'You have done ' + count + ' of the ' + lessons.length + ' parts of this chapter. ' +
    'A lesson is done when you answer its check correctly, and the task when your output matches the target.';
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
const blocks = document.querySelectorAll('pre.pilot-snippet, pre.pilot-output');
const resized = new ResizeObserver(entries => entries.forEach(entry => overflow(entry.target)));
blocks.forEach(block => resized.observe(block));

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

function stopRuntime(message, lessonMessage = 'Linux stopped. Build again to run this example.') {
  generation += 1;
  pending = 0;
  const previous = owner;
  owner = undefined;
  previous?.controller.abort();
  previous?.guest?.close();
  stopButton.disabled = true;
  runtimeStatus.textContent = message;
  for (const lesson of lessons) {
    // Only lessons with something to lose say so; the page status announces the rest.
    if (lesson.busy || lesson.compiled) lesson.status.textContent = lessonMessage;
    if (lesson.shown !== undefined) {
      markStale(lesson, true, 'Linux has stopped since this output. Choose Build and run to update it.');
      lesson.shown = undefined;
    }
    lesson.busy = false;
    lesson.compiled = false;
    lesson.source = undefined;
    controls(lesson);
  }
}

async function start(created) {
  const {signal} = created.controller;
  runtimeStatus.textContent = 'Checking that the Linux source download is available…';
  await checkBaseSource(source, signal);
  if (owner !== created) throw Error('Linux stopped.');
  runtimeStatus.textContent = 'Starting Linux and the C compiler. The first start can take a few minutes…';
  const vm = await bootGcc(new URL('../linux/site/', import.meta.url).href,
    error => {
      if (owner === created)
        stopRuntime('Linux error: ' + error.message + ' Your code is kept. Choose Build and run to try again.');
    }, signal);
  if (owner !== created) {
    await vm.destroy();
    throw Error('Linux stopped.');
  }
  created.guest = connect(vm);
  await Promise.all([created.guest.ready, vm.prepareCompiler()]);
  if (owner !== created) throw Error('Linux stopped.');
  stopButton.disabled = false;
  runtimeStatus.textContent = 'Linux and the C compiler are ready.';
}

async function getOwner() {
  if (!owner) {
    const created = {controller:new AbortController()};
    owner = created;
    created.ready = start(created);
  }
  const current = owner;
  await current.ready;
  if (current !== owner) throw Error('Linux stopped.');
  return current;
}

function enqueue(task) {
  const ticket = generation;
  pending += 1;
  const done = () => { if (ticket === generation) pending -= 1; };
  const result = queue.then(
    () => ticket === generation ? task() : undefined,
    () => ticket === generation ? task() : undefined
  ).finally(done);
  queue = result.catch(() => {});
  return result;
}

function compileCommand(id) {
  const directory = '/tmp/c-foundry-pilot/' + id;
  return [
    'mkdir -p ' + directory + ' && cd ' + directory + ' || exit 1',
    // main.c is written under the guest's 48 KB file limit. Only the compiler
    // step may write larger files; if the limit cannot be raised, GCC runs
    // under the guest's limit and a large program gets the plain limit message.
    'cat > main.c && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout -s TERM -k 5 120 gcc -std=c17 -Wall -Wextra main.c -o next) && mv -f next program'
  ].join('\n');
}

function programOutput(lesson, result) {
  const sections = [];
  if (lesson.warnings) sections.push('Compiler warnings:\n' + lesson.warnings);
  // Keep a message from the system, such as a crash, on its own line.
  const gap = result.out && result.err && !result.out.endsWith('\n') ? '\n' : '';
  const output = (result.out + gap + result.err).trimEnd();
  if (output) sections.push(output);
  return sections.join('\n\n');
}

function compare(lesson, result) {
  if (!lesson.target || result.status) return '';
  return ' ' + compareOutput(result.out, lesson.target.textContent);
}

// A task can ask for numbers worked out from variables. The page then builds a
// copy of main.c with one value changed and checks the copy's output as well.
async function checkVariant(lesson, current, text) {
  const {variantPattern, variantReplacement, variantFind, variantChange} = lesson.article.dataset;
  const pattern = new RegExp(variantPattern, 'g');
  if (!pattern.test(text))
    return ' The page could not find ' + variantFind + ', so it could not check that your numbers come from the variables.';
  lesson.status.textContent = 'Your output matches the target. Checking it again with ' + variantChange + '…';
  const id = lesson.id + '-check';
  const built = await current.guest.run(compileCommand(id), text.replace(pattern, variantReplacement) + '\n');
  if (current !== owner) return '';
  if (built.status || built.expired)
    return ' The page could not build its changed copy of main.c, so it could not check that your numbers come from the variables.';
  const result = await current.guest.run('cd /tmp/c-foundry-pilot/' + id + ' && timeout -s TERM -k 5 30 ./program');
  if (current !== owner) return '';
  if (!result.status && !result.expired && compareOutput(result.out, lesson.variant.textContent).startsWith('Your output matches'))
    return ' The page also ran it with ' + variantChange + ', and it printed the right numbers for that too.';
  return ' But with ' + variantChange + ', your program did not print the right numbers. ' +
    'Work out every number from the variables instead of typing it.';
}

async function run(lesson, build) {
  const ticket = generation;
  const text = lesson.code.value;
  let current;
  lesson.status.textContent = build ? 'Waiting for Linux and the C compiler…' : 'Waiting for the last successful build…';
  const watchdog = setTimeout(() => {
    if (ticket === generation)
      stopRuntime('Linux stopped after 6 minutes without a response. Your code is kept. Choose Build and run to try again.');
  }, 360000);
  try {
    current = await getOwner();
    if (build) {
      lesson.status.textContent = 'Compiling main.c with GCC…';
      const result = await current.guest.run(compileCommand(lesson.id), text + '\n');
      if (current !== owner) return;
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
        setHint(lesson, buildHint(text, result.err));
        lesson.status.textContent = lesson.compiled ? 'Build failed. Fix the first error and build again. The last successful build is unchanged.' : 'Build failed. Fix the first error and build again.';
        return;
      }
      setHint(lesson, '');
      lesson.warnings = result.err.trimEnd();
      lesson.compiled = true;
      lesson.source = text;
    }
    const timeout = Number(lesson.article.dataset.timeout || 30);
    if (!Number.isFinite(timeout) || timeout <= 0) throw Error('Invalid program timeout.');
    lesson.status.textContent = (build ? 'Running the new build.' : 'Running the last successful build.') +
      ' It is stopped after ' + timeout + (timeout === 1 ? ' second…' : ' seconds…');
    const result = await current.guest.run('cd /tmp/c-foundry-pilot/' + lesson.id + ' && timeout -s TERM -k 5 ' + timeout + ' ./program');
    if (current !== owner) return;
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
    let verdict = compare(lesson, result);
    if (lesson.variant && verdict.startsWith(' Your output matches the target'))
      verdict += await checkVariant(lesson, current, lesson.source);
    if (current !== owner) return;
    lesson.status.textContent = (result.status ? exitMessage(result.status) :
      build ? 'Built and ran the current source.' : 'Ran the last successful build.') + verdict;
    if (verdict.startsWith(' Your output matches the target') && (!lesson.variant || verdict.includes(' The page also ran it with ')))
      complete(lesson);
  } catch (error) {
    if (ticket !== generation || error.message === 'Linux stopped.' || (current && current !== owner)) return;
    // A start or load failure is not a result of the learner's code: it goes in the
    // status line, and the last genuine output stays, marked as older.
    const reason = String(error.message || 'Linux did not respond.').trim();
    stopRuntime('Linux stopped. Your code is still here. Choose Build and run to try again.');
    lesson.status.textContent = 'Linux stopped. ' + reason + (/[.!?]$/.test(reason) ? '' : '.') +
      ' Your code and output are kept. Choose Build and run to try again.';
    runtimeStatus.textContent = 'Linux could not start or stopped responding. Choose Build and run to try again.';
  } finally {
    clearTimeout(watchdog);
    if (ticket === generation) {
      lesson.busy = false;
      controls(lesson);
    }
  }
}

function request(lesson, build) {
  if (lesson.busy) return;
  if (build) {
    const refusal = sizeMessage(lesson.code.value);
    if (refusal) {
      lesson.status.textContent = refusal;
      return;
    }
  }
  lesson.busy = true;
  controls(lesson);
  if (pending) lesson.status.textContent = 'Waiting for another example to finish…';
  enqueue(() => run(lesson, build));
}

for (const lesson of lessons) {
  restore(lesson);
  controls(lesson);
  position(lesson);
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
  const link = document.querySelector(`.pilot-contents a[href="#${lesson.article.id}"]`);
  if (link) {
    lesson.mark = document.createElement('span');
    lesson.mark.className = 'pilot-done';
    lesson.mark.textContent = ' · done';
    link.after(lesson.mark);
  }
}
progress();

stopButton.addEventListener('click', () => stopRuntime('Linux stopped. Your code is kept. Choose Build and run to start it again.'));
addEventListener('pagehide', () => stopRuntime('Linux stopped. Choose Build and run to start it again.'));
runtimeStatus.textContent = 'Linux starts on your first Build and run. It can take a few minutes.';
