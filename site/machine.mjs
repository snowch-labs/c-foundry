// The course's machine for the shared code runner (site/shell/backends.mjs).
// One Linux guest per reading window: it boots on the first Build and run, or
// from Start in the header, and every lesson on every page reuses it until it
// is stopped. The lessons keep their own saved work; this file keeps none.
import { connect } from './linux/guest.mjs';
import { bootGcc, checkBaseSource } from './chapters/base-runtime.mjs';
import { COMPILER_FILE_KB, compareOutput } from './chapters/messages.mjs';

const ROOT = new URL('./', import.meta.url);
const RUNTIME = new URL('linux/site/', ROOT).href;
const SOURCE = {href: new URL('/course-and-lab-shared/linux/complete-corresponding-source.tar.gz', ROOT).href};

// The C development guest with GCC, as every chapter uses it. A lesson can ask
// for another start once (the home lesson's TinyCC snapshot on a release); the
// runner then starts that machine. Chapters need GCC, so they restart Linux.
export const environment = {
  current: null,
  offered: null,
  // The start that the page in view uses for the header's Start, if it has one.
  page: null,
  // A lesson offers a start before it asks the runner for a build. The runner
  // takes it only if it has to start Linux for that build.
  offer(plan) { this.offered = plan; },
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
  take() {
    const plan = this.offered ?? this.page;
    this.offered = null;
    return plan;
  },
};

export async function startGcc({signal, stage, crash}) {
  stage('Checking that the Linux source download is available…', 'starting');
  await checkBaseSource(SOURCE, signal);
  signal.throwIfAborted();
  stage('Starting Linux and the C compiler. The first start can take a few minutes…', 'starting');
  const vm = await bootGcc(RUNTIME, crash, signal);
  if (signal.aborted) {
    await vm.destroy();
    signal.throwIfAborted();
  }
  const guest = connect(vm);
  await Promise.all([guest.ready, vm.prepareCompiler()]);
  return {kind: 'gcc', guest, vm};
}

export function compileCommand(id) {
  const directory = '/tmp/c-foundry-pilot/' + id;
  return [
    'mkdir -p ' + directory + ' && cd ' + directory + ' || exit 1',
    // main.c is written under the guest's 48 KB file limit. Only the compiler
    // step may write larger files; if the limit cannot be raised, GCC runs
    // under the guest's limit and a large program gets the plain limit message.
    'cat > main.c && (ulimit -f ' + COMPILER_FILE_KB * 2 + ' 2>/dev/null; timeout -s TERM -k 5 120 gcc -std=c17 -Wall -Wextra main.c -o next) && mv -f next program'
  ].join('\n');
}

const runCommand = (id, timeout) => 'cd /tmp/c-foundry-pilot/' + id + ' && timeout -s TERM -k 5 ' + timeout + ' ./program';
const LESSON = /^[a-z0-9][a-z0-9-]{0,62}$/;

// Each request names a course task. The learner's code only ever reaches the
// guest on standard input, never as a command.
const tasks = {
  async chapter(guest, request, stage) {
    const {lesson, build, source, timeout, variant} = request;
    if (!LESSON.test(lesson) || !Number.isInteger(timeout) || timeout <= 0 || timeout > 300) throw Error('Invalid lesson request.');
    const result = {};
    if (build) {
      stage('Compiling main.c with GCC…', 'compiling');
      result.compile = await guest.run(compileCommand(lesson), source + '\n');
      if (result.compile.expired || result.compile.status) return {...result, compileError: true};
    }
    stage((build ? 'Running the new build.' : 'Running the last successful build.') +
      ' It is stopped after ' + timeout + (timeout === 1 ? ' second…' : ' seconds…'), 'running');
    result.run = await guest.run(runCommand(lesson, timeout));
    // A task can ask for numbers worked out from variables. The page then builds a
    // copy of main.c with one value changed and checks the copy's output as well.
    if (variant && !result.run.status && !result.run.expired &&
        compareOutput(result.run.out, variant.target).startsWith('Your output matches')) {
      const pattern = new RegExp(variant.pattern, 'g');
      if (!pattern.test(variant.source)) return {...result, variant: {missing: true}};
      stage('Your output matches the target. Checking it again with ' + variant.change + '…', 'running');
      const id = lesson + '-check';
      result.variant = {compile: await guest.run(compileCommand(id), variant.source.replace(pattern, variant.replacement) + '\n')};
      if (!result.variant.compile.status && !result.variant.compile.expired)
        result.variant.run = await guest.run(runCommand(id, 30));
    }
    return result;
  },
  // The home lesson builds one program, compass, from main.c.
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

// The shell's machine interface: boot, exec, destroy and memoryBytes.
export function createMachine(plan) {
  let started, stopped = false;
  const machine = {
    kind: null,
    async boot(context) {
      started = await (plan ?? startGcc)(context);
      if (stopped || context.signal.aborted) {
        await started.guest.close();
        context.signal.throwIfAborted();
      }
      machine.kind = started.kind;
      environment.current = machine;
    },
    async exec(request, context) {
      // A program error keeps Linux running and is not counted as a build.
      if (environment.cancelled.delete(request.runId)) return {error: 'Build cancelled. Its lesson page was left.', programError: true};
      const task = Object.hasOwn(tasks, request.task) ? tasks[request.task] : null;
      if (!task) throw Error('Unknown course task.');
      return task(started.guest, request, context.stage);
    },
    destroy() {
      stopped = true;
      if (environment.current === machine) environment.current = null;
      return started?.guest.close();
    },
    // The emulator's WebAssembly memory, which holds the guest's RAM. Null when
    // the emulator does not expose it, which the panel shows as Unavailable.
    memoryBytes() {
      const bytes = started?.vm?.v86?.cpu?.wasm_memory?.buffer?.byteLength;
      return Number.isSafeInteger(bytes) ? bytes : null;
    },
  };
  return machine;
}
