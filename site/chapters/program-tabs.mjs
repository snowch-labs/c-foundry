// The tabs of a program of several files, on a lesson's editor (Chapter 14).
//
// A lesson keeps its program as one text: saved work, the program as given, the
// checks and the hints. A program of several files is that text with a line
// `#file NAME` before each file (site/shell/program-files.mjs). The editor shows one
// file at a time, in a tab with its name (site/shell/file-tabs.mjs).
//
// So that pilot.mjs and steps.mjs keep reading and writing the whole program, the
// textarea's own `value` reads the one text, with the file in view as it is now, and
// writing it shows the files of the new text. `raw` is what the textarea holds: the
// file in view. Line numbers, the caret's place and the marks are of that file.
// A program of one file has no tabs, and `value` is the textarea's text, as before.
//
// A browser keeps one undo history for a textarea, and writing its value, as a change of
// tab must, empties it. So for a program of several files this keeps the history of each
// file itself: Undo and Redo by key (Cmd on a Mac, Ctrl elsewhere) work on the file in view,
// also after the learner has looked at another file. The browser's own Undo, from a menu,
// comes here too while the browser offers it; after a change of tab it may not, as its own
// history is empty. A word composed with an input method is one step. Writing the whole
// program, as Reset does, empties every history, as it empties the browser's in a lesson
// of one file.
//
// On paper the editor shows one file, so a listing of every file, each under its name,
// takes its place there.
import { files } from './messages.mjs';
import { mountFileTabs } from '../shell/file-tabs.mjs';

// textarea: the lesson's editor, in a .lesson-code card with a .bar label and an .editor box.
// changed(): called after another file is in view, so the page can number its lines.
// first: the file in view at the start, such as the one the learner writes in a task.
export function mountProgramTabs(textarea, {changed = () => {}, first = 0} = {}) {
  const field = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  const card = textarea.closest('.lesson-code'), label = card.querySelector('.bar label'), box = textarea.closest('.editor');
  const raw = {get: () => field.get.call(textarea), set: text => field.set.call(textarea, text)};
  let list = null;
  // Each file's history: the states before each change, and those that Undo took back.
  // The state before the change that is coming, and the last change: letters typed one
  // after another are one step of Undo, as in the browser's own history.
  const history = new Map();
  let before = null, typing = null;
  const store = () => { if (list) list[tabs.index].text = raw.get(); };
  const paper = document.createElement('div');
  paper.className = 'file-listing program-paper';
  const print = () => {
    card.classList.toggle('has-files', Boolean(list));
    if (!list) return paper.replaceChildren();
    paper.replaceChildren(...list.flatMap(({name: file, text}) => {
      const title = document.createElement('p'), code = document.createElement('pre');
      title.className = 'file-listing-name';
      title.textContent = file;
      code.className = 'code-block';
      code.textContent = text.trimEnd();
      return [title, code];
    }));
  };
  const name = file => { if (label.firstChild?.nodeType === Node.TEXT_NODE) label.firstChild.data = file; };
  const tabs = mountFileTabs(box, {
    label: 'Files of the program',
    place: (strip, note) => {
      card.querySelector('.bar').after(strip);
      box.after(note, paper);
      // What shows one file is left out on paper, where the listing stands.
      for (const part of [card.querySelector('.bar'), strip, box, note]) part.classList.add('screen-only');
    },
    onChoose({name: file, previous}) {
      list.find(one => one.name === previous).text = raw.get();
      name(file);
      raw.set(list.find(one => one.name === file).text);
      textarea.setSelectionRange(0, 0);
      typing = null;
      changed();
    },
  });

  const own = () => {
    const file = tabs.name;
    if (!history.has(file)) history.set(file, {undo: [], redo: []});
    return history.get(file);
  };
  const state = () => ({text: raw.get(), start: textarea.selectionStart, end: textarea.selectionEnd});
  // A new step of Undo, from the state before a change.
  const keep = (was, goesOn = false) => {
    const record = own();
    record.redo = [];
    if (goesOn) return;
    record.undo.push(was);
    if (record.undo.length > 200) record.undo.shift();
  };
  // While an input method composes a word, the state from before it is kept, and the word
  // becomes one step when it is done.
  let composing = null;
  textarea.addEventListener('compositionstart', () => { if (list) composing = state(); });
  textarea.addEventListener('compositionend', () => {
    if (list && composing && composing.text !== raw.get()) keep(composing);
    composing = before = typing = null;
  });
  textarea.addEventListener('beforeinput', event => {
    if (!list || !event.isTrusted) return;
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      // The page hears of the step once, from step().
      event.preventDefault();
      event.stopImmediatePropagation();
      step(event.inputType === 'historyUndo');
      return;
    }
    if (!composing) before = state();
  });
  textarea.addEventListener('input', event => {
    if (!list || !event.isTrusted || composing || event.isComposing || !before) return;
    const was = before, now = Date.now(), kind = event.inputType;
    before = null;
    if (was.text === raw.get()) return;
    // One word typed, or deleted, without a pause and without moving the caret.
    keep(was, typing && typing.kind === kind && typing.at === was.start && was.start === was.end && now - typing.time < 1500 &&
      (kind === 'insertText' && !/\s/.test(event.data ?? ' ') || kind.startsWith('delete')));
    typing = {kind, at: textarea.selectionStart, time: now};
  });
  // Cmd with Z, and Cmd with Shift and Z, on a Mac, where Ctrl with Y is a key of its own;
  // elsewhere Ctrl with Z, Ctrl with Shift and Z, and Ctrl with Y.
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform ?? navigator.platform ?? '');
  textarea.addEventListener('keydown', event => {
    if (!list || event.altKey || event.isComposing || composing || (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    const back = key === 'z' && !event.shiftKey, forward = key === 'z' && event.shiftKey || !mac && key === 'y' && !event.shiftKey;
    if (!back && !forward) return;
    event.preventDefault();
    step(back);
  });
  // Undo (back) or Redo. Like a key typed, it first asks the page, which may refuse it.
  function step(back) {
    if (textarea.readOnly || textarea.disabled) return;
    const record = own(), from = back ? record.undo : record.redo, to = back ? record.redo : record.undo;
    if (!from.length) return;
    const inputType = back ? 'historyUndo' : 'historyRedo';
    if (!textarea.dispatchEvent(new InputEvent('beforeinput', {bubbles: true, cancelable: true, inputType}))) return;
    to.push(state());
    const {text, start, end} = from.pop();
    raw.set(text);
    textarea.setSelectionRange(start, end);
    typing = null;
    textarea.dispatchEvent(new InputEvent('input', {bubbles: true, inputType}));
    // The editor is as tall as its file, so the page scrolls to the change.
    const line = text.slice(0, start).split('\n').length, height = parseFloat(getComputedStyle(textarea).lineHeight) || 20;
    const top = textarea.getBoundingClientRect().top + (line - 1) * height;
    if (top < 0 || top + height > innerHeight) scrollBy({top: top - innerHeight / 3});
  }
  // The listing on paper follows every change.
  textarea.addEventListener('input', () => { if (list) { store(); print(); } });

  Object.defineProperty(textarea, 'value', {
    configurable: true,
    get() {
      store();
      return list ? files.join(list) : raw.get();
    },
    set(text) {
      list = files.split(String(text));
      tabs.show(list?.map(one => one.name), first);
      name(list ? tabs.name : 'main.c');
      raw.set(list ? list[tabs.index].text : String(text));
      history.clear();
      before = typing = null;
      print();
    },
  });
  // The page's text: the program as given, as one text. The caret stays at the start, as in
  // the editor of a lesson of one file.
  textarea.value = raw.get();
  textarea.setSelectionRange(0, 0);

  return {
    tabs,
    raw,
    get several() { return list !== null; },
    // The files, with the one in view as it is now; null for one file.
    get files() {
      store();
      return list && list.map(({name, text}) => ({name, text}));
    },
    // Words for what is wrong with the names or the #file lines; [] when nothing is.
    problems() {
      store();
      // The shared words mark names with backticks, which no other message of the course has.
      return list ? files.problems(list).map(words => words.replaceAll('`', '')) : [];
    },
    // Shows a file, with the caret at the start of a line (from 1), and the focus in the editor.
    open(file, line = 1) {
      if (!list?.some(one => one.name === file)) return false;
      tabs.select(file);
      // On a phone the program may stand folded below Output: it opens.
      for (let fold = textarea.closest('details:not([open])'); fold; fold = fold.parentElement?.closest('details:not([open])')) fold.open = true;
      const text = raw.get(), rows = text.split('\n');
      const at = rows.slice(0, Math.max(0, Math.min(line, rows.length) - 1)).reduce((sum, row) => sum + row.length + 1, 0);
      textarea.focus({preventScroll: true});
      textarea.setSelectionRange(at, at);
      changed();
      // The editor is as tall as its file, so the page scrolls to the line.
      const height = parseFloat(getComputedStyle(textarea).lineHeight) || 20, top = textarea.getBoundingClientRect().top;
      scrollBy({top: top + (Math.min(line, rows.length) - 1) * height - innerHeight / 3});
      return true;
    },
    mark: names => tabs.mark(names),
  };
}
