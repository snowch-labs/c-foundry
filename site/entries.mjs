// The places of this window in the browser's history: each page and each step.
// Back and Forward have changed the address before the page can answer. The
// number in each entry says how far to go to undo that (router.mjs).
let at = 0;

// The entry that this document opened with. A reload keeps its number.
export function begin() {
  at = history.state?.entry ?? 0;
  replace(history.state);
}

export function push(state, url) {
  at += 1;
  history.pushState({...state, entry: at}, '', url);
}

export function replace(state, url = '') {
  history.replaceState({...state, entry: at}, '', url);
}

// Follows the browser to another entry, and returns how many entries it moved.
// A jump to a part of the page, made by the browser itself, is a new entry.
export function follow() {
  const from = at, known = history.state?.entry;
  at = known ?? at + 1;
  if (known === undefined) replace(history.state);
  return at - from;
}
