// The line above a lesson's steps that says what Linux is doing, from the
// shared code runner's own state and never from a timer. Before Linux starts it
// offers Start Linux now, so the learner can start it while reading and the
// first Build and run does not wait as long. The button follows the header's
// Start, so the first start shows the code runner's introduction with its
// warnings, as a Build and run does.
//
// A learner who has started Linux on this device before has it started for them
// while they read (startEarly). The owner decided this on 2026-12-28: it costs a
// returning learner no download, because Linux keeps the files that a start
// fetches, and it saves them the wait. A first visit still starts nothing and
// downloads nothing by itself.
import { preferenceKeys } from './shell/code-runner-settings.mjs';

// Set once Linux has been ready in this browser: a later start reads its files from the device.
export const STARTED_KEY = 'c-foundry:linux-started';
const INTRO_KEY = preferenceKeys({appId: 'c-foundry', introVersion: 2}).intro;
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
// Once in a reading window: after an idle stop or Free memory, Linux waits for the learner.
let tried = false;
const STARTING = 'Linux and the C compiler are starting. The first start can take a few minutes.';
// Once Linux has been ready in this browser, a start reads its files from the device.
const AGAIN = 'Linux and the C compiler are starting.';
const SLOW = 'The network is slow. Linux is still downloading…';

// The words and whether Start Linux now is offered. `slow` is the runtime's own
// report that its files do not come, and `before` whether Linux has been ready in this browser.
export function linuxState(runner, slow = false, before = false) {
  if (runner.state === 'starting' || runner.busy && runner.job?.preparing) {
    const build = runner.pending || !runner.job?.preparing ? ' Then your program builds.' : '';
    return {text: (slow ? SLOW : before ? AGAIN : STARTING) + build, start: false};
  }
  if (runner.busy) return {text: 'Linux is building and running your program.', start: false};
  if (runner.state === 'ready') return {text: 'Linux is running, and waits for your program.', start: false};
  return {text: runner.reason, start: true};
}

// Puts the line in the lesson of `main`, after its introduction. Returns what
// removes it, for the router when the learner leaves the page.
export function mountLinuxLine(main, runner, runtime) {
  const article = main?.querySelector('article[data-lesson]');
  if (!runner || !article?.querySelector('[data-build]')) return () => {};
  const box = document.createElement('div');
  box.className = 'linux-line';
  box.dataset.linuxLine = '';
  // The button keeps its place while it is not offered, and the text has room for two lines, so
  // the steps below never move when Linux starts or stops (steps-browser.cjs, "stays where it is").
  box.innerHTML = '<p class="linux-line-text" role="status"></p><button type="button" class="button" data-linux-start>Start Linux now</button>';
  (article.querySelector(':scope > .intro') ?? article.querySelector(':scope > h1')).after(box);
  const text = box.querySelector('p'), button = box.querySelector('button');
  let slow = false, heard = null, unhear = null;
  const draw = () => {
    const state = linuxState(runner, slow, read(STARTED_KEY) === '1');
    if (text.textContent !== state.text) text.textContent = state.text;
    // Focus that was on the button goes to the line, not to the top of the page.
    if (!state.start && document.activeElement === button) { text.tabIndex = -1; text.focus({preventScroll: true}); }
    button.classList.toggle('linux-start-off', !state.start);
    button.disabled = !state.start;
    box.classList.toggle('is-ready', runner.state === 'ready');
    // The runtime says when its files stop coming. Its frame is opened only by a start.
    if (runner.state === 'starting' && !heard) {
      heard = runtime().then(frame => {
        if (!box.isConnected) return;
        unhear = frame.onEvent?.(event => {
          if (event?.event !== 'network') return;
          slow = event.state === 'waiting';
          draw();
        }) ?? null;
      }).catch(() => { /* The start says why. */ });
    }
    if (runner.state !== 'starting') slow = false;
  };
  button.addEventListener('click', () => runner.start());
  const remember = () => {
    if (runner.state !== 'ready') return;
    try { localStorage.setItem(STARTED_KEY, '1'); } catch { /* Then no start of its own next time. */ }
  };
  runner.addEventListener('change', draw);
  runner.addEventListener('change', remember);
  draw();
  startEarly(runner, runtime);
  return () => {
    runner.removeEventListener('change', draw);
    runner.removeEventListener('change', remember);
    unhear?.();
    box.remove();
  };
}

// Whether Linux may start without being asked: the learner has closed the code
// runner's introduction, with its warnings and source links; Linux has been ready
// in this browser before; the browser keeps its files and holds some for this
// version; the browser does not ask to save data; and Linux has not started in
// this window yet. `kept` is the frame's answer to usage.
export function mayStartEarly({introduced, started, saveData, boots, state, failed}, kept = null) {
  if (!introduced || !started || saveData || boots > 0 || state !== 'stopped' || failed) return false;
  return kept === null ? true : kept.keep !== false && Number.isSafeInteger(kept.kept?.files) && kept.kept.files > 0;
}

function startEarly(runner, runtime) {
  const facts = () => ({introduced: read(INTRO_KEY) === '1', started: read(STARTED_KEY) === '1',
    saveData: navigator.connection?.saveData === true, boots: runner.boots, state: runner.state, failed: runner.failed});
  if (tried || !mayStartEarly(facts())) return;
  tried = true;
  const go = async () => {
    // The frame says what this device keeps of this version. An older frame cannot say: then nothing starts.
    const kept = await runtime().then(frame => frame.call('usage')).catch(() => null);
    if (kept && mayStartEarly(facts(), kept)) runner.start();
  };
  const quiet = () => (globalThis.requestIdleCallback ?? (act => setTimeout(act, 200)))(go);
  if (document.visibilityState === 'visible') quiet();
  else document.addEventListener('visibilitychange', function shown() {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', shown);
    quiet();
  });
}
