import { connect } from '../../linux/guest.mjs';
import { releaseLoader } from './release-loader.mjs';
import { bootGcc, checkBaseSource } from '../base-runtime.mjs';

const el = id => document.getElementById(id);
const code = el('code');
const draft = 'c-foundry:first-program:1';
// The prediction and the last output, kept beside the draft under the same prefix.
const work = draft + ':work';
const saving = 'Draft saved in this browser. Reset example clears it.';
const unavailable = 'Browser storage unavailable. Copy your code before leaving.';
const waiting = 'Waiting for your first build.';
let session;
// The last output that came from the learner's code, not from a failure to start Linux.
let genuine;

// A release adds linux/release.mjs. Without it (a 404) the lesson uses GCC
// only, as on RC.4. The first Build checks once more after a 404. Any other
// failure is shown by the next Build, which retries.
const release = releaseLoader(new URL('../../linux/release.mjs', import.meta.url));
release().then(info => info && show(info)).catch(() => {});

function show(info) {
  // A browser may keep an older copy of this page without the release
  // controls and notices. Only the GCC lesson can run on it.
  if (['prepared', 'compiler', 'release-source', 'release-page'].some(id => !el(id)))
    throw Error('This page is out of date. Reload the page.');
  const shared = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
  for (const node of document.querySelectorAll('.release-label')) node.textContent = info.label;
  el('release-source').href = shared + 'download/' + encodeURIComponent(info.tag) + '/' +
    encodeURIComponent(info.source);
  el('release-page').href = shared + 'tag/' + encodeURIComponent(info.tag);
  for (const node of document.querySelectorAll('[data-plain]')) node.hidden = true;
  for (const node of document.querySelectorAll('[data-release]')) node.hidden = false;
  return info;
}

const prediction = () => document.querySelector('input[name=prediction]:checked')?.value ?? '';

// Marks the output as older than the current session. An older cached copy of
// this page has no note, so only the output's style changes there.
function earlier(message) {
  const note = el('earlier');
  if (note) {
    note.hidden = !message;
    note.textContent = message;
  }
  el('output').classList.toggle('earlier', Boolean(message));
}
const stopped = () => { if (genuine) earlier('Linux has stopped since this output. Choose Build and run to update it.'); };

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

function showResult(text, source) {
  el('output').textContent = text;
  genuine = {text, source};
  earlier('');
  keep();
}

try {
  const saved = localStorage.getItem(draft);
  if (saved !== null) code.value = saved;
  const state = JSON.parse(localStorage.getItem(work) ?? '{}');
  for (const input of document.querySelectorAll('input[name=prediction]'))
    input.checked = input.value === state?.prediction;
  // The program that made this output is gone, so it is marked as earlier.
  if (typeof state?.output?.text === 'string') {
    genuine = {text: state.output.text, source: String(state.output.source ?? '')};
    el('output').textContent = genuine.text;
    earlier('This output is from an earlier visit. Choose Build and run to update it.');
  }
  el('storage').textContent = saved === null && !state?.prediction && !genuine ? 'Edits are saved in this browser.' : saving;
} catch {
  el('storage').textContent = unavailable;
}

function controls(busy) {
  code.readOnly = busy;
  if (el('prepared')) el('prepared').disabled = Boolean(session);
  el('build').disabled = busy;
  el('run').disabled = busy || !session?.compiled;
  el('stop').disabled = !session;
}

function stop(message) {
  const old = session;
  session = undefined;
  if (el('compiler')) el('compiler').textContent = 'Stopped';
  clearTimeout(old?.timer);
  old?.controller.abort();
  old?.guest?.close();
  controls(false);
  el('status').textContent = message;
}

function fail(owner, error) {
  if (owner !== session) return;
  // A failure to start or reach Linux never replaces the last real output.
  if (!genuine) {
    stop('Linux stopped. Your text is still here. Choose Build and run to retry.');
    el('output').textContent = error.message;
    return;
  }
  const reason = String(error.message || 'Linux did not respond.').trim();
  stop('Linux stopped. ' + reason + (/[.!?]$/.test(reason) ? '' : '.') +
    ' Your text and output are still here. Choose Build and run to retry.');
  stopped();
}

async function start(owner) {
  el('status').textContent = 'Checking for release details…';
  const info = await release({recheck: true});
  if (info) show(info);
  owner.controller.signal.throwIfAborted();
  return info ? startRelease(owner, info) : startGcc(owner);
}

async function startGcc(owner) {
  const {signal} = owner.controller;
  el('status').textContent = 'Checking access to the matching runtime source…';
  await checkBaseSource(el('source'), signal);
  el('status').textContent = 'Starting Linux and preparing GCC…';
  const vm = await bootGcc('./linux/site/', error => fail(owner, error), signal);
  signal.throwIfAborted();
  owner.guest = connect(vm);
  await Promise.all([owner.guest.ready, vm.prepareCompiler()]);
  signal.throwIfAborted();
}

// The release guest can restore a clean snapshot with TinyCC. GCC is the default.
async function startRelease(owner, info) {
  const {signal} = owner.controller;
  const local = location.hostname === '127.0.0.1';
  if ((!local && location.origin !== 'https://snowch-labs.github.io') ||
      !['/c-foundry/', '/c-foundry/index.html'].includes(location.pathname))
    throw Error('Open C Foundry on its approved site or use the offline preview.');
  if (typeof WebAssembly === 'undefined')
    throw Error('Linux needs WebAssembly. Enable it or open this lesson in a supported browser.');
  if (!globalThis.crypto?.subtle)
    throw Error('This browser cannot verify the runtime. Open the lesson in a secure browser context.');
  el('status').textContent = 'Checking access to the RC.4 base source…';
  await checkBaseSource(el('source'), signal);
  const prepared = el('prepared').checked;
  if (prepared) {
    el('status').textContent = 'Checking the ' + info.label + ' source supplement…';
    const extra = await fetch('./review/source-supplement.tar', {cache:'no-store', redirect:'error',signal});
    if (extra.status !== 200 || extra.headers.get('content-type')?.includes('text/html'))
      throw Error(info.label + ' source unavailable.');
    // GitHub Pages may compress this tar. Content-Length is then the compressed
    // size, so check the size of the body the browser decoded.
    const body = await extra.arrayBuffer();
    if (body.byteLength !== info.supplement.bytes) throw Error(info.label + ' source unavailable.');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== info.supplement.sha256) throw Error(info.label + ' source mismatch.');
  }
  el('status').textContent = prepared ? 'Restoring Linux…' : 'Starting Linux…';
  const [runtime] = await Promise.all(
    ['start','eligibility','runtime','trial','loader','profile-data','ping','session','profiles']
      .map(name => import('../../linux/site/'+name+'.mjs')));
  signal.throwIfAborted();
  const guest = await runtime.launch(signal, error => fail(owner,error), {
    prepared,
    notify: text => { if (owner === session) el('compiler').textContent = text; }
  });
  if (signal.aborted) {
    await guest.close();
    signal.throwIfAborted();
  }
  owner.guest = guest;
}

// Keep source on stdin. Only a successful compilation replaces the executable.
const compile = [
  'mkdir -p /tmp/compass && cd /tmp/compass || exit 1',
  'cat > main.c && gcc -std=c17 -Wall -Wextra main.c -o next && mv -f next compass'
].join('\n');
async function run(build) {
  if (el(build ? 'build' : 'run').disabled) return;
  const owner = session ??= {controller:new AbortController()};
  const text = code.value;
  const predicted = document.querySelector('input[name=prediction]:checked')?.value;
  el('feedback').textContent = '';
  controls(true);
  owner.timer = setTimeout(() => fail(owner, Error('Time limit reached.')), 360000);
  try {
    if (!owner.guest) await start(owner);
    if (session !== owner) return;
    let warnings = '';
    if (build) {
      el('status').textContent = 'Compiling main.c…';
      const result = await owner.guest.run(compile, text+'\n');
      if (session !== owner) return;
      if (result.expired) throw Error('Compilation timed out.');
      if (result.status) {
        showResult(result.err || 'Build failed.', text);
        el('status').textContent = owner.compiled ? 'Build failed. Last build is unchanged.' : 'Fix the error and rebuild.';
        return;
      }
      warnings = result.err;
      owner.compiled = true;
      owner.source = text;
    }
    el('status').textContent = 'Running compass…';
    const result = await owner.guest.run('cd /tmp/compass && ./compass');
    if (session !== owner) return;
    if (result.expired) throw Error('Program timed out.');
    showResult((warnings + result.out + result.err).trimEnd() || '(no output)', owner.source);
    el('status').textContent = result.status ? 'Program exited with status '+result.status :
      build ? 'Built and ran the current source.' : 'Ran the last successful build.';
    if (!build && predicted && !result.status) {
      const match = result.out.trim() === predicted;
      el('feedback').textContent = (match ? 'Correct. ' : 'Compare your prediction with the output. ') +
        (owner.source === text ? 'Edit the message before running the last build again.' :
          'The executable still uses the earlier source. Rebuild to see your edits.');
    }
  } catch (error) {
    fail(owner, error);
  } finally {
    clearTimeout(owner.timer);
    if (session === owner) {
      controls(false);
      el(build ? 'build' : 'run').focus({preventScroll:true});
    }
  }
}

code.oninput = () => {
  el('feedback').textContent = '';
  if (session?.compiled)
    el('status').textContent = session.source === code.value ? 'Source matches the last build.' : 'Source edited. Last build is unchanged.';
  try {
    localStorage.setItem(draft, code.value);
    el('storage').textContent = saving;
  } catch {
    el('storage').textContent = unavailable;
  }
};
el('reset').onclick = () => {
  if ((code.value !== code.defaultValue || prediction() || genuine) &&
      !confirm('Reset the example and clear its saved draft?')) return;
  stop('Example restored. Build it to start again.');
  code.value = code.defaultValue;
  genuine = undefined;
  el('output').textContent = waiting;
  earlier('');
  el('feedback').textContent = '';
  document.querySelectorAll('input[name=prediction]').forEach(input => input.checked = false);
  try {
    localStorage.removeItem(draft);
    localStorage.removeItem(work);
    el('storage').textContent = 'Draft cleared.';
  } catch {
    el('storage').textContent = 'Could not clear browser storage. An older draft may return.';
  }
  code.focus();
};
el('stop').onclick = () => {
  stop('Linux stopped. Build again to create a new executable.');
  stopped();
  el('build').focus();
};
for (const input of document.querySelectorAll('input[name=prediction]')) input.addEventListener('change', keep);
el('build').onclick = () => run(true);
el('run').onclick = () => run(false);
addEventListener('pagehide', () => {
  stop('Build again to start Linux.');
  stopped();
});
stop('Choose Build and run to start Linux.');
