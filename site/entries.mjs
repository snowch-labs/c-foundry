// The places of this window in the browser's history: each page and each step.
// Each entry has a number, so that the course can go to an entry and come back.
// Back and Forward change the address before the page can answer. The router
// then goes back to the open page at once (travel), and loads the other page
// from there. So the address is nearly always that of the open page. A change
// that comes in the short time between waits until the address is right (atHome).
let at = 0;              // the browser's entry
let home = 0;            // the entry of the open page
let low = 0;             // the lowest number so far
let open = {state: null, url: ''};  // what the entry of the open page holds
let changes = 0;
let trip = null;         // {entry, done, tries, timer}: on the way to an entry

const TRIES = 4;

function write(state, url) {
  history.replaceState({...state, entry: at}, '', url);
  home = at;
  low = Math.min(low, at);
  open = {state: history.state, url: location.href};
}

// The entry that this document opened with. A reload keeps its number.
export function begin() {
  at = low = history.state?.entry ?? 0;
  write(history.state);
}

// The address of the open page, also while the browser is at another entry.
export const openUrl = () => open.url;
export const away = () => trip !== null || at !== home;
// Counts the entries that were added, so that a page that is on its way can see
// that the learner went on here.
export const added = () => changes;
let tell = () => {};
export function whenAdded(listener) { tell = listener; }

function go() {
  clearTimeout(trip.timer);
  if (at === trip.entry) return land(true);
  if (trip.tries === TRIES) {
    if (trip.entry !== home) return land(false);
    // The entry of the open page is gone. This entry takes its place.
    write(open.state, open.url);
    return land(true);
  }
  trip.tries += 1;
  history.go(trip.entry - at);
  // The browser says nothing when there is no such entry.
  trip.timer = setTimeout(go, 1000);
}

function land(there) {
  const {done} = trip;
  trip = null;
  done(there);
}

// Goes to an entry, then calls done(true), or done(false) if the entry is gone.
// A newer trip takes the place of the one before.
export function travel(entry, done) {
  if (!trip && at === entry) return done(true);
  const moving = trip?.timer;
  trip = {entry, done, tries: 0, timer: moving};
  if (!moving) go();
}

// Runs a change when the address is that of the open page: nearly always now.
// Changes that wait together run in their order.
let waiting = [];
export function atHome(change) {
  if (!away()) return change();
  waiting.push(change);
  travel(home, () => {
    const all = waiting;
    waiting = [];
    all.forEach(run => run());
  });
}

export function push(state, url) {
  changes += 1;
  tell();
  atHome(() => {
    at += 1;
    history.pushState({...state, entry: at}, '', url);
    home = at;
    open = {state: history.state, url: location.href};
  });
}

export function replace(state, url = '') {
  atHome(() => write(state, url));
}

// Adds to the state of the open page's entry, and can change its address.
export function revise(state, url = '') {
  atHome(() => write({...history.state, ...state}, url));
}

// The browser went to another entry. Says which one, or null when that belongs
// to a trip of the course. An entry without a number is from before entries had
// numbers, or it is a jump to a part of the page.
export function follow() {
  const known = history.state?.entry;
  if (trip) {
    if (known !== undefined) at = known;
    clearTimeout(trip.timer);
    if (at === trip.entry) land(true);
    // The learner went somewhere at the same moment. The rest may still come.
    else trip.timer = setTimeout(go, 200);
    return null;
  }
  if (known !== undefined) at = known;
  return {entry: at, known: known !== undefined};
}

// The entry where the browser is now belongs to the open page. A jump to a part
// of the page, made by the browser itself, is a new entry.
export function settle({jump = false} = {}) {
  if (jump) at += 1;
  write(history.state, '');
}

// An entry from before entries had numbers. Nothing says how far away it is, so
// it becomes the entry of the open page.
export function adopt() {
  at = low - 1;
  write(open.state, open.url);
}
