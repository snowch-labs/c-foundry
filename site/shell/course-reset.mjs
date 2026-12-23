// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: "Start the course again" in the Settings panel.
// It clears the learner's work in one course, after a question that says how
// much there is, and offers Undo until the learner works again or closes the tab.

const plural = (count, one, many) => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

export const defaultResetText = {
  start: 'Start the course again',
  question: (name, count) => `Start ${name} again? This clears your code, your answers and the done marks in ` +
    `${plural(count, 'lesson', 'lessons')}. Your settings, the saved files and other courses stay.`,
  // This browser had no room for the copy that Undo needs, so it asks once more.
  noUndo: 'This browser has no room to keep a copy of your work, so you cannot undo this. Clear it all the same?',
  confirm: 'Clear my work',
  cancel: 'Keep my work',
  failed: 'Your work could not be cleared. Nothing changed.',
  cleared: name => `Your work in ${name} is cleared.`,
  undo: 'Undo',
  undoLong: 'Bring my work back',
  undoFailed: 'Your work could not be brought back. Your browser may be out of room. The copy is still here until you close this tab. Try again.',
};

// Call it after the Settings panel is on the page. The course says what its work is:
//   isWork(key, value): whether this localStorage entry is the learner's work
//     in this course. Settings, saved files and other courses are not.
//   count(keys): how many lessons those entries are of; by default, one each.
//   mark(key): what stays in an entry's place, for a course whose other open
//     tabs tell a restart from cleared browser data by it; isWork(key, mark)
//     must be false. By default the entry goes.
//   home: the address of the course's contents, where the learner lands.
//   before: the element in the panel that the row goes before.
// Returns {show()}, to look at the learner's work again.
export function mountCourseReset({appId, name, isWork, count = keys => keys.length, mark = () => null, home,
  dialog = '#app-status-dialog', before = '#app-status-details', text: custom = {},
  storage = browserStorage('localStorage'), session = browserStorage('sessionStorage'),
  go = address => globalThis.location.assign(address), reload = () => globalThis.location.reload(),
  document: doc = globalThis.document} = {}) {
  if (!appId || !name || !home || typeof isWork !== 'function') throw new Error('mountCourseReset needs appId, name, home and isWork.');
  const text = {...defaultResetText, ...custom};
  const panel = doc.querySelector(dialog);
  if (!panel) throw new Error('mountCourseReset needs the Settings panel.');
  const COPY = `${appId}:cleared-work`;

  const section = doc.createElement('section');
  section.id = 'course-reset';
  section.hidden = true;
  section.innerHTML = `<div class="status-actions"><button type="button" id="course-reset-start"></button></div>
<div id="course-reset-confirmation" hidden><p id="course-reset-question"></p>
<div class="status-actions"><button type="button" id="course-reset-confirm" aria-describedby="course-reset-question"></button>
<button type="button" id="course-reset-cancel"></button></div></div>
<p id="course-reset-note" role="status"></p>`;
  const $ = id => section.querySelector('#course-reset-' + id);
  $('confirm').textContent = text.confirm;
  $('cancel').textContent = text.cancel;
  const anchor = before && panel.querySelector(before);
  if (anchor) anchor.before(section); else panel.append(section);

  function work() {
    try {
      return Array.from({length: storage.length}, (_, at) => storage.key(at))
        .filter(key => isWork(key, storage.getItem(key)));
    } catch { return []; }
  }
  // The copy that Undo brings back: {entries: [[key, value]], told}, or null.
  function copy() {
    try {
      const kept = JSON.parse(session.getItem(COPY));
      return Array.isArray(kept?.entries) && kept.entries.length ? kept : null;
    } catch { return null; }
  }
  const forget = () => { try { session.removeItem(COPY); } catch { /* It goes with the tab. */ } };

  let undoing = false;
  function show() {
    const keys = work();
    // Work done since then would be lost to an Undo, so Undo ends there.
    if (keys.length) forget();
    undoing = !keys.length && Boolean(copy());
    section.hidden = !keys.length && !undoing;
    $('start').textContent = undoing ? text.undoLong : text.start;
    $('confirmation').hidden = true;
    $('start').parentElement.hidden = false;
  }
  function ask(question) {
    $('question').textContent = question;
    $('start').parentElement.hidden = true;
    $('confirmation').hidden = false;
    // The answer that changes nothing has the focus.
    $('cancel').focus();
  }
  function undo(note) {
    const kept = copy();
    // New work is never written over, so there is nothing to bring back then.
    if (!kept || work().length) {
      doc.querySelector('.course-reset-notice')?.remove();
      return show();
    }
    // All of it or none: with only a part back, the panel would take that part
    // for new work and let go of the copy.
    const back = [];
    try {
      for (const [key, value] of kept.entries) {
        back.push([key, storage.getItem(key)]);
        storage.setItem(key, value);
      }
    } catch {
      for (const [key, was] of back) {
        try { storage.removeItem(key); if (was !== null) storage.setItem(key, was); } catch { /* The entry is gone, and the copy has it. */ }
      }
      note.textContent = text.undoFailed;
      return;
    }
    forget();
    reload();
  }

  let withoutCopy = false;
  $('start').addEventListener('click', event => {
    // The second click of a double click is no answer.
    if (event.detail > 1) return;
    $('note').textContent = '';
    if (undoing) return undo($('note'));
    withoutCopy = false;
    const keys = work();
    if (!keys.length) return show();
    ask(text.question(name, count(keys)));
  });
  $('cancel').addEventListener('click', event => {
    if (event.detail > 1) return;
    show();
    $('start').focus();
  });
  $('confirm').addEventListener('click', event => {
    if (event.detail > 1) return;
    let entries;
    try {
      entries = work().map(key => [key, storage.getItem(key)]);
      if (!withoutCopy) session.setItem(COPY, JSON.stringify({entries, told: false}));
    } catch {
      withoutCopy = true;
      return ask(text.noUndo);
    }
    const done = [];
    try {
      for (const [key, value] of entries) {
        const left = mark(key);
        storage.removeItem(key);
        done.push([key, value]);
        if (left !== null) storage.setItem(key, left);
      }
    } catch {
      for (const [key, value] of done) try { storage.setItem(key, value); } catch { /* No room left for it. */ }
      forget();
      show();
      $('note').textContent = text.failed;
      return $('start').focus();
    }
    go(home);
  });

  // Where the learner lands, one line says what happened and offers Undo.
  const kept = copy();
  if (kept && !kept.told && !work().length) {
    try { session.setItem(COPY, JSON.stringify({...kept, told: true})); } catch { /* The line may show once more. */ }
    const notice = doc.createElement('div');
    notice.className = 'course-reset-notice';
    notice.innerHTML = '<p role="status" tabindex="-1"></p><button type="button"></button>';
    const [line, button] = notice.children;
    line.textContent = text.cleared(name);
    button.textContent = text.undo;
    button.addEventListener('click', () => undo(line));
    doc.querySelector('main')?.prepend(notice);
    line.focus({preventScroll: true});
  }
  show();
  // What there is to clear may have changed since the panel was last open.
  new MutationObserver(() => {
    if (!panel.open) return;
    $('note').textContent = '';
    show();
  }).observe(panel, {attributes: true, attributeFilter: ['open']});
  return {show};
}

function browserStorage(which) {
  try { return globalThis[which] ?? null; } catch { return null; }
}
