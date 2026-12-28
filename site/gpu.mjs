// The simulated GPU for the lessons that teach it (Chapter 41). Its files and the
// compiler Clang are in runtime-linux's add-on sets gpu and clang. The first GPU build
// in a Linux puts the files of gpu into it, and Linux fetches Clang while the compiler
// runs. The lesson says so, with the size, before its first build.
//
// A build needs much memory, and a small phone may close the page for that. So the
// page notes that a GPU build runs. When the note is still there on the next visit, the
// page was closed in the middle, and the lesson says so instead of failing again
// without a word. The learner can always try again.
import { within } from './shell/runtime-frame.mjs';

export const GPU_FOLDER = '/opt/gpu';
export const GPU_ADDING = 'Adding the simulated GPU to Linux…';
export const GPU_FIRST = 'Compiling main.cu for the GPU. The first time, Linux downloads the compiler, and that can take some minutes…';
export const GPU_AGAIN = 'Compiling main.cu for the GPU…';
const OFF = 'The simulated GPU is switched off on this site for now, so this lesson cannot build. The next step shows what the program prints.';

// Puts the files into this Linux once. The learner reads why when that fails; Linux stays.
export async function addGpu(runtime, machine) {
  if (machine.gpuAdded) return '';
  try {
    await within((await runtime()).call('add', {set: 'gpu'}), 300_000);
    machine.gpuAdded = true;
    return '';
  } catch (error) {
    if (error?.detail?.frameCode === 'set-off') return OFF;
    return 'Linux could not add the simulated GPU, because its files did not arrive. Check your connection, then choose Build and run again.';
  }
}

const MARK = 'c-foundry:gpu-build';
export const GPU_CLOSED = 'The last GPU build ended when this page closed or reloaded. This device may have too little memory for it. ' +
  'You can read on without a build: the next step shows what the program prints. Or close other tabs and apps, and try again.';
export function markGpuBuild(on) {
  try {
    if (on) localStorage.setItem(MARK, '1');
    else localStorage.removeItem(MARK);
  } catch { /* Without storage there is no note. */ }
}
// Whether the last GPU build never came to an end. Says so once.
export function gpuBuildEnded() {
  try {
    const found = localStorage.getItem(MARK) !== null;
    localStorage.removeItem(MARK);
    return found;
  } catch {
    return false;
  }
}
// A learner who leaves or reloads the page during a build has closed it themselves.
globalThis.addEventListener?.('pagehide', () => markGpuBuild(false));
