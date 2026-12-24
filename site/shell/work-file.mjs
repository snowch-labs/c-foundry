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
  exported: (file, count) => `Your work in ${lessons(count)} is in the file ${file}. Look in your downloads.`,
  nothing: 'There is no work to export yet.',
  exportFailed: 'Your work could not be exported. It is still here.',
  // The file is no work file, or is damaged.
  notWork: 'This file has no exported work. Nothing changed.',
  otherCourse: (name, other) => `This file has work from ${other}, not from ${name}. Nothing changed.`,
  same: 'The work in this file is already here. Nothing changed.',
  // both: lessons that have different work here and in the file; more: lessons that have work only in the file.
  question: (both, more) => `Your work here and in the file is different in ${lessons(both)}. Which do you want to keep?` +
    (more ? ` The file also has work in ${lessons(more)} that you have not started here. It comes in either way.` : ''),
  useFile: 'Work in the file',
  keepHere: 'Work here',
  cancel: 'Cancel',
  importFailed: 'The work could not be imported. Your browser may be out of room. Nothing changed.',
  imported: count => `The work in ${lessons(count)} came in from the file.`,
};

// Call it after the Settings panel is on the page.
//   isWork(key, value): whether this localStorage entry is the learner's work in
//     this course: what mountCourseReset clears, and programs that are the
//     learner's own, as in a playground.
//   count(keys): how many lessons those entries are of; by default, one each.
//   after: the element in the panel that the row follows.
export function mountWorkFile({appId, name, isWork, count = keys => keys.length,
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
<button type="button" id="work-file-import"></button><input type="file" id="work-file-input" accept=".json,application/json" hidden></div>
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

  // All of it or none.
  function write(entries) {
    const back = [];
    try {
      for (const [key, value] of entries) {
        back.push([key, storage.getItem(key)]);
        storage.setItem(key, value);
      }
    } catch {
      for (const [key, was] of back) {
        try { storage.removeItem(key); if (was !== null) storage.setItem(key, was); } catch { /* It had room before. */ }
      }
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
    const both = entries.filter(([key, value]) => here.has(key) && here.get(key) !== value), more = entries.filter(([key]) => !here.has(key));
    if (!both.length && !more.length) return say(text.same);
    if (!both.length) return write(more);
    const keys = list => count(list.map(([key]) => key));
    waiting = {both, more};
    $('question').textContent = text.question(keys(both), more.length ? keys(more) : 0);
    ask(true);
    $('here').focus();
  });
  const answer = choose => event => {
    if (event.detail > 1 || !waiting) return;
    const {both, more} = waiting, entries = choose(both, more);
    waiting = null;
    ask(false);
    $('import').focus();
    if (entries.length) write(entries);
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
