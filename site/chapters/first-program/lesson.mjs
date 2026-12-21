const draft = 'c-foundry:first-program:1';
// The prediction and the last output, kept beside the draft under the same prefix.
const work = draft + ':work';
const saving = 'Draft saved in this browser. Reset example clears it.';
const unavailable = 'Browser storage unavailable. Copy your code before leaving.';
const waiting = 'Waiting for your first build.';

// Mounts the home page lesson on the course's code runner. The runner owns the
// Linux guest, in the runtime's frame, that the chapters share. This lesson
// builds with GCC; the chapters' lessons offer TinyCC.
export function mount(main, {runner, environment}) {
  const el = id => document.getElementById(id);
  const code = el('code');
  const client = {};
  let compiled = false, source, busy = false, mounted = true;
  // The build this page asked for and that has not finished.
  let running = null;
  // The last output that came from the learner's code, not from a failure to start Linux.
  let genuine;

  const prediction = () => main.querySelector('input[name=prediction]:checked')?.value ?? '';

  // Marks the output as older than the current Linux. An older cached copy of
  // this page has no note, so only the output's style changes there.
  function earlier(message) {
    const note = el('earlier');
    if (note) {
      note.hidden = !message;
      note.textContent = message;
    }
    el('output').classList.toggle('earlier', Boolean(message));
  }

  function keep() {
    try {
      const state = {prediction: prediction(), output: genuine};
      if (state.prediction || genuine) localStorage.setItem(work, JSON.stringify(state));
      else localStorage.removeItem(work);
      el('storage').textContent = saving;
    } catch {
      el('storage').textContent = unavailable;
    }
  }

  function showResult(text, from) {
    el('output').textContent = text;
    genuine = {text, source: from};
    earlier('');
    keep();
  }

  try {
    const saved = localStorage.getItem(draft);
    if (saved !== null) code.value = saved;
    const state = JSON.parse(localStorage.getItem(work) ?? '{}');
    for (const input of main.querySelectorAll('input[name=prediction]'))
      input.checked = input.value === state?.prediction;
    // The program that made this output may be gone, so it is marked as earlier.
    if (typeof state?.output?.text === 'string') {
      genuine = {text: state.output.text, source: String(state.output.source ?? '')};
      el('output').textContent = genuine.text;
      earlier('This output is from an earlier visit. Choose Build and run to update it.');
    }
    el('storage').textContent = saved === null && !state?.prediction && !genuine ? 'Edits are saved in this browser.' : saving;
  } catch {
    el('storage').textContent = unavailable;
  }

  function controls() {
    code.readOnly = busy;
    el('build').disabled = busy;
    el('run').disabled = busy || !compiled;
  }

  // Linux stopped: compass is gone with it, and the output becomes older.
  function stopped() {
    if (!compiled) return controls();
    compiled = false;
    if (genuine) earlier('Linux has stopped since this output. Choose Build and run to update it.');
    if (!busy) el('status').textContent = 'Linux stopped. Build again to create a new executable.';
    controls();
  }
  const changed = () => {
    if (!runner.worker) stopped();
    else controls();
  };
  runner.addEventListener('change', changed);

  function fail(message) {
    // A failure to start or reach Linux never replaces the last real output.
    if (!genuine) {
      el('status').textContent = 'Linux stopped. Your text is still here. Choose Build and run to retry.';
      el('output').textContent = message;
      return;
    }
    const reason = String(message || 'Linux did not respond.').trim();
    el('status').textContent = 'Linux stopped. ' + reason + (/[.!?]$/.test(reason) ? '' : '.') +
      ' Your text and output are still here. Choose Build and run to retry.';
    earlier('Linux has stopped since this output. Choose Build and run to update it.');
  }

  function finish(build, text, predicted, reply) {
    let warnings = '';
    if (build) {
      const result = reply.compile;
      if (result.expired) {
        el('status').textContent = 'Compilation timed out. Fix the code and build again.';
        return;
      }
      if (result.status) {
        showResult(result.err || 'Build failed.', text);
        el('status').textContent = compiled ? 'Build failed. Last build is unchanged.' : 'Fix the error and rebuild.';
        return;
      }
      warnings = result.err;
      compiled = true;
      source = text;
    }
    const result = reply.run;
    if (result.expired) {
      el('status').textContent = 'Program timed out. Linux is still running. Edit the code and build again.';
      return;
    }
    showResult((warnings + result.out + result.err).trimEnd() || '(no output)', source);
    el('status').textContent = result.status ? 'Program exited with status '+result.status :
      build ? 'Built and ran the current source.' : 'Ran the last successful build.';
    if (!build && predicted && !result.status) {
      const match = result.out.trim() === predicted;
      el('feedback').textContent = (match ? 'Correct. ' : 'Compare your prediction with the output. ') +
        (source === text ? 'Edit the message before running the last build again.' :
          'The executable still uses the earlier source. Rebuild to see your edits.');
    }
  }

  function run(build) {
    if (el(build ? 'build' : 'run').disabled) return;
    // Linux is still starting for a build from a page that was left. This build
    // waits for that start rather than starting Linux again. If the start was
    // stopped or failed, this build ends with the reason, as a queued build does.
    if (environment.draining) {
      busy = true;
      controls();
      el('status').textContent = runner.messages.waiting;
      environment.draining.then(reply => {
        if (!mounted) return;
        busy = false;
        controls();
        if (runner.worker) run(build);
        else if (reply?.error && !reply.programError) fail(reply.error);
        else el('status').textContent = reply?.stage || runner.reason;
      });
      return;
    }
    if (runner.busy && !(runner.job?.preparing && !runner.pending)) {
      el('status').textContent = runner.messages.busy;
      return;
    }
    const text = code.value;
    const predicted = main.querySelector('input[name=prediction]:checked')?.value;
    el('feedback').textContent = '';
    busy = true;
    controls();
    let settled = false, done;
    const runId = crypto.randomUUID?.() ?? String(Math.random());
    const current = running = {runId, settled: new Promise(resolve => { done = resolve; })};
    runner.execute(client, '', {type: 'run', task: 'home', runId, build, source: text}, reply => {
      if (settled) return;
      if (reply.stage && !reply.cancelled) {
        if (!mounted) return;
        el('status').textContent = reply.stage;
        return;
      }
      settled = true;
      if (running === current) running = null;
      done(reply);
      // A build dropped when the page was left ends here.
      if (!mounted) return;
      busy = false;
      if (reply.cancelled) el('status').textContent = reply.stage;
      else if (reply.error === runner.messages.busy) el('status').textContent = reply.error;
      else if (reply.error) fail(reply.error);
      else finish(build, text, predicted, reply);
      controls();
      if (mounted) el(build ? 'build' : 'run')?.focus({preventScroll:true});
    });
  }

  const onInput = () => {
    el('feedback').textContent = '';
    if (compiled)
      el('status').textContent = source === code.value ? 'Source matches the last build.' : 'Source edited. Last build is unchanged.';
    try {
      localStorage.setItem(draft, code.value);
      el('storage').textContent = saving;
    } catch {
      el('storage').textContent = unavailable;
    }
  };
  code.addEventListener('input', onInput);
  el('reset').addEventListener('click', () => {
    if (busy) return;
    if ((code.value !== code.defaultValue || prediction() || genuine) &&
        !confirm('Reset the example and clear its saved draft?')) return;
    compiled = false;
    source = undefined;
    code.value = code.defaultValue;
    genuine = undefined;
    el('output').textContent = waiting;
    earlier('');
    el('feedback').textContent = '';
    el('status').textContent = 'Example restored. Build it to start again.';
    main.querySelectorAll('input[name=prediction]').forEach(input => input.checked = false);
    try {
      localStorage.removeItem(draft);
      localStorage.removeItem(work);
      el('storage').textContent = 'Draft cleared.';
    } catch {
      el('storage').textContent = 'Could not clear browser storage. An older draft may return.';
    }
    controls();
    code.focus();
  });
  for (const input of main.querySelectorAll('input[name=prediction]')) input.addEventListener('change', keep);
  el('build').addEventListener('click', () => run(true));
  el('run').addEventListener('click', () => run(false));
  el('status').textContent = runner.worker && environment.current ? 'Linux is ready. Choose Build and run.' : 'Choose Build and run to start Linux.';
  controls();

  return {
    save() {
      localStorage.setItem(draft, code.value);
      if (prediction() || genuine) localStorage.setItem(work, JSON.stringify({prediction: prediction(), output: genuine}));
    },
    unmount() {
      mounted = false;
      // Leaving while Linux starts for this page's build drops only the build:
      // the start goes on, and the chapters' builds use it. Leaving during a
      // build proper stops that build, and with it Linux, because the runner
      // cannot yet stop one build alone. Linux stays otherwise.
      const ours = runner.job?.client === client || runner.pending?.client === client;
      if (ours && running && runner.state === 'starting') environment.drop(running.runId, running.settled);
      else runner.detach(client);
      runner.removeEventListener('change', changed);
    },
  };
}
