import { connect } from '../linux/guest.mjs';

const lessons = [...document.querySelectorAll('.pilot-lesson')].map(article => {
  const lesson = {
    article,
    id: article.dataset.lesson,
    code: article.querySelector('[data-code]'),
    prediction: article.querySelector('[data-prediction]'),
    build: article.querySelector('[data-build]'),
    run: article.querySelector('[data-run]'),
    reset: article.querySelector('[data-reset]'),
    status: article.querySelector('[data-status]'),
    output: article.querySelector('[data-output]'),
    storage: article.querySelector('[data-storage]'),
    key: 'c-foundry:pilot:' + article.dataset.lesson,
    busy: false,
    compiled: false,
    source: undefined,
    lastOutput: '',
    warnings: ''
  };
  return lesson;
});
const runtimeStatus = document.querySelector('#runtime-status');
const stopButton = document.querySelector('#stop-runtime');
const source = document.querySelector('[data-source]');
let owner;
let generation = 0;
let queue = Promise.resolve();

function controls(lesson) {
  lesson.code.readOnly = lesson.busy;
  lesson.build.disabled = lesson.busy;
  lesson.run.disabled = lesson.busy || !lesson.compiled;
  lesson.reset.disabled = lesson.busy;
}

function save(lesson) {
  try {
    localStorage.setItem(lesson.key, JSON.stringify({code:lesson.code.value, prediction:lesson.prediction.value}));
    lesson.storage.textContent = 'Draft saved in this browser. Reset example clears it.';
  } catch {
    lesson.storage.textContent = 'Browser storage unavailable. Copy your code before leaving.';
  }
}

function restore(lesson) {
  try {
    const saved = localStorage.getItem(lesson.key);
    if (saved === null) {
      lesson.storage.textContent = 'Edits are saved in this browser.';
      return;
    }
    const draft = JSON.parse(saved);
    if (typeof draft.code === 'string') lesson.code.value = draft.code;
    if (typeof draft.prediction === 'string') lesson.prediction.value = draft.prediction;
    lesson.storage.textContent = 'Draft restored in this browser.';
  } catch {
    lesson.storage.textContent = 'Browser storage unavailable or the saved draft could not be read. Copy your code before leaving.';
  }
}

function stopRuntime(message) {
  generation += 1;
  const previous = owner;
  owner = undefined;
  previous?.controller.abort();
  previous?.guest?.close();
  stopButton.disabled = true;
  runtimeStatus.textContent = message;
  for (const lesson of lessons) {
    lesson.busy = false;
    lesson.compiled = false;
    lesson.source = undefined;
    lesson.status.textContent = message;
    controls(lesson);
  }
}

async function start(created) {
  const {signal} = created.controller;
  runtimeStatus.textContent = 'Checking access to the matching runtime source…';
  if (location.origin !== 'https://snowch-labs.github.io' && location.hostname !== '127.0.0.1')
    throw Error('Runtime source unavailable on this host.');
  const response = await fetch(source.href, {method:'HEAD', cache:'no-store', redirect:'error', signal});
  if (response.status !== 200 || response.headers.get('content-length') !== '790303732' ||
      response.headers.get('content-type')?.includes('text/html'))
    throw Error('Runtime source unavailable.');
  if (owner !== created) throw Error('Linux stopped.');
  runtimeStatus.textContent = 'Starting shared Linux and preparing GCC…';
  const {bootProfile} = await import('../linux/site/profiles.mjs');
  signal.throwIfAborted();
  const vm = await bootProfile('c-dev', new URL('../linux/site/', import.meta.url).href,
    error => {
      if (owner === created)
        stopRuntime('Linux error: ' + error.message + ' Drafts are retained; choose Build and run to retry.');
    }, {signal});
  if (owner !== created) {
    await vm.destroy();
    throw Error('Linux stopped.');
  }
  created.guest = connect(vm);
  await Promise.all([created.guest.ready, vm.prepareCompiler()]);
  if (owner !== created) throw Error('Linux stopped.');
  stopButton.disabled = false;
  runtimeStatus.textContent = 'Shared Linux and GCC are ready.';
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
  const result = queue.then(
    () => ticket === generation ? task() : undefined,
    () => ticket === generation ? task() : undefined
  );
  queue = result.catch(() => {});
  return result;
}

function compileCommand(lesson) {
  const directory = '/tmp/c-foundry-pilot/' + lesson.id;
  return [
    'mkdir -p ' + directory + ' && cd ' + directory + ' || exit 1',
    'cat > main.c && timeout -s TERM -k 5 120 gcc -std=c17 -Wall -Wextra main.c -o next && mv -f next program'
  ].join('\n');
}

function programOutput(lesson, result) {
  const sections = [];
  if (lesson.warnings) sections.push('Compiler warnings:\n' + lesson.warnings);
  const output = (result.out + result.err).trimEnd();
  if (output) sections.push(output);
  return sections.join('\n\n');
}

async function run(lesson, build) {
  const ticket = generation;
  const text = lesson.code.value;
  let current;
  lesson.status.textContent = build ? 'Waiting for shared Linux and GCC…' : 'Waiting for the last successful build…';
  const watchdog = setTimeout(() => {
    if (ticket === generation)
      stopRuntime('Linux stopped after 6 minutes without a response. Drafts are retained; choose Build and run to retry.');
  }, 360000);
  try {
    current = await getOwner();
    if (build) {
      lesson.status.textContent = 'Compiling main.c with GCC…';
      const result = await current.guest.run(compileCommand(lesson), text + '\n');
      if (current !== owner) return;
      if (result.expired || result.status === 124) {
        const earlier = lesson.lastOutput ? 'Earlier output:\n' + lesson.lastOutput + '\n\n' : '';
        lesson.output.textContent = earlier + 'Build diagnostic:\nCompilation timed out. Linux is still running; fix the code and rebuild.';
        lesson.status.textContent = lesson.compiled ? 'Compilation timed out. Last successful build is unchanged.' : 'Compilation timed out. Fix the code and rebuild.';
        return;
      }
      if (result.status) {
        const earlier = lesson.lastOutput ? 'Earlier output:\n' + lesson.lastOutput + '\n\n' : '';
        lesson.output.textContent = earlier + 'Build diagnostic:\n' + (result.err || 'Build failed.');
        lesson.status.textContent = lesson.compiled ? 'Build failed. Last successful build is unchanged.' : 'Fix the error and rebuild.';
        return;
      }
      lesson.warnings = result.err.trimEnd();
      lesson.compiled = true;
      lesson.source = text;
    }
    lesson.status.textContent = build ? 'Running the new build…' : 'Running the last successful build…';
    const timeout = Number(lesson.article.dataset.timeout || 30);
    if (!Number.isFinite(timeout) || timeout <= 0) throw Error('Invalid program timeout.');
    const result = await current.guest.run('cd /tmp/c-foundry-pilot/' + lesson.id + ' && timeout -s TERM -k 5 ' + timeout + ' ./program');
    if (current !== owner) return;
    if (result.expired || result.status === 124) {
      const output = programOutput(lesson, result);
      const message = 'Program timed out. Linux is still running; edit the code and rebuild.';
      lesson.lastOutput = output ? output + '\n\n' + message : message;
      lesson.output.textContent = lesson.lastOutput;
      lesson.status.textContent = message;
      return;
    }
    const textOutput = programOutput(lesson, result) || '(no output)';
    lesson.lastOutput = textOutput;
    lesson.output.textContent = textOutput;
    lesson.status.textContent = result.status ? 'Program exited with status ' + result.status :
      build ? 'Built and ran the current source.' : 'Ran the last successful build.';
  } catch (error) {
    if (ticket !== generation || error.message === 'Linux stopped.' || (current && current !== owner)) return;
    const message = 'Linux stopped. Your text is still here. Choose Build and run to retry.';
    stopRuntime(message);
    lesson.output.textContent = error.message;
    lesson.status.textContent = message;
    runtimeStatus.textContent = 'Runtime unavailable. Choose Build and run to retry.';
  } finally {
    clearTimeout(watchdog);
    if (ticket === generation) {
      lesson.busy = false;
      controls(lesson);
    }
  }
}

for (const lesson of lessons) {
  restore(lesson);
  controls(lesson);
  lesson.code.addEventListener('input', () => {
    if (lesson.compiled)
      lesson.status.textContent = lesson.source === lesson.code.value ? 'Source matches the last build.' : 'Source edited. Last build is unchanged.';
    save(lesson);
  });
  lesson.prediction.addEventListener('input', () => save(lesson));
  lesson.build.addEventListener('click', () => {
    if (lesson.busy) return;
    lesson.busy = true;
    controls(lesson);
    enqueue(() => run(lesson, true));
  });
  lesson.run.addEventListener('click', () => {
    if (lesson.busy) return;
    lesson.busy = true;
    controls(lesson);
    enqueue(() => run(lesson, false));
  });
  lesson.reset.addEventListener('click', () => {
    if (lesson.busy) return;
    if ((lesson.code.value !== lesson.code.defaultValue || lesson.prediction.value) &&
        !confirm('Reset this example and clear its saved draft?')) return;
    lesson.code.value = lesson.code.defaultValue;
    lesson.prediction.value = '';
    lesson.compiled = false;
    lesson.source = undefined;
    lesson.lastOutput = '';
    lesson.warnings = '';
    lesson.output.textContent = 'Waiting for your first build.';
    lesson.status.textContent = 'Example restored. Choose Build and run.';
    try {
      localStorage.removeItem(lesson.key);
      lesson.storage.textContent = 'Draft cleared.';
    } catch {
      lesson.storage.textContent = 'Could not clear browser storage. An older draft may return.';
    }
    controls(lesson);
    lesson.code.focus();
  });
  const quiz = lesson.article.querySelector('.pilot-quiz');
  if (quiz) {
    const feedback = quiz.querySelector('[data-quiz-feedback]');
    const explanation = quiz.querySelector('[data-quiz-explanation]');
    quiz.querySelector('[data-check]').addEventListener('click', () => {
      const selected = quiz.querySelector('input[type=radio]:checked');
      if (!selected) {
        feedback.textContent = 'Choose an answer before checking.';
        explanation.hidden = true;
        return;
      }
      const correct = Number(selected.value) === Number(quiz.dataset.answer);
      feedback.textContent = correct ? 'Correct. Compare your reasoning with the explanation.' : 'Not yet. Re-read the lesson and try another answer.';
      explanation.hidden = !correct;
    });
    quiz.addEventListener('change', () => {
      feedback.textContent = '';
      explanation.hidden = true;
    });
  }
}

stopButton.addEventListener('click', () => stopRuntime('Shared Linux stopped. Drafts are retained; choose Build and run to restart.'));
addEventListener('pagehide', () => stopRuntime('Shared Linux stopped. Choose Build and run to restart.'));
stopRuntime('Choose Build and run to start shared Linux. The first build may take a few minutes.');
