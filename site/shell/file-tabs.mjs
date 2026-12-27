// SPDX-License-Identifier: MIT
// The tabs of a program of several files, above the course's editor. Load file-tabs.css with it.
//
// It knows nothing about the editor: it draws one tab for each file, keeps which one is
// chosen, and tells the course when the learner chooses another. The course puts that
// file's text into its editor, and keeps the texts (program-files.mjs joins them into one).
//
//   const tabs = mountFileTabs(editorBox, {onChoose: ({name, previous}) => { ... }});
//   tabs.show(['main.c', 'count.h']);   // the files of the program; a plain program or one file has no tabs
//   tabs.mark(['count.h']);             // the files with a fault
//
// The tabs follow the ARIA tabs pattern: a tablist with one tab in the Tab order, the arrow
// keys, Home and End to move (the file changes with the focus), and the editor's box as the
// tabpanel. A tab whose file has a fault has a mark and, for a screen reader, ", has a fault".
// A note under the editor says how many files make the program; it describes the tablist.
// The tabs are drawn again only for a new program. A choice or a mark changes them in place,
// so the focus and a screen reader keep their place.
//
// mountFileTabs sets the panel's role and aria-labelledby while there are tabs, and removes
// them again. So pass a box around the editor (C Foundry's `.editor`), never the textarea.

const NOTE = files => `${['', 'One file makes', 'Two files make', 'Three files make', 'Four files make', 'Five files make',
  'Six files make', 'Seven files make', 'Eight files make', 'Nine files make', 'Ten files make'][files] ?? `${files} files make`} one program. Choose a file to see it and change it.`;
let mounted = 0;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

// panel: the element that holds the editor; it becomes the tabpanel while there are tabs.
// label: the tablist's name. place(strip, note): puts both on the page; by default the tabs
// stand just above panel and the note just below it. onChoose({index, name, previous}) is
// called whenever another file is chosen: by the learner, or by select().
// text.note(count) and text.fault change the words.
export function mountFileTabs(panel, {label = 'Files', place, onChoose = () => {}, text = {}} = {}) {
  if (!panel?.isConnected && !place) throw new TypeError('mountFileTabs needs the editor\'s box, on the page');
  const words = {note: NOTE, fault: ', has a fault', ...text};
  const id = `file-tabs-${++mounted}`;
  const strip = make('div', 'file-tabs'), note = make('p', 'file-note');
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', label);
  strip.id = id;
  note.id = `${id}-note`;
  strip.setAttribute('aria-describedby', note.id);
  strip.hidden = note.hidden = true;
  if (place) place(strip, note); else { panel.before(strip); panel.after(note); }

  let names = [], at = 0, faults = new Set();
  const tab = i => strip.children[i];

  // A new program: one tab for each file. One file, or none, has no tabs.
  function build() {
    const focused = strip.contains(document.activeElement);
    strip.hidden = note.hidden = names.length < 2;
    if (strip.hidden) {
      strip.replaceChildren();
      panel.removeAttribute('role');
      panel.removeAttribute('aria-labelledby');
      return;
    }
    panel.id ||= `${id}-panel`;
    strip.replaceChildren(...names.map((name, i) => {
      const button = make('button', 'file-tab');
      Object.assign(button, {type: 'button', id: `${id}-${i}`});
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', panel.id);
      button.append(make('span', 'file-name', name));
      button.addEventListener('click', () => select(i));
      return button;
    }));
    panel.setAttribute('role', 'tabpanel');
    note.textContent = words.note(names.length);
    update();
    if (focused) tab(at).focus({preventScroll: true});
  }

  // The chosen tab and the marks, on the tabs that are there.
  function update() {
    [...strip.children].forEach((button, i) => {
      button.tabIndex = i === at ? 0 : -1;
      button.setAttribute('aria-selected', String(i === at));
      const fault = faults.has(names[i]), name = button.firstChild;
      if (fault === Boolean(button.querySelector('.file-fault'))) return;
      if (fault) {
        // The words for a screen reader follow the name. The tab's name reads "count.h, has a fault"
        // (a browser may put a space before the comma; it is not spoken).
        const mark = make('span', 'file-fault');
        mark.setAttribute('aria-hidden', 'true');
        name.append(make('span', 'visually-hidden', words.fault));
        button.append(mark);
      } else {
        name.querySelector('.visually-hidden')?.remove();
        button.querySelector('.file-fault').remove();
      }
    });
    if (!strip.hidden) panel.setAttribute('aria-labelledby', `${id}-${at}`);
  }

  strip.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const to = {ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: names.length - 1}[event.key];
    if (to === undefined || names.length < 2) return;
    event.preventDefault();
    select((to + names.length) % names.length, {focus: true});
  });

  // Choose a file by its place or its name. With {focus: true} the tab gets the focus; to
  // show a line in the file, the course moves its editor there after this. Returns whether
  // the choice changed.
  function select(which, {focus = false} = {}) {
    const i = typeof which === 'string' ? names.indexOf(which) : which;
    const changed = i >= 0 && i < names.length && i !== at;
    if (changed) {
      const previous = names[at];
      at = i;
      update();
      onChoose({index: at, name: names[at], previous});
    }
    if (focus && tab(at)) tab(at).focus();
    return changed;
  }

  // The files of a new program. The file in view stays chosen if the new program has it,
  // else `selected` (a place or a name). The marks of the old program go. No onChoose: the
  // course puts the program into its editor itself.
  function show(list, selected = 0) {
    const kept = names[at];
    names = Array.isArray(list) ? [...list] : [];
    const again = names.indexOf(kept), wanted = typeof selected === 'string' ? names.indexOf(selected) : selected;
    at = again >= 0 ? again : Math.min(Math.max(0, wanted), Math.max(0, names.length - 1));
    faults = new Set();
    build();
  }

  // The names of the files that have a fault; an empty list takes the marks away.
  function mark(list = []) {
    faults = new Set(list);
    update();
  }

  return {
    strip, note, show, select, mark,
    get names() { return [...names]; },
    get index() { return at; },
    get name() { return names[at]; },
  };
}
