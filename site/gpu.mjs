// The simulated GPU for the lessons that teach it (Chapter 45). Its files and the
// compiler Clang are in runtime-linux's add-on sets gpu and clang. The first GPU build
// in a Linux puts the files of gpu into it, and Linux fetches Clang while the compiler
// runs. The lesson says so, with the size, before its first build.
//
// A build needs much memory, and a small phone may close the page for that. So this
// tab notes that a GPU build runs. When the note is still there after a reload, the page
// was closed in the middle, and the lesson says so instead of failing again without a
// word. The learner can always try again.
import { within } from './shell/runtime-frame.mjs';

export const GPU_FOLDER = '/opt/gpu';
export const GPU_ADDING = 'Adding the simulated GPU to Linux…';
export const GPU_FIRST = 'Compiling main.cu for the GPU. The first time, Linux downloads the compiler, and that can take some minutes…';
export const GPU_AGAIN = 'Compiling main.cu for the GPU…';
export const GPU_LATE = 'The compiler for GPU programs did not arrive in time. Your code is not the cause. Check your connection, then choose Build and run again.';
const OFF = 'The simulated GPU is switched off on this site for now, so GPU programs cannot be built. Linux and the other lessons still work.';

// Puts the files into this Linux once. What a learner reads when that fails, or null; Linux stays.
export async function addGpu(runtime, machine) {
  if (machine.gpuAdded) return null;
  try {
    await within((await runtime()).call('add', {set: 'gpu'}), 300_000);
    machine.gpuAdded = true;
    return null;
  } catch (error) {
    // Trying again does not help, so the page does not offer it.
    if (error?.detail?.frameCode === 'set-off') return {unavailable: OFF};
    return {error: 'Linux could not add the simulated GPU, because its files did not arrive. Check your connection, then choose Build and run again.', programError: true};
  }
}

// The note belongs to this tab, and only a document that opens reads it.
const MARK = 'c-foundry:gpu-build';
export function markGpuBuild(on) {
  try {
    if (on) sessionStorage.setItem(MARK, '1');
    else sessionStorage.removeItem(MARK);
  } catch { /* Without storage there is no note. */ }
}
let ended = false;
try {
  ended = sessionStorage.getItem(MARK) !== null;
} catch { /* No storage, or no page: a test. */ }
markGpuBuild(false);
// Whether the last GPU build in this tab was cut off. Says so once.
export function gpuBuildEnded() {
  const was = ended;
  ended = false;
  return was;
}
export const gpuClosed = steps => 'The last GPU build ended when this page closed or reloaded. This device may have too little memory for it. ' +
  (steps ? 'You can read on without a build: step 3 shows what the program prints. Or close' : 'Close') + ' other tabs and apps, and try again.';
// A learner who leaves or reloads the page during a build has closed it themselves.
globalThis.addEventListener?.('pagehide', () => markGpuBuild(false));
