// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: start a pinned runtime through its own frame
// (runtime release contract, section 3, "Offline copies"; rules RRC-6 and
// RRC-7). The course never imports the runtime into its page. It loads
// frame.html from runtime_url in a same-origin frame, so the runtime's own
// worker sees every request the runtime makes, and sends commands over a
// MessagePort: {id, cmd, args} in, {id, ok, result} or {id, ok: false, code,
// error} out, and {id, progress: [done, total]} while a save runs. Events
// have no id: from v0.2.0-rc.2, {event: 'crash', code, error, detail} when
// Linux stops by itself.
//
// The frame is made once per document and never moved, hidden with
// display: none or removed. Moving or removing a frame unloads its document,
// and the runtime with it. A course that swaps lesson content in one document
// keeps the runtime across lessons (SE-8).

const TAG = /^[a-z0-9]+(?:-[a-z0-9]+)*-v\d+\.\d+\.\d+(?:-rc\.\d+)?$/;

// Plain words for every way the frame can fail. A message never carries a
// module address or a stack: the learner sees one of these sentences.
export const failureText = {
  'frame-load': 'Linux could not be loaded. Check your connection, then try again.',
  // The course pins a version that this shell refuses: only the course can fix it.
  outdated: 'Linux cannot start here, because this course needs an update. Trying again now will not help. ' +
    'Your code is kept. Please tell the people who run the course.',
  // A lesson with typed input on a runtime that has no commands for it.
  'no-typing': 'This program asks you to type, and this course uses a version of Linux that cannot do that. ' +
    'Trying again will not help. Your code is kept. Please tell the people who run the course.',
  'frame-origin': 'Linux could not be loaded: this page and its runtime are on different sites.',
  withdrawn: 'This version of Linux was withdrawn, so it cannot start. See Settings for why.',
  damaged: 'The Linux files on this device are damaged. Open Settings and save Linux again to repair them.',
  'not-hosted': 'This version of Linux is no longer offered for saving.',
  'needs-user-action': 'Saving needs a click: use Save for offline use in Settings.',
  'not-started': 'Linux is not running. Start it again.',
  stopped: 'That was stopped.',
  quota: 'Offline download stopped: not enough storage on this device. Free some space, then save again.',
  'no-answer': 'Linux did not answer in time. Try again.',
  unknown: 'Linux did not understand a request from this course. Reload the page to try again.',
  'bad-request': 'Linux did not understand a request from this course. Reload the page to try again.',
  'bad-version': 'Linux did not understand a request from this course. Reload the page to try again.',
  start: 'Linux could not start. Try again, or reload the page.',
  // From v0.2.0-rc.3 Linux starts without the browser's storage, and only a
  // save is refused, with this code. An older version cannot start either.
  'storage-blocked': 'Your browser blocks storage for this site, so Linux cannot be saved. It still works, but needs the ' +
    'network each time. To save it, allow cookies and site data for this site, then reload the page.',
  'start-blocked': 'Your browser blocks storage for this site, so Linux cannot start or be saved. ' +
    'Allow cookies and site data for this site, then reload the page.',
  // The frame did not load, so nothing says which of the two it was.
  'load-blocked': 'Linux could not be loaded. Check your connection, then try again. Your browser also blocks storage ' +
    'for this site, and some versions of Linux cannot start without it.',
  failed: 'Linux stopped unexpectedly. Start it again; your code is kept.',
  // Neither sentence starts with "Linux stopped": a course may say that first.
  'offline-missing': 'Linux needs a file that is not saved on this device, and the network could not be ' +
    'reached. Connect to the internet, then start Linux again; your code is kept.',
  // From v0.2.0-rc.3: a file came late, broke off or was not the right one,
  // while the device says it is online. These words are for a running Linux.
  network: 'Linux needs a file that did not arrive, so it had to stop. Check your connection, then start Linux ' +
    'again; your code is kept.',
};
// The same code from a start or a save.
export const networkText = {
  start: 'Linux could not start, because a file it needs did not arrive. Check your connection, then try again.',
  save: 'The save did not start, because the site did not answer. Check your connection, then save again. ' +
    'The files already here stay.',
};
// Which of the two was stopped. The rest says no more than failureText.
const stoppedText = {
  start: 'The start of Linux was stopped.',
  save: 'Saving stopped. Save again to finish; the files already here stay.',
};
const byCommand = {network: networkText, stopped: stoppedText};
// Codes of a frame that say no more than another one does.
const sameAs = new Map([['crash', 'failed']]);
// Whether the shell has words for a frame's code. The tests hold every code of
// the published frames against this.
export const knownCode = code => sameAs.has(code) || Object.hasOwn(failureText, code);

// Failures that reloading the page cannot fix. The runner does not offer its
// reload dialog for them (backends.mjs reads error.reload).
const noReload = new Set(['outdated', 'storage-blocked', 'start-blocked', 'withdrawn', 'damaged', 'offline-missing']);

// A file of an add-on set that is not on this device, offline (save rule 12).
// title: the set's title from the offline manifest, else its name.
export const setMissingText = title => `This needs the add-on "${title}", which is not saved on this ` +
  'device, and the network could not be reached. Connect to the internet, then start Linux again; your code is kept. ' +
  'Save the add-on in Settings to use it offline.';
const SET_NAME = /^[a-z][a-z0-9-]{0,31}$/;

// An Error for the learner: plain text, with the frame's code and detail kept
// for the course. Addresses and module names never reach the text. titles:
// {set name: title}, so an offline-missing failure that names an add-on set
// (detail.set, from v0.2.0-rc.2) says which one. cmd: the command that failed.
export function plainError(code, detail = null, titles = null, cmd = null) {
  const known = Object.hasOwn(failureText, code) ? code : 'failed';
  const set = known === 'offline-missing' && typeof detail?.set === 'string' && SET_NAME.test(detail.set) ? detail.set : null;
  const title = set && titles && Object.hasOwn(titles, set) && typeof titles[set] === 'string' ? titles[set] : set;
  const message = set ? setMissingText(title) : Object.hasOwn(byCommand, known) && Object.hasOwn(byCommand[known], cmd) ? byCommand[known][cmd] : failureText[known];
  return Object.assign(new Error(message), {code: known, detail, reload: !noReload.has(known)});
}

// The promise's result, or a plain "did not answer" failure after ms. The
// work behind the promise is not stopped: the frame has no command for that.
export function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(plainError('no-answer')), ms);
  })]).finally(() => clearTimeout(timer));
}

// Versions this shell must not be released with, and why. v0.2.0-rc.1 saves its
// files in name order, so a paused save would leave runtime files here with few
// of their notices. From v0.2.0-rc.2 the notices are saved first.
const refusedPins = new Map([['runtime-linux-v0.2.0-rc.1',
  'its paused save keeps runtime files without their notices. Pin v0.2.0-rc.2 or later']]);

// The runtime pin, runtime.json, as the course's deploy copies it to the site
// root. The runtime's address is this one setting, runtime_url; nothing else
// builds it (RRC-7). Returns the one runtime entry. A version in refusedPins
// does not start: any browser test of a course finds that before a release.
// allowRefused is for the shell's own tests of an older version.
export async function readRuntimePin(url, {fetcher = fetch, origin = globalThis.location?.origin, allowRefused = false} = {}) {
  let response;
  try {
    response = await fetcher(url, {cache: 'no-cache'});
  } catch {
    throw plainError('frame-load');
  }
  if (!response.ok) throw plainError('frame-load');
  const pin = checkPin(await response.json().catch(() => null), origin);
  if (!pin) throw plainError('frame-load', {reason: 'pin'});
  if (refusedPins.has(pin.tag) && !allowRefused) {
    console.error(`readRuntimePin: this shell does not run ${pin.tag}: ${refusedPins.get(pin.tag)}.`);
    throw plainError('outdated', {reason: 'pin-refused'});
  }
  return pin;
}

// The pin's one entry when it is well formed, else null.
export function checkPin(data, origin) {
  const runtimes = data?.runtimes;
  if (!Array.isArray(runtimes) || runtimes.length !== 1) return null;
  const pin = runtimes[0];
  if (!pin || typeof pin.runtime_url !== 'string' || typeof pin.tag !== 'string' || !TAG.test(pin.tag)) return null;
  let url;
  try { url = new URL(pin.runtime_url); } catch { return null; }
  const version = pin.tag.slice(pin.tag.lastIndexOf('-v') + 1);
  if (url.protocol !== 'https:' && !(url.hostname === '127.0.0.1' || url.hostname === 'localhost')) return null;
  if (url.search || url.hash || url.username || url.password || !url.pathname.endsWith('/' + version + '/')) return null;
  if (origin && url.origin !== origin) return null;
  return {...pin, version};
}

const opened = new WeakMap();

// The document's one runtime frame. runtimeUrl is runtime_url from the pin.
// Returns {url, frame, ready, call(cmd, args, progress), onEvent(listener),
// damaged}. ready fails at once when the frame's ready message names another
// version than the folder (the pin), and soon after the frame loads without
// sending one (frame.html missing), rather than at timeoutMs.
// onEvent(listener) hears the frame's events ({event: 'crash', ...}) and the
// shell's own {event: 'damaged'} when a reply says the saved copy is
// damaged; it returns a function that stops listening. damaged stays true
// from such a reply until a save completes. entry is what the site last said
// about this version, from a start or a status command, or null; a change
// comes as {event: 'site'}. retry() gives ready, with a new
// frame if the last one did not load or could not start Linux.
export function openRuntimeFrame(runtimeUrl, options = {}) {
  const doc = options.document ?? globalThis.document;
  const existing = opened.get(doc);
  if (existing) {
    if (existing.url !== runtimeUrl) throw new Error('A page runs one runtime version.');
    return existing;
  }
  const runtime = makeFrame(runtimeUrl, options);
  opened.set(doc, runtime);
  return runtime;
}

// That frame if the page has it already, or null. It loads nothing.
export const openedRuntimeFrame = (doc = globalThis.document) => opened.get(doc) ?? null;

// The entry of status.json that a start's verdict came from (judge() in the
// runtime's frame.mjs), or null when the start did not learn one.
export function entryOf(verdict) {
  if (typeof verdict?.state !== 'string' || verdict.state === 'unknown') return null;
  const {state, withdrawn = false, warn = false, notice = null, correction = null, source = null} = verdict;
  return withdrawn ? {state, withdrawn, notice} : warn ? {state, reason: notice, correction, source}
    : {state, superseded: state === 'retired'};
}

// another() opens the same runtime in a second hidden frame, only for a save,
// and close() ends it. The frame has no command that stops a save (rc.1 and
// rc.2), and Linux may be running in the first frame. Closing the second
// stops the save alone: each file was stored whole, so the next save reuses it.
function makeFrame(runtimeUrl, options) {
  const {document: doc = globalThis.document, window: win = globalThis.window,
    timeoutMs = 60000, loadGraceMs = 5000, title = 'Linux runtime', className = 'lab-runtime-frame'} = options;
  const origin = win.location.origin;
  const url = new URL(runtimeUrl, win.location.href);
  if (url.origin !== origin) throw plainError('frame-origin');
  const folder = url.pathname.split('/').at(-2);
  const expected = /^v\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(folder) ? folder : null;
  const newFrame = () => {
    const frame = doc.createElement('iframe');
    frame.className = className;
    frame.title = title;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('inert', '');
    // Rendered but invisible: some engines slow timers in frames they do not
    // render, so the frame is never display: none.
    Object.assign(frame.style, {position: 'fixed', width: '1px', height: '1px', border: '0', left: '0', bottom: '0',
      opacity: '0', pointerEvents: 'none'});
    return frame;
  };
  const replies = new Map(), listeners = new Set();
  let next = 1, starts = 0, port = null, closed = false, giveUp = null, frame, ready;
  // lost: the frame did not load. stale: Linux failed to start in it. A page
  // keeps a module that failed to load, so only a new frame can try again.
  let lost = false, stale = false;
  const emit = event => { for (const listener of [...listeners]) try { listener(event); } catch { /* A listener's own fault. */ } };
  const withdrawn = {state: 'retired', withdrawn: true, notice: null};
  const heard = entry => {
    if (!entry || JSON.stringify(entry) === JSON.stringify(runtime.entry)) return;
    runtime.entry = entry;
    emit({event: 'site'});
  };
  const connect = () => {
    frame?.remove();
    port?.close();
    port = null;
    lost = stale = false;
    const mine = frame = newFrame();
    let grace = null;
    ready = new Promise((resolve, reject) => {
      const fail = reason => {
        clearTimeout(timer);
        clearTimeout(grace);
        win.removeEventListener('message', waitReady);
        if (frame === mine) lost = true;
        reject(plainError('frame-load', {reason}));
      };
      const timer = setTimeout(() => fail('timeout'), timeoutMs);
      giveUp = () => fail('closed');
      // A frame that has loaded has run its module; if it said nothing, its
      // frame.html is missing or broken.
      frame.addEventListener?.('load', () => {
        if (!port && grace === null) grace = setTimeout(() => { if (!port) fail('no-ready'); }, loadGraceMs);
      });
      function waitReady(event) {
        if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.type !== 'runtime-frame-ready') return;
        if (expected && typeof event.data.version === 'string' && event.data.version !== expected) return fail('version');
        win.removeEventListener('message', waitReady);
        clearTimeout(grace);
        const channel = new MessageChannel();
        port = channel.port1;
        port.onmessage = ({data}) => {
          if (data?.id === undefined && typeof data?.event === 'string') {
            // Linux stopped by itself, unless a new start is already on its way.
            if (data.event === 'crash' && data.code === 'withdrawn') heard(entryOf(data.detail) ?? withdrawn);
            if (data.event === 'crash' && ![...replies.values()].some(({cmd}) => cmd === 'start')) runtime.inUse = false;
            return emit(data);
          }
          const waiting = replies.get(data?.id);
          if (!waiting) return;
          if (data.progress) return void waiting.progress?.(...data.progress);
          replies.delete(data.id);
          if (data.ok) waiting.resolve(data.result);
          else waiting.reject(plainError(data.code, {...(data.detail ?? {}), frameCode: data.code}, runtime.setTitles, waiting.cmd));
        };
        replies.set(0, {
          resolve: result => { clearTimeout(timer); runtime.isReady = true; resolve(result); },
          reject: error => { clearTimeout(timer); if (frame === mine) lost = true; reject(error); },
        });
        frame.contentWindow.postMessage({type: 'connect'}, origin, [channel.port2]);
      }
      win.addEventListener('message', waitReady);
    });
    ready.catch(() => {});
    frame.src = new URL('frame.html', url).href;
    doc.body.append(frame);
  };
  const runtime = {
    url: runtimeUrl,
    get frame() { return frame; },
    get ready() { return ready; },
    damaged: false,
    entry: null,
    isReady: false,
    // Linux was started in this frame, and since then neither stopped nor failed to start. A new frame in its
    // place (retry with force) would end that Linux.
    inUse: false,
    // {set name: title}, filled in by runtime-offline.mjs from the frame's
    // usage, so a failure can name the add-on it needs.
    setTitles: null,
    // ready, after a new try if the last one failed. Call it when the learner
    // tries again. A frame that works, or still has work to answer, is kept.
    // force: also in place of one whose work never ends; that work is refused.
    retry({force = false} = {}) {
      if (!closed && (force || lost || stale && !replies.size)) {
        const waiting = force ? [...replies.values()] : [];
        if (force) replies.clear();
        for (const {reject, cmd} of waiting) reject(plainError('stopped', null, null, cmd));
        runtime.isReady = runtime.inUse = false;
        connect();
      }
      return ready;
    },
    async call(cmd, args = {}, progress) {
      await ready;
      if (closed) throw plainError('stopped');
      const id = next++;
      if (cmd === 'start') { starts++; runtime.inUse = true; }
      // An answer that comes after a later start says nothing about that Linux.
      const start = starts;
      try {
        const result = await new Promise((resolve, reject) => {
          replies.set(id, {resolve, reject, progress, cmd});
          port.postMessage({id, cmd, args});
        });
        if (cmd === 'save' && result?.complete) runtime.damaged = false;
        if (cmd === 'stop' && start === starts) runtime.inUse = false;
        if (cmd === 'start') heard(entryOf(result?.status));
        if (cmd === 'status') heard(result?.entry);
        return result;
      } catch (error) {
        if (cmd === 'start' && start === starts) runtime.inUse = false;
        if (cmd === 'start' && ['failed', 'network'].includes(error.code)) stale = true;
        if (error.code === 'withdrawn') heard(entryOf(error.detail) ?? withdrawn);
        if (error.code === 'damaged' && !runtime.damaged) {
          runtime.damaged = true;
          emit({event: 'damaged'});
        }
        throw error;
      }
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // While on, no click on the page counts as a request in this frame. It
    // can only refuse more, never allow more. Gives whether that is certain.
    ignoreClicks(on) {
      try {
        const view = frame.contentWindow.navigator;
        if (!on) return delete view.userActivation;
        Object.defineProperty(view, 'userActivation', {configurable: true, value: {isActive: false, hasBeenActive: false}});
        return view.userActivation.isActive === false;
      } catch {
        return false;
      }
    },
    another() {
      const second = makeFrame(runtimeUrl, {...options, title: title + ' (saving)', className: 'lab-runtime-save-frame'});
      second.ready.catch(() => {});
      return second;
    },
    close() {
      if (closed) return;
      closed = true;
      runtime.isReady = false;
      giveUp();
      port?.close();
      frame.remove();
      const waiting = [...replies.values()];
      replies.clear();
      for (const {reject, cmd} of waiting) reject(plainError('stopped', null, null, cmd));
    },
  };
  connect();
  return runtime;
}

// What the frame can do, read from the shape of its hello reply. v0.2.0-rc.1
// reports none of these. From rc.2, hello carries keep (whether keeping as
// you go is on), sets ({name: every file saved}), kept ({files, bytes}) and
// tinycc ({command, libraries}, usable when start returns restored: true),
// and status carries memory: {guest, emulator}. There is no cancel command
// yet: Stop run stops Linux.
export function capabilities(hello) {
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const keep = typeof hello?.keep === 'boolean';
  const tinycc = plain(hello?.tinycc) && typeof hello.tinycc.command === 'string' &&
    typeof hello.tinycc.libraries === 'string' ? {command: hello.tinycc.command, libraries: hello.tinycc.libraries} : null;
  return {
    keep,
    sets: plain(hello?.sets),
    kept: plain(hello?.kept) && Number.isSafeInteger(hello.kept.files) && Number.isSafeInteger(hello.kept.bytes)
      ? {files: hello.kept.files, bytes: hello.kept.bytes} : null,
    tinycc,
    // The versions that report keep also report memory in status.
    memory: keep,
    // Whether the version names what it can do, as v0.2.0-rc.3 and later do.
    features: Array.isArray(hello?.features),
    // Typing into a running program: open, type, more, end, close and check.
    // runtime-linux has it from v0.2.0-rc.3.
    console: Array.isArray(hello?.features) && hello.features.includes('console'),
  };
}

// The emulator's memory in bytes from a status reply, else null.
export function statusMemory(status) {
  const bytes = status?.memory?.emulator;
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}

// Per frame, the end of a start that was stopped before it was over.
const endings = new WeakMap();
// Whether the browser refuses this site its storage. It then refuses the
// runtime's worker too. A runtime before v0.2.0-rc.3 cannot start then, and can
// give no reason of its own.
export function storageBlocked() {
  try { return globalThis.window !== undefined && !globalThis.localStorage; } catch { return true; }
}

// The failure to show for one that has no reason of its own, when the browser
// blocks storage. A runtime that needs storage cannot answer hello either; one
// that answers can start without it, so the cause is another.
export async function blockedError(error, frame = null) {
  if (!storageBlocked()) return error;
  if (error?.code === 'frame-load' && ['no-ready', 'timeout'].includes(error.detail?.reason)) return plainError('load-blocked', error.detail);
  if (error?.code !== 'failed' || !frame) return error;
  const answers = await within(frame.call('hello'), 5000).then(() => true, reason => reason?.code !== 'failed');
  return answers ? error : plainError('start-blocked', error.detail);
}

// A createMachine for machineBackend (backends.mjs) on a runtime frame.
// runtime: the object openRuntimeFrame returns, a promise of it, or a
//   function returning either, called at the first start (so a page loads
//   the frame only when the learner first builds).
// tasks: {name: async (guest, request, context, machine) => reply fields}.
//   A request names its task with request.task. guest.run(script, input)
//   resolves with {status, out, err, expired}. guest.console has the frame's
//   commands for a program that asks for input: open, type, more, end, close
//   and check (program-input.mjs shows the field). On a runtime without them,
//   each one ends the task with failureText['no-typing'], and Linux keeps
//   running. To say so before a build, read machine.capabilities.console.
// onStart(result, machine): optional; sees what start returned (restored,
//   saved, status), for example to show a status warning.
// Stop run, Stop startup, Free memory and the idle limit all terminate the
// port, which calls destroy: the frame's stop. The frame itself stays, so the
// next start restores again. A crash event while Linux runs reaches the
// runner through context.crash, in plain words.
//
// The learner may stop while Linux starts, and run again at once. v0.2.0-rc.1
// and rc.2 ignore a stop during a start, so its late stop would end the Linux
// of the new run. So stop is sent at once, for a runtime that can end a start,
// and again when that start has ended; the next start waits for both, and
// shows stoppingText meanwhile. A start that has not ended after stopWaitMs may
// never end, so a new frame takes its place.
export function frameMachine(runtime, tasks, {onStart, startText = 'Starting Linux…',
  stoppingText = 'Stopping the earlier start of Linux. Then it starts again for this run…', stopWaitMs = 60_000} = {}) {
  return function createMachine() {
    let starting = null, frame = null, stopped = false, running = false, memory = null, unlisten = null, measuring = false;
    // Ask for the emulator's memory without holding up a result: the frame's
    // status can wait on the network (rc.2 fetches status.json first, with no
    // time limit). One question at a time; a late answer updates the runner
    // through context.telemetry, and one after a stop is dropped.
    const measure = async context => {
      if (measuring) return;
      measuring = true;
      const status = await frame.call('status').catch(() => null);
      measuring = false;
      if (!running) return;
      memory = statusMemory(status);
      context.telemetry?.();
    };
    const machine = {
      restored: false,
      capabilities: capabilities(null),
      async boot(context) {
        context.stage(startText, 'starting');
        const load = async () => {
          try {
            frame ??= await (typeof runtime === 'function' ? runtime() : runtime);
            await (frame.retry?.() ?? frame.ready);
          } catch (error) {
            throw error?.code ? await blockedError(error) : plainError('frame-load');
          }
          context.signal.throwIfAborted();
        };
        await load();
        if (endings.has(frame)) {
          context.stage(stoppingText, 'starting', {waiting: true});
          while (endings.has(frame)) {
            try {
              await within(endings.get(frame), stopWaitMs);
            } catch {
              context.signal.throwIfAborted();
              endings.delete(frame);
              frame.retry?.({force: true});
            }
          }
          context.signal.throwIfAborted();
          context.stage(startText, 'starting');
          await load();
        }
        let started;
        try {
          started = await (starting = frame.call('start'));
        } catch (error) {
          const cause = error?.code ? await blockedError(error, frame) : null;
          throw cause && cause.code !== 'failed' ? cause : plainError('start', error?.detail);
        } finally {
          starting = null;
        }
        // Stopped meanwhile: destroy() sees to the Linux that has just started.
        if (stopped) {
          context.signal.throwIfAborted();
          throw plainError('not-started');
        }
        running = true;
        unlisten = frame.onEvent?.(event => {
          if (event?.event !== 'crash' || !running) return;
          running = false;
          unlisten?.();
          context.crash(plainError(event.code, {...(event.detail ?? {}), frameCode: event.code}, frame.setTitles));
        }) ?? null;
        if (context.signal.aborted) {
          await machine.destroy();
          context.signal.throwIfAborted();
        }
        machine.restored = started?.restored === true;
        const hello = await frame.call('hello').catch(() => null);
        machine.capabilities = capabilities(hello);
        onStart?.(started, machine);
      },
      async exec(request, context) {
        const task = Object.hasOwn(tasks, request?.task) ? tasks[request.task] : null;
        if (!task) throw new Error('Unknown course task.');
        const send = async (cmd, args) => {
          let result;
          try {
            result = await frame.call(cmd, args);
          } catch (error) {
            throw error?.code ? error : plainError('failed');
          }
          // Linux was stopped meanwhile. The page has been told, so a task must
          // not show it an answer that was still on its way.
          context.signal.throwIfAborted();
          return result;
        };
        const typing = cmd => async (args = {}) => {
          try {
            return await send(cmd, args);
          } catch (error) {
            // An older frame does not know the command.
            throw error.code === 'unknown' ? plainError('no-typing') : error;
          }
        };
        const guest = {
          run: (script, input = '') => send('run', {script: String(script), input: String(input)}),
          console: Object.fromEntries(['open', 'type', 'more', 'end', 'close', 'check'].map(cmd => [cmd, typing(cmd)])),
        };
        let result;
        try {
          result = await task(guest, request, context, machine);
        } catch (error) {
          // The course's fault, not Linux's: Linux stays for the other lessons.
          if (error?.code !== 'no-typing') throw error;
          return {error: error.message, programError: true};
        }
        if (machine.capabilities.memory) measure(context);
        return result;
      },
      async destroy() {
        stopped = true;
        unlisten?.();
        unlisten = null;
        if (starting) {
          const mine = frame, start = starting;
          const ending = (async () => {
            // A frame that can end a start answers stopped. An older one does
            // not, and gets a second stop once its start is over. No new start
            // is sent before that, so no stop can reach the wrong one.
            const told = within(mine.call('stop'), 10_000).catch(() => null);
            if (await start.then(() => true, () => false) && (await told)?.stopped !== true) {
              await within(mine.call('stop'), 10_000).catch(() => {});
            }
            if (endings.get(mine) === ending) endings.delete(mine);
          })();
          endings.set(mine, ending);
          return;
        }
        if (!running || !frame) return;
        running = false;
        await frame.call('stop').catch(() => {});
      },
      // Unavailable (null) until the frame reports the emulator's memory.
      memoryBytes() { return memory; },
    };
    return machine;
  };
}
