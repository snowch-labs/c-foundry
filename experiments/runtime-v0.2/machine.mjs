// SPIKE: site/machine.mjs on the pinned runtime-linux release, through its
// frame. The spike server serves this file in place of site/machine.mjs;
// nothing on main imports it. The shell's interface (boot, exec, destroy,
// memoryBytes) and the course tasks are unchanged. What changes:
//
// - Linux starts in the runtime's frame (frame-client.mjs), never in this
//   page. The frame restores the release's warm GCC snapshot, or boots
//   normally when the snapshot is refused. A normal boot has GCC only.
// - The page no longer checks the shared base source with a HEAD request.
//   Source availability is the runtime's weekly check and status.json,
//   which the frame reads before it starts a saved copy, and the course's
//   own checks on every pull request, deploy and week.
// - The learner chooses the compiler: GCC by default, TinyCC on request.
import { runtimeFrame, readPin } from './frame-client.mjs';
import { COMPILER_FILE_KB, compareOutput } from './chapters/messages.mjs';

const ROOT = new URL('./', import.meta.url);
export const COMPILER_KEY = 'c-foundry:compiler';

// The runtime's TinyCC call, from the `tinycc` export of runtime.mjs at the
// pinned commit. The course cannot import runtime.mjs into its page (the
// contract), so it carries the string, and the course check compares it
// with the pinned runtime.mjs bytes.
const LIB = '/usr/lib/x86_64-linux-gnu';
export const TINYCC = Object.freeze({
  command: '/tmp/tiny/tcc -B/tmp/tiny -Wall -nostdlib -nostdinc -I/tmp/tiny/include ' +
    '-I/usr/include/x86_64-linux-gnu -I/usr/include ' + LIB + '/crt1.o ' + LIB + '/crti.o',
  libraries: ' -lc /tmp/tiny/libtcc1.a ' + LIB + '/crtn.o',
});

// For the spike's measurements only.
export const timings = globalThis.__runtimeSpike = {starts: [], builds: []};

export function chosenCompiler() {
  try {
    return localStorage.getItem(COMPILER_KEY) === 'tinycc' ? 'tinycc' : 'gcc';
  } catch {
    return 'gcc';
  }
}

export const environment = {
  current: null,
  offered: null,
  page: null,
  offer(plan) { this.offered = plan; },
  cancelled: new Set(),
  draining: null,
  drop(runId, settled) {
    this.cancelled.add(runId);
    const wait = this.draining = settled.finally(() => {
      if (this.draining === wait) this.draining = null;
    });
  },
  take() {
    const plan = this.offered ?? this.page;
    this.offered = null;
    return plan;
  },
};

let pin = null;
async function frame() {
  pin ??= await readPin(new URL('runtime.json', ROOT).href);
  return runtimeFrame(pin.runtime_url);
}

export async function startInFrame({signal, stage}) {
  stage('Starting Linux and the C compiler…', 'starting');
  const t0 = performance.now();
  const runtime = await frame();
  await runtime.ready;
  signal.throwIfAborted();
  let started;
  try {
    started = await runtime.call('start');
  } catch (error) {
    // withdrawn: status.json says a rights reason; damaged: a saved module differs.
    throw Error(error.code === 'withdrawn' ? 'This runtime version was withdrawn: ' + error.message : error.message);
  }
  if (signal.aborted) {
    await runtime.call('stop').catch(() => {});
    signal.throwIfAborted();
  }
  timings.starts.push({ms: Math.round(performance.now() - t0), restored: started.restored,
    saved: started.saved, fallback: started.fallback, status: started.status});
  const guest = {
    run: (script, input = '') => runtime.call('run', {script, input}),
    close: () => runtime.call('stop'),
  };
  return {kind: 'gcc', tinycc: started.restored === true, guest, started};
}

// The home lesson imports this name for its own start plan. In the spike
// every start is the frame's, so createMachine ignores the plan.
export const startGcc = startInFrame;

export function compileCommand(id, compiler = 'gcc') {
  const directory = '/tmp/c-foundry-pilot/' + id;
  const build = compiler === 'tinycc'
    ? TINYCC.command + ' -o next main.c' + TINYCC.libraries
    : 'gcc -std=c17 -Wall -Wextra main.c -o next';
  return [
    'mkdir -p ' + directory + ' && cd ' + directory + ' || exit 1',
    'cat > main.c && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout -s TERM -k 5 120 ' + build + ') && mv -f next program'
  ].join('\n');
}

const runCommand = (id, timeout) => 'cd /tmp/c-foundry-pilot/' + id + ' && timeout -s TERM -k 5 ' + timeout + ' ./program';
const LESSON = /^[a-z0-9][a-z0-9-]{0,62}$/;
const NO_TINYCC = 'TinyCC is not available: Linux started without its fast start on this device. ' +
  'Clear "Build with TinyCC" to build with GCC.';

const tasks = {
  async chapter(guest, request, stage, machine) {
    const {lesson, build, source, timeout, variant} = request;
    if (!LESSON.test(lesson) || !Number.isInteger(timeout) || timeout <= 0 || timeout > 300) throw Error('Invalid lesson request.');
    const compiler = request.compiler ?? chosenCompiler();
    const result = {compiler};
    if (build) {
      if (compiler === 'tinycc' && !machine.tinycc)
        return {...result, compile: {status: 1, expired: false, out: '', err: NO_TINYCC}, compileError: true};
      stage('Compiling main.c with ' + (compiler === 'tinycc' ? 'TinyCC' : 'GCC') + '…', 'compiling');
      const t0 = performance.now();
      result.compile = await guest.run(compileCommand(lesson, compiler), source + '\n');
      timings.builds.push({compiler, lesson, ms: Math.round(performance.now() - t0), status: result.compile.status});
      if (result.compile.expired || result.compile.status) return {...result, compileError: true};
    }
    stage((build ? 'Running the new build.' : 'Running the last successful build.') +
      ' It is stopped after ' + timeout + (timeout === 1 ? ' second…' : ' seconds…'), 'running');
    result.run = await guest.run(runCommand(lesson, timeout));
    if (variant && !result.run.status && !result.run.expired &&
        compareOutput(result.run.out, variant.target).startsWith('Your output matches')) {
      const pattern = new RegExp(variant.pattern, 'g');
      if (!pattern.test(variant.source)) return {...result, variant: {missing: true}};
      stage('Your output matches the target. Checking it again with ' + variant.change + '…', 'running');
      const id = lesson + '-check';
      const usable = compiler === 'tinycc' && !machine.tinycc ? 'gcc' : compiler;
      result.variant = {compile: await guest.run(compileCommand(id, usable), variant.source.replace(pattern, variant.replacement) + '\n')};
      if (!result.variant.compile.status && !result.variant.compile.expired)
        result.variant.run = await guest.run(runCommand(id, 30));
    }
    return result;
  },
  async home(guest, {build, source}, stage) {
    const result = {};
    if (build) {
      stage('Compiling main.c…', 'compiling');
      result.compile = await guest.run([
        'mkdir -p /tmp/compass && cd /tmp/compass || exit 1',
        'cat > main.c && gcc -std=c17 -Wall -Wextra main.c -o next && mv -f next compass'
      ].join('\n'), source + '\n');
      if (result.compile.expired || result.compile.status) return {...result, compileError: true};
    }
    stage('Running compass…', 'running');
    result.run = await guest.run('cd /tmp/compass && ./compass');
    return result;
  },
};

export function createMachine(plan) {
  let started, stopped = false;
  const machine = {
    kind: null,
    tinycc: false,
    async boot(context) {
      // The home lesson's own TinyCC start is not needed any more: the warm
      // snapshot carries TinyCC. Every start is the frame's.
      started = await startInFrame(context);
      if (stopped || context.signal.aborted) {
        await started.guest.close();
        context.signal.throwIfAborted();
      }
      machine.kind = started.kind;
      machine.tinycc = started.tinycc;
      environment.current = machine;
    },
    async exec(request, context) {
      if (environment.cancelled.delete(request.runId)) return {error: 'Build cancelled. Its lesson page was left.', programError: true};
      const task = Object.hasOwn(tasks, request.task) ? tasks[request.task] : null;
      if (!task) throw Error('Unknown course task.');
      return task(started.guest, request, context.stage, machine);
    },
    destroy() {
      stopped = true;
      if (environment.current === machine) environment.current = null;
      return started?.guest.close();
    },
    // The frame does not report the emulator's memory yet: the panel shows
    // Unavailable. See the design's questions for the runtime.
    memoryBytes() { return null; },
  };
  return machine;
}

// SPIKE ONLY: the compiler choice beside Build and run on every lesson. In the
// migration it is part of each lesson page's static HTML and pilot.mjs passes
// it with each request. One course-wide choice, kept in browser storage.
function mountCompilerChoice() {
  const add = () => {
    for (const controls of document.querySelectorAll('.pilot-lesson .controls')) {
      if (controls.querySelector('[data-compiler]')) continue;
      const id = 'compiler-' + controls.closest('.pilot-lesson').dataset.lesson;
      const label = document.createElement('label');
      label.className = 'compiler-choice';
      label.htmlFor = id;
      label.innerHTML = `<input type="checkbox" id="${id}" data-compiler> Build with TinyCC <small>(faster builds, fewer warnings)</small>`;
      const box = label.querySelector('input');
      box.checked = chosenCompiler() === 'tinycc';
      box.addEventListener('change', () => {
        try {
          if (box.checked) localStorage.setItem(COMPILER_KEY, 'tinycc');
          else localStorage.removeItem(COMPILER_KEY);
        } catch {}
        for (const other of document.querySelectorAll('[data-compiler]')) other.checked = box.checked;
      });
      controls.append(label);
    }
  };
  add();
  new MutationObserver(add).observe(document.body, {childList: true, subtree: true});
}
if (globalThis.document) mountCompilerChoice();
