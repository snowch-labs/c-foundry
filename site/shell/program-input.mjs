// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: type into a running program. An output block
// becomes a transcript: what the program printed and what the learner typed,
// in order. Under it, while a program runs, is one field with Enter and Stop.
//
// The field stays in place, and keeps the focus, from the program's first
// question to its end. Moving or hiding it between questions would close and
// reopen a phone's keyboard each time. A line entered while the program is
// busy is kept and sent when the program asks, as a terminal does.
//
// This file knows nothing about the runtime. The course starts the program,
// calls ask(), wrote() and ended(), and gets each line through onLine.

// The program's question: the last line it printed, or '' for none.
export function questionIn(text) {
  return text.replace(/\n$/, '').split('\n').at(-1).trim();
}

// What the status line says when the program waits, {words, question}. The
// question is already on screen, above the field, so the status line gives it
// to a screen reader only. text: what the program has printed since the last
// line was typed. typed: whether a line was typed before.
export function waitingMessage(text, typed) {
  const question = questionIn(text);
  if (question) return {words: 'The program is waiting for you.', question};
  return {words: typed ? 'The program read that line, and is still waiting for input.' :
    'The program is waiting for input. It has not said what it wants.', question};
}

// A program stuck in a loop can print thousands of lines. Show the start and
// the end of such a part, and say how much is left out.
export function clip(text, most = 4000) {
  if (text.length <= most) return text;
  const end = Math.min(200, Math.floor(most / 4)), start = most - end;
  return text.slice(0, start) + '\n… ' + (text.length - most).toLocaleString('en') + ' more characters …\n' + text.slice(-end);
}

// One transcript part, {kind: 'out' or 'in', text}, as DOM. A typed line looks
// different from the output, and not by colour alone.
export function transcript(parts, doc = document) {
  return parts.filter(part => part.text).map(part => {
    if (part.kind !== 'in') return doc.createTextNode(clip(part.text));
    const typed = doc.createElement('span');
    typed.className = 'program-typed';
    typed.textContent = part.text;
    return typed;
  });
}

// output: the element that shows the transcript (a pre).
// name: which program, for screen readers, such as "lesson 3.1".
// keyboard: 'number' offers the number keys first on a phone; the learner can
//   change to letters. Any other value offers letters only.
// end: true shows End input, for a lesson that teaches the end of input. Ctrl+D
//   in the empty field does the same in every lesson.
export function mountProgramInput(output, {name = '', keyboard = 'text', end = false, onLine, onEnd, onStop}) {
  const doc = output.ownerDocument, view = doc.defaultView;
  const form = doc.createElement('form');
  form.className = 'program-input';
  form.hidden = true;
  form.noValidate = true;
  const id = 'program-input-' + Math.random().toString(36).slice(2);
  form.innerHTML = `<label for="${id}">Type here, then Enter<span class="visually-hidden"></span></label>
<div class="program-row"><input id="${id}" type="text" maxlength="1000" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="enter" aria-describedby="${id}-question">
<button type="submit" class="program-enter">Enter</button></div>
<p class="visually-hidden" id="${id}-question"></p>
<div class="program-more"><button type="button" data-keys hidden></button><button type="button" data-end hidden>End input <small>(Ctrl+D)</small></button><button type="button" data-stop>Stop program</button></div>`;
  output.after(form);
  const field = form.querySelector('input'), question = form.querySelector(`#${id}-question`);
  const keys = form.querySelector('[data-keys]'), endButton = form.querySelector('[data-end]');
  if (name) form.querySelector('label span').textContent = ' for ' + name;
  endButton.hidden = !end;
  let parts = [], waiting = false, asked = false, since = '', typed = false, queued = [];

  function draw() {
    output.replaceChildren(...transcript(parts, doc));
    output.scrollTop = output.scrollHeight;
  }
  function add(kind, text) {
    if (!text) return;
    if (parts.at(-1)?.kind === kind) parts.at(-1).text += text;
    else parts.push({kind, text});
  }
  function send(line) {
    waiting = false;
    form.classList.remove('is-waiting');
    since = '';
    typed = true;
    if (line === null) return onEnd();
    add('in', line + '\n');
    draw();
    onLine(line);
  }
  function enter(line) {
    if (waiting) send(line);
    else queued.push(line);
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    const line = field.value;
    field.value = '';
    // Tapping Enter takes the focus from the field, and closes the keyboard.
    field.focus({preventScroll: true});
    enter(line);
  });
  field.addEventListener('keydown', event => {
    if (event.key.toLowerCase() !== 'd' || !event.ctrlKey || event.metaKey || event.altKey || field.value) return;
    event.preventDefault();
    enter(null);
  });
  // The buttons must not take the focus on a tap: the keyboard would close.
  for (const button of [form.querySelector('.program-enter'), keys, endButton])
    button.addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse' && doc.activeElement === field) event.preventDefault(); });
  endButton.addEventListener('click', () => enter(null));
  form.querySelector('[data-stop]').addEventListener('click', () => onStop());

  function setKeys(number) {
    field.inputMode = number ? 'numeric' : 'text';
    keys.textContent = number ? 'Use letters' : 'Use numbers';
    // Some phones change the keyboard only when the field gets the focus again.
    if (doc.activeElement === field) { field.blur(); field.focus({preventScroll: true}); }
  }
  if (keyboard === 'number') {
    keys.hidden = !view.matchMedia?.('(any-pointer: coarse)').matches;
    keys.addEventListener('click', () => setKeys(field.inputMode !== 'numeric'));
    setKeys(true);
  }

  // Keep the question, which is the last line above the field, and the field on
  // the part of the screen that a phone's keyboard leaves free.
  function reveal() {
    if (form.hidden) return;
    const seen = view.visualViewport;
    const top = seen?.offsetTop ?? 0, bottom = top + (seen?.height ?? view.innerHeight);
    const row = form.getBoundingClientRect(), text = output.getBoundingClientRect();
    const line = Math.min(text.height, 72);
    let by = 0;
    if (row.bottom > bottom - 8) by = row.bottom - bottom + 8;
    if (text.bottom - line - by < top + 8) by = text.bottom - line - top - 8;
    if (Math.abs(by) > 1) view.scrollBy({top: by, behavior: 'instant'});
  }
  const resized = () => { if (doc.activeElement === field) reveal(); };
  view.visualViewport?.addEventListener('resize', resized);
  field.addEventListener('focus', reveal);

  return {
    form, field, reveal,
    get parts() { return parts; },
    get text() { return parts.map(part => clip(part.text)).join(''); },
    // A new program. from: the control that started it, which gives its focus
    // to the field. Focus anywhere else stays there.
    begin(from) {
      [parts, waiting, asked, since, typed, queued] = [[], false, false, '', false, []];
      field.value = '';
      this.from = from;
      draw();
    },
    wrote(text) {
      add('out', text);
      since += text;
      draw();
    },
    // The page's own words in the transcript, such as compiler warnings.
    note(text) {
      add('out', text);
      draw();
    },
    // The program runs on without waiting: show the row, for Stop.
    running() {
      form.hidden = false;
    },
    // The program waits. Returns waitingMessage()'s words for the status line,
    // or null when a line entered early goes to it at once.
    ask() {
      const first = !asked;
      asked = true;
      form.hidden = false;
      waiting = true;
      form.classList.add('is-waiting');
      question.textContent = questionIn(since) ? 'The program says: ' + questionIn(since) : '';
      const message = waitingMessage(since, typed);
      if (first) {
        const active = doc.activeElement;
        if (!active || active === doc.body || active === this.from) field.focus({preventScroll: true});
      }
      if (first || doc.activeElement === field) reveal();
      if (!queued.length) return message;
      send(queued.shift());
      return null;
    },
    // The program ended or was stopped. next: the control to focus if the
    // learner was in the field.
    ended(next) {
      const inside = form.contains(doc.activeElement);
      waiting = false;
      queued = [];
      form.hidden = true;
      form.classList.remove('is-waiting');
      if (inside) next?.focus({preventScroll: true});
    },
    remove() {
      view.visualViewport?.removeEventListener('resize', resized);
      form.remove();
    },
  };
}
