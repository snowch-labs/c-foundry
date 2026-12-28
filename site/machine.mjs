// The course's machine for the shared code runner (site/shell/backends.mjs).
// Linux runs in the pinned runtime release's own frame (runtime.json and
// site/shell/runtime-frame.mjs), never in this page. One frame per reading
// window: Linux starts there on the first Build and run, or from Start in the
// header, and every lesson on every page reuses it until it is stopped. The
// lessons keep their own saved work; this file keeps none.
import { frameMachine, openRuntimeFrame, readRuntimePin } from './shell/runtime-frame.mjs';
import { followProgram } from './shell/program-input.mjs';
import { COMPILER_FILE_KB, compareOutput, FILE_MISSING, fileMissing, files } from './chapters/messages.mjs';
import { addGpu, GPU_ADDING, GPU_AGAIN, GPU_FIRST, GPU_FOLDER } from './gpu.mjs';
import { GDB_DOWNLOAD, GDB_FIRST, GDB_MISSING, GDB_STARTING, gdbFiles } from './gdb.mjs';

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

// A program of several files reaches the guest as one text on standard input, as one
// file does. awk writes each file under its name, never the `#file` lines, after the
// .c and .h files of an earlier build are gone, and GCC builds every .c file. The page
// checked the names (programFiles), and awk checks them again, so no other file is written.
const SPLIT = "awk '/^#file /{n=$0; sub(/^#file +/, \"\", n); sub(/ +$/, \"\", n); " +
  "if (n !~ /^[A-Za-z_][A-Za-z0-9_-]*[.][ch]$/) exit 3; if (f != \"\") close(f); f=n; printf \"\" > f; next} " +
  "f != \"\" {print > f}'";

// debug: also keep the names of the lines and the variables for GDB (-g).
// compiler gpu: a program for the simulated GPU, main.cu. Its first build downloads Clang, so it gets more time.
export function compileCommand(id, compiler = 'gcc', several = false, debug = false) {
  const directory = '/tmp/c-foundry-pilot/' + id;
  const gpu = compiler === 'gpu';
  const sources = several ? '*.c' : gpu ? 'main.cu' : 'main.c';
  const build = gpu ? GPU_FOLDER + '/gpucc -Wall -Wextra main.cu -o next' : compiler === 'tinycc'
    ? TINYCC.command + ' -o next ' + sources + TINYCC.libraries
    : 'gcc -std=c17 -Wall -Wextra ' + (debug ? '-g ' : '') + sources + ' -o next';
  return [
    'mkdir -p ' + directory + ' && cd ' + directory + ' || exit 1',
    // main.c is written under the guest's 48 KB file limit. Only the compiler
    // step may write larger files; if the limit cannot be raised, the compiler
    // runs under the guest's limit and a large program gets the plain limit message.
    (several ? 'rm -f -- *.c *.h && ' + SPLIT : 'cat > ' + sources) +
      ' && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout -s TERM -k 5 ' + (gpu ? 460 : 120) + ' ' + build + ') && mv -f next program'
  ].join('\n');
}

// What goes on standard input: the program, and for several files each file after its
// `#file` line, ending in a line break. A program whose files have problems is refused:
// the page says what is wrong before it asks for a build.
// Only a page with tabs (data-files) asks for several files: in any other lesson a first line
// `#file` stays part of main.c, and GCC says what it makes of it, as before Chapter 14.
export function guestInput(source, several = true) {
  const program = several ? files.program(source) : {source};
  return program.files ? {several: true, text: program.files.map(file => '#file ' + file.name + '\n' + file.text).join('')} :
    {several: false, text: source + '\n'};
}

const runCommand = (id, timeout) => 'cd /tmp/c-foundry-pilot/' + id + ' && timeout -s TERM -k 5 ' + timeout + ' ./program';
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
    // A lesson with GDB builds with GCC, which writes what GDB reads.
    const debug = request.debug === true && request.typed === true;
    const compiler = request.compiler === 'gpu' ? 'gpu' : request.compiler === 'tinycc' && !debug ? 'tinycc' : 'gcc';
    const result = {compiler};
    // Its own reply: not compiler output, and not "fix the first error".
    if (compiler === 'tinycc' && !machine.restored) return {...result, unavailable: NO_TINYCC, outcome: 'no-compiler'};
    const input = guestInput(source, request.several === true);
    if (compiler === 'gpu') {
      if (!machine.gpuAdded) stage(GPU_ADDING, 'running');
      const missing = await addGpu(runtime, machine);
      if (missing) return {...result, ...missing, outcome: 'no-compiler'};
      result.firstGpu = !machine.gpuBuilt;
    }
    stage(compiler === 'gpu' ? machine.gpuBuilt ? GPU_AGAIN : GPU_FIRST : 'Compiling ' + (input.several ? 'the program' : 'main.c') + ' with ' + NAMES[compiler] + (debug ? ' and -g' : '') + '…', 'compiling');
    result.compile = await guest.run(compileCommand(lesson, compiler, input.several, debug), input.text);
    if (compiler === 'gpu' && !result.compile.expired && result.compile.status !== 124) machine.gpuBuilt = true;
    // Not a mistake in the code, and this Linux cannot read the file again. The
    // failure stops it, so the next build starts Linux anew.
    if (result.compile.status && fileMissing(result.compile.err)) throw Error(FILE_MISSING);
    if (result.compile.expired || result.compile.status) return {...result, compileError: true, outcome: 'build-failed'};
    if (request.typed) {
      const directory = '/tmp/c-foundry-pilot/' + lesson;
      if (debug) {
        if (!machine.gdbStarted) {
          stage(GDB_DOWNLOAD, 'running');
          const first = await guest.run(GDB_FIRST);
          // Not the learner's fault: the files did not come, or not in time. Linux stays.
          if (first.status || first.expired) return {...result, error: GDB_MISSING, programError: true, outcome: 'stopped'};
          machine.gdbStarted = true;
        }
        stage(GDB_STARTING, 'running');
        const files = await guest.run(gdbFiles(directory));
        if (files.status) throw Error('GDB could not be prepared.');
      }
      request.built?.(result.compile);
      result.turn = await followProgram(guest, guest.console.open({directory, program: debug ? './debug' : './program', seconds: timeout}), request);
      return {...result, outcome: 'done'};
    }
    stage('Running the new build. The program is stopped after ' + timeout + (timeout === 1 ? ' second…' : ' seconds…'), 'running');
    result.run = await guest.run(runCommand(lesson, timeout));
    result.outcome = outcomeOf(result.run);
    // A task can ask for numbers worked out from variables. The page then builds a
    // copy of main.c with one value changed and checks the copy's output as well,
    // with the same compiler.
    if (variant && !result.run.status && !result.run.expired &&
        compareOutput(result.run.out, variant.target).startsWith('Your output matches')) {
      const pattern = new RegExp(variant.pattern, 'g');
      if (!pattern.test(variant.source)) return {...result, variant: {missing: true}};
      stage('Your output matches the target. Checking your program again with ' + variant.change + '…', 'running');
      const id = lesson + '-check';
      const usable = compiler === 'tinycc' && !machine.restored ? 'gcc' : compiler;
      const copy = guestInput(variant.source.replace(pattern, variant.replacement), request.several === true);
      result.variant = {compile: await guest.run(compileCommand(id, usable, copy.several), copy.text)};
      if (!result.variant.compile.status && !result.variant.compile.expired)
        result.variant.run = await guest.run(runCommand(id, 30));
    }
    return result;
  },
  // One turn of the program that waits: type a line, end the input, or stop it.
  async turn(guest, request) {
    if (!['type', 'end', 'close'].includes(request.action)) throw Error('Invalid turn.');
    return {turn: await followProgram(guest, guest.console[request.action](request.action === 'type' ? {line: request.line} : {}), request)};
  },
  // The check of a fix whose program asks for input. The page types its own lines
  // into the program that was just built, once for each set. What the learner
  // typed never decides the result.
  async inputs(guest, request) {
    const {lesson, timeout, sets} = request;
    if (!LESSON.test(lesson)) throw Error('Invalid check request.');
    return {results: await guest.console.check({directory: '/tmp/c-foundry-pilot/' + lesson, program: './program', seconds: timeout, sets})};
  },
};

// The shell's machine interface (boot, exec, destroy and memoryBytes) on the
// runtime frame. Stop run, Stop startup, Free memory and the idle limit all
// call destroy, which stops Linux in the frame; the frame itself stays.
// The first GCC build after a start takes seconds longer than later ones (7.3 s, then
// 2.6 s and 2.0 s in Chromium on 2026-12-28). So a start builds and runs a small program
// of its own before Linux is called ready: the learner's first build then takes the time
// of a later one. It is part of the start, so it counts as no build, and a failure of it
// only means the first build is slower. Not with TinyCC, which builds fast anyway.
export const WARM_SOURCE = '#include <stdio.h>\n\nint main(void) {\n    printf("ready\\n");\n    return 0;\n}\n';
export const WARM_COMMAND = 'mkdir -p /tmp/c-foundry-warm && cd /tmp/c-foundry-warm && cat > main.c && ' +
  'timeout -s TERM -k 5 60 gcc -std=c17 -Wall -Wextra main.c -o program && timeout -s TERM -k 5 5 ./program';

export function createMachine() {
  const machine = frameMachine(runtime, tasks, {startText: 'Starting Linux and the C compiler…'})();
  const {boot, exec, destroy} = machine;
  machine.kind = null;
  machine.boot = async context => {
    await boot(context);
    if (chosenCompiler() === 'gcc') {
      context.stage('Getting the C compiler ready…', 'starting');
      await runtime().then(frame => frame.call('run', {script: WARM_COMMAND, input: WARM_SOURCE})).catch(() => null);
      context.signal.throwIfAborted();
    }
    machine.kind = 'gcc';
    // A new Linux reads GDB's files again at its first start.
    machine.gdbStarted = false;
    // It has neither the simulated GPU nor its compiler yet.
    machine.gpuAdded = machine.gpuBuilt = false;
    environment.current = machine;
  };
  machine.exec = async (request, context) => {
    // A program error keeps Linux running and is not counted as a build.
    if (environment.cancelled.delete(request.runId)) return {error: 'Build cancelled, because you left its lesson page.', programError: true, outcome: 'stopped'};
    return exec(request, context);
  };
  machine.destroy = () => {
    if (environment.current === machine) environment.current = null;
    return destroy();
  };
  return machine;
}
