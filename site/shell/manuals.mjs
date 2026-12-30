// Copyright © 2026 Christopher Snow.
// NEW in @lab-platform/shell: not extracted from a course. The optional
// Manuals header control and its panel, which lists the references for the
// tools in the current lesson. It follows the runner panel's popover pattern
// (code-runner-host.mjs) and the header icon/label contract (header-controls.mjs).
// With a manual set, an entry whose page the course ships opens that page whole
// in the panel. manual-reader.mjs loads only then, so a course without a set
// needs neither the file nor its download.
import {icon} from './header-controls.mjs';

const fields = new Set(['tool', 'command', 'docs', 'version', 'lab', 'page', 'anchor', 'note']);

// One reference: the tool, how to open its manual or help in the lab terminal,
// the official documentation, the version the lesson was checked against and,
// for a lab-built implementation, the options it does not implement.
//   {tool, version, command?, docs?, lab?: {unimplemented: [option, ...]}, page?, anchor?}
// At least one of command, docs and page is required, so an entry with a page
// may leave docs out. lab.unimplemented must be an
// explicit list; an empty list states that every option is implemented. page
// names a page of the course's manual set (its id in index.json), and anchor a
// part of it. note says, in the course's own words, what the lesson uses the tool
// or the page for.
//   {..., note?}
export function referenceEntry(raw) {
  const fail = message => { throw new Error(`Reference ${JSON.stringify(raw?.tool ?? null)}: ${message}`); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('must be an object.');
  for (const key of Object.keys(raw)) if (!fields.has(key)) fail(`unknown field "${key}".`);
  const text = value => typeof value === 'string' && value.trim() !== '';
  if (!text(raw.tool)) fail('needs a tool name.');
  if (!text(raw.version)) fail('needs the version the lesson was checked against.');
  if (raw.command !== undefined && (!text(raw.command) || /[\r\n]/.test(raw.command))) fail('command must be one non-empty line.');
  let docs;
  if (raw.docs !== undefined) {
    try { docs = new URL(raw.docs); } catch { fail('docs must be an absolute URL.'); }
    if (!['https:', 'http:'].includes(docs.protocol)) fail('docs must be an http or https URL.');
  }
  if (raw.command === undefined && raw.docs === undefined && raw.page === undefined) fail('needs a command or a documentation link, or a page of the manual set.');
  if (raw.page !== undefined && !text(raw.page)) fail('page must name a page of the manual set.');
  if (raw.anchor !== undefined && (raw.page === undefined || !text(raw.anchor))) fail('anchor needs a page, and names a part of it.');
  if (raw.note !== undefined && !text(raw.note)) fail('note must be text.');
  let lab = null;
  if (raw.lab !== undefined) {
    if (!raw.lab || typeof raw.lab !== 'object' || !Array.isArray(raw.lab.unimplemented) ||
        Object.keys(raw.lab).some(key => key !== 'unimplemented'))
      fail('lab must be {unimplemented: [...]}, listing every option the lab version does not implement (an empty list if none).');
    if (!raw.lab.unimplemented.every(text)) fail('lab.unimplemented must list option names.');
    lab = Object.freeze({unimplemented: Object.freeze([...raw.lab.unimplemented])});
  }
  return Object.freeze({tool: raw.tool, version: raw.version, command: raw.command ?? null, docs: docs ? docs.href : null, lab,
    page: raw.page ?? null, anchor: raw.anchor ?? null, note: raw.note ?? null});
}

// references: a function (route) -> entries, or a map {route: entries}.
export function referencesFor(references, route) {
  const list = typeof references === 'function' ? references(route) : Object.hasOwn(references ?? {}, route) ? references[route] : [];
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error(`References for route ${JSON.stringify(route)} must be a list.`);
  return list.map(referenceEntry);
}

// A short reference of single calls or commands, in the course's own words:
//   {calls: [{id, group, name, what, example, note?, first, manual, docs?, words?, page?, anchor?}, ...],
//    manuals: [{name, version, docs}, ...], lessons: {route: [id, ...]}, limits?: {title, items: [...]}}
// `first` says where the course uses the call first. `manual` names one of `manuals`, and `docs` is
// the call's page there. `words` are more words that a search should find. `page`
// and `anchor` name the call's page in the course's manual set, and a part of it.
// A call with a page may leave docs out.
const callFields = {id: true, group: true, name: true, what: true, example: true, note: false, first: true, manual: true, docs: false, words: false, page: false, anchor: false};
export function callReference(raw) {
  const text = value => typeof value === 'string' && value.trim() !== '';
  const link = (value, where) => { let url; try { url = new URL(value); } catch {} if (!url || !['https:', 'http:'].includes(url.protocol)) throw new Error(`${where}: docs must be an http or https URL.`); };
  const only = (value, names, where) => { for (const key of Object.keys(value ?? {})) if (!names.includes(key)) throw new Error(`${where}: unknown field "${key}".`); };
  only(raw, ['calls', 'manuals', 'lessons', 'limits'], 'The reference');
  if (!raw || !Array.isArray(raw.calls) || !raw.calls.length || !Array.isArray(raw.manuals) || !raw.manuals.length) throw new Error('A reference of calls needs calls and manuals.');
  for (const manual of raw.manuals) {
    if (!text(manual?.name) || !text(manual.version)) throw new Error('Each manual needs a name and the version the lessons were checked against.');
    only(manual, ['name', 'version', 'docs'], `Manual ${manual.name}`);
    link(manual.docs, `Manual ${manual.name}`);
  }
  if (new Set(raw.manuals.map(({name}) => name)).size < raw.manuals.length) throw new Error('Two manuals have the same name.');
  const ids = new Set();
  for (const call of raw.calls) {
    const where = `Call ${JSON.stringify(call?.id ?? null)}`;
    for (const key of Object.keys(call ?? {})) if (!Object.hasOwn(callFields, key)) throw new Error(`${where}: unknown field "${key}".`);
    for (const [key, needed] of Object.entries(callFields)) if (needed ? !text(call?.[key]) : call[key] !== undefined && !text(call[key])) throw new Error(`${where}: needs ${key} as text.`);
    if (call.anchor !== undefined && call.page === undefined) throw new Error(`${where}: anchor needs a page.`);
    if (ids.has(call.id)) throw new Error(`${where}: is there twice.`);
    if (!raw.manuals.some(({name}) => name === call.manual)) throw new Error(`${where}: "${call.manual}" is not one of the manuals.`);
    if (call.docs === undefined && call.page === undefined) throw new Error(`${where}: needs docs or a page.`);
    if (call.docs !== undefined) link(call.docs, where);
    ids.add(call.id);
  }
  for (const [route, list] of Object.entries(raw.lessons ?? {})) if (!Array.isArray(list)) throw new Error(`Lesson ${route}: needs a list of calls.`);
  else for (const id of list) if (!ids.has(id)) throw new Error(`Lesson ${route}: there is no call "${id}".`);
  if (raw.limits !== undefined && (!text(raw.limits?.title) || !Array.isArray(raw.limits.items) || !raw.limits.items.length || !raw.limits.items.every(text))) throw new Error('limits needs a title and a list of items.');
  only(raw.limits, ['title', 'items'], 'limits');
  // Calls of one group stand together, in the order of the first one.
  const groups = [...new Set(raw.calls.map(({group}) => group))];
  return {calls: groups.flatMap(group => raw.calls.filter(call => call.group === group)), manuals: raw.manuals, lessons: raw.lessons ?? {}, limits: raw.limits ?? null};
}
// Every word of the query has to be in the call's name, its description or its other words.
export function findCalls(calls, query) {
  const parts = query.toLowerCase().split(/\s+/).filter(Boolean);
  return calls.filter(({name, what, words = ''}) => { const all = `${name} ${what} ${words}`.toLowerCase(); return parts.every(part => all.includes(part)); });
}
// A short list needs no search.
export const SEARCH_FROM = 21;

export const defaultText = {
  label: 'Manuals',
  title: 'Manuals',
  close: 'Close',
  intro: 'References for the tools in this lesson.',
  empty: 'This lesson has no tool references.',
  checked: version => `Checked against ${version}`,
  terminal: 'In the terminal:',
  run: 'Open in terminal',
  copy: 'Copy',
  copied: 'Copied.',
  copyFailed: 'Select the command and copy it.',
  docs: 'Official documentation',
  newTab: ' (opens in a new tab)',
  lab: 'Lab implementation.',
  unimplemented: 'Options not implemented:',
  allImplemented: 'Every option is implemented.',
  which: 'Which calls',
  here: 'In this lesson',
  all: 'All',
  search: 'Search all calls',
  found: count => count === 1 ? '1 call found.' : `${count} calls found.`,
  none: 'No call found.',
  noneWhere: 'The course may not have used it yet. Look in the official manuals:',
  noneHere: 'This lesson uses no calls from this list. Choose All to see the calls of the course.',
  first: where => `First used in ${where}`,
  manual: name => `${name} manual`,
  offline: list => `Checked against ${list}. The links to the official manuals need a connection.`,
  read: page => `Read ${page.title} here`,
  // With the part of the page that the button opens at; the part's heading follows.
  readAt: page => `Read ${page.title} at`,
  back: 'Back to the list',
  pages: 'Manual pages',
  pagesIntro: 'Whole pages, each with its licence at the end. They also open from the list above.',
  ownPage: 'Open as a page',
};
const escape = value => String(value).replace(/[&<>"]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[char]));

// Mounts the control when references are configured; returns null otherwise.
// getRoute() names the current lesson (default: the hash without "#"). The
// panel follows hash changes and `${appId}:lesson-changed`. With runInTerminal,
// each command gets a button that calls runInTerminal(command); without it the
// command is copyable text. With `reference` in place of references, the panel
// is a short reference of calls: those of the lesson or all, with a search once
// the list is long. `text.here` can be a function of the route, for a page such as
// a task that lists the calls of its chapter.
//
// set: the course's manual set, which manual-reader.mjs reads. A URL of its
// folder, or {url, pageUrl?, keepAll?, notices?, groups?, text?, manText?}. An
// entry or a call with a page then opens that page whole in the panel, and the
// panel can search and list every page. The returned man(line) answers a `man`
// command typed in the course's terminal.
export function manualSetOptions(set) {
  if (set == null) return null;
  const options = typeof set === 'string' || set instanceof URL ? {url: set} : set;
  if (!options || typeof options !== 'object' || !options.url) throw new Error('set needs the address of the manual set.');
  const known = ['url', 'pageUrl', 'keepAll', 'notices', 'groups', 'text', 'manText'];
  for (const key of Object.keys(options)) if (!known.includes(key)) throw new Error(`set: unknown field "${key}".`);
  if ('notices' in options && (typeof options.notices !== 'string' || !options.notices.trim()))
    throw new Error('set.notices: the set\'s list of pages and licences (such as NOTICE.md) is needed; the reader links it.');
  return options;
}
export function mountManuals({appId, references, reference, set: setOption, runInTerminal, getRoute = () => location.hash.slice(1),
  headerTargets = ['.site-nav', 'main>header'], text: custom = {}} = {}) {
  if (!references && !reference && !setOption) return null;
  if (references && reference) throw new Error('mountManuals takes references or a reference, not both.');
  const book = reference ? callReference(reference) : null;
  const setOptions = manualSetOptions(setOption);
  if (typeof appId !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(appId)) throw new Error('mountManuals needs an appId.');
  if (runInTerminal !== undefined && typeof runInTerminal !== 'function') throw new Error('runInTerminal must be a function.');
  const text = {...defaultText, ...custom};
  const actions = headerTargets.map(selector => document.querySelector(selector)).find(Boolean);
  if (!actions) return null;
  const button = document.createElement('button');
  button.type = 'button'; button.id = 'manuals-open'; button.className = 'lab-header-control';
  button.dataset.headerAction = 'manuals';
  for (const [name, value] of Object.entries({'aria-haspopup': 'dialog', 'aria-controls': 'manuals-dialog', popovertarget: 'manuals-dialog', 'aria-expanded': 'false', 'aria-label': text.label, title: text.label}))
    button.setAttribute(name, value);
  button.innerHTML = `<span class="lab-header-visual" aria-hidden="true">${icon('menu_book')}</span><span class="lab-header-label" data-header-label aria-hidden="true">${escape(text.label)}</span>`;
  // Order: Code runner, Manuals, Settings. A theme control of the course's own
  // may still be in the header here; mountHeaderControls takes it out.
  const next = actions.querySelector(':scope > #app-status-open, :scope > #status-open, :scope > #theme');
  if (next) next.before(button); else actions.append(button);

  const panel = document.createElement('section');
  panel.id = 'manuals-dialog'; panel.className = 'code-runner-panel manuals-panel';
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'manuals-title'); panel.setAttribute('popover', 'auto');
  const native = 'showPopover' in panel; if (!native) panel.hidden = true;
  panel.innerHTML = `<div class="runner-heading"><h2 id="manuals-title">${escape(text.title)}</h2>${setOptions?.pageUrl ? `<a class="manuals-own" href="${escape(new URL(setOptions.pageUrl, location.href).href)}" data-manuals-own>${escape(text.ownPage)}</a>` : ''}<button type="button" class="button" data-manuals-close>${escape(text.close)}</button></div>
<div data-manuals-home>${book ? '<div data-manuals-top></div>' : references ? `<p class="runner-setting-note" data-manuals-intro>${escape(text.intro)}</p>` : ''}<div data-manuals-list></div></div><p class="runner-setting-note" data-manuals-status role="status"></p>`;
  document.body.append(panel);
  const home = panel.querySelector('[data-manuals-home]'), list = panel.querySelector('[data-manuals-list]'), status = panel.querySelector('[data-manuals-status]');
  let returnFocus = button, shownRoute;

  // The manual set: the reader stands below the list. When it shows a page, the
  // list goes, and Back brings it again.
  let reader = null, setData = null, opener = null;
  const module = setOptions ? import('./manual-reader.mjs') : null;
  const set = module ? module.then(m => m.loadManualSet(setOptions.url)) : null;
  let ready = null;
  if (set) {
    panel.classList.add('has-reader');
    const part = document.createElement('section');
    part.className = 'manuals-set';
    part.setAttribute('aria-labelledby', 'manuals-pages-title');
    part.innerHTML = `<button type="button" class="button manuals-back" data-manuals-back hidden>${escape(text.back)}</button><h3 id="manuals-pages-title" data-manuals-pages-title>${escape(text.pages)}</h3>
<p class="runner-setting-note" data-manuals-pages-intro>${escape(text.pagesIntro)}</p><div data-manuals-reader></div>`;
    home.after(part);
    const back = part.querySelector('[data-manuals-back]'), own = panel.querySelector('[data-manuals-own]');
    ready = module.then(m => reader = m.createReader(part.querySelector('[data-manuals-reader]'), {set, mode: 'panel', pageUrl: setOptions.pageUrl ?? null,
      heading: 'h3', groups: setOptions.groups, notices: setOptions.notices, keepAll: setOptions.keepAll, text: setOptions.text,
      onShow: id => {
        const reading = id !== null || Boolean(part.querySelector('[data-manual-view] .manual-title'));
        panel.classList.toggle('is-reading', reading);
        home.hidden = reading; back.hidden = !reading;
        // With a short reference, its buttons and search stand at the top; they go too.
        for (const node of panel.querySelectorAll('[data-manuals-top], [data-manuals-pages-title], [data-manuals-pages-intro]')) node.hidden = reading;
        if (own) reader.pageHref(id, null).then(href => { own.href = id ? href : new URL(setOptions.pageUrl, location.href).href; });
        fit();
      }}));
    back.addEventListener('click', () => {
      showHome();
      const to = opener?.isConnected ? opener : panel.querySelector('[data-manuals-close]');
      to.focus({preventScroll: true});
      panel.scrollTop = 0;
    });
    // The list gains its Read buttons; the focus stays where it was.
    set.then(value => { setData = value; keepFocus(render); }, () => {});
    // The heading and Close stay in view above a long page.
    if (!book) {
      const sticky = document.createElement('div');
      sticky.className = 'manuals-top';
      panel.prepend(sticky);
      sticky.append(panel.querySelector('.runner-heading'));
    }
  }
  // Redraws the list with the focus kept on the same control of the same entry.
  function keepFocus(draw) {
    const active = document.activeElement;
    if (!active || !list.contains(active)) return draw();
    const names = ['data-run-command', 'data-copy-command', 'data-command', 'data-read-page', 'href', 'data-call'];
    const name = names.find(one => active.hasAttribute(one)), value = name && active.getAttribute(name);
    const item = active.closest('li'), at = item ? [...list.querySelectorAll('li')].indexOf(item) : -1;
    draw();
    const within = at >= 0 ? list.querySelectorAll('li')[at] ?? list : list;
    const same = [...within.querySelectorAll('*')].find(node => name ? node.getAttribute(name) === value
      : node.tagName === active.tagName && node.textContent === active.textContent);
    const to = same ?? within.querySelector('a[href], button, input, summary, [tabindex]');
    to?.focus({preventScroll: true});
  }
  function showHome() {
    if (!reader) return;
    reader.clear();
    panel.classList.remove('is-reading');
    home.hidden = false;
    panel.querySelector('[data-manuals-back]').hidden = true;
    for (const node of panel.querySelectorAll('[data-manuals-top], [data-manuals-pages-title], [data-manuals-pages-intro]')) node.hidden = false;
  }
  // A button that opens a page of the set in the panel, when the set has it.
  // It names the part of the page it opens at, as the set's index has it: an option
  // in code, a section as it is. The button's text, and so its accessible name, has it.
  const readButton = (page, anchor) => {
    const entry = page && setData?.byId.get(page);
    if (!entry) return '';
    const target = anchor ? entry.anchors.find(one => one.id === anchor && typeof one.label === 'string' && one.label.trim()) : null;
    const label = target ? `${escape(text.readAt(entry))} ${target.kind === 'section' ? escape(target.label) : `<code>${escape(target.label)}</code>`}` : escape(text.read(entry));
    return `<button type="button" class="button manuals-read" data-read-page="${escape(page)}"${anchor ? ` data-read-anchor="${escape(anchor)}"` : ''}>${label}</button>`;
  };
  panel.addEventListener('click', event => {
    const control = event.target.closest?.('[data-read-page]');
    if (!control) return;
    opener = control;
    ready.then(r => r.show(control.dataset.readPage, control.dataset.readAnchor ?? null, {focus: true}));
  });

  // The short reference. A lesson opens with its own calls. A search looks through all of them.
  let every = false, query = '', drawCalls = () => {};
  if (book) {
    panel.classList.add('is-reference');
    const top = panel.querySelector('[data-manuals-top]'), search = book.calls.length >= SEARCH_FROM;
    top.innerHTML = `<div class="manuals-which" role="group" aria-label="${escape(text.which)}"><button type="button" data-manuals-here>${typeof text.here === 'function' ? '' : escape(text.here)}</button><button type="button" data-manuals-all>${escape(text.all)}</button></div>
${search ? `<label class="manuals-search">${escape(text.search)}<input type="search" data-manuals-search autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></label>` : ''}`;
    panel.querySelector('.runner-heading').after(top);
    const sticky = document.createElement('div');
    sticky.className = 'manuals-top';
    panel.prepend(sticky);
    sticky.append(panel.querySelector('.runner-heading'), top, status);
    const which = top.querySelector('.manuals-which'), here = top.querySelector('[data-manuals-here]'), all = top.querySelector('[data-manuals-all]'), box = top.querySelector('[data-manuals-search]');
    const outside = ({name, docs}) => `<a href="${escape(docs)}" target="_blank" rel="noopener">${escape(text.manual(name))}<span class="manuals-hidden">${escape(text.newTab)}</span></a>`;
    const item = call => `<li><details class="manuals-call" data-call="${escape(call.id)}"><summary><code>${escape(call.name)}</code><span>${escape(call.what)}</span><i class="manuals-turn" aria-hidden="true"></i></summary>
<pre tabindex="0"><code>${escape(call.example)}</code></pre>${call.note ? `<p>${escape(call.note)}</p>` : ''}<p class="manuals-foot"><span>${escape(text.first(call.first))}</span>${readButton(call.page, call.anchor)}${call.docs ? outside({name: call.manual, docs: call.docs}) : ''}</p></details></li>`;
    drawCalls = () => {
      const route = getRoute(), own = Object.hasOwn(book.lessons, route) ? book.lessons[route] : null;
      which.hidden = !own;
      if (typeof text.here === 'function') here.textContent = text.here(route);
      const show = query.trim() ? findCalls(book.calls, query) : own && !every ? book.calls.filter(({id}) => own.includes(id)) : book.calls;
      here.setAttribute('aria-pressed', String(!query.trim() && Boolean(own) && !every));
      all.setAttribute('aria-pressed', String(!query.trim() && (!own || every)));
      const groups = [...new Set(show.map(({group}) => group))];
      list.innerHTML = groups.map(group => `<h3>${escape(group)}</h3><ul class="manuals-calls">${show.filter(call => call.group === group).map(item).join('')}</ul>`).join('')
        || (query.trim() ? `<p data-manuals-empty>${escape(text.noneWhere)}</p><p class="manuals-foot">${book.manuals.map(outside).join('')}</p>` : `<p data-manuals-empty>${escape(text.noneHere)}</p>`);
      list.insertAdjacentHTML('beforeend', `${book.limits ? `<details class="manuals-limits"><summary><span>${escape(book.limits.title)}</span><i class="manuals-turn" aria-hidden="true"></i></summary><ul>${book.limits.items.map(line => `<li>${escape(line)}</li>`).join('')}</ul></details>` : ''}
<p class="manuals-fine">${escape(text.offline(book.manuals.map(({name, version}) => `${name} ${version}`).join(', ').replace(/, ([^,]*)$/, ' and $1')))}</p>`);
      status.textContent = !query.trim() ? '' : show.length ? text.found(show.length) : text.none;
      fit();
    };
    // An opened call makes the panel longer.
    list.addEventListener('toggle', () => fit(), true);
    const choose = value => { every = value; query = ''; if (box) box.value = ''; drawCalls(); panel.scrollTop = 0; };
    here.addEventListener('click', () => choose(false));
    all.addEventListener('click', () => choose(true));
    box?.addEventListener('input', () => { query = box.value; drawCalls(); panel.scrollTop = 0; });
  }

  function render() {
    const route = getRoute();
    if (book) {
      if (shownRoute !== route) { every = false; query = ''; const box = panel.querySelector('[data-manuals-search]'); if (box) box.value = ''; }
      shownRoute = route;
      drawCalls();
      return;
    }
    if (!references) { shownRoute = route; return; }
    let entries, problem = '';
    try { entries = referencesFor(references, route); } catch (error) { entries = []; problem = error.message; }
    shownRoute = route; status.textContent = problem;
    panel.querySelector('[data-manuals-intro]').hidden = !entries.length;
    if (!entries.length) { list.innerHTML = `<p data-manuals-empty>${escape(text.empty)}</p>`; return; }
    list.innerHTML = `<ul class="manuals-list">${entries.map((entry, index) => `<li data-tool="${escape(entry.tool)}">
<h3>${escape(entry.tool)}</h3>
<p class="runner-setting-note">${escape(text.checked(entry.version))}</p>
${entry.note ? `<p class="manuals-note">${escape(entry.note)}</p>` : ''}
${entry.lab ? `<p class="manuals-lab"><strong>${escape(text.lab)}</strong> ${entry.lab.unimplemented.length ? `${escape(text.unimplemented)} ${entry.lab.unimplemented.map(option => `<code>${escape(option)}</code>`).join(', ')}` : escape(text.allImplemented)}</p>` : ''}
${entry.command ? (runInTerminal
    ? `<p class="manuals-command"><button type="button" class="button" data-run-command="${index}">${escape(text.run)}: <code>${escape(entry.command)}</code></button></p>`
    : `<p class="manuals-command">${escape(text.terminal)} <code tabindex="0" data-command="${index}">${escape(entry.command)}</code> <button type="button" class="button" data-copy-command="${index}" aria-label="${escape(text.copy)}: ${escape(entry.command)}">${escape(text.copy)}</button></p>`) : ''}
${entry.page && readButton(entry.page, entry.anchor) ? `<p class="manuals-command">${readButton(entry.page, entry.anchor)}</p>` : ''}
${entry.docs ? `<p><a href="${escape(entry.docs)}" target="_blank" rel="noopener">${escape(text.docs)}<span class="manuals-hidden">${escape(text.newTab)}</span></a></p>` : ''}
</li>`).join('')}</ul>`;
    list.querySelectorAll('[data-run-command]').forEach(control => control.addEventListener('click', () => runInTerminal(entries[Number(control.dataset.runCommand)].command)));
    list.querySelectorAll('[data-copy-command]').forEach(control => control.addEventListener('click', async () => {
      const command = entries[Number(control.dataset.copyCommand)].command;
      try { await navigator.clipboard.writeText(command); status.textContent = text.copied; }
      catch {
        const code = list.querySelector(`[data-command="${control.dataset.copyCommand}"]`);
        getSelection()?.selectAllChildren(code); status.textContent = text.copyFailed;
      }
    }));
  }

  // The same popover behaviour as the runner settings panel.
  function opened() { return native ? panel.matches(':popover-open') : !panel.hidden; }
  function fit() {
    if (!opened()) return;
    const anchor = button.getBoundingClientRect(), height = window.visualViewport?.height ?? innerHeight;
    // The reference is long. It stays below the header where there is room, and scrolls inside.
    // A lesson can open it from a button far down the page, where the header is out of view.
    const below = book || set ? Math.max(0, anchor.bottom) : anchor.bottom;
    // The part that stays at the top must not hide what has the focus, nor take a low window.
    const top = panel.querySelector('.manuals-top');
    if (top) {
      top.classList.toggle('is-low', top.offsetHeight > height * .4);
      panel.style.scrollPaddingTop = top.classList.contains('is-low') ? '8px' : top.offsetHeight + 8 + 'px';
    }
    if (book || set) panel.style.maxHeight = Math.min(height - 16, Math.max(320, height - below - 16)) + 'px';
    panel.style.top = Math.min(below + 8, Math.max(8, height - panel.offsetHeight - 8)) + 'px';
    panel.style.left = Math.max(8, Math.min(anchor.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8)) + 'px';
  }
  const close = (restore = false) => {
    if (opened()) { if (native) panel.hidePopover(); else panel.hidden = true; }
    button.setAttribute('aria-expanded', 'false');
    if (restore) (returnFocus?.isConnected && !returnFocus.closest('[hidden]') ? returnFocus : button).focus({preventScroll: true});
  };
  // open() opens the panel as it was left. open(page, anchor) opens it at a page of the
  // manual set, with the focus on the page's title or on that part of it.
  // It is safe as an event listener: anything that is not a page id opens the panel as it was.
  const open = (page = null, anchor = null) => openFrom(page, anchor, null);
  function openFrom(page, anchor, from) {
    if (typeof page !== 'string') page = null;
    if (typeof anchor !== 'string') anchor = null;
    const reading = Boolean(ready && page);
    let active = from ?? document.activeElement;
    if (active?.tagName === 'IFRAME') try { active = active.contentDocument.activeElement ?? active; } catch {}
    if (opened()) {
      // Opened again from outside it, such as by `man` in a terminal: Escape goes back there.
      if (active && active !== document.body && !panel.contains(active)) returnFocus = active;
    } else {
      if (shownRoute !== getRoute()) render();
      returnFocus = active;
      if (native) panel.showPopover(); else panel.hidden = false;
      button.setAttribute('aria-expanded', 'true'); fit();
      if (!reading) panel.querySelector('[data-manuals-close]').focus({preventScroll: true});
    }
    if (!reading) return Promise.resolve(null);
    opener = null;
    return ready.then(r => r.show(page, anchor, {focus: true}));
  }
  button.addEventListener('click', event => { event.preventDefault(); opened() ? close(true) : open(); });
  panel.querySelector('[data-manuals-close]').addEventListener('click', () => close(true));
  panel.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(opened())));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && opened()) { event.preventDefault(); close(panel.contains(document.activeElement)); } });
  document.addEventListener('pointerdown', event => { if (!native && opened() && !panel.contains(event.target) && !button.contains(event.target)) close(); });
  addEventListener('blur', () => setTimeout(() => { if (opened() && document.activeElement?.tagName === 'IFRAME') close(); }, 0));
  addEventListener('resize', fit); addEventListener('scroll', fit, {passive: true});
  // Keep as you go: once the page is idle, the lesson's own manual pages are read in
  // the background, so that the course's worker keeps them for use without a
  // connection. Only the pages its entries name; nothing when offline; a page that
  // does not come is read again at a later visit.
  const lessonPages = route => {
    if (book) return (Object.hasOwn(book.lessons, route) ? book.lessons[route] : []).map(id => book.calls.find(call => call.id === id)?.page);
    if (!references) return [];
    try { return referencesFor(references, route).map(entry => entry.page); } catch { return []; }
  };
  function keepLesson() {
    if (!set) return;
    const route = getRoute(), pages = [...new Set(lessonPages(route).filter(Boolean))];
    if (!pages.length) return;
    const idle = globalThis.requestIdleCallback ?? (work => setTimeout(work, 1000));
    idle(() => {
      if (globalThis.navigator?.onLine === false || getRoute() !== route) return;
      Promise.all([module, set]).then(([m, value]) => m.keepManualPages(value, pages)).catch(() => {});
    }, {timeout: 5000});
  }
  const changed = () => { close(); showHome(); render(); keepLesson(); };
  addEventListener(`${appId}:lesson-changed`, changed);
  addEventListener('hashchange', changed);
  render();
  keepLesson();
  // Links from lesson text: <a href="?manual=ID&manual-at=ANCHOR" data-manual-page="ID"
  // data-manual-anchor="ANCHOR">. A plain click opens the panel at that page, and
  // Escape goes back to the link. A click with a key held, or a middle click, follows
  // the href, which opens the panel in the new tab. A page that the set does not have
  // leaves the link as it is.
  if (set) document.addEventListener('click', event => {
    const a = event.target.closest?.('a[data-manual-page]');
    if (!a || panel.contains(a) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // A link that opens elsewhere or downloads does what it says.
    if (a.hasAttribute('download') || (a.target && a.target.toLowerCase() !== '_self')) return;
    const page = a.dataset.manualPage, anchor = a.dataset.manualAnchor || null;
    if (setData && !setData.byId.has(page)) return;
    event.preventDefault();
    if (setData) return void openFrom(page, anchor, a);
    // Before the set has loaded: the panel if the set has the page, else the link's own address.
    set.then(value => value.byId.has(page) ? openFrom(page, anchor, a) : location.assign(a.href), () => location.assign(a.href));
  });
  // A link to a page of the set, followed in a new tab when the course has no page
  // of its own for the reader: ?manual=ID&manual-at=ANCHOR (an empty ID, every page).
  const asked = new URLSearchParams(location.search);
  if (set && asked.has('manual')) {
    const id = asked.get('manual');
    if (id) open(id, asked.get('manual-at'));
    else { open(); ready.then(r => r.show(null, null, {focus: true})); }
  }
  // A `man` command typed in the course's terminal: null when the line is not one,
  // or when the course ships no manual set. Otherwise the reply to print; a page
  // that the set has opens in the panel.
  async function man(line) {
    if (!set || !/^\s*man(?:\s|$)/.test(String(line))) return null;
    let m, result;
    try { m = await module; result = m.manCommand(await set, line); }
    catch { return setOptions.manText?.failed ?? 'The manual pages did not load. Open Manuals at the top of the page.'; }
    if (result.page) open(result.page.id);
    return m.manReply(result, setOptions.manText);
  }
  return {open, close: () => close(true), refresh: render, man, set, button, panel};
}
