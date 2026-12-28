// The line above a lesson's steps that says what Linux is doing, from the
// shared code runner's own state and never from a timer.
//
// Linux starts by itself when a lesson with Build and run opens (startEarly), so
// the first Build and run does not wait. The owner decided this on 2026-12-28
// (shared design, "Start while the learner reads"): learners come to C Foundry
// to build and run code. The start is quiet: the code runner's introduction,
// with its warnings, waits for the learner's first Build and run. While Linux is
// stopped, after Free memory, an idle stop or with Save-Data, the line offers
// "Start it now".
// Set once Linux has been ready in this browser: a later start reads its files from the device.
export const STARTED_KEY = 'c-foundry:linux-started';
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
// Once in a reading window: after an idle stop or Free memory, Linux waits for the learner.
let tried = false;
// The start of its own that is due, if any. While one is, the line offers none, so it
// does not flash and move. Leaving the lesson cancels it, and the next lesson starts Linux.
let due = null;
const STARTING = 'Linux and the C compiler are starting. The first start can take a few minutes.';
// Once Linux has been ready in this browser, a start reads its files from the device.
const AGAIN = 'Linux and the C compiler are starting.';
const STOPPED = 'Linux starts on your first Build and run.';
const SLOW = 'The network is slow. Linux is still downloading…';

// The words and whether "Start it now" is offered. `slow` is the runtime's own
// report that its files do not come, and `before` whether Linux has been ready in this browser.
export function linuxState(runner, slow = false, before = false) {
  if (runner.state === 'starting' || runner.busy && runner.job?.preparing) {
    const build = runner.pending || !runner.job?.preparing ? ' Then your program builds.' : '';
    return {text: (slow ? SLOW : before ? AGAIN : STARTING) + build, start: false};
  }
  if (runner.busy) return {text: 'Linux is building and running your program.', start: false};
  if (runner.state === 'ready') return {text: 'Linux is running, and waits for your program.', start: false};
  // Short, so that with "Start it now" it fits two lines on a phone and nothing moves.
  // A failed start says why, in the runner's own words.
  return {text: runner.failed ? runner.reason : STOPPED, start: true};
}

// Puts the line in the lesson of `main`, after its introduction. Returns what
// removes it, for the router when the learner leaves the page.
export function mountLinuxLine(main, runner, runtime) {
  const article = main?.querySelector('article[data-lesson]');
  if (!runner || !article?.querySelector('[data-build]')) return () => {};
  const box = document.createElement('div');
  box.className = 'linux-line';
  box.dataset.linuxLine = '';
  // The offer is a link-like button at the end of the sentence. The line has room for two
  // lines, so the steps below never move when Linux starts or stops (steps-browser.cjs,
  // "stays where it is").
  box.innerHTML = '<p class="linux-line-text"><span role="status"></span> <button type="button" class="linux-start" data-linux-start hidden>Start it now</button></p>';
  (article.querySelector(':scope > .intro') ?? article.querySelector(':scope > h1')).after(box);
  const line = box.querySelector('p'), text = box.querySelector('span'), button = box.querySelector('button');
  let slow = false, heard = null, unhear = null;
  const draw = () => {
    const state = linuxState(runner, slow, read(STARTED_KEY) === '1');
    if (text.textContent !== state.text) text.textContent = state.text;
    // Focus that was on the button goes to the line, not to the top of the page.
    if (!state.start && document.activeElement === button) { line.tabIndex = -1; line.focus({preventScroll: true}); }
    button.hidden = !state.start || Boolean(due);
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
  startEarly(runner, () => box.isConnected, draw);
  draw();
  return () => {
    if (due) { due = null; tried = false; }
    runner.removeEventListener('change', draw);
    runner.removeEventListener('change', remember);
    unhear?.();
    box.remove();
  };
}

// Whether Linux may start without being asked: the browser does not ask to save
// data, and Linux has not started or failed in this window yet.
export function mayStartEarly({saveData, boots, state, failed}) {
  return !saveData && boots === 0 && state === 'stopped' && !failed;
}

// `here` says whether the lesson is still on the page: the learner may have left it.
function startEarly(runner, here, redraw) {
  const facts = () => ({saveData: navigator.connection?.saveData === true, boots: runner.boots, state: runner.state, failed: runner.failed});
  if (tried || !mayStartEarly(facts())) return;
  tried = true;
  const mine = due = {};
  // Quiet: the code runner's introduction waits for the first Build and run.
  const go = () => {
    if (due !== mine || !here()) return;
    due = null;
    if (mayStartEarly(facts())) runner.start({quiet: true}); else redraw();
  };
  // Once the page has settled, so the lesson draws first.
  const soon = () => (globalThis.requestIdleCallback ?? (act => setTimeout(act, 200)))(go, {timeout: 1000});
  if (document.visibilityState === 'visible') soon();
  else document.addEventListener('visibilitychange', function shown() {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', shown);
    soon();
  });
}
