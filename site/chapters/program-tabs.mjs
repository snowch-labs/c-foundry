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
  const store = () => { if (list) list[tabs.index].text = raw.get(); };
  const name = file => { if (label.firstChild?.nodeType === Node.TEXT_NODE) label.firstChild.data = file; };
  const tabs = mountFileTabs(box, {
    label: 'Files of the program',
    place: (strip, note) => { card.querySelector('.bar').after(strip); box.after(note); },
    onChoose({name: file, previous}) {
      list.find(one => one.name === previous).text = raw.get();
      name(file);
      raw.set(list.find(one => one.name === file).text);
      textarea.setSelectionRange(0, 0);
      changed();
    },
  });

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
