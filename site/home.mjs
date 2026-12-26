// The home page: how much of each chapter is done, and a card that starts the
// course or continues it. The lessons come from the page's own data; the
// learner sees them on the chapter pages. Each lesson keeps its own work in this
// browser under c-foundry:pilot:<lesson> (chapters/pilot.mjs). A lesson is
// done when its fix step passes, and a chapter task when its output
// matches the target. Every lesson has a check, so none is marked done by
// opening the next one. This page only reads those records. Without scripts,
// or with storage blocked, the page is the new visitor's page: no counts, and
// Start leads to Lesson 1.1.
import { moveRenamedWork } from './chapters/pilot.mjs';

const PREFIX = 'c-foundry:pilot:';

// Where to continue, from each lesson's record in course order (null when
// there is none): Start before any lesson is done, then the first lesson in
// course order that is not done. The course's design guide sets this rule
// (CDG-69); it is kept in this one function so that it can change in one place.
export function plan(records) {
  const done = records.map(record => record?.done === true);
  const count = done.filter(Boolean).length;
  if (!count) return {state: 'start', next: 0, count};
  const next = done.indexOf(false);
  return next < 0 ? {state: 'finished', next: null, count} : {state: 'continue', next, count};
}

function read(storage, id) {
  try {
    const record = JSON.parse(storage.getItem(PREFIX + id));
    return record && typeof record === 'object' ? record : null;
  } catch {
    return null;
  }
}

// What a chapter's row says once the learner has done some of it.
export function progress(done) {
  const count = done.filter(Boolean).length;
  if (count === done.length) return 'Done';
  return count ? count + ' of ' + done.length + ' done' : '';
}

export function mount(main) {
  const card = main.querySelector('.home-next');
  const data = main.querySelector('[data-course]');
  const link = card?.querySelector('[data-next-link]');
  if (!card || !link || !data) return null;
  const chapters = JSON.parse(data.textContent);
  const lessons = chapters.flatMap(chapter => chapter.lessons.map(lesson => ({...lesson, chapter})));
  const parts = {
    label: card.querySelector('[data-next-label]'),
    title: card.querySelector('[data-next-title]'),
    meter: card.querySelector('[data-next-meter]'),
    progress: card.querySelector('[data-next-progress]'),
  };
  const isTask = ({text}) => /^Chapter \d+ task: /.test(text);

  // Shows it all, and returns the chapter where the learner is.
  function show() {
    let records;
    try {
      // Reading localStorage itself can throw when storage is blocked.
      const storage = globalThis.localStorage;
      records = new Map(lessons.map(({id}) => [id, read(storage, id)]));
    } catch {
      return null;
    }
    const isDone = ({id}) => records.get(id)?.done === true;
    const {state, next, count} = plan([...records.values()]);
    for (const chapter of chapters) {
      const row = main.querySelector('[data-chapter="' + chapter.folder + '"]'), done = chapter.lessons.map(isDone);
      row.classList.toggle('is-done', done.every(Boolean));
      row.querySelector('[data-state]').textContent = progress(done);
    }
    // An optional project counts for itself, and not towards the course.
    for (const row of main.querySelectorAll('[data-project]')) {
      const project = read(localStorage, row.dataset.project), stage = project?.stage ?? 0;
      row.classList.toggle('is-done', project?.done === true);
      row.querySelector('[data-state]').textContent = project?.done === true ? 'Done' : stage ? stage + (stage === 1 ? ' step done' : ' steps done') : 'Optional';
    }
    const total = lessons.length;
    parts.meter.hidden = state === 'start';
    parts.meter.style.setProperty('--part', Math.round(100 * count / total) + '%');
    parts.progress.textContent = state === 'start' ? 'Your progress is kept in this browser.' :
      count + ' of ' + total + ' lessons and chapter tasks done · your progress is kept in this browser';
    if (state === 'finished') {
      // The card names the next planned chapter, and leads back to the last chapter's list.
      const last = chapters.at(-1), {planned} = card.dataset;
      parts.label.textContent = planned ? 'Every lesson so far is done' : 'Every lesson is done';
      parts.title.textContent = planned ? planned + ' is planned' : 'Well done';
      link.textContent = 'Review Chapter ' + last.number;
      link.setAttribute('aria-label', 'Review Chapter ' + last.number + ': ' + last.title);
      link.setAttribute('href', 'chapters/' + last.folder + '/');
      return last;
    }
    const target = lessons[next];
    parts.label.textContent = state === 'start' ? 'Start' : 'Continue:';
    // "Continue: Lesson 1.3 …": the first one that is not done, which need not be where the learner was.
    parts.title.textContent = state === 'continue' && !isTask(target) ? 'Lesson ' + target.text : target.text;
    link.textContent = state === 'start' ? 'Start' : 'Continue';
    link.setAttribute('aria-label', link.textContent + ': ' + parts.title.textContent);
    link.setAttribute('href', target.href);
    return state === 'continue' ? target.chapter : null;
  }

  moveRenamedWork();
  const here = show();
  // The part that the card leads to is open, once, when the page opens.
  if (here) for (const part of main.querySelectorAll(':scope > details.home-part')) part.open = Boolean(part.querySelector('[data-chapter="' + here.folder + '"]'));
  // Work saved in another tab shows here too.
  const changed = event => { if (event.key === null || event.key?.startsWith(PREFIX)) show(); };
  addEventListener('storage', changed);
  return {
    save() {},
    unmount() { removeEventListener('storage', changed); },
  };
}
