import { connect } from '../../linux/guest.mjs';

const el = id => document.getElementById(id);
const code = el('code');
const draft = 'c-foundry:first-program:1';
const saving = 'Draft saved in this browser. Reset example clears it.';
const unavailable = 'Browser storage unavailable. Copy your code before leaving.';
let session;

try {
  const saved = localStorage.getItem(draft);
  if (saved !== null) code.value = saved;
  el('storage').textContent = saved === null ? 'Edits are saved in this browser.' : saving;
} catch {
  el('storage').textContent = unavailable;
}

function controls(busy) {
  code.readOnly = busy;
  el('build').disabled = busy;
  el('run').disabled = busy || !session?.compiled;
  el('stop').disabled = !session;
}

function stop(message) {
  const old = session;
  session = undefined;
  clearTimeout(old?.timer);
  old?.controller.abort();
  old?.guest?.close();
  controls(false);
  el('status').textContent = message;
}

function fail(owner, error) {
  if (owner !== session) return;
  stop('Linux stopped. Your text is still here. Choose Build and run to retry.');
  el('output').textContent = error.message;
}

async function start(owner) {
  const {signal} = owner.controller;
  el('status').textContent = 'Checking access to the matching runtime source…';
  if (location.origin !== 'https://snowch-labs.github.io' && location.hostname !== '127.0.0.1')
    throw Error('Runtime source unavailable on this host.');
  const source = await fetch(el('source').href,
    {method:'HEAD', cache:'no-store', redirect:'error', signal});
  if (source.status !== 200 || source.headers.get('content-length') !== '790303732' ||
      source.headers.get('content-type')?.includes('text/html'))
    throw Error('Runtime source unavailable.');
  el('status').textContent = 'Starting Linux and preparing GCC…';
  const {bootProfile} = await import('../../linux/site/profiles.mjs');
  signal.throwIfAborted();
  const vm = await bootProfile('c-dev', './linux/site/', error => fail(owner, error), {signal});
  signal.throwIfAborted();
  owner.guest = connect(vm);
  await Promise.all([owner.guest.ready, vm.prepareCompiler()]);
  signal.throwIfAborted();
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
        el('output').textContent = result.err || 'Build failed.';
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
    el('output').textContent = (warnings + result.out + result.err).trimEnd() || '(no output)';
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
  stop('Example restored. Build it to start again.');
  code.value = code.defaultValue;
  el("output").textContent = "Waiting for your first build.";
  el('feedback').textContent = '';
  document.querySelectorAll('input[name=prediction]').forEach(input => input.checked = false);
  try {
    localStorage.removeItem(draft);
    el('storage').textContent = 'Draft cleared.';
  } catch {
    el('storage').textContent = 'Could not clear browser storage. An older draft may return.';
  }
  code.focus();
};
el('stop').onclick = () => {
  stop('Linux stopped. Build again to create a new executable.');
  el('build').focus();
};
el('build').onclick = () => run(true);
el('run').onclick = () => run(false);
addEventListener('pagehide', () => stop('Build again to start Linux.'));
stop('Choose Build and run to start Linux.');
