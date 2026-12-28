// The line above a lesson's steps that says what Linux is doing, from the
// shared code runner's own state and never from a timer. Before Linux starts it
// offers Start Linux now, so the learner can start it while reading and the
// first Build and run does not wait as long. Opening a page alone starts
// nothing and downloads nothing: the shared design asks for this with a slow
// start ("Proposed prompts for slow-start labs" in shared-environment-design.md).
// The button follows the header's Start, so the first start shows the code
// runner's introduction with its warnings, as a Build and run does.
const STARTING = 'Linux and the C compiler are starting. The first start can take a few minutes.';
const SLOW = 'The network is slow. Linux is still downloading…';

// The words and whether Start Linux now is offered. `slow` is the runtime's own
// report that its files do not come.
export function linuxState(runner, slow = false) {
  if (runner.state === 'starting' || runner.busy && runner.job?.preparing) {
    const build = runner.pending || !runner.job?.preparing ? ' Then your program builds.' : '';
    return {text: (slow ? SLOW : STARTING) + build, start: false};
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
    const state = linuxState(runner, slow);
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
  runner.addEventListener('change', draw);
  draw();
  return () => {
    runner.removeEventListener('change', draw);
    unhear?.();
    box.remove();
  };
}
