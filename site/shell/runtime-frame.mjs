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
  'frame-load': 'Linux could not be loaded. Check your connection, then reload the page to try again.',
  'frame-origin': 'Linux could not be loaded: this page and its runtime are on different sites.',
  withdrawn: 'This version of Linux was withdrawn, so it cannot start. See App status for why.',
  damaged: 'The saved copy of Linux is damaged. Open App status and save it again to repair it.',
  'not-hosted': 'This version of Linux is no longer offered for saving.',
  'needs-user-action': 'Saving needs a click: use Save for offline use in App status.',
  'not-started': 'Linux is not running. Start it again.',
  quota: 'This device has no room for the saved copy. Free some space, then save again.',
  unknown: 'Linux did not understand a request from this course. Reload the page to try again.',
  start: 'Linux could not start. Reload the page to try again.',
  failed: 'Linux stopped unexpectedly. Start it again; your code is kept.',
  'offline-missing': 'Linux stopped: it needs a file that is not saved on this device, and the network could not be ' +
    'reached. Connect to the internet, then start Linux again; your code is kept.',
};

// Failures that reloading the page cannot fix. The runner does not offer its
// reload dialog for them (backends.mjs reads error.reload).
const noReload = new Set(['withdrawn', 'damaged', 'offline-missing']);

// An Error for the learner: plain text, with the frame's code and detail kept
// for the course. Addresses and module names never reach the text.
export function plainError(code, detail = null) {
  const known = Object.hasOwn(failureText, code) ? code : 'failed';
  return Object.assign(new Error(failureText[known]), {code: known, detail, reload: !noReload.has(known)});
}

// The runtime pin, runtime.json, as the course's deploy copies it to the site
// root. The runtime's address is this one setting, runtime_url; nothing else
// builds it (RRC-7). Returns the one runtime entry.
export async function readRuntimePin(url, {fetcher = fetch, origin = globalThis.location?.origin} = {}) {
  let response;
  try {
    response = await fetcher(url, {cache: 'no-cache'});
  } catch {
    throw plainError('frame-load');
  }
  if (!response.ok) throw plainError('frame-load');
  const pin = checkPin(await response.json().catch(() => null), origin);
  if (!pin) throw plainError('frame-load', {reason: 'pin'});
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
// from such a reply until a save completes.
export function openRuntimeFrame(runtimeUrl, {document: doc = globalThis.document, window: win = globalThis.window,
  timeoutMs = 60000, loadGraceMs = 5000, title = 'Linux runtime'} = {}) {
  const existing = opened.get(doc);
  if (existing) {
    if (existing.url !== runtimeUrl) throw new Error('A page runs one runtime version.');
    return existing;
  }
  const origin = win.location.origin;
  const url = new URL(runtimeUrl, win.location.href);
  if (url.origin !== origin) throw plainError('frame-origin');
  const folder = url.pathname.split('/').at(-2);
  const expected = /^v\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(folder) ? folder : null;
  const frame = doc.createElement('iframe');
  frame.className = 'lab-runtime-frame';
  frame.title = title;
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('inert', '');
  // Rendered but invisible: some engines slow timers in frames they do not
  // render, so the frame is never display: none.
  Object.assign(frame.style, {position: 'fixed', width: '1px', height: '1px', border: '0', left: '0', bottom: '0',
    opacity: '0', pointerEvents: 'none'});
  const replies = new Map(), listeners = new Set();
  let next = 1, port = null, grace = null;
  const emit = event => { for (const listener of [...listeners]) try { listener(event); } catch { /* A listener's own fault. */ } };
  const ready = new Promise((resolve, reject) => {
    const fail = reason => {
      clearTimeout(timer);
      clearTimeout(grace);
      win.removeEventListener('message', waitReady);
      reject(plainError('frame-load', {reason}));
    };
    const timer = setTimeout(() => fail('timeout'), timeoutMs);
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
        if (data?.id === undefined && typeof data?.event === 'string') return emit(data);
        const waiting = replies.get(data?.id);
        if (!waiting) return;
        if (data.progress) return void waiting.progress?.(...data.progress);
        replies.delete(data.id);
        if (data.ok) waiting.resolve(data.result);
        else waiting.reject(plainError(data.code, {...(data.detail ?? {}), frameCode: data.code}));
      };
      replies.set(0, {
        resolve: result => { clearTimeout(timer); resolve(result); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      frame.contentWindow.postMessage({type: 'connect'}, origin, [channel.port2]);
    }
    win.addEventListener('message', waitReady);
  });
  frame.src = new URL('frame.html', url).href;
  doc.body.append(frame);
  const runtime = {
    url: runtimeUrl,
    frame,
    ready,
    damaged: false,
    async call(cmd, args = {}, progress) {
      await ready;
      const id = next++;
      try {
        const result = await new Promise((resolve, reject) => {
          replies.set(id, {resolve, reject, progress});
          port.postMessage({id, cmd, args});
        });
        if (cmd === 'save' && result?.complete) runtime.damaged = false;
        return result;
      } catch (error) {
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
  };
  opened.set(doc, runtime);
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
    // Typing into a running program (open, type, more, end, close and check).
    console: hello?.console === true,
  };
}

// The emulator's memory in bytes from a status reply, else null.
export function statusMemory(status) {
  const bytes = status?.memory?.emulator;
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}

// A createMachine for machineBackend (backends.mjs) on a runtime frame.
// runtime: the object openRuntimeFrame returns, a promise of it, or a
//   function returning either, called at the first start (so a page loads
//   the frame only when the learner first builds).
// tasks: {name: async (guest, request, context, machine) => reply fields}.
//   A request names its task with request.task. guest.run(script, input)
//   resolves with {status, out, err, expired}. When capabilities.console is
//   true, guest.console has open, type, more, end, close and check, the
//   frame's commands for a program that asks for input (program-input.mjs).
// onStart(result, machine): optional; sees what start returned (restored,
//   saved, status), for example to show a status warning.
// Stop run, Stop startup, Free memory and the idle limit all terminate the
// port, which calls destroy: the frame's stop. The frame itself stays, so the
// next start restores again. A crash event while Linux runs reaches the
// runner through context.crash, in plain words.
export function frameMachine(runtime, tasks, {onStart, startText = 'Starting Linux…'} = {}) {
  return function createMachine() {
    let frame = null, stopped = false, running = false, memory = null, unlisten = null, measuring = false;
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
        try {
          frame = await (typeof runtime === 'function' ? runtime() : runtime);
          await frame.ready;
        } catch (error) {
          throw error?.code ? error : plainError('frame-load');
        }
        context.signal.throwIfAborted();
        let started;
        try {
          started = await frame.call('start');
        } catch (error) {
          throw error?.code && error.code !== 'failed' ? error : plainError('start', error?.detail);
        }
        running = true;
        unlisten = frame.onEvent?.(event => {
          if (event?.event !== 'crash' || !running) return;
          running = false;
          unlisten?.();
          context.crash(plainError(event.code, {...(event.detail ?? {}), frameCode: event.code}));
        }) ?? null;
        if (stopped || context.signal.aborted) {
          await machine.destroy();
          context.signal.throwIfAborted();
          throw plainError('not-started');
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
          try {
            return await frame.call(cmd, args);
          } catch (error) {
            throw error?.code ? error : plainError('failed');
          }
        };
        const guest = {
          run: (script, input = '') => send('run', {script: String(script), input: String(input)}),
          console: machine.capabilities.console ? Object.fromEntries(['open', 'type', 'more', 'end', 'close', 'check']
            .map(cmd => [cmd, (args = {}) => send(cmd, args)])) : null,
        };
        const result = await task(guest, request, context, machine);
        if (machine.capabilities.memory) measure(context);
        return result;
      },
      async destroy() {
        stopped = true;
        unlisten?.();
        unlisten = null;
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
