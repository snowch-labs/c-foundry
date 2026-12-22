// A lesson as four steps, over the same lesson form (pilot.mjs). A page opts in
// with <ol class="steps">: its items hold the parts of the form in reading
// order, all of them open, so the page is whole without scripts and on paper.
//
// Here each title becomes a button and one step is open. The learner's own tap
// closes it to a row with its result and opens the next. Nothing opens or closes
// by itself, nothing is locked, and a tap on any row opens that step.
//
// There is one editor and one Output. On a phone they go into the step that
// needs them. From 48rem they stay on the left, and the steps change beside them.
//
// The titles are headings with buttons, not <summary> elements: the two safety
// warnings beside Build and run must be in no <details> (runtime_pin.py, check 5).

const WIDE = '(min-width: 48rem)';
export const STEPS = ['read', 'run', 'why', 'fix'];
const ONWARD = {run: 'Next: run it', why: 'Next: what happened', fix: 'Next: fix a program'};
// A tap meant for something that has just gone must do nothing.
const REST_MS = 350;

// Where a saved lesson continues. A record from the long form names no step.
// With the faulty program in its editor, the learner was fixing it. A marked
// guess was read there, so it goes on at what happened.
export function placeOf(draft) {
  const ran = typeof draft?.ran === 'string' ? draft.ran : '';
  if (STEPS.includes(draft?.step)) return {step: draft.step, ran, told: draft.told === true};
  const marked = draft?.form === 2 && draft.marked === true;
  const step = draft?.form === 2 && draft.mode === 'fix' ? 'fix' : marked ? 'why' : 'read';
  return {step, told: marked, ran: marked && draft.mode !== 'fix' && typeof draft.output?.last === 'string' ? draft.output.last : ''};
}

function make(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// bring(mode) puts the example or the faulty program in the editor. moved()
// saves the learner's place, and never over newer work from another tab.
export function mountSteps(lesson, {bring, moved}) {
  const {article, form} = lesson, root = article.querySelector('.lesson-form');
  const list = root.querySelector('.steps'), run = root.querySelector('.lesson-run'), code = root.querySelector('.lesson-code');
  const bench = make('div', 'steps-bench');
  list.before(bench);
  const rows = STEPS.map((id, index) => {
    const item = list.querySelector(`[data-step=${id}]`), heading = item.querySelector('.step-title'), body = item.querySelector('.step-body');
    const button = make('button'), name = make('span', 'step-name', heading.textContent);
    const [result, done] = [make('span', 'step-result'), make('span', 'visually-hidden')];
    button.type = 'button';
    // The step's address leads to its button, which takes the focus.
    button.id = heading.id;
    heading.removeAttribute('id');
    body.id = button.id + '-body';
    button.setAttribute('aria-controls', body.id);
    name.append(done);
    button.append(make('span', 'visually-hidden', `Step ${index + 1} of ${STEPS.length}: `), name, result);
    heading.replaceChildren(button);
    return {id, item, body, button, result, done};
  });
  const row = id => rows.find(item => item.id === id);
  const next = id => {
    const line = make('p', 'step-next'), button = make('button', 'pilot-primary', ONWARD[id]);
    button.type = 'button';
    button.dataset.next = id;
    line.append(button);
    return line;
  };
  const slot = () => make('div', 'step-slot');
  const fold = name => {
    const box = make('details', 'step-more');
    box.append(make('summary', '', name));
    return box;
  };

  // The parts that only the steps need. Slots are the places for the code and
  // for Build and run with Output, in each step.
  const slots = {read: {code: slot()}, run: {run: slot(), code: slot()}, why: {code: slot()}, fix: {code: slot(), run: slot()}};
  code.before(slots.read.code);
  row('read').body.append(next('run'));
  run.before(slots.run.run);
  const listing = fold('Show main.c');
  listing.append(slots.run.code);
  const onward = next('why');
  row('run').body.append(onward, listing);
  const why = row('why').body, trial = why.querySelector('.lesson-try');
  const empty = make('p', '', 'Run the program as given first. The answer is here after that.');
  why.prepend(empty);
  form.explain.before(slots.why.code);
  form.explain.after(next('fix'));
  // Trying a change needs the code and Build and run, so they come along.
  const trying = {code: slot(), run: slot()};
  if (trial) {
    trial.open = false;
    trial.append(trying.code, trying.run);
  }
  const example = fold('Show the example again');
  const source = make('pre', 'pilot-snippet', lesson.code.defaultValue.trimEnd());
  source.tabIndex = 0;
  source.setAttribute('aria-label', 'The example');
  example.append(source);
  const end = make('div');
  end.append(form.fixFeedback, form.redo.parentNode, form.donebar);
  form.goal.after(end);
  row('fix').body.append(example, slots.fix.code, slots.fix.run);
  const notice = make('p', 'pilot-note step-notice');

  const wide = matchMedia(WIDE), path = location.pathname;
  let current = 'read', ran = '', told = false, wasBusy = false, left = false;
  let quiet = -Infinity, gliding = false, rest = 0;
  const tooSoon = () => gliding || performance.now() - quiet < REST_MS;
  const height = () => visualViewport?.height ?? innerHeight;

  // moveBefore keeps the focus, where the browser has it, as when a tablet is
  // turned while the learner types. It is used only then: Chrome left a part that
  // it had moved into a closed step without a layout when that step opened.
  function put(place, node) {
    if (node.parentElement === place) return;
    if (place.moveBefore && node.contains(document.activeElement)) place.moveBefore(node, null);
    else place.append(node);
  }
  function arrange() {
    root.classList.toggle('is-wide', wide.matches);
    const here = wide.matches ? {code: bench, run: bench} : current === 'why' && trial?.open ? trying : slots[current];
    put(here.code, code);
    // Where the open step has no use for it, Build and run waits in its own.
    put(here.run ?? slots.run.run, run);
  }

  function render() {
    const {marked, choice, done} = lesson, right = !choice || !form.feedback.classList.contains('is-wrong');
    // What happened gives the answer, so its row shows it only once it was read.
    told = marked && (told || current === 'why');
    const last = ran.trimEnd().split('\n').at(-1).slice(0, 60);
    const seen = {read: Boolean(choice) || marked, run: marked, why: told && current !== 'why', fix: done};
    const result = {
      read: choice ? 'Your guess: ' + choice : marked ? 'No guess' : '',
      run: !marked || !ran ? '' : /^Compiler errors:/.test(ran) ? 'It did not build' : 'It ended with: ' + last,
      why: !told ? '' : !choice ? 'Answer: ' + form.answerText : right ? 'Your guess was right' : 'The answer was ' + form.answer,
      fix: done ? 'Fixed' : lesson.fix !== null && lesson.fix !== form.fix.faulty ? 'Not fixed yet' : '',
    };
    for (const {id, item, result: line, done: word} of rows) {
      item.classList.toggle('is-done', seen[id]);
      word.textContent = seen[id] ? ', done' : '';
      line.textContent = result[id];
    }
    empty.hidden = marked;
    row('read').body.querySelector('[data-next]').textContent = choice || marked ? ONWARD.run : 'Skip the guess, and run it';
    // One main button at a time: once the program has run, or is fixed, it is Next.
    onward.firstChild.classList.toggle('pilot-primary', marked);
    root.classList.toggle('is-onward', current === 'fix' ? done && !form.fixFeedback.hidden && !form.fixFeedback.classList.contains('is-wrong') : current !== 'run' || marked);
    // A hint may speak of the example, and the editor holds the faulty program.
    example.hidden = form.fixFeedback.hidden || !form.fixFeedback.classList.contains('is-wrong');
  }

  // The steps before the fix are about the example, and the fix has its own
  // program. While a build runs the editor stays as it is, and changes after it.
  const rightProgram = () => { if (!lesson.busy) bring(current === 'fix' ? 'fix' : 'example'); };

  // Called after anything changed in the lesson.
  function changed() {
    const ended = wasBusy && !lesson.busy;
    if (!wasBusy && lesson.busy) notice.remove();
    wasBusy = lesson.busy;
    // A build that failed needs the code beside its messages.
    if (ended && current === 'run' && lesson.shown !== undefined && !lesson.compiled) listing.open = true;
    const checked = ended && current === 'fix' && lesson.mode === 'fix' && !form.fixFeedback.hidden;
    rightProgram();
    render();
    if (checked) showResult();
  }

  // Only as tall as it takes to keep the page from sliding when a step gets
  // shorter: a browser moves a page that has become too short for its place.
  function reserve(by = 0) {
    const natural = wide.matches ? Math.max(bench.offsetHeight, list.offsetHeight) : list.offsetHeight;
    const page = document.documentElement.scrollHeight - root.offsetHeight + natural;
    const short = Math.max(scrollY, scrollY + by) + innerHeight - page;
    // The code and Output stay at the top of the screen only inside the form. A
    // step that is shorter than the last one would pull them up and out of view.
    const above = 8 - (root.getBoundingClientRect().top - by);
    const stay = wide.matches && above > 0 ? above + bench.offsetHeight - natural : 0;
    const more = Math.max(short, stay);
    root.style.minHeight = more > 0 ? natural + more + 'px' : '';
  }

  // The part of a step to see first: what to do, with the start of what comes of it.
  function look({item}) {
    const all = item.getBoundingClientRect();
    const part = {read: form.choices, run: run.querySelector('.controls'), why: code, fix: run.querySelector('.controls')}[current];
    const box = item.contains(part) && part.getClientRects().length ? part.getBoundingClientRect() : all;
    return Math.min(all.bottom, box.bottom + (current === 'run' ? 170 : 8));
  }
  // Keeps the title where the learner tapped. Then the page glides only as far
  // as the first look needs, and never past the title.
  function settle(step, before) {
    const top = () => step.button.getBoundingClientRect().top;
    let by;
    if (wide.matches) {
      // The code and Output line up with the screen once, and then stay.
      const place = bench.getBoundingClientRect();
      const line = place.top > 9 && place.bottom > height() || place.top < 0 ? place.top - 8 : 0;
      by = top() - line < 8 ? top() - 8 : line;
    } else {
      const kept = top() - before;
      if (Math.abs(kept) > 1) scrollBy({top: kept, behavior: 'instant'});
      const over = look(step) - height() + 8;
      by = over > 0 ? Math.min(over, top() - 8) : 0;
      if (top() - by < 8) by = top() - 8;
    }
    reserve(by);
    glide(by);
  }
  // The check's result stands above the code that its hint is about.
  function showResult() {
    const box = form.fixFeedback.getBoundingClientRect();
    const part = form.donebar.hidden ? wide.matches ? form.fixFeedback : code : form.donebar;
    const over = part.getBoundingClientRect().bottom - height() + 8;
    glide(box.top < 8 ? box.top - 8 : over > 0 ? Math.min(over, box.top - 8) : 0);
  }
  function glide(by) {
    if (Math.abs(by) <= 1) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm) {
      gliding = true;
      clearTimeout(rest);
      rest = setTimeout(arrived, 900);
    }
    scrollBy({top: by, behavior: calm ? 'instant' : 'smooth'});
  }
  function arrived() {
    if (!gliding) return;
    gliding = false;
    quiet = performance.now();
  }

  const expand = ({body, button}, open) => {
    // Where the browser can, a word searched for in a closed step opens it.
    if (open) body.removeAttribute('hidden');
    else if (!body.hasAttribute('hidden')) body.setAttribute('hidden', 'onbeforematch' in body ? 'until-found' : '');
    button.setAttribute('aria-expanded', String(open));
  };

  // push: a new entry for Back. focus and place: as after the learner's own tap.
  function open(id, {push = true, focus = true, place = true, keep = true} = {}) {
    const step = row(id), before = step.button.getBoundingClientRect().top;
    // Nothing slides while the steps change.
    root.style.minHeight = root.offsetHeight + 'px';
    current = root.dataset.current = id;
    notice.remove();
    for (const other of rows) {
      expand(other, other === step);
      if (other === step) other.button.setAttribute('aria-current', 'step');
      else other.button.removeAttribute('aria-current');
    }
    arrange();
    rightProgram();
    render();
    if (push) history.pushState({step: id}, '', '#' + step.button.id);
    // The button that was tapped is gone. The title of the step is the next
    // thing to read, for a keyboard and for a screen reader. No phone keyboard opens.
    if (focus) step.button.focus({preventScroll: true});
    if (place) settle(step, before);
    else reserve();
    quiet = performance.now();
    if (keep) moved();
  }

  // The step as the lesson's record has it, without moving the page.
  function restart(place) {
    const inside = root.contains(document.activeElement);
    ({ran, told} = place);
    open(place.step, {push: false, focus: false, place: false, keep: false});
    history.replaceState({...history.state, step: place.step}, '', location.pathname);
    // What had the focus may have gone with its step.
    if (inside && !document.activeElement?.getClientRects().length || inside && document.activeElement === document.body)
      row(current).button.focus({preventScroll: true});
    quiet = -Infinity;
  }

  const cleanup = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    cleanup.push(() => target.removeEventListener(type, handler, options));
  };
  root.addEventListener('click', event => {
    const onwardTo = event.target.closest('[data-next]')?.dataset.next;
    const step = rows.find(({button}) => button.contains(event.target));
    if (!onwardTo && !step || tooSoon()) return;
    // A tap on the open step closes it. One that a search opened becomes the step.
    if (step && step.id === current) {
      expand(step, step.body.hasAttribute('hidden'));
      reserve();
    } else open(onwardTo ?? step.id);
  });
  for (const step of rows) step.body.addEventListener('beforematch', () => expand(step, true));
  // The code and Build and run move in and out below the tapped line: it stays.
  let line = null;
  trial?.querySelector('summary').addEventListener('click', event => { line = event.currentTarget.getBoundingClientRect().top; });
  trial?.addEventListener('toggle', () => {
    root.style.minHeight = root.offsetHeight + 'px';
    arrange();
    const by = line === null ? 0 : trial.firstElementChild.getBoundingClientRect().top - line;
    if (Math.abs(by) > 1) scrollBy({top: by, behavior: 'instant'});
    line = null;
    reserve();
  });
  const named = () => rows.find(({button}) => '#' + button.id === location.hash)?.id;
  // Back and forward between the steps. The browser moves the focus after this
  // event, so the step opens after that. Another page is the router's.
  listen(window, 'popstate', event => {
    const id = event.state?.step ?? named() ?? 'read';
    setTimeout(() => {
      if (!left && location.pathname === path && id !== current) open(id, {push: false});
    }, 50);
  });
  listen(window, 'scrollend', arrived);
  listen(wide, 'change', () => {
    arrange();
    reserve();
  });
  // The left side is never taller than what a keyboard leaves of the screen. The
  // page keeps its height meanwhile: if it shrank with the window, WebKit would
  // cut the scroll position to the short page, and it would jump when the window grows.
  // A browser also sends this event when nothing has changed.
  let broad = innerWidth, tall = height();
  const seen = () => {
    const turned = innerWidth !== broad;
    if (!turned && height() === tall) return;
    broad = innerWidth;
    tall = height();
    if (!turned) root.style.minHeight = root.offsetHeight + 'px';
    root.style.setProperty('--seen', Math.round(height()) + 'px');
    if (turned) reserve();
  };
  if (globalThis.visualViewport) listen(visualViewport, 'resize', seen);

  return {
    changed, render, restart, reserve,
    // The first step to show: the one the address names, or where the learner was.
    start(place) {
      ({ran, told} = place);
      root.style.setProperty('--seen', Math.round(height()) + 'px');
      const id = named() ?? place.step;
      open(id, {push: false, focus: false, place: false, keep: false});
      history.replaceState({...history.state, step: id}, '');
      if (named() && document.documentElement.scrollTop) row(id).button.scrollIntoView({block: 'nearest', behavior: 'instant'});
      // Nothing has gone from under a finger yet.
      quiet = -Infinity;
    },
    // The question again, from the start.
    ask() {
      ran = '';
      told = false;
      open('read', {push: current !== 'read', focus: false});
    },
    // The output of the program as given, kept with the learner's place.
    answered(output) { ran = output; },
    get ran() { return ran; },
    record: () => ({step: current, ran, told}),
    // News for the learner when the status line is not in the open step.
    say(words) {
      if (lesson.status.getClientRects().length && !lesson.status.closest('[hidden]')) return;
      notice.textContent = words;
      row(current).body.prepend(notice);
      if (form.announce) form.announce.textContent = words;
    },
    focus: () => row(current).button.focus({preventScroll: true}),
    remove() {
      left = true;
      clearTimeout(rest);
      cleanup.forEach(undo => undo());
    },
  };
}
