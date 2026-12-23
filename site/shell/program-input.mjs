// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: type into a running program. An output block
// becomes a transcript: what the program printed and what the learner typed,
// in order. Under it, once the program has asked, is a typing area: a sentence
// that says that the program waits, one field and Enter. Stop is not there. It
// stands with the controls that start programs, and this file shows and hides it.
//
// The field stays in place, and keeps the focus, from the program's first
// question to its end. Moving or hiding it between questions would close and
// reopen a phone's keyboard each time. A line entered while the program is
// busy is kept and sent when the program asks, as a terminal does.
//
// This file knows nothing about the runtime. The course starts the program,
// calls ask(), wrote() and ended(), and gets each line through onLine. Its
// tasks can follow the program with followProgram().

// The program's question: the last line it printed, or '' for none.
export function questionIn(text) {
  return text.replace(/\n$/, '').split('\n').at(-1).trim();
}

// What the program has printed since the last line was typed, on one line: its
// question, and before it the reason when an answer was not right. If that is
// long, only its last lines.
function lastWords(text, most = 300) {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  while (lines.length > 1 && lines.join(' ').length > most) lines.shift();
  return lines.join(' ').slice(-most);
}

// What the page says when the program waits, {words, question}. The words stand
// above the field. The question, with what the program printed before it, is
// already on screen, so only a screen reader is given it again. text: what the
// program has printed since the last line was typed. typed: whether a line was
// typed before.
export function waitingMessage(text, typed) {
  const question = lastWords(text);
  if (question) return {words: 'The program is waiting for you.', question};
  return {words: typed ? 'The program read that line, and is still waiting for input.' :
    'The program is waiting for input. It has not said what it wants.', question};
}

// The phone keyboard for a question: 'number' or 'text'. The letters keyboard
// has digits too, so it is never a dead end, and the number keyboard is. So
// this answers 'number' only when the question clearly asks for one.
export function keyboardFor(question) {
  return /\bnumbers?\b|\bhow (?:many|much|old)\b|\d\s*(?:to|-|–|\.\.)\s*\d/i.test(question) ? 'number' : 'text';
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

// Follow a program until it waits for input or ends. For a course task, whose
// guest.console has the runtime's commands (runtime-frame.mjs).
// turn: the reply of guest.console.open, type or end, or a promise of it.
// heard(out, running): gets each part of the output as it comes.
// stopping(): true once the learner chose Stop; the program is then closed.
// Resolves with the last reply, {state, status, ms, out}, whose state is
// wait, exit, time, output, stop or gone.
export async function followProgram(guest, turn, {heard, stopping} = {}) {
  for (;;) {
    turn = await turn;
    heard?.(turn.out, turn.state === 'run');
    if (turn.state !== 'run') return turn;
    turn = stopping?.() ? guest.console.close() : guest.console.more();
  }
}

// output: the element that shows the transcript (a pre).
// name: which program, for screen readers, such as "lesson 3.1".
// keyboard: 'auto' chooses a phone's keyboard from each question
//   (keyboardFor). 'number' always starts with the number keys. Both have a
//   switch to letters, and the learner's own choice stays. Any other value
//   offers letters only.
// end: true shows End input, for a lesson that teaches the end of input. Ctrl+D
//   in the empty field does the same in every lesson.
// stop: the course's Stop program button. It shows only while a program runs.
export function mountProgramInput(output, {name = '', keyboard = 'text', end = false, stop = null, onLine, onEnd, onStop}) {
  const doc = output.ownerDocument, view = doc.defaultView;
  const form = doc.createElement('form');
  form.className = 'program-input';
  form.hidden = true;
  form.noValidate = true;
  const id = 'program-input-' + Math.random().toString(36).slice(2);
  form.innerHTML = `<p class="program-waiting"></p>
<label for="${id}">Your answer<span class="visually-hidden"></span></label>
<div class="program-row"><input id="${id}" type="text" maxlength="1000" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="enter" aria-describedby="${id}-question">
<button type="submit" class="program-enter">Enter</button></div>
<p class="visually-hidden" id="${id}-question"></p>
<div class="program-more"><button type="button" role="switch" aria-checked="false" data-keys hidden><span class="program-switch" aria-hidden="true"></span>Letters keyboard</button><button type="button" data-end hidden>End input <small>(Ctrl+D)</small></button></div>`;
  output.after(form);
  output.classList.add('program-output');
  const field = form.querySelector('input'), question = form.querySelector(`#${id}-question`);
  const words = form.querySelector('.program-waiting'), row = form.querySelector('.program-row');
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
  // The field's description is its question, for a learner who comes back to
  // it. While the field has the focus it has none: the course announces the
  // question then, and a screen reader would say it twice.
  function describe() {
    const text = waiting && doc.activeElement !== field ? questionIn(since) : '';
    question.textContent = text && 'The program says: ' + text;
  }
  function refocus() {
    question.textContent = '';
    field.focus({preventScroll: true});
  }
  function send(line) {
    waiting = false;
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
    refocus();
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
  const stopped = () => onStop();
  stop?.addEventListener('click', stopped);

  // Which keyboard a phone shows. A tap on the switch also takes the focus away
  // and back, because some phones change the keyboard only then. A change that
  // the learner did not ask for never does: the keyboard could close for good.
  let chosen = false;
  function setKeys(letters) {
    field.inputMode = letters ? 'text' : 'numeric';
    keys.setAttribute('aria-checked', String(letters));
  }
  const choosing = keyboard === 'number' || keyboard === 'auto';
  if (choosing) {
    keys.hidden = !view.matchMedia?.('(any-pointer: coarse)').matches;
    keys.addEventListener('click', () => {
      chosen = true;
      setKeys(field.inputMode === 'numeric');
      if (doc.activeElement === field) { field.blur(); refocus(); }
    });
    setKeys(keyboard === 'auto');
  }

  // The room for several lines, where the output and the typing area fit on the
  // free part of the screen together. Else the output is as tall as its text.
  function fit() {
    output.classList.remove('program-tight');
    const height = view.visualViewport?.height ?? view.innerHeight;
    const both = form.getBoundingClientRect().bottom - output.getBoundingClientRect().top;
    output.classList.toggle('program-tight', both + 16 > height);
    output.scrollTop = output.scrollHeight;
  }
  // Keep the typing area, and the last lines of the output above it, on the
  // part of the screen that a phone's keyboard leaves free. If that is too
  // small for both, the field and the output matter more than the switch. A
  // course may put them in a block that scrolls: then that block moves first.
  function reveal() {
    if (form.hidden) return;
    fit();
    const seen = view.visualViewport;
    const top = seen?.offsetTop ?? 0, bottom = top + (seen?.height ?? view.innerHeight);
    const missing = (top, bottom) => {
      const text = output.getBoundingClientRect(), tail = Math.min(text.height, 72);
      const need = row.getBoundingClientRect().bottom, want = form.getBoundingClientRect().bottom;
      const by = Math.max(0, want - bottom + 8);
      return text.bottom - tail - by < top + 8 ? Math.max(text.bottom - tail - top - 8, need - bottom + 8) : by;
    };
    let block = form.parentElement;
    while (block && block !== doc.body && !(block.scrollHeight > block.clientHeight + 1 && /auto|scroll/.test(view.getComputedStyle(block).overflowY)))
      block = block.parentElement;
    if (block && block !== doc.body && block !== doc.documentElement) {
      const edge = block.getBoundingClientRect();
      block.scrollTop += missing(Math.max(top, edge.top), Math.min(bottom, edge.bottom));
    }
    const by = missing(top, bottom);
    if (Math.abs(by) > 1) view.scrollBy({top: by, behavior: 'instant'});
  }
  // A smaller screen also makes the output's box smaller: show its end again.
  const resized = () => {
    if (!waiting) return;
    output.scrollTop = output.scrollHeight;
    if (doc.activeElement === field) reveal();
  };
  view.visualViewport?.addEventListener('resize', resized);
  field.addEventListener('focus', reveal);
  field.addEventListener('blur', describe);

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
      output.classList.remove('program-tight');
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
    // The program runs on without waiting.
    running() {
      if (stop) stop.hidden = false;
      form.classList.remove('is-waiting');
      words.textContent = 'The program is running. What you enter now waits until it asks.';
    },
    // The program waits. Returns waitingMessage(), for the course to announce,
    // or null when a line entered early goes to it at once. The words are on
    // screen here, so the announcement is for screen readers only.
    ask() {
      const first = !asked;
      asked = true;
      form.hidden = false;
      if (stop) stop.hidden = false;
      waiting = true;
      form.classList.add('is-waiting');
      const message = waitingMessage(since, typed);
      words.textContent = message.words;
      // No new question, such as after an empty line: the keyboard stays.
      if (keyboard === 'auto' && !chosen && message.question) setKeys(keyboardFor(questionIn(since)) === 'text');
      if (first) {
        const active = doc.activeElement;
        if (!active || active === doc.body || active === this.from) refocus();
      }
      describe();
      if (first || doc.activeElement === field) reveal();
      if (!queued.length) return message;
      send(queued.shift());
      return null;
    },
    // The program ended or was stopped. next: the control to focus if the
    // learner was in the field.
    ended(next) {
      const inside = form.contains(doc.activeElement) || stop !== null && doc.activeElement === stop;
      waiting = false;
      queued = [];
      form.hidden = true;
      if (stop) stop.hidden = true;
      form.classList.remove('is-waiting');
      if (inside) next?.focus({preventScroll: true});
    },
    // As on a first visit: no transcript, and the page chooses the keyboard.
    reset() {
      this.ended(null);
      this.begin(null);
      chosen = false;
      if (choosing) setKeys(keyboard === 'auto');
    },
    remove() {
      view.visualViewport?.removeEventListener('resize', resized);
      stop?.removeEventListener('click', stopped);
      output.classList.remove('program-output', 'program-tight');
      form.remove();
    },
  };
}
