// An early start of Linux (issue 54): on a later visit, when the runtime's files
// are already on this device, Linux starts when a lesson opens and builds a tiny
// program. The emulator then knows the compiler's code before the learner's first
// build, which is the slow part of that build.
//
// Nothing here may cost a learner anything: no file is downloaded, no dialog
// opens, a failure stays quiet, and the learner's own build comes next, whatever
// happens to the tiny one. Without an early start the course works as it did: Linux starts on the
// first Build and run.
import { within } from './shell/runtime-frame.mjs';
import { chosenCompiler, COMPILER_FILE_KB, compilerCall, environment, runtime } from './machine.mjs';

// What a start and a build with GCC or TinyCC read, all kept by an earlier start.
export const START_FILES = ['offline-manifest.json', 'frame.html', 'frame.mjs', 'runtime.mjs', 'loader.mjs', 'profile-data.mjs',
  'session.mjs', 'guest.mjs', 'ping.mjs', 'console.mjs', 'console.c', 'c-dev.json', 'libv86.mjs', 'v86.wasm', 'seabios.bin',
  'vgabios.bin', 'prepared.gz'];
// One Linux needs 256 MB, so only one tab at a time starts early.
export const LOCK = 'c-foundry:linux';
export const LOW_BATTERY = 0.2;
// How long the learner's build waits for the end of the tiny one. After that Linux
// starts again for it.
export const WAIT_MS = 150_000;
// Its own folder, never a lesson's, with no text of the learner's. It is gone at the
// end, or with this Linux when the learner's build ended the tiny one.
const FOLDER = '/tmp/c-foundry-early';
const TINY = '#include <stdio.h>\n\nint main(void) {\n    printf("Ready\\n");\n    return 0;\n}\n';
export const tinyBuild = compiler => 'mkdir -p ' + FOLDER + ' && cd ' + FOLDER + ' || exit 1\n' +
  'cat > main.c && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; ' + compilerCall(compiler) + ') && ./next\n' +
  'cd /tmp && rm -rf ' + FOLDER;

export const messages = {
  starting: 'Linux is starting early, so that your first build is faster. The files of Linux were kept from an earlier visit.',
  building: 'Linux is ready. In the background, Linux builds a tiny program of its own, so that your first build is faster. You can choose Build and run now.',
  waiting: 'Linux ends its own tiny program first. Then Linux builds yours.',
  again: 'Linux starts again for your build…',
};

// Whether the browser asks to save data, or tells of a low battery. A browser that
// tells neither does not stop the early start.
export async function spare(browser = navigator, media = matchMedia) {
  if (browser.connection?.saveData || media('(prefers-reduced-data: reduce)').matches) return false;
  const battery = await browser.getBattery?.().catch(() => null);
  return !battery || battery.charging || battery.level > LOW_BATTERY;
}

// The version's own cache, or null if a start would need the network. Without the
// runtime's worker the frame reads nothing from the cache.
export async function savedFiles(url, storage = caches, workers = navigator.serviceWorker) {
  const worker = await workers?.getRegistration(url);
  if (!worker?.active || worker.scope !== url) return null;
  const name = 'runtime ' + url;
  if (!await storage.has(name)) return null;
  const cache = await storage.open(name);
  const found = await Promise.all(START_FILES.map(file => cache.match(new URL(file, url).href)));
  return found.every(Boolean) ? cache : null;
}

// pin(): the runtime's pin. introduced(): whether the learner has closed the
// introduction with the safety warnings; before that, no Linux starts unasked.
// report(event, detail) hears what the early start does, for a test copy.
export function mountEarlyStart({runner, pin, introduced, report = () => {}}) {
  // waiting, then starting, building and done, or off for the rest of this visit.
  let phase = 'waiting', begun = false, lifted = false, build = null, freeLock = null, restoreFetch = null, booted = 0;
  const idle = runner.reason;
  const to = (next, detail) => { phase = next; report(next, detail); };
  const say = words => { runner.reason = words; runner.notify(); };
  const end = next => {
    to(next);
    build = null;
  };
  // The learner has asked for Linux, so from now on it may download what it needs.
  const lift = () => {
    lifted = true;
    restoreFetch?.();
    restoreFetch = null;
    announce(true);
  };
  // A screen reader hears of Linux from the header only after the learner asked for
  // Linux. The header's button has the state in its name all the time.
  const announce = on => {
    const status = document.querySelector('#code-runner-summary');
    if (on) status?.removeAttribute('aria-live');
    else status?.setAttribute('aria-live', 'off');
  };
  // It ends as if it had never begun. The guard stays until the learner asks for Linux.
  const giveUp = () => {
    if (!begun || lifted || phase === 'off') return false;
    end('off');
    runner.release(idle);
    return true;
  };
  // While nobody asked for Linux, the frame gets its files from the cache alone. The
  // status file is outside the version's folder: it says whether this version may
  // still run, and it is always read. A save in Settings is the learner's request.
  const guard = (frame, url, cache) => {
    const view = frame.contentWindow, real = view.fetch;
    view.fetch = async (request, options) => {
      const address = new URL(request?.url ?? request, url).href;
      const headers = new Headers(options?.headers ?? request?.headers);
      if (lifted || !address.startsWith(url) || headers.has('x-runtime-save')) return real.call(view, request, options);
      // `reload` is a second try: the kept file was not the right one.
      const kept = (options?.cache ?? request?.cache) === 'reload' ? null : await cache.match(address);
      if (kept) return kept;
      report('refused', address.slice(url.length));
      giveUp();
      throw new TypeError('Not on this device.');
    };
    restoreFetch = () => { view.fetch = real; };
  };

  async function tiny() {
    const frame = await runtime();
    if (phase !== 'starting') return;
    to('building');
    say(messages.building);
    const run = build = frame.call('run', {script: tinyBuild(chosenCompiler()), input: TINY}).catch(() => {});
    await run;
    if (build !== run) return;
    end('done');
    if (runner.state === 'ready' && runner.reason === messages.building) say(runner.messages.prepared());
  }

  environment.early = {
    // A start or a Linux that failed. True if nobody had asked for it, so nothing is said.
    fail: giveUp,
    // The learner's build is next. The tiny one is told to end. A slow computer may need
    // long for that, and then it is waited for. If it takes too long, Linux starts again
    // for the learner's build, and this gives what the start said.
    async giveWay({stage}) {
      lift();
      if (!build) return null;
      report('waited');
      // The time limit of the learner's build starts after this.
      stage(messages.waiting, 'compiling', {waiting: true});
      const run = build, frame = await runtime();
      // Both, so that no late interrupt can reach the learner's build.
      const ended = Promise.all([run, frame.call('interrupt').catch(() => {})]);
      let timer;
      const late = new Promise(resolve => { timer = setTimeout(resolve, WAIT_MS, true); });
      const again = await Promise.race([ended.then(() => false), late]);
      clearTimeout(timer);
      if (!again) return null;
      end('restarted');
      stage(messages.again, 'starting', {waiting: true});
      await within(frame.call('stop'), 10_000).catch(() => frame.retry({force: true}));
      return frame.call('start');
    },
  };

  runner.addEventListener('change', () => {
    if (phase === 'starting') {
      if (runner.pending) lift();
      if (runner.state === 'starting' && !runner.reason && !lifted) return say(messages.starting);
      // The start has ended, and no build of the learner's waits for it.
      if (runner.state === 'ready' && runner.outcome === 'prepared' && !lifted) tiny();
      else if (runner.state === 'ready') end('done');
      else if (runner.state === 'stopped') {
        end('off');
        // It ran out of time. The runner writes its reason after this event.
        if (runner.failed && !lifted) queueMicrotask(() => { if (!runner.worker) runner.release(idle); });
      }
    } else if (phase === 'building' && runner.state === 'stopped') end('off');
    // The learner used Linux without it, or stopped it: no early start in this visit.
    else if (phase === 'waiting' && runner.worker) to('off');
    if (runner.boots !== booted && runner.worker && !freeLock) {
      booted = runner.boots;
      if (begun) lift();
      // A Linux that the learner started counts too, and never waits for a lock.
      hold({mode: 'shared'});
    }
    if (!runner.worker) { freeLock?.(); freeLock = null; }
  });

  // Holds the lock until Linux stops. Gives whether it was free, if asked.
  function hold(options) {
    if (!navigator.locks) return Promise.resolve(null);
    return new Promise(resolve => {
      let done;
      const over = new Promise(free => { done = free; });
      const waiting = new AbortController();
      const free = () => { done(); waiting.abort(); };
      if (!options.ifAvailable) freeLock = free;
      navigator.locks.request(LOCK, options.ifAvailable ? options : {...options, signal: waiting.signal}, lock => {
        if (!lock) return resolve(null);
        resolve(free);
        return over;
      }).catch(() => resolve(null));
    });
  }

  // Called when a lesson opens. At most one early start in a visit.
  let asked = false;
  return async function lessonOpened() {
    const can = () => phase === 'waiting' && !runner.worker && document.visibilityState === 'visible';
    if (asked || !can() || !navigator.locks || !globalThis.caches || !introduced()) return;
    asked = true;
    let free = null;
    try {
      if (!await spare()) return report('spared');
      const url = new URL((await pin()).runtime_url).href;
      const cache = await savedFiles(url);
      if (!cache) return report('not-saved');
      free = await hold({ifAvailable: true});
      if (!free) return report('other-tab');
      if (!can()) return;
      const opened = await runtime();
      await opened.ready;
      if (!can() || !opened.frame.contentWindow.navigator.serviceWorker.controller) return;
      guard(opened.frame, url, cache);
      freeLock = free;
      free = null;
      booted = runner.boots + 1;
      begun = true;
      announce(false);
      to('starting');
      runner.start();
    } catch { /* Linux starts on Build and run, as without this. */ } finally { free?.(); }
  };
}
