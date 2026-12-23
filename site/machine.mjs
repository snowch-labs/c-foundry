// The course's machine for the shared code runner (site/shell/backends.mjs).
// Linux runs in the pinned runtime release's own frame (runtime.json and
// site/shell/runtime-frame.mjs), never in this page. One frame per reading
// window: Linux starts there on the first Build and run, or from Start in the
// header, and every lesson on every page reuses it until it is stopped. The
// lessons keep their own saved work; this file keeps none.
import { frameMachine, openRuntimeFrame, readRuntimePin } from './shell/runtime-frame.mjs';
import { followProgram } from './chapters/program-input.mjs';
import { COMPILER_FILE_KB, compareOutput, FILE_MISSING, fileMissing } from './chapters/messages.mjs';

const ROOT = new URL('./', import.meta.url);

// The course-wide compiler setting: "tinycc" means TinyCC; an absent key means
// GCC. The learner chooses it in Settings (app.mjs).
export const COMPILER_KEY = 'c-foundry:compiler';

export function chosenCompiler() {
  try {
    return localStorage.getItem(COMPILER_KEY) === 'tinycc' ? 'tinycc' : 'gcc';
  } catch {
    return 'gcc';
  }
}

export function chooseCompiler(compiler) {
  try {
    if (compiler === 'tinycc') localStorage.setItem(COMPILER_KEY, 'tinycc');
    else localStorage.removeItem(COMPILER_KEY);
    return true;
  } catch {
    return false;
  }
}

// The runtime's TinyCC call, from the `tinycc` export of runtime.mjs at the
// pinned commit. The course never imports runtime.mjs into its page, so it
// carries the string; the course check compares it with the pinned bytes.
const LIB = '/usr/lib/x86_64-linux-gnu';
export const TINYCC = Object.freeze({
  command: '/tmp/tiny/tcc -B/tmp/tiny -Wall -nostdlib -nostdinc -I/tmp/tiny/include ' +
    '-I/usr/include/x86_64-linux-gnu -I/usr/include ' + LIB + '/crt1.o ' + LIB + '/crti.o',
  libraries: ' -lc /tmp/tiny/libtcc1.a ' + LIB + '/crtn.o',
});

// TinyCC is in the release's warm snapshot. A normal start has GCC only.
export const NO_TINYCC = 'TinyCC is not available: Linux started without its fast start on this device. ' +
  'Choose GCC in Settings, then build again.';

export const environment = {
  current: null,
  // Builds whose page was left while Linux was starting for them. The start
  // goes on for the next page, and such a build returns at once without
  // touching the guest. While one is pending, draining is a promise of its
  // last reply, and a build on another page waits for it, not for a new start.
  cancelled: new Set(),
  draining: null,
  drop(runId, settled) {
    this.cancelled.add(runId);
    const wait = this.draining = settled.finally(() => {
      if (this.draining === wait) this.draining = null;
    });
  },
};

// The one runtime frame for this reading window, opened at the first start.
let opened = null;
export function runtime() {
  opened ??= readRuntimePin(new URL('runtime.json', ROOT).href)
    .then(pin => openRuntimeFrame(pin.runtime_url, {timeoutMs: 120_000, title: 'Linux for C Foundry'}))
    .catch(error => { opened = null; throw error; });
  return opened;
}

export function compileCommand(id, compiler = 'gcc') {
  const directory = '/tmp/c-foundry-pilot/' + id;
  const build = compiler === 'tinycc'
    ? TINYCC.command + ' -o next main.c' + TINYCC.libraries
    : 'gcc -std=c17 -Wall -Wextra main.c -o next';
  return [
    'mkdir -p ' + directory + ' && cd ' + directory + ' || exit 1',
    // main.c is written under the guest's 48 KB file limit. Only the compiler
    // step may write larger files; if the limit cannot be raised, the compiler
    // runs under the guest's limit and a large program gets the plain limit message.
    'cat > main.c && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout -s TERM -k 5 120 ' + build + ') && mv -f next program'
  ].join('\n');
}

const runCommand = (id, timeout) => 'cd /tmp/c-foundry-pilot/' + id + ' && timeout -s TERM -k 5 ' + timeout + ' ./program';
// A program that asks for input runs on a terminal in Linux, with the runtime's
// commands for that (runtime-linux v0.2.0-rc.3 and later). The next shell has
// them as guest.console, and says so itself with an older runtime. Until it is
// here, this stands in for it.
export const NO_CONSOLE = 'This lesson asks you to type, and this course uses a version of Linux that cannot take typed input yet. ' +
  'Nothing is wrong with your code.';
async function terminal() {
  const frame = await runtime(), hello = await frame.call('hello');
  if (!hello?.features?.includes('console')) return null;
  return Object.fromEntries(['open', 'type', 'more', 'end', 'close', 'check'].map(command => [command, (args = {}) => frame.call(command, args)]));
}
const LESSON = /^[a-z0-9][a-z0-9-]{0,62}$/;
const NAMES = {gcc: 'GCC', tinycc: 'TinyCC'};

// How the program ended, for the shell's first-start introduction and its run
// time. timeout(1) reports 124 for a program that it stopped.
const outcomeOf = run => run.expired || run.status === 124 ? 'timed-out' : run.status ? 'program-failed' : 'done';

// Each request names a course task. The learner's code only ever reaches the
// guest on standard input, never as a command.
const tasks = {
  async chapter(guest, request, {stage}, machine) {
    const {lesson, source, timeout, variant} = request;
    if (!LESSON.test(lesson) || !Number.isInteger(timeout) || timeout <= 0 || timeout > 300) throw Error('Invalid lesson request.');
    const compiler = request.compiler === 'tinycc' ? 'tinycc' : 'gcc';
    const result = {compiler};
    // Its own reply: not compiler output, and not "fix the first error".
    if (compiler === 'tinycc' && !machine.restored) return {...result, unavailable: NO_TINYCC, outcome: 'no-compiler'};
    stage('Compiling main.c with ' + NAMES[compiler] + '…', 'compiling');
    result.compile = await guest.run(compileCommand(lesson, compiler), source + '\n');
    // Not a mistake in the code, and this Linux cannot read the file again. The
    // failure stops it, so the next build starts Linux anew.
    if (result.compile.status && fileMissing(result.compile.err)) throw Error(FILE_MISSING);
    if (result.compile.expired || result.compile.status) return {...result, compileError: true, outcome: 'build-failed'};
    if (request.typed) {
      const console = await terminal();
      if (!console) return {...result, unavailable: NO_CONSOLE, outcome: 'program-failed'};
      request.built?.(result.compile);
      result.turn = await followProgram({console}, console.open({directory: '/tmp/c-foundry-pilot/' + lesson, program: './program', seconds: timeout}), request);
      return {...result, outcome: 'done'};
    }
    stage('Running the new build. It is stopped after ' + timeout + (timeout === 1 ? ' second…' : ' seconds…'), 'running');
    result.run = await guest.run(runCommand(lesson, timeout));
    result.outcome = outcomeOf(result.run);
    // A task can ask for numbers worked out from variables. The page then builds a
    // copy of main.c with one value changed and checks the copy's output as well,
    // with the same compiler.
    if (variant && !result.run.status && !result.run.expired &&
        compareOutput(result.run.out, variant.target).startsWith('Your output matches')) {
      const pattern = new RegExp(variant.pattern, 'g');
      if (!pattern.test(variant.source)) return {...result, variant: {missing: true}};
      stage('Your output matches the target. Checking it again with ' + variant.change + '…', 'running');
      const id = lesson + '-check';
      const usable = compiler === 'tinycc' && !machine.restored ? 'gcc' : compiler;
      result.variant = {compile: await guest.run(compileCommand(id, usable), variant.source.replace(pattern, variant.replacement) + '\n')};
      if (!result.variant.compile.status && !result.variant.compile.expired)
        result.variant.run = await guest.run(runCommand(id, 30));
    }
    return result;
  },
  // One turn of the program that waits: type a line, end the input, or stop it.
  async turn(guest, request) {
    if (!['type', 'end', 'close'].includes(request.action)) throw Error('Invalid turn.');
    const console = await terminal();
    return {turn: await followProgram({console}, console[request.action](request.action === 'type' ? {line: request.line} : {}), request)};
  },
  // The check of a fix whose program asks for input. The page types its own lines
  // into the program that was just built, once for each set. What the learner
  // typed never decides the result.
  async inputs(guest, request) {
    const {lesson, timeout, sets} = request;
    if (!LESSON.test(lesson)) throw Error('Invalid check request.');
    const console = await terminal();
    return {results: await console.check({directory: '/tmp/c-foundry-pilot/' + lesson, program: './program', seconds: timeout, sets})};
  },
};

// Linux keeps files in the browser, and does not start where the browser blocks
// that. The runtime's own message gives no reason, and a reload does not help.
const BLOCKED = 'Linux could not start, because your browser blocks storage for this site. ' +
  'Allow cookies and site data for this site, then reload the page.';
function storageBlocked() {
  try { return !globalThis.localStorage; } catch { return true; }
}

// Linux cannot be stopped while it starts: the shell stops it when that start
// ends. A build that came meanwhile would lose its Linux to that late stop, and
// would have started a second Linux beside the first. So a new machine waits for
// the start before it and takes over its Linux. The wait has a limit, for a start
// that never ends.
const TAKEOVER_MS = 120_000;
let newest = null;

// The shell's machine interface (boot, exec, destroy and memoryBytes) on the
// runtime frame. Stop run, Stop startup, Free memory and the idle limit all
// call destroy, which stops Linux in the frame; the frame itself stays.
export function createMachine() {
  const machine = frameMachine(runtime, tasks, {startText: 'Starting Linux and the C compiler…'})();
  const {boot, exec, destroy} = machine;
  const before = newest;
  const mine = newest = {live: true, started: null};
  machine.kind = null;
  const start = async context => {
    if (before?.started) {
      let timer;
      await Promise.race([before.started, new Promise(resolve => { timer = setTimeout(resolve, TAKEOVER_MS); })]);
      clearTimeout(timer);
      context.signal.throwIfAborted();
    }
    await boot(context).catch(error => {
      throw storageBlocked() ? Object.assign(Error(BLOCKED), {reload: false}) : error;
    });
    machine.kind = 'gcc';
    environment.current = machine;
  };
  machine.boot = context => {
    const started = start(context);
    // It settles after the late stop, if there was one.
    mine.started = started.catch(() => {}).finally(() => { mine.started = null; });
    return started;
  };
  machine.exec = async (request, context) => {
    // A program error keeps Linux running and is not counted as a build.
    if (environment.cancelled.delete(request.runId)) return {error: 'Build cancelled. Its lesson page was left.', programError: true, outcome: 'stopped'};
    return exec(request, context);
  };
  machine.destroy = () => {
    if (environment.current === machine) environment.current = null;
    mine.live = false;
    // A newer machine takes over the Linux that this one was starting.
    return newest !== mine && newest.live ? undefined : destroy();
  };
  return machine;
}
