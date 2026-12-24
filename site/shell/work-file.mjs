// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: "Export work" and "Import work" in the Settings
// panel (docs/offline-update-design.md, OU-9). Export writes the learner's work
// in one course to a file on the device. Import reads such a file. Work that is
// here already is never replaced without a question. Nothing is sent anywhere.

const plural = (count, one, many) => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;
const lessons = count => plural(count, 'lesson', 'lessons');
// More than any browser keeps for one site.
const MOST_BYTES = 20_000_000;

export const defaultWorkFileText = {
  exportWork: 'Export work',
  importWork: 'Import work',
  exported: (file, count) => `Look in your downloads for the file ${file}. It has your work in ${lessons(count)}.`,
  nothing: 'There is no work to export yet.',
  exportFailed: 'Your work could not be exported.',
  // The page holds typing that the browser could not save.
  unsaved: 'Your newest work on this page is not saved in this browser. Copy your code first, then open the page again.',
  // The file is no work file, or is damaged.
  notWork: 'This file has no exported work. Nothing changed.',
  otherCourse: (name, other) => `This file has work from ${other}, not from ${name}. Nothing changed.`,
  same: 'The work in this file is already here. Nothing changed.',
  // both: lessons that have different work here and in the file; more: lessons that have work only in the file;
  // joined: entries that hold both, from here and from the file (merge). This text has no words for those.
  question: (both, more, joined) => `Your work here and in the file is different in ${lessons(both)}. Which do you want to keep?` +
    ` If you use the work in the file, your work here in ${both === 1 ? 'that lesson' : 'those lessons'} is lost.` + (more ? ` The file also has work in ${lessons(more)} that you have not started here. It comes in either way.` : ''),
  useFile: 'Use the work in the file',
  keepHere: 'Keep the work here',
  // Another tab saved work while the question was open.
  changed: 'Your work here has changed since the question. Nothing came in. Choose Import work again.',
  cancel: 'Cancel',
  importFailed: 'The work could not be imported. Your browser may be out of room. Nothing changed.',
  imported: count => `The work in ${lessons(count)} came in from the file.`,
};

// Call it after the Settings panel is on the page.
//   isWork(key, value): whether this localStorage entry is the learner's work in
//     this course: what mountCourseReset clears, and programs that are the
//     learner's own, as in a playground.
//   count(keys): how many lessons those entries are of; by default, one each.
//   merge(key, here, inFile): for an entry that holds several things of the
//     learner's own, such as all programs of a playground: the value that has
//     both, or null when only one of the two can stay. Nothing is lost by it,
//     so the learner is not asked about that entry.
//   workKept(): whether all the work on the page is saved in this browser. If it
//     is not, an export would miss the newest work, and an import would lose it.
//   after: the element in the panel that the row follows.
export function mountWorkFile({appId, name, isWork, count = keys => keys.length, workKept = () => true, merge = () => null,
  dialog = '#app-status-dialog', after = '.runtime-storage-note', text: custom = {},
  storage = browserStorage('localStorage'), session = browserStorage('sessionStorage'), now = () => new Date(),
  reload = () => globalThis.location.reload(), document: doc = globalThis.document} = {}) {
  if (!appId || !name || typeof isWork !== 'function') throw new Error('mountWorkFile needs appId, name and isWork.');
  const text = {...defaultWorkFileText, ...custom};
  const panel = doc.querySelector(dialog);
  if (!panel) throw new Error('mountWorkFile needs the Settings panel.');
  const TOLD = `${appId}:work-imported`;

  const section = doc.createElement('section');
  section.id = 'work-file';
  section.innerHTML = `<div class="status-actions" id="work-file-actions"><button type="button" id="work-file-export"></button>
<button type="button" id="work-file-import"></button><input type="file" id="work-file-input" hidden></div>
<div id="work-file-confirmation" hidden><p id="work-file-question"></p>
<div class="status-actions"><button type="button" id="work-file-here" aria-describedby="work-file-question"></button>
<button type="button" id="work-file-use" aria-describedby="work-file-question"></button>
<button type="button" id="work-file-cancel"></button></div></div>
<p id="work-file-note" role="status"></p>`;
  const $ = id => section.querySelector('#work-file-' + id);
  $('export').textContent = text.exportWork;
  $('import').textContent = text.importWork;
  $('here').textContent = text.keepHere;
  $('use').textContent = text.useFile;
  $('cancel').textContent = text.cancel;
  const say = words => { $('note').textContent = words; };
  const anchor = after && panel.querySelector(after);
  if (anchor) anchor.after(section); else panel.append(section);

  // The learner's work: [[key, value]]. Throws when the browser blocks storage.
  const work = () => Array.from({length: storage.length}, (_, at) => storage.key(at))
    .map(key => [key, storage.getItem(key)]).filter(([key, value]) => value !== null && isWork(key, value)).sort();

  $('export').addEventListener('click', event => {
    if (event.detail > 1) return;
    if (!workKept()) return say(text.unsaved);
    try {
      const entries = work();
      if (!entries.length) return say(text.nothing);
      const when = now(), pad = value => String(value).padStart(2, '0');
      const file = `${appId}-work-${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}.json`;
      const body = JSON.stringify({kind: 'course-work', schema: 1, course: appId, name, exportedAt: when.toISOString(), work: Object.fromEntries(entries)}, null, 1);
      const link = doc.createElement('a');
      link.href = URL.createObjectURL(new Blob([body], {type: 'application/json'}));
      link.download = file;
      section.append(link);
      link.click();
      link.remove();
      // Some browsers read the address only after the click has ended.
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      say(text.exported(file, count(entries.map(([key]) => key))));
    } catch { say(text.exportFailed); }
  });

  // The entries of a file, or the words that say why it has none for this course.
  async function read(file) {
    if (file.size > MOST_BYTES) return text.notWork;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return text.notWork; }
    if (data?.kind !== 'course-work' || data.schema !== 1 || typeof data.work !== 'object' || data.work === null) return text.notWork;
    if (data.course !== appId) return text.otherCourse(name, typeof data.name === 'string' && data.name ? data.name.slice(0, 80) : 'another course');
    // Only this course's work comes in: never a setting, a saved file or another course's entry.
    const entries = Object.entries(data.work).filter(([key, value]) => typeof value === 'string' && isWork(key, value));
    return entries.length ? entries : text.notWork;
  }

  // All of it or none. here: the work that the learner was asked about.
  function write(entries, here) {
    if (!workKept()) return say(text.unsaved);
    const back = [];
    try {
      const now = new Map(work());
      if (entries.some(([key]) => now.get(key) !== here.get(key))) return say(text.changed);
      for (const [key, value] of entries) {
        back.push([key, storage.getItem(key)]);
        storage.setItem(key, value);
      }
    } catch {
      // First out with all that came in: only then is there room for what was here.
      for (const [key] of back) try { storage.removeItem(key); } catch { /* The next loop tells. */ }
      for (const [key, was] of back) if (was !== null) try { storage.setItem(key, was); } catch { /* It had room before. */ }
      return say(text.importFailed);
    }
    try { session.setItem(TOLD, String(count(entries.map(([key]) => key)))); } catch { /* The page shows the work all the same. */ }
    reload();
  }

  let waiting = null;
  function ask(on) {
    $('actions').hidden = on;
    $('confirmation').hidden = !on;
  }
  $('import').addEventListener('click', event => {
    if (event.detail > 1) return;
    say('');
    if (!workKept()) return say(text.unsaved);
    $('input').value = '';
    $('input').click();
  });
  $('input').addEventListener('change', async () => {
    const [file] = $('input').files;
    if (!file) return;
    const entries = await read(file).catch(() => text.notWork);
    if (typeof entries === 'string') return say(entries);
    let here;
    try { here = new Map(work()); } catch { return say(text.importFailed); }
    const both = [], more = [], joined = [];
    try { for (const [key, value] of entries) {
      const mine = here.get(key);
      if (mine === undefined) { more.push([key, value]); continue; }
      const all = mine === value ? mine : merge(key, mine, value);
      if (typeof all !== 'string') both.push([key, value]); else if (all !== mine) joined.push([key, all]);
    } } catch { return say(text.importFailed); }
    if (!both.length && !more.length && !joined.length) return say(text.same);
    if (!both.length) return write([...more, ...joined], here);
    const keys = list => count(list.map(([key]) => key));
    waiting = {both, more: [...more, ...joined], here};
    $('question').textContent = text.question(keys(both), more.length ? keys(more) : 0, joined.length);
    ask(true);
    $('here').focus();
  });
  const answer = choose => event => {
    if (event.detail > 1 || !waiting) return;
    const {both, more, here} = waiting, entries = choose(both, more);
    waiting = null;
    ask(false);
    $('import').focus();
    if (entries.length) write(entries, here);
  };
  $('here').addEventListener('click', answer((both, more) => more));
  $('use').addEventListener('click', answer((both, more) => [...both, ...more]));
  $('cancel').addEventListener('click', answer(() => []));

  // After the reload, one line above the lesson says what came in.
  try {
    const told = Number(session.getItem(TOLD));
    session.removeItem(TOLD);
    if (told > 0) {
      const line = doc.createElement('p');
      line.className = 'work-file-notice';
      line.setAttribute('role', 'status');
      line.tabIndex = -1;
      line.textContent = text.imported(told);
      doc.querySelector('main')?.prepend(line);
      line.focus({preventScroll: true});
    }
  } catch { /* Nothing to say. */ }
  new MutationObserver(() => {
    if (!panel.open) return;
    waiting = null;
    ask(false);
    say('');
  }).observe(panel, {attributes: true, attributeFilter: ['open']});
}

function browserStorage(which) {
  try { return globalThis[which] ?? null; } catch { return null; }
}
