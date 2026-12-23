// The home page's contents: a done mark beside each lesson and a card that
// starts the course or continues it. Each lesson keeps its own work in this
// browser under c-foundry:pilot:<lesson> (chapters/pilot.mjs). A lesson is
// done when its fix step passes, and a chapter task when its output
// matches the target. Every lesson has a check, so none is marked done by
// opening the next one. This page only reads those records. Without scripts,
// or with storage blocked, the page is the new visitor's page: no marks, and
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

export function mount(main) {
  const card = main.querySelector('.home-next');
  const items = [...main.querySelectorAll('li[data-lesson]')];
  const link = card?.querySelector('[data-next-link]');
  if (!card || !link || !items.length) return null;
  const parts = {
    label: card.querySelector('[data-next-label]'),
    title: card.querySelector('[data-next-title]'),
    meter: card.querySelector('[data-next-meter]'),
    progress: card.querySelector('[data-next-progress]'),
  };
  const name = item => item.querySelector('a').textContent.replace(/\s+/g, ' ').trim();
  // "Lesson 1.3 Printing with printf", or "Chapter 1 task: write a program" as on the chapter's page.
  const place = item => {
    const task = /^Task (.)(.*)/.exec(name(item));
    if (!task) return 'Lesson ' + name(item);
    return item.closest('section').querySelector('.home-eyebrow').textContent.trim() + ' task: ' + task[1].toLowerCase() + task[2];
  };

  function show() {
    let records;
    try {
      // Reading localStorage itself can throw when storage is blocked.
      const storage = globalThis.localStorage;
      records = items.map(item => read(storage, item.dataset.lesson));
    } catch {
      return;
    }
    const {state, next, count} = plan(records);
    items.forEach((item, index) => {
      const done = records[index]?.done === true;
      const here = index === next && state === 'continue';
      const mark = item.querySelector('[data-state]');
      item.classList.toggle('is-done', done);
      item.classList.toggle('is-next', here);
      mark.hidden = !done && !here;
      mark.textContent = done ? 'done' : here ? 'next' : '';
      mark.classList.toggle('visually-hidden', done);
      if (here) item.querySelector('a').setAttribute('aria-current', 'step');
      else item.querySelector('a').removeAttribute('aria-current');
    });
    const total = items.length;
    parts.meter.hidden = state === 'start';
    parts.meter.firstElementChild.style.width = (100 * count / total) + '%';
    parts.progress.textContent = state === 'start' ? 'Your progress is kept in this browser.' :
      count + ' of ' + total + ' lessons and chapter tasks done · your progress is kept in this browser';
    if (state === 'finished') {
      // The card names the next planned chapter, and leads back to the last chapter's list.
      const chapter = items.at(-1).closest('.home-chapter').querySelector('h4 a');
      const planned = main.querySelector('.home-planned .home-n'), number = chapter.closest('section').querySelector('.home-eyebrow').textContent;
      parts.label.textContent = planned ? 'Every lesson so far is done' : 'Every lesson is done';
      parts.title.textContent = planned ? planned.textContent + ' is planned' : 'Well done';
      link.textContent = 'Review ' + number;
      link.setAttribute('aria-label', 'Review ' + number + ': ' + chapter.textContent);
      link.setAttribute('href', chapter.getAttribute('href'));
      return;
    }
    const target = items[next];
    parts.label.textContent = state === 'start' ? 'Start' : 'Continue:';
    // "Continue: Lesson 1.3 …": the first one that is not done, which need not be where the learner was.
    parts.title.textContent = state === 'continue' ? place(target) : name(target);
    link.textContent = state === 'start' ? 'Start' : 'Continue';
    link.setAttribute('aria-label', link.textContent + ': ' + parts.title.textContent);
    link.setAttribute('href', target.querySelector('a').getAttribute('href'));
  }

  moveRenamedWork();
  show();
  // The part that the card leads to is open, once, when the page opens.
  const last = items.every(item => item.classList.contains('is-done')) && items.at(-1);
  const here = (last || items.find(item => item.classList.contains('is-next')))?.closest('details');
  if (here) for (const part of main.querySelectorAll('details.home-part')) part.open = part === here;
  // Work saved in another tab shows here too.
  const changed = event => { if (event.key === null || event.key?.startsWith(PREFIX)) show(); };
  addEventListener('storage', changed);
  return {
    save() {},
    unmount() { removeEventListener('storage', changed); },
  };
}
