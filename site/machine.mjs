// The course's machine for the shared code runner (site/shell/backends.mjs).
// Linux runs in the pinned runtime release's own frame (runtime.json and
// site/shell/runtime-frame.mjs), never in this page. One frame per reading
// window: Linux starts there on the first Build and run, or from Start in the
// header, and every lesson on every page reuses it until it is stopped. The
// lessons keep their own saved work; this file keeps none.
import { frameMachine, openRuntimeFrame, readRuntimePin } from './shell/runtime-frame.mjs';
import { COMPILER_FILE_KB, compareOutput } from './chapters/messages.mjs';

const ROOT = new URL('./', import.meta.url);

// The course-wide compiler setting: "tinycc" means TinyCC; an absent key means
// GCC. Every lesson's "Build with TinyCC" box follows it.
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
  'Clear "Build with TinyCC" to build with GCC.';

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
// Follow a program on its terminal until it waits for input or ends. The page
// hears each part of the output as it comes, and may ask to stop.
async function follow(guest, request, turn) {
  for (;;) {
    request.heard?.(turn.out, turn.state === 'run');
    if (turn.state !== 'run') return turn;
    turn = request.stopping?.() ? await guest.console.close() : await guest.console.more();
  }
}
export const NO_CONSOLE = 'This version of Linux cannot take typed input. Reload the page to get the newer one.';
const LESSON = /^[a-z0-9][a-z0-9-]{0,62}$/;
const NAMES = {gcc: 'GCC', tinycc: 'TinyCC'};

// Each request names a course task. The learner's code only ever reaches the
// guest on standard input, never as a command.
const tasks = {
  async chapter(guest, request, {stage}, machine) {
    const {lesson, build, source, timeout, variant} = request;
    if (!LESSON.test(lesson) || !Number.isInteger(timeout) || timeout <= 0 || timeout > 300) throw Error('Invalid lesson request.');
    const compiler = request.compiler === 'tinycc' ? 'tinycc' : 'gcc';
    const result = {compiler};
    if (build) {
      // Its own reply: not compiler output, and not "fix the first error".
      if (compiler === 'tinycc' && !machine.restored) return {...result, unavailable: NO_TINYCC};
      stage('Compiling main.c with ' + NAMES[compiler] + '…', 'compiling');
      result.compile = await guest.run(compileCommand(lesson, compiler), source + '\n');
      if (result.compile.expired || result.compile.status) return {...result, compileError: true};
    }
    // A lesson whose program asks for input: it runs on a terminal, and this
    // reply comes when it first waits, or ends. Then each line is its own task.
    if (request.typed) {
      if (!guest.console) return {...result, unavailable: NO_CONSOLE};
      request.built?.(result.compile);
      stage('Starting the program…', 'running');
      result.turn = await follow(guest, request, await guest.console.open({directory: '/tmp/c-foundry-pilot/' + lesson, seconds: timeout}));
      return result;
    }
    stage((build ? 'Running the new build.' : 'Running the last successful build.') +
      ' It is stopped after ' + timeout + (timeout === 1 ? ' second…' : ' seconds…'), 'running');
    result.run = await guest.run(runCommand(lesson, timeout));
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
  // One turn of a program that waits: type a line, end the input, or stop it.
  async turn(guest, request) {
    const {action, line} = request;
    if (!['type', 'end', 'close'].includes(action)) throw Error('Invalid turn.');
    return {turn: await follow(guest, request, await guest.console[action]({line}))};
  },
  // The fix step of a lesson whose program asks for input: build main.c in a
  // folder of its own, then run it once for each input set. The page's own
  // inputs decide the result, never what the learner typed.
  async inputs(guest, request, {stage}, machine) {
    const {lesson, source, timeout, sets} = request;
    if (!LESSON.test(lesson) || !Number.isInteger(timeout) || timeout <= 0 || timeout > 60) throw Error('Invalid check request.');
    if (!guest.console) return {unavailable: NO_CONSOLE};
    const compiler = request.compiler === 'tinycc' ? 'tinycc' : 'gcc';
    if (compiler === 'tinycc' && !machine.restored) return {unavailable: NO_TINYCC};
    const id = lesson + '-check';
    stage('Compiling main.c with ' + NAMES[compiler] + '…', 'compiling');
    const compile = await guest.run(compileCommand(id, compiler), source + '\n');
    if (compile.expired || compile.status) return {compiler, compile, compileError: true};
    stage('Checking your program with ' + sets.length + ' sets of input…', 'running');
    return {compiler, compile, results: await guest.console.check({directory: '/tmp/c-foundry-pilot/' + id, seconds: timeout, sets})};
  },
};

// The shell's machine interface (boot, exec, destroy and memoryBytes) on the
// runtime frame. Stop run, Stop startup, Free memory and the idle limit all
// call destroy, which stops Linux in the frame; the frame itself stays.
export function createMachine() {
  const machine = frameMachine(runtime, tasks, {startText: 'Starting Linux and the C compiler…'})();
  const {boot, exec, destroy} = machine;
  machine.kind = null;
  machine.boot = async context => {
    await boot(context);
    machine.kind = 'gcc';
    environment.current = machine;
  };
  machine.exec = async (request, context) => {
    // A program error keeps Linux running and is not counted as a build.
    if (environment.cancelled.delete(request.runId)) return {error: 'Build cancelled. Its lesson page was left.', programError: true};
    return exec(request, context);
  };
  machine.destroy = () => {
    if (environment.current === machine) environment.current = null;
    return destroy();
  };
  return machine;
}
