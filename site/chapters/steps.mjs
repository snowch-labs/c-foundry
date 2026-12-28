// A lesson as four steps, over the same lesson form (pilot.mjs). A page opts in
// with <ol class="steps">: its items hold the parts of the form in reading
// order, all of them open, so the page is whole without scripts and on paper.
//
// Here each title becomes a button and one step is open. The learner's own tap
// closes it to a row with its result and opens the next. Nothing opens or closes
// by itself, nothing is locked, and a tap on any row opens that step.
//
// A learner may be early in any step. One rule holds for all of them: the text
// names only what is in view, and the one main button does what is needed next.
// MIGRATION-PILOT.md lists each state with its text and its main button.
//
// There is one editor and one Output. On a phone they go into the step that
// needs them. From 48rem they stay on the left, and the steps change beside them.
//
// The titles are headings with buttons, not <summary> elements, so that a list of
// headings has the steps.

import { push as pushEntry, revise as reviseEntry } from '../entries.mjs';
import { mountLessonStart } from '../shell/lesson-start.mjs';
import { files } from './messages.mjs';

const WIDE = '(min-width: 48rem)';
export const STEPS = ['read', 'run', 'why', 'fix'];
const ONWARD = {run: 'Next: run the program', why: 'Next: what happened', fix: 'Next: fix a program'};
// A tap meant for something that has just gone must do nothing.
const REST_MS = 350;

// Where a saved lesson continues. A record from the long form names no step.
// With the faulty program in its editor, the learner was fixing it. A marked
// guess was read there, so it goes on at what happened.
export function placeOf(draft) {
  const ran = typeof draft?.ran === 'string' ? draft.ran : '';
  // Whether the fix in the record passed. The long form did not say. There, work
  // on the fix of a finished lesson counts as the fix that passed.
  const fixed = draft?.done === true && (draft.fixed ?? typeof draft.fix === 'string') === true;
  if (STEPS.includes(draft?.step)) return {step: draft.step, ran, told: draft.told === true, walked: draft.walked === true || draft.step === 'fix' || draft.done === true, fixed};
  const marked = draft?.form === 2 && draft.marked === true;
  const step = draft?.form === 2 && draft.mode === 'fix' ? 'fix' : marked ? 'why' : 'read';
  return {step, fixed, told: marked, walked: marked, ran: marked && draft.mode !== 'fix' && typeof draft.output?.last === 'string' ? draft.output.last : ''};
}

function make(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// A program as text to read: a program of several files shows each file under its name.
function programView(text) {
  const parts = files.split(text);
  if (!parts) return make('pre', 'code-block', text.trimEnd());
  const box = make('div', 'file-listing');
  for (const part of parts) box.append(make('p', 'file-listing-name', part.name), make('pre', 'code-block', part.text.trimEnd()));
  return box;
}

// Only new words are written. A tap on a button takes the focus from the number
// that the learner typed, which draws the steps again in the middle of the tap.
// WebKit drops a tap whose words were replaced meanwhile.
function write(node, words) {
  if (node.textContent !== words) node.textContent = words;
}

// Not in a closed step or a closed list. An empty line has no size, but it counts.
const visible = node => node.checkVisibility?.() ?? !node.closest('[hidden], details:not([open])');

// bring(mode) puts the example or the faulty program in the editor. moved()
// saves the learner's place, and never over newer work from another tab.
export function mountSteps(lesson, {bring, moved}) {
  const {article, form, walk} = lesson, root = article.querySelector('.lesson-form');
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
    const line = make('p', 'step-next'), button = make('button', 'primary', ONWARD[id]);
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
  // A program that asks (data-typed) stands above its question, so the learner
  // sees the line that waits. Other programs fold away below their output.
  const typed = article.dataset.typed !== undefined;
  const listing = typed ? make('div') : fold(files.split(lesson.code.defaultValue) ? 'Show the program' : article.dataset.compiler === 'gpu' ? 'Show main.cu' : 'Show main.c');
  listing.append(slots.run.code);
  if (typed) slots.run.run.before(listing);
  // What a step needs before it can go on: a line, and the button that does it.
  const need = act => {
    const box = make('div', 'step-need'), button = make('button');
    button.type = 'button';
    button.addEventListener('click', act);
    box.append(make('p'), button);
    return box;
  };
  const again = need(() => {
    const step = row('run'), before = step.button.getBoundingClientRect().top;
    root.style.minHeight = root.offsetHeight + 'px';
    lesson.reset.click();
    if (edited()) reserve();
    else settle(step, before);
  });
  again.lastChild.textContent = 'Reset example';
  const onward = next('why');
  // The result of the guess stands below Output, as soon as the program has run.
  const verdictLine = form.feedback.nextElementSibling;
  row('run').body.append(again, form.feedback, verdictLine, onward, ...typed ? [] : [listing]);
  const why = row('why').body, trial = why.querySelector('.lesson-try');
  const first = need(() => { if (!tooSoon()) open('run'); });
  first.lastChild.className = 'primary';
  why.prepend(first);
  form.explain.before(slots.why.code);
  const last = next('fix');
  form.explain.after(last);
  // Trying a change needs the code and Build and run, so they come along.
  const trying = {code: slot(), run: slot()};
  if (trial) {
    trial.open = false;
    trial.append(trying.code, trying.run);
  }
  const example = fold('Show the example again');
  const source = programView(lesson.code.defaultValue);
  // On paper the question keeps its program, also while the editor holds the other one.
  const paper = source.cloneNode(true);
  paper.classList.add('step-paper');
  slots.read.code.after(paper);
  source.tabIndex = 0;
  if (source.matches('div')) source.setAttribute('role', 'group');
  source.setAttribute('aria-label', 'The example');
  example.append(source);
  const how = form.section.querySelector('.step-how'), end = make('div');
  end.append(form.fixFeedback, ...lesson.answer ? [lesson.answer] : [], form.redo.parentNode, form.donebar);
  // The program is in the editor. On paper it is here too.
  const given = form.section.querySelector('[data-fix-source]');
  given.hidden = true;
  // A program of several files stands on paper file by file, without its #file lines.
  if (files.split(given.textContent)) {
    const listing = programView(given.textContent);
    listing.classList.add('fix-paper');
    given.classList.add('has-paper');
    given.after(listing);
  }
  // Below the program, Build and run and Output: the result comes last, where the learner looks after a run.
  row('fix').body.append(example, slots.fix.code, slots.fix.run, end);
  // The fix step's program changed since the learner's last visit.
  const news = make('p', 'step-news');
  form.goal.before(news);
  // The question changed since then, and with it the program.
  const asked = make('p', 'step-news');
  row('read').body.prepend(asked);
  // Work on the old program, at the end of the step. A tap copies it.
  const old = fold('Your old program'), oldCode = make('pre', 'code-block'), copy = make('button', '', 'Copy your old program'), copied = make('span');
  oldCode.tabIndex = 0;
  oldCode.setAttribute('aria-label', 'Your old program');
  copy.type = 'button';
  copied.setAttribute('role', 'status');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(oldCode.textContent);
      write(copied, ' Copied.');
    } catch {
      getSelection().selectAllChildren(oldCode);
      write(copied, ' Selected. Copy the program from here.');
    }
  });
  const copyLine = make('p', 'step-copy');
  copyLine.append(copy, copied);
  old.append(oldCode, copyLine);
  row('fix').body.append(old);
  const notice = make('p', 'page-note step-notice'), wait = make('p', 'page-note step-wait');
  // The fix that passed. While it is in the editor, the next lesson is the main button.
  let passed = null;
  const finished = () => lesson.done && passed !== null && lesson.fix === passed;
  const arrive = place => {
    ({ran, told, walked} = place);
    walk?.wait(!walked);
    passed = place.fixed && lesson.fix !== form.fix.faulty ? lesson.fix : null;
  };
  // The program of the step, and whether a build of the other one still holds the editor.
  const program = () => current === 'fix' ? 'fix' : 'example';
  const waiting = () => lesson.busy && lesson.mode !== program();
  // Whether the program of the open step runs or waits for the learner, beside its field.
  const asking = () => Boolean(lesson.session?.begun) && lesson.session.mode === program() && here().run !== undefined;
  const edited = () => (lesson.mode === 'fix' ? lesson.example : code.querySelector('textarea').value) !== lesson.code.defaultValue;

  // The text above the steps is about the example, and the fix has a program of its own.
  const opening = mountLessonStart(root.parentElement.querySelector(':scope > .intro'));
  const wide = matchMedia(WIDE), path = location.pathname;
  let current = 'read', ran = '', told = false, walked = false, wasBusy = false, left = false;
  let quiet = -Infinity, gliding = false, rest = 0, drawn = false;
  // The learner steps through the picture, and the rest of the text waits.
  const walking = () => Boolean(walk) && !walked;
  // The other parts of the step that wait with the text.
  if (walk) for (const part of [last, trial]) part?.classList.add('fig-later');
  if (walk) walk.ended = () => {
    walked = true;
    arrange();
    render();
    reserve();
    moved();
  };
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
  const here = () => wide.matches ? {code: bench, run: bench} : current === 'why' && !lesson.marked ? slots.read :
    current === 'why' && trial?.open && !walking() ? trying : slots[current];
  function arrange() {
    root.classList.toggle('is-wide', wide.matches);
    const places = here();
    put(places.code, code);
    // Where the open step has no use for it, Build and run waits in its own.
    put(places.run ?? slots.run.run, run);
  }

  // A lettered choice with its words, so that nobody has to go back to read it.
  function spelled(value) {
    const label = [...form.choices?.querySelectorAll('.lesson-choice') ?? []].find(item => item.querySelector('input').value === value);
    // A choice named by a word, such as No, says enough by itself.
    if (label?.querySelector('.lesson-letter')?.textContent !== value) return value;
    const letter = label.querySelector('.lesson-letter');
    const words = [...letter.nextElementSibling.childNodes].map(node => node.textContent).join(' ')
      .trim().replace(/\s*\n\s*/g, ' / ').replace(/ +/g, ' ');
    return value + ', ' + (words.length > 40 ? words.slice(0, 39).trimEnd() + '…' : words);
  }

  // Once the program has run, the choices say which one is the answer and which one
  // was the guess. They take no other guess then: Try again does.
  function markChoices() {
    for (const label of form.choices?.querySelectorAll('.lesson-choice') ?? []) {
      const input = label.querySelector('input'), guessed = lesson.marked && input.value === lesson.choice, answer = lesson.marked && input.value === form.answer;
      input.disabled = lesson.marked;
      label.classList.toggle('is-answer', answer);
      label.classList.toggle('is-guess', guessed && !answer);
      let mark = label.querySelector('.lesson-verdict');
      if (!answer && !guessed) { mark?.remove(); continue; }
      if (!mark) label.append(mark = make('span', 'lesson-verdict'));
      write(mark, answer ? guessed ? 'Your guess was right' : 'The answer' : 'Your guess');
    }
  }

  function render() {
    const {marked, choice, done} = lesson, right = !choice || !form.feedback.classList.contains('is-wrong');
    // What happened gives the answer, so its row shows it only once it was read.
    told = marked && (told || current === 'why');
    const ended = ran.trimEnd().split('\n').at(-1).slice(0, 60);
    const asks = mode => lesson.session?.waiting && lesson.mode === mode;
    const running = mode => (lesson.busy || lesson.session) && lesson.mode === mode, missed = mode => lesson.missed?.mode === mode;
    // The run answers the question, so from then on its step says whether the guess was right.
    const wrong = marked && !right;
    const verdict = (/[.!?…]$/.test(spelled(choice)) ? ' ' : '. ') + (right ? 'It was right.' : 'It was not right.');
    const seen = {read: marked && Boolean(choice) && right, run: marked, why: told && current !== 'why', fix: done};
    const result = {
      read: choice ? 'Your guess: ' + spelled(choice) + (marked ? verdict : '') : marked ? 'No guess' : '',
      run: asks('example') ? 'Waiting for you' : running('example') ? 'Still running' : !marked && missed('example') ? 'The program did not finish' :
        !marked || !ran ? '' : /(^|\n\n)\w+ errors:\n/.test(ran) ? 'The program did not build' : 'Output ended with: ' + ended,
      why: !told ? '' : !choice ? 'Answer: ' + form.answerText : right ? 'Your guess was right' : 'The answer was ' + spelled(form.answer),
      fix: asks('fix') ? 'Waiting for you' : running('fix') ? 'Still running' : missed('fix') ? 'The program did not finish' : done ? 'Fixed' : lesson.fix !== null && lesson.fix !== form.fix.faulty ? 'Not fixed yet' : '',
    };
    const title = row(current).button, stood = title.getBoundingClientRect().top;
    for (const {id, item, result: line, done: word} of rows) {
      item.classList.toggle('is-done', seen[id]);
      item.classList.toggle('is-missed', id === 'read' && wrong);
      // While the step is closed its line says the same.
      write(word, seen[id] ? ', done' : id === 'read' && wrong && current === id ? ', not right' : '');
      write(line, result[id]);
    }
    markChoices();
    // A result line that comes in a step above moves the open step down. Not
    // every browser keeps the page still by itself. The first draw moves nothing.
    const slid = title.getBoundingClientRect().top - stood;
    if (drawn && !wide.matches && stood < height() && Math.abs(slid) > 1) scrollBy({top: slid, behavior: 'instant'});
    asked.hidden = !lesson.newQuestion || Boolean(choice) || marked;
    write(asked, 'This program and its question are new since your last visit, so your guess is cleared.' + (done ? ' The lesson stays done.' : ''));
    if (current === 'read' && !asked.hidden) lesson.unasked = false;
    // Without a guess the way on is there, but it is not what the page asks for.
    // Once the program ran, as with Build and run beside this step on a wide
    // screen, the way on is the result, not a run again.
    const leave = row('read').body.querySelector('[data-next]');
    leave.dataset.next = 'run';
    write(leave, marked ? 'Next: see the result' : choice ? ONWARD.run : 'Go to step 2 without a guess');
    leave.classList.toggle('primary', Boolean(choice || marked) && !asking());
    // One main button at a time: what is needed next. That is Build and run, until
    // the program has run or is fixed.
    root.classList.toggle('is-onward', current === 'fix' ? finished() : current !== 'run' || marked || changedRun());
    // While a program runs, Enter or Stop program is what it needs, beside it.
    root.classList.toggle('is-asking', asking());
    last.firstChild.classList.toggle('primary', marked && !asking());
    for (const button of [onward.firstChild, first.lastChild]) button.classList.toggle('primary', !asking());
    onward.hidden = !marked;
    again.lastChild.classList.toggle('primary', changedRun() && !asking());
    why.classList.toggle('is-walking', marked && walking());
    if (trial) trial.hidden = !marked;
    // What had the focus may go with its line.
    const held = first.contains(document.activeElement);
    first.hidden = marked;
    if (held && marked) row(current).button.focus({preventScroll: true});
    const [words, name] = edited() ? ['The question is about the program as given. You have changed the program.', running('example') ? 'See the program run' : 'Reset and run'] :
      asks('example') ? ['The program is waiting for you to type. The explanation comes here when the program ends.', 'Type your answer'] :
      running('example') ? ['The program has not finished. The explanation comes here when the program ends.', 'See the program run'] :
      missed('example') ? ['The program did not finish. Step 2 says why.', 'Run the program again'] :
      ['Run the program first. The explanation comes here when the program ends.', 'Run the program'];
    write(first.firstChild, words);
    write(first.lastChild, 'Go to step 2: ' + name);
    // A build of the other program holds the editor. The step says so, and leaves
    // out what is about a program that is not there yet.
    root.classList.toggle('is-waiting', waiting());
    root.classList.toggle('is-fixing', lesson.mode === 'fix');
    if (waiting()) {
      wait.textContent = current === 'fix' ? 'The program to fix comes when this build ends.' : 'The example comes back when this build ends.';
      if (wait.parentNode !== row(current).body) row(current).body.prepend(wait);
    } else wait.remove();
    // A hint may speak of the example, and the editor holds the faulty program.
    example.hidden = form.fixFeedback.hidden || !form.fixFeedback.classList.contains('is-wrong');
    // A problem with saving shows in every step, also where the code does not.
    const {storage} = lesson, lost = storage.classList.contains('is-problem') && !visible(code);
    if (!lost) {
      if (!code.contains(storage)) lesson.position.before(storage);
    } else if (storage.parentNode !== row(current).body) row(current).body.prepend(storage);
  }

  // The output is of a changed example, which does not answer the question.
  const changedRun = () => !lesson.marked && !lesson.busy && !lesson.session && lesson.mode === 'example' && edited() && lesson.source !== undefined &&
    lesson.source === lesson.shown && lesson.source !== lesson.code.defaultValue;
  // Output has what the compiler said, not what a program printed.
  const failed = () => lesson.shown !== undefined && lesson.source !== lesson.shown;
  // The way back to the example as given, in Run it. It comes and goes when a step
  // opens or a build ends, not while the learner types. After a failed build
  // the code opens beside its messages, with its own Reset.
  function offerReset() {
    again.hidden = lesson.marked || lesson.busy || lesson.session !== null || lesson.mode !== 'example' || !edited() || failed();
    again.firstChild.textContent = (changedRun() ? 'Output is from the changed program.' : 'You have changed the program.') + ' The question is about the program as given.';
  }

  // A program that is fixed has no fault to look for. On a later visit even the goal,
  // which names the fault, is no longer true: Lesson done and Try again are enough.
  // The lines are above the code, so they change with a step or a build, not while the learner types.
  function tidyFix() {
    if (how) how.hidden = finished();
    form.goal.hidden = finished() && form.fixFeedback.hidden;
    if (form.wanted) form.wanted.hidden = form.goal.hidden;
    news.hidden = !lesson.renewed || finished();
    old.hidden = !lesson.oldFix || finished();
    write(oldCode, lesson.oldFix ?? '');
    write(news, 'This step has a new program since your last visit.' +
      (lesson.oldFix ? ' Your fix for the old program is no longer in the editor. You can read and copy your fix at the end of this step.' : '') +
      (lesson.done ? ' The lesson stays done.' : ''));
    if (current === 'fix' && !news.hidden) lesson.unread = false;
    if (finished()) form.redo.parentNode.hidden = false;
    lesson.describe(lesson.mode === 'fix' && !form.goal.hidden);
  }

  // The steps before the fix are about the example, and the fix has its own
  // program. While a build runs the editor stays as it is, and changes after it.
  const rightProgram = () => { if (!lesson.busy) bring(program()); };

  // Called after anything changed in the lesson.
  function changed() {
    const ended = wasBusy && !lesson.busy, came = ended && lesson.mode !== program();
    if (!wasBusy && lesson.busy) notice.remove();
    wasBusy = lesson.busy;
    // A build that failed needs the code beside its messages.
    if (ended && !typed && current === 'run' && lesson.mode === 'example' && failed()) listing.open = true;
    const checked = ended && current === 'fix' && lesson.mode === 'fix' && !form.fixFeedback.hidden;
    // The page keeps its height until it is clear where the result stands.
    if (checked) root.style.minHeight = root.offsetHeight + 'px';
    rightProgram();
    arrange();
    render();
    offerReset();
    tidyFix();
    if (came && form.announce) form.announce.textContent = (current === 'fix' ? 'The program to fix' : 'The example') + ' is in the editor now.';
    if (ended) { showOutput(); showNext(); }
    if (checked) showResult();
  }

  // On a wide screen that is not tall the left side scrolls inside itself. Build
  // and run stays in view with as much of Output as there is room for. Run it
  // makes that room when it opens, so little moves when the program ends.
  function showOutput(room = false) {
    if (!wide.matches) return;
    const frame = bench.getBoundingClientRect();
    const top = run.querySelector('.controls').getBoundingClientRect().top - frame.top - 8;
    const over = lesson.output.getBoundingClientRect().bottom - frame.bottom + 8;
    bench.scrollTop += top < 0 ? top : Math.max(0, room ? top : Math.min(over, top));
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

  // On a phone, what a program printed and the result of the guess can take more room
  // than step 2 made when it opened. Build and run stays in view.
  function showNext() {
    if (wide.matches || current !== 'run' || onward.hidden) return;
    const over = onward.getBoundingClientRect().bottom - height() + 8;
    if (over > 0) glide(Math.min(over, run.querySelector('.controls').getBoundingClientRect().top - 8));
  }

  // Below Build and run: room for a short Output, the result of the guess and the
  // button that comes after it. A page whose Output is long, as with compiler errors, says so.
  // A lesson that always uses GCC says so there when the learner chose TinyCC.
  const long = run.hasAttribute('data-long-output') ? 174 : 0, room = 480 + long;
  const note = () => {
    const line = run.querySelector('[data-uses-gcc]');
    return line ? line.offsetHeight + 12 : 0;
  };
  // The part of a step to see first: what to do, with the start of what comes of it.
  function look({item}) {
    const all = item.getBoundingClientRect();
    if (asking()) return lesson.input.form.getBoundingClientRect().bottom + 8;
    const part = {read: form.choices, run: run.querySelector('.controls'), why: code, fix: run.querySelector('.controls')}[current];
    const box = item.contains(part) && part.getClientRects().length ? part.getBoundingClientRect() : all;
    if (current === 'run') return Math.max(box.bottom + room + note(), again.hidden ? 0 : again.getBoundingClientRect().bottom + 40);
    return Math.min(all.bottom, box.bottom + 8);
  }
  // Keeps the title where the learner tapped. Then the page glides only as far
  // as the first look needs, and never past the title.
  function settle(step, before) {
    const top = () => step.button.getBoundingClientRect().top;
    let by;
    if (wide.matches) {
      // The code and Output line up with the screen once, and then stay.
      const place = bench.getBoundingClientRect();
      const line = place.top > 9 && place.bottom + long > height() || place.top < 0 ? place.top - 8 : 0;
      by = top() - line < 8 ? top() - 8 : line;
    } else {
      const kept = top() - before;
      if (Math.abs(kept) > 1) scrollBy({top: kept, behavior: 'instant'});
      const over = look(step) - height() + 8;
      // The field of a program that waits matters more than the title.
      by = over <= 0 ? 0 : asking() ? over : Math.min(over, top() - 8);
      if (top() - by < 8 && !asking()) by = top() - 8;
    }
    reserve(by);
    glide(by);
  }
  // The check's result stands last, below Output.
  function showResult() {
    const box = form.fixFeedback.getBoundingClientRect();
    // With what comes after it: the finished message, or the answer when that is offered.
    const part = [form.donebar, lesson.answer].find(node => node && visible(node)) ?? form.fixFeedback;
    const over = part.getBoundingClientRect().bottom - height() + 8;
    const by = box.top < 8 ? box.top - 8 : over > 0 ? Math.min(over, box.top - 8) : 0;
    reserve(by);
    glide(by);
  }
  function glide(by) {
    if (Math.abs(by) <= 1) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm) {
      gliding = true;
      clearTimeout(rest);
      // Taps wait only while the page moves. Not every glide ends with scrollend:
      // one that has nowhere to go never starts.
      let y = scrollY, still = 0;
      const watch = () => {
        if (scrollY !== y) [y, still] = [scrollY, 0];
        else still += 1;
        if (still < 5) rest = setTimeout(watch, 40);
        else arrived();
      };
      rest = setTimeout(watch, 40);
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
    // The text above the steps may close or open. The steps keep their place on the screen.
    const at = root.getBoundingClientRect().top;
    opening.fold(id === 'fix');
    const slid = root.getBoundingClientRect().top - at;
    if (place && Math.abs(slid) > 1) scrollBy({top: slid, behavior: 'instant'});
    arrange();
    rightProgram();
    render();
    offerReset();
    // Chrome can show nothing of a part that moved while its step was closed, in a
    // tab in the background. Put in place once more, it shows.
    for (const part of [run, code]) {
      const place = part.parentElement;
      if (!part.getClientRects().length && place?.getClientRects().length) place.insertBefore(part, part.nextSibling);
    }
    tidyFix();
    bench.scrollTop = 0;
    if (id === 'run') showOutput(true);
    // On a wide screen the field stays in sight in every step of its program.
    if (wide.matches && asking()) lesson.input.reveal();
    if (push) pushEntry({step: id}, '#' + step.button.id);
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
    arrive(place);
    open(place.step, {push: false, focus: false, place: false, keep: false});
    reviseEntry({step: place.step}, path);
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
  // The words of a run make the left side taller. It keeps its place then too.
  const grown = new ResizeObserver(() => { if (wide.matches && !left) reserve(); });
  grown.observe(bench);
  cleanup.push(() => grown.disconnect());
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
    // Output, and the block beside the steps, have another height now, so the field has moved.
    if (asking() && lesson.input.form.contains(document.activeElement)) lesson.input.reveal();
  };
  if (globalThis.visualViewport) listen(visualViewport, 'resize', seen);

  return {
    changed, render, restart, reserve, finished,
    // The first step to show: the one the address names, or where the learner was.
    start(place) {
      arrive(place);
      root.style.setProperty('--seen', Math.round(height()) + 'px');
      const id = named() ?? place.step;
      open(id, {push: false, focus: false, place: false, keep: false});
      reviseEntry({step: id});
      if (named() && document.documentElement.scrollTop) row(id).button.scrollIntoView({block: 'nearest', behavior: 'instant'});
      // Nothing has gone from under a finger yet.
      quiet = -Infinity;
      drawn = true;
    },
    // The question again, from the start.
    ask() {
      ran = '';
      told = walked = false;
      walk?.wait(true);
      open('read', {push: current !== 'read', focus: false});
    },
    // The program that passed the check, or null.
    passed(program) { passed = program; },
    // The output of the program as given, kept with the learner's place.
    answered(output) { ran = output; },
    get ran() { return ran; },
    get current() { return current; },
    record: () => ({step: current, ran, told, walked: walked || undefined, fixed: finished()}),
    // News for the learner when the status line is not in the open step.
    say(words) {
      if (visible(lesson.status)) return;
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
