import { releaseLoader } from './release-loader.mjs';
import { checkBaseSource } from '../base-runtime.mjs';
import { startGcc } from '../../machine.mjs';

const draft = 'c-foundry:first-program:1';
// The prediction and the last output, kept beside the draft under the same prefix.
const work = draft + ':work';
const saving = 'Draft saved in this browser. Reset example clears it.';
const unavailable = 'Browser storage unavailable. Copy your code before leaving.';
const waiting = 'Waiting for your first build.';

// A release adds linux/release.mjs. Without it (a 404) the lesson uses GCC
// only, as on RC.4. The first Build checks once more after a 404. Any other
// failure is shown by the next Build, which retries. One loader serves every
// visit to this page in the reading window.
const release = releaseLoader(new URL('../../linux/release.mjs', import.meta.url));

// Mounts the home page lesson on the course's code runner. The runner owns the
// Linux guest that the chapters share. On a release, this lesson can instead
// restore a clean snapshot with TinyCC; the chapters then restart Linux with GCC.
export function mount(main, {runner, environment}) {
  const el = id => document.getElementById(id);
  const code = el('code');
  const client = {};
  let compiled = false, source, busy = false, mounted = true;
  // The build this page asked for and that has not finished.
  let running = null;
  // The last output that came from the learner's code, not from a failure to start Linux.
  let genuine;

  release().then(info => info && mounted && show(info)).catch(() => {});

  function show(info) {
    // A browser may keep an older copy of this page without the release
    // controls and notices. Only the GCC lesson can run on it.
    if (['prepared', 'compiler', 'release-sources', 'release-page'].some(id => !el(id)))
      throw Error('This page is out of date. Reload the page.');
    // A deployment or the offline bundle has already written the source links
    // into the page as static HTML. Only a page that still holds the hidden
    // element gets them from here.
    if (el('release-sources').hasAttribute('data-release')) {
      if (!el('release-source')) throw Error('This page is out of date. Reload the page.');
      const shared = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
      for (const node of document.querySelectorAll('.release-label')) node.textContent = info.label;
      el('release-source').href = shared + 'download/' + encodeURIComponent(info.tag) + '/' +
        encodeURIComponent(info.source);
      el('release-page').href = shared + 'tag/' + encodeURIComponent(info.tag);
    }
    for (const node of document.querySelectorAll('[data-plain]')) node.hidden = true;
    for (const node of document.querySelectorAll('[data-release]')) node.hidden = false;
    return info;
  }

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
    if (el('prepared')) el('prepared').disabled = Boolean(runner.worker);
    el('build').disabled = busy;
    el('run').disabled = busy || !compiled;
  }

  // Linux stopped: compass is gone with it, and the output becomes older.
  function stopped() {
    if (el('compiler')) el('compiler').textContent = 'Stopped';
    if (!compiled) return controls();
    compiled = false;
    if (genuine) earlier('Linux has stopped since this output. Choose Build and run to update it.');
    if (!busy) el('status').textContent = 'Linux stopped. Build again to create a new executable.';
    controls();
  }
  const changed = () => {
    if (!runner.worker) stopped();
    else {
      if (environment.current?.kind === 'gcc' && el('compiler')) el('compiler').textContent = 'GCC';
      controls();
    }
  };
  runner.addEventListener('change', changed);

  // How this lesson starts Linux when it has to: the release check first, then
  // GCC, or on a release the TinyCC snapshot if the learner chose it.
  async function start(context) {
    const {signal, stage} = context;
    // The start can go on after the learner leaves this page, so it reads the
    // page and its address now.
    const prepared = Boolean(el('prepared')?.checked), path = location.pathname;
    stage('Checking for release details…', 'starting');
    const info = await release({recheck: true});
    if (info && mounted) show(info);
    signal.throwIfAborted();
    if (!info) return startGcc(context);
    const local = location.hostname === '127.0.0.1';
    if ((!local && location.origin !== 'https://snowch-labs.github.io') ||
        !['/c-foundry/', '/c-foundry/index.html'].includes(path))
      throw Error('Open C Foundry on its approved site or use the offline preview.');
    if (typeof WebAssembly === 'undefined')
      throw Error('Linux needs WebAssembly. Enable it or open this lesson in a supported browser.');
    if (!globalThis.crypto?.subtle)
      throw Error('This browser cannot verify the runtime. Open the lesson in a secure browser context.');
    if (!prepared) return startGcc(context);
    stage('Checking access to the RC.4 base source…', 'starting');
    await checkBaseSource(el('source'), signal);
    stage('Checking the ' + info.label + ' source supplement…', 'starting');
    const extra = await fetch('./review/source-supplement.tar', {cache:'no-store', redirect:'error', signal});
    if (extra.status !== 200 || extra.headers.get('content-type')?.includes('text/html'))
      throw Error(info.label + ' source unavailable.');
    // GitHub Pages may compress this tar. Content-Length is then the compressed
    // size, so check the size of the body the browser decoded.
    const body = await extra.arrayBuffer();
    if (body.byteLength !== info.supplement.bytes) throw Error(info.label + ' source unavailable.');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== info.supplement.sha256) throw Error(info.label + ' source mismatch.');
    stage('Restoring Linux…', 'starting');
    const [runtime] = await Promise.all(
      ['start','eligibility','runtime','trial','loader','profile-data','ping','session','profiles']
        .map(name => import('../../linux/site/'+name+'.mjs')));
    signal.throwIfAborted();
    const guest = await runtime.launch(signal, context.crash, {
      prepared: true,
      notify: text => { if (el('compiler')) el('compiler').textContent = text; }
    });
    return {kind: 'prepared', guest};
  }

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
    environment.offer(start);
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
    // The runner took the offer only if it had to start Linux.
    environment.offer(null);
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
  // The header's Start starts Linux the way this lesson would, TinyCC included.
  environment.page = start;
  el('build').addEventListener('click', () => run(true));
  el('run').addEventListener('click', () => run(false));
  el('status').textContent = runner.worker && environment.current ? 'Linux is ready. Choose Build and run.' : 'Choose Build and run to start Linux.';
  if (el('compiler')) el('compiler').textContent = environment.current?.kind === 'gcc' ? 'GCC' : 'Stopped';
  controls();

  return {
    save() {
      localStorage.setItem(draft, code.value);
      if (prediction() || genuine) localStorage.setItem(work, JSON.stringify({prediction: prediction(), output: genuine}));
    },
    unmount() {
      mounted = false;
      if (environment.page === start) environment.page = null;
      // Leaving while Linux starts with GCC for this page's build drops only the
      // build: the start goes on, and the chapters' builds use it. A start of
      // the TinyCC snapshot is stopped, because the chapters need GCC. Leaving
      // during a build proper stops that build, and with it Linux, because the
      // runner cannot yet stop one build alone. Linux stays otherwise.
      const ours = runner.job?.client === client || runner.pending?.client === client;
      if (ours && running && runner.state === 'starting' && !el('prepared')?.checked) environment.drop(running.runId, running.settled);
      else runner.detach(client);
      runner.removeEventListener('change', changed);
    },
  };
}
