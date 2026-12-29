// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: the manual reader. It shows whole pages of a
// course's manual set inline: manual pages, chapters of a project's manual and
// source files. Generalised from Network Lab's site/manuals.mjs (network-lab at
// ec7d5b8), with no course's names, paths or cache names in it. Portions are
// Copyright (c) 2026 Snowch Labs, under network-lab's MIT licence, which is kept in
// licenses/network-lab.LICENSE.txt; see licenses/NOTICES.md.
//
// A manual set is a folder that the course ships (the format of network-lab's
// manuals/, built by platform/manuals):
//   index.json   {pages: [{id, file, kind?, name?, section?, title?, description?,
//                  aliases?, package?, version?, path?}, ...], distribution?}
//   search.json  {pages: [{id, t, d, h: [[label, anchor]], o: [[label, anchor]], c: [[anchor, text]]}]}
//   pages/*.html one fragment per page, which ends with its licence notice,
//                an element with the id "licence-notice"
//   NOTICE.md, licences/, source/   the list of pages, the licence texts, the unmodified sources
// kind is "man" (the default: a manual page with a section), "document" (a
// chapter of a project's manual) or "source" (a source file, shown as code).
//
// The reader shows a page whole and unchanged, with its notice at the end. It
// refuses a page whose notice is missing. Around the page it adds a list of the
// page's sections (from its headings), a search in the page, a search of every
// page, links between pages and links to one option, which scroll to it and mark it.
//
// Offline: the reader only fetches the set's files. The course lists them with
// its other files (course-files.json, or its release), so the shell's offline
// copy saves them and keeps the ones a visit reads. With keepAll, the first open
// also reads every page once, so that the worker keeps the whole set.

// An anchor as the page has it; one that is not a valid escape stays as it is.
const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
const esc = value => String(value).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const KINDS = new Set(['man', 'document', 'source']);

export const readerText = {
  searchLabel: 'Search all manual pages',
  searchHint: 'A word, an option or a setting',
  searchButton: 'Search',
  findLabel: 'Find in this page',
  next: 'Next',
  previous: 'Previous',
  found: (at, count) => `${at} of ${count}`,
  notFound: word => `Not in this page: ${word}`,
  contents: 'Sections of this page',
  notice: 'Licence and source',
  all: 'All manual pages',
  allFrom: (count, from) => `${count} ${count === 1 ? 'page' : 'pages'}${from ? ` from ${from}` : ''}, each whole, with its licence at the end.`,
  notices: 'Notices and licences of these pages',
  from: (page, set) => {
    const what = [page.package, page.version].filter(Boolean).join(' ');
    const where = [page.kind === 'man' ? set.distribution : null, what].filter(Boolean).join(', ');
    return `${where ? `From ${where}. ` : ''}Its licence and source are at the end of the page.`;
  },
  goNotice: 'Go to the licence',
  noPage: 'No such page',
  noPageText: id => `The course has no manual page ${id}.`,
  noNotice: 'This page is not shown',
  noNoticeText: 'It has no licence notice at its end, shown with the page, and a page is only shown with its notice.',
  unsafeText: 'It has a script, a style or an embedded document in it, which a page of a manual set may not have.',
  failed: 'The page did not load',
  failedText: message => `${message}. Without a connection, a page opens only if this browser has kept it: open it once with a connection, or save the course in Settings.`,
  searchFailed: message => `The search did not load: ${message}. Without a connection, it works only if this browser has kept it: open Manuals once with a connection, or save the course in Settings.`,
  places: (count, shown) => `${count} ${count === 1 ? 'place' : 'places'} found${count > shown ? `, the first ${shown} shown` : ''}`,
  placesStatus: count => `${count} ${count === 1 ? 'place' : 'places'} found.`,
  nothing: query => `Nothing found for ${query}.`,
  nothingStatus: 'Nothing found.',
  closeResults: 'Close the results',
  excerpts: 'Each result is a short excerpt of its page. The page opens whole, with its licence at its end.',
  resultLicence: 'Licence',
  wide: block => block === 'pre' ? 'Example, scrolls sideways' : 'Table, scrolls sideways',
  pageTitle: page => page ? `${page.title} · Manuals` : 'Manuals',
};

// Groups of the list of all pages: [heading, test]. A page goes in the first that fits.
export const defaultGroups = [
  ['Commands', page => page.kind === 'man' && ['1', '8'].includes(page.section)],
  ['System calls', page => page.kind === 'man' && page.section === '2'],
  ['Library functions', page => page.kind === 'man' && page.section === '3'],
  ['Special files', page => page.kind === 'man' && page.section === '4'],
  ['File formats', page => page.kind === 'man' && page.section === '5'],
  ['Overviews and conventions', page => page.kind === 'man' && page.section === '7'],
  ['Documents', page => page.kind === 'document'],
  ['Source files', page => page.kind === 'source'],
  ['Other pages', () => true],
];

// One page entry of index.json, with its kind and title worked out.
export function pageEntry(raw) {
  const fail = message => { throw new Error(`Manual page ${JSON.stringify(raw?.id ?? null)}: ${message}`); };
  if (!raw || typeof raw !== 'object') fail('must be an object.');
  const kind = raw.kind ?? 'man';
  if (!KINDS.has(kind)) fail(`kind must be man, document or source, not ${JSON.stringify(kind)}.`);
  if (typeof raw.id !== 'string' || !raw.id) fail('needs an id.');
  // As in course-files.mjs: a name may have ~ inside it, as Debian's do, but not at either end.
  if (typeof raw.file !== 'string' || !/^(?:[\w+-](?:[\w.+~-]*[\w.+-])?\/)*[\w+-](?:[\w.+~-]*[\w.+-])?$/.test(raw.file)) fail('needs the file of its fragment, inside the set.');
  if (kind === 'man' && (typeof raw.name !== 'string' || !raw.name)) fail('a manual page needs a name.');
  const title = raw.title ?? (kind === 'man' ? (raw.section ? `${raw.name}(${raw.section})` : raw.name) : raw.path ?? raw.id);
  return {...raw, kind, title, description: raw.description ?? '', aliases: raw.aliases ?? [], anchors: raw.anchors ?? []};
}

// The set at url (the folder, ending in /): {url, pages, byId, byFile, names, ...index.json}.
// names maps a manual page's name and its aliases to the ids of its pages, in the set's order.
const sets = new Map();
export function loadManualSet(url) {
  const base = new URL(url, globalThis.location?.href);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const key = base.href;
  if (!sets.has(key)) sets.set(key, (async () => {
    // Whether the course's worker sees this request, and so keeps index.json. Read
    // before the fetch: a worker that claims the page while the fetch is under way
    // did not see it.
    const controlled = Boolean(globalThis.navigator?.serviceWorker?.controller);
    const response = await fetch(new URL('index.json', base));
    if (!response.ok) throw new Error(`${new URL('index.json', base).pathname}: HTTP ${response.status}`);
    return {...readManualSet(await response.json(), base), controlled};
  })().catch(error => { sets.delete(key); throw error; }));
  return sets.get(key);
}
export function readManualSet(data, base) {
  if (!data || !Array.isArray(data.pages)) throw new Error('index.json: needs a list of pages.');
  const pages = data.pages.map(pageEntry), byId = new Map(), byFile = new Map(), names = new Map();
  for (const page of pages) {
    if (byId.has(page.id)) throw new Error(`index.json: the page ${page.id} is there twice.`);
    byId.set(page.id, page);
    byFile.set(new URL(page.file, base).href, page.id);
    if (page.kind !== 'man') continue;
    for (const name of [page.name, ...page.aliases]) {
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(page.id);
    }
  }
  return {...data, url: base.href, pages, byId, byFile, names};
}

// A manual page asked for by name, as `man` takes it: ip-route, ip-route.8,
// ip-route(8), or a section and a name. Only pages of kind man. null when there is none.
export function findPage(set, name, section) {
  const m = /^([^()]+?)(?:\((\w+)\)|\.(\d\w*))?$/.exec(String(name).trim());
  if (!m) return null;
  if (set.byId.get(name)?.kind === 'man' && !section) return name;
  const sec = section ?? m[2] ?? m[3];
  // As man-db: a name in another case finds its page, when only one name fits.
  let ids = set.names.get(m[1]);
  if (!ids) {
    const fits = [...set.names.keys()].filter(key => key.toLowerCase() === m[1].toLowerCase());
    ids = fits.length === 1 ? set.names.get(fits[0]) : [];
  }
  const found = sec ? ids.find(id => String(set.byId.get(id).section ?? '').toLowerCase() === sec.toLowerCase()) : ids[0];
  return found ?? null;
}

// Up to five manual pages whose names are near a name that is not one: those that
// contain it or that it contains, then those a few letters away.
export function nearPages(set, name) {
  const word = String(name).toLowerCase().replace(/\(.*$/, '').replace(/\.\d\w*$/, '');
  const distance = (a, b) => {
    let row = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  return set.pages.filter(page => page.kind === 'man').map(page => {
    const names = [page.name, ...page.aliases].map(n => n.toLowerCase());
    return {page, score: Math.min(...names.map(n => n.includes(word) || word.includes(n) ? 0 : distance(word, n)))};
  }).filter(({score}) => score <= Math.max(2, Math.floor(word.length / 3))).sort((a, b) => a.score - b.score).slice(0, 5).map(({page}) => page);
}

// A line typed in a terminal. null unless it is a `man` command; then
// {kind: 'page'|'piped'|'unknown'|'which', page?, near?, name?}.
export function manCommand(set, line) {
  const text = String(line).trim();
  if (!/^man(?:\s|$)/.test(text)) return null;
  const piped = /[|<>;&`$]/.test(text);
  const words = text.split(/[|<>;&]/)[0].trim().split(/\s+/).slice(1).filter(word => !word.startsWith('-'));
  // A quoted name, such as 'ip(8)', is the name.
  const unquote = word => word?.replace(/^(['"])(.*)\1$/, '$2');
  let section, name = unquote(words[0]);
  if (words.length >= 2 && /^\d\w*$/.test(words[0])) [section, name] = [words[0], unquote(words[1])];
  if (!name) return {kind: 'which'};
  const id = findPage(set, name, section);
  if (!id) return {kind: piped ? 'piped' : 'unknown', name, near: nearPages(set, name)};
  return {kind: piped ? 'piped' : 'page', page: set.byId.get(id)};
}

export const manText = {
  page: page => `${page.title} is open in Manuals, at the top of the page. Close it, or press Escape, to come back here.`,
  piped: page => 'Manual pages open in Manuals, at the top of the page, so they cannot go through a pipe here. '
    + 'To find words, use "Find in this page" there.' + (page ? ` ${page.title} is open there now.` : ''),
  unknown: name => `No manual page for ${name} in this course.`,
  near: pages => ` Pages with a similar name: ${pages.map(page => page.title).join(', ')}.`,
  which: 'Which page? For example: man ls.',
  every: ' Manuals lists every page.',
  failed: 'The manual pages did not load. Open Manuals at the top of the page.',
};
// What the terminal prints for a `man` command. It never goes to the guest.
export function manReply(result, custom = {}) {
  const text = {...manText, ...custom};
  const near = result.near?.length ? text.near(result.near) : '';
  switch (result.kind) {
    case 'page': return text.page(result.page);
    case 'piped': return text.piped(result.page) + (result.page ? '' : near);
    case 'unknown': return text.unknown(result.name) + near + text.every;
    case 'failed': return text.failed;
    default: return text.which + text.every;
  }
}

// Reads files of the set once, so that the course's service worker keeps them.
// The worker keeps a file from a visit only once the course copy has given it the
// list of files (course-copy.mjs, listed), and only when it has taken the page, so
// the reading waits for both. A file counts as read only once the browser's storage
// has it; one that is not kept is read again a few times, and then at the next
// lesson or visit. reading: the files being read now, so that none is read twice.
const kept = new Set(), read = new Set(), reading = new Set();
const TRIES = 3, KEPT_MS = 3000;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const listed = url => Promise.all([...globalThis[Symbol.for('lab-shell:course-files-listed')] ?? []]
  .filter(([base]) => url.startsWith(base)).map(([, promise]) => promise));
// Whether the course has a worker; on a first visit it may not yet have taken the
// page, so this waits for that a while.
async function worker() {
  const workers = globalThis.navigator?.serviceWorker;
  if (workers?.controller) return true;
  if (!workers || !await workers.getRegistration?.().catch(() => null)) return false;
  await new Promise(resolve => { workers.addEventListener('controllerchange', resolve, {once: true}); setTimeout(resolve, 5000); });
  return true;
}
// Whether the browser's storage has the file now; the worker keeps it just after it answers.
async function stored(url) {
  if (!globalThis.caches) return true;
  for (let at = Date.now(); ; await wait(100)) {
    if (await caches.match(url).catch(() => null)) return true;
    if (Date.now() - at > KEPT_MS) return false;
  }
}
// A page's own images and files, inside the set, are read with it.
async function readOnce(urls, within = null) {
  urls = [...new Set(urls.map(String))].filter(url => !read.has(url) && !reading.has(url));
  if (!urls.length) return;
  for (const url of urls) reading.add(url);
  try {
    await Promise.all(urls.map(listed));
    await Promise.allSettled(urls.map(async url => {
      for (let tries = 1; ; tries++) {
        // Without a worker there is nothing to keep the file, so one read is all.
        const keeps = await worker();
        const response = await fetch(url).catch(() => null);
        if (response?.ok) {
          if (within && url.endsWith('.html') && typeof DOMParser === 'function') {
            const parsed = readFragment(await response.text());
            if (!parsed.refused) await readOnce(rebase(parsed.body, url).filter(file => file.startsWith(within)));
          } else await response.arrayBuffer();
          if (!keeps || await stored(url)) { read.add(url); return; }
        }
        if (tries === TRIES || globalThis.navigator?.onLine === false) return;
        await wait(1000 * tries);
      }
    }));
  } finally {
    for (const url of urls) reading.delete(url);
  }
}
// The whole set (keepAll).
export async function keepManualSet(set) {
  if (kept.has(set.url)) return;
  kept.add(set.url);
  await readOnce(['index.json', 'search.json', ...set.pages.map(page => page.file)].map(file => new URL(file, set.url)), set.url);
}
// The pages that a lesson's Manuals entries name, with the index that the reader
// needs to show them, and their images. Not search.json and not the other pages.
export function keepManualPages(set, ids) {
  const files = ids.map(id => set.byId.get(id)?.file).filter(Boolean);
  // index.json only when the worker did not see the reader load it.
  const index = set.controlled ? [] : ['index.json'];
  return files.length ? readOnce([...index, ...files].map(file => new URL(file, set.url)), set.url) : Promise.resolve();
}

// The rules for a fragment, which the shared format sets (platform/manuals). The
// reader checks them itself, so that it keeps the licensing rules for every course.
// A page with a script, a style sheet or an embedded document is refused. Event
// handler attributes and javascript: addresses are removed, as a second defence;
// they change nothing that a reader sees.
const REFUSED = 'script, style, link, meta, base, iframe, frame, frameset, object, embed, applet, noscript, template, animate, set, [style]';
const URL_ATTRIBUTES = ['href', 'src', 'srcset', 'poster', 'action', 'formaction', 'xlink:href', 'data', 'background', 'cite'];
export function readFragment(html) {
  const doc = new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${html}</body></html>`, 'text/html');
  const body = doc.body;
  if (body.querySelector(REFUSED)) return {refused: true, body};
  for (const node of body.querySelectorAll('*')) for (const {name, value} of [...node.attributes]) {
    if (/^on/i.test(name)) node.removeAttribute(name);
    else if (URL_ATTRIBUTES.includes(name.toLowerCase()) && /^\s*(?:javascript|vbscript|data\s*:\s*text\/html)/i.test(value.replace(/[\u0000-\u001f]/g, ''))) node.removeAttribute(name);
  }
  return {refused: false, body};
}
// The addresses of a fragment's images and other files, made whole against the
// fragment's own address (a document's figure is ../source/...). Links (a[href])
// are left to the reader. Returns the files it found.
const RESOURCES = [['img, source, video, audio, track, input', 'src'], ['img, source', 'srcset'], ['video', 'poster'],
  ['image, use, feImage', 'href'], ['image, use, feImage', 'xlink:href']];
export function rebase(body, file) {
  const found = [];
  const whole = value => { try { const url = new URL(value, file); if (/^https?:$/.test(url.protocol)) found.push(url.href); return url.href; } catch { return value; } };
  for (const [selector, name] of RESOURCES) for (const node of body.querySelectorAll(selector)) {
    const value = node.getAttribute(name);
    if (value == null || /^\s*data:/i.test(value)) continue;
    node.setAttribute(name, name === 'srcset'
      ? value.split(',').map(part => part.trim()).filter(Boolean).map(part => { const [url, ...rest] = part.split(/\s+/); return [whole(url), ...rest].join(' '); }).join(', ')
      : whole(value.trim()));
  }
  return found;
}

// The notice is the page's last element, it has text, and no text follows it.
export function noticeEnds(body) {
  const notice = body.querySelector('#licence-notice'), last = [...body.querySelectorAll('*')].at(-1);
  if (!notice || !notice.contains(last) || !notice.textContent.trim()) return false;
  const after = body.ownerDocument.createRange();
  after.setStartAfter(notice);
  after.setEnd(body, body.childNodes.length);
  return !after.toString().trim();
}
// The notice is shown: neither it nor what holds it in the page is hidden, and it has
// a size. Only checked when the page itself is shown.
function noticeShown(body, notice) {
  for (let node = notice; node && node !== body.parentNode; node = node.parentElement) {
    if (node.hidden) return false;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0 || style.contentVisibility === 'hidden') return false;
  }
  if (!body.getClientRects().length) return true;
  const box = notice.getBoundingClientRect(), page = body.getBoundingClientRect();
  return box.width >= 8 && box.height >= 8 && box.left >= page.left - 1 && box.right <= page.right + 1 && box.top >= page.top - 1;
}

// The reader in an element.
//   set: the set's URL, or a promise of a loaded set (loadManualSet)
//   mode: 'panel' (in the Manuals panel) or 'page' (the reader's own page, which
//         keeps the address in step with the page shown)
//   pageUrl: the address of the reader's own page, if the course has one; links then
//         lead there (?page=ID#ANCHOR). Without it they lead to the fragment itself.
//   heading: the level of the page's title, 'h2' or 'h1'
//   groups, notices ('NOTICE.md', or null), keepAll, text: see above
//   onShow(id): called after a page, or the list (null), is shown
export function createReader(root, {set, mode = 'panel', pageUrl = null, heading = 'h2', groups = defaultGroups,
  notices = 'NOTICE.md', keepAll = false, text: custom = {}, onShow = () => {}, idPrefix = mode === 'page' ? 'manual' : 'manual-panel'} = {}) {
  const text = {...readerText, ...custom};
  // The words that say where a page's licence is may be the course's own, in its
  // language, but not left out.
  for (const key of ['from', 'goNotice', 'notice', 'notices', 'allFrom', 'excerpts', 'resultLicence']) {
    const own = text[key], fallback = readerText[key];
    text[key] = (...args) => {
      const said = typeof own === 'function' ? own(...args) : own;
      return typeof said === 'string' && said.trim() ? said : typeof fallback === 'function' ? fallback(...args) : fallback;
    };
  }
  if (typeof notices !== 'string' || !notices.trim()) throw new Error('notices: the set\'s list of pages and licences (such as NOTICE.md) is needed; the reader links it.');
  const sub = heading === 'h1' ? 'h2' : 'h3';
  const loaded = typeof set?.then === 'function' ? set : loadManualSet(set);
  root.classList.add('manual-reader');
  root.innerHTML = `<form class="manual-search" role="search" data-manual-search>
<label class="manual-label" for="${idPrefix}-search">${esc(text.searchLabel)}</label>
<div class="manual-row"><input class="manual-input" id="${idPrefix}-search" type="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="${esc(text.searchHint)}"><button type="submit" class="button">${esc(text.searchButton)}</button><button type="button" class="button" data-manual-index>${esc(text.all)}</button></div>
</form>
<div class="manual-results" data-manual-results hidden></div>
<p class="manual-hidden" role="status" data-manual-status></p>
<div class="manual-view" data-manual-view></div>`;
  const $ = selector => root.querySelector(selector);
  const view = $('[data-manual-view]'), results = $('[data-manual-results]'), status = $('[data-manual-status]');
  const searchForm = $('[data-manual-search]'), searchBox = searchForm.querySelector('input');
  let shown = null, data = null, search = null;
  loaded.then(value => { data = value; }, () => {});

  const pageHref = (id, anchor) => {
    const hash = anchor ? '#' + encodeURIComponent(anchor) : '';
    if (pageUrl) {
      const url = new URL(pageUrl, location.href);
      if (id) { url.search = `?page=${encodeURIComponent(id)}`; url.hash = hash; }
      return url.href;
    }
    // No page of its own: the course's page, with the panel open at the page
    // (?manual=ID&manual-at=ANCHOR), never the bare fragment.
    const url = new URL(location.href);
    url.searchParams.set('manual', id ?? '');
    if (anchor) url.searchParams.set('manual-at', anchor); else url.searchParams.delete('manual-at');
    return url.href;
  };
  const link = (id, anchor, html, extra = '') =>
    `<a href="${esc(pageHref(id, anchor))}" ${id ? `data-manual-page="${esc(id)}"` : 'data-manual-all'}${anchor ? ` data-manual-anchor="${esc(anchor)}"` : ''}${extra}>${html}</a>`;
  const title = (tag, html) => `<${tag} class="manual-title" tabindex="-1">${html}</${tag}>`;

  // Every page, in groups, each with its one line.
  async function drawIndex() {
    const set = await loaded;
    shown = null;
    const placed = new Set();
    const parts = groups.map(([name, test]) => {
      const pages = set.pages.filter(page => !placed.has(page.id) && test(page));
      for (const page of pages) placed.add(page.id);
      return pages.length ? `<${sub} class="manual-group">${esc(name)}</${sub}><ul class="manual-pages">${pages.map(page =>
        `<li>${link(page.id, null, `<span class="manual-name">${esc(page.title)}</span> <span class="manual-what">${esc(page.description)}</span>`)}</li>`).join('')}</ul>` : '';
    });
    view.innerHTML = `${title(heading, esc(text.all))}
<p class="manual-from">${esc(text.allFrom(set.pages.length, set.distribution))} <a href="${esc(new URL(notices, set.url).href)}"${mode === 'panel' ? ' target="_blank" rel="noopener"' : ''}>${esc(text.notices())}</a></p>
${parts.join('')}`;
    if (mode === 'page') document.title = text.pageTitle(null);
  }

  // One page, whole. Its links to other pages of the set open them here.
  async function drawPage(id) {
    const set = await loaded, entry = set.byId.get(id);
    if (!entry) {
      view.innerHTML = `${title(heading, esc(text.noPage))}<p>${esc(text.noPageText(id))} ${link(null, null, esc(text.all))}</p>`;
      shown = null;
      return;
    }
    const file = new URL(entry.file, set.url);
    const response = await fetch(file);
    if (!response.ok) throw new Error(`${file.pathname}: HTTP ${response.status}`);
    // The fragment is read inertly, away from the course's page: nothing in it runs or loads yet.
    const parsed = readFragment(await response.text());
    const refuse = reason => {
      view.innerHTML = `${title(heading, esc(text.noNotice))}<p>${esc(entry.title)}: ${esc(reason)} ${link(null, null, esc(text.all))}</p>`;
      shown = null;
    };
    if (parsed.refused) return refuse(text.unsafeText);
    if (!noticeEnds(parsed.body)) return refuse(text.noNoticeText);
    // Its images and other files are where the fragment says, not where the course's page is.
    rebase(parsed.body, file);
    const body = document.createElement('div');
    body.className = `manual-body manual-kind-${entry.kind}`;
    body.dataset.manualBody = '';
    body.append(...parsed.body.childNodes);
    const notice = body.querySelector('#licence-notice');
    // The page's sections, from its headings, and in a source file its functions.
    const labels = new Map(entry.anchors.map(anchor => [anchor.id, anchor.label]));
    const sections = [...body.querySelectorAll('h1[id], h2[id], h3[id], .sym[id]')].filter(node => !notice.contains(node)).map(node => ({id: node.id,
      level: node.matches('.sym') ? 2 : Number(node.tagName[1]), label: labels.get(node.id) ?? node.textContent.trim().replace(/\s+/g, ' ') ?? node.id}));
    view.innerHTML = `${title(heading, `<span class="manual-title-name">${esc(entry.title)}</span>${entry.description ? ` <span class="manual-title-what">${esc(entry.description)}</span>` : ''}`)}
<p class="manual-from">${esc(text.from(entry, set))} ${link(id, 'licence-notice', esc(text.goNotice()))}</p>
<details class="manual-contents"><summary>${esc(text.contents)}</summary><ol class="manual-contents-list">${sections.map(({id: at, level, label}) =>
      `<li class="manual-level-${level}">${link(id, at, esc(label || at))}</li>`).join('')}<li class="manual-level-1">${link(id, 'licence-notice', esc(text.notice()))}</li></ol></details>
<form class="manual-find" data-manual-find>
<label class="manual-label" for="${idPrefix}-find">${esc(text.findLabel)}</label>
<div class="manual-row"><input class="manual-input" id="${idPrefix}-find" type="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
<button type="submit" class="button" data-manual-next>${esc(text.next)}</button><button type="button" class="button" data-manual-previous>${esc(text.previous)}</button></div>
<p class="manual-status" role="status" data-manual-found></p>
</form>`;
    view.append(body);
    // A notice that is there but not shown (hidden, or with no size) does not count.
    if (!noticeShown(body, notice)) return refuse(text.noNoticeText);
    shown = id;
    // Links: to another page of the set, to a part of this one, or out. Only the
    // addresses change; the text stays as it is.
    for (const a of body.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href');
      if (href.startsWith('#')) { const anchor = decode(href.slice(1)); a.href = pageHref(id, anchor); a.dataset.manualPage = id; a.dataset.manualAnchor = anchor; continue; }
      let url;
      try { url = new URL(href, file); } catch { continue; }
      const target = set.byFile.get(url.origin + url.pathname);
      if (target) {
        const anchor = url.hash ? decode(url.hash.slice(1)) : null;
        a.href = pageHref(target, anchor); a.dataset.manualPage = target;
        if (anchor) a.dataset.manualAnchor = anchor;
        continue;
      }
      a.href = url.href;
      if (mode === 'panel' && /^https?:$/.test(url.protocol)) { a.target = '_blank'; a.rel = 'noopener'; }
    }
    // A block that is wider than the page scrolls inside itself, and says so.
    requestAnimationFrame(() => {
      for (const block of body.querySelectorAll('pre, .table-wrap')) if (block.scrollWidth > block.clientWidth + 1) {
        block.tabIndex = 0;
        block.setAttribute('role', 'region');
        block.setAttribute('aria-label', text.wide(block.matches('pre') ? 'pre' : 'table'));
      }
    });
    mountFind(view.querySelector('[data-manual-find]'), body);
    if (mode === 'page') document.title = text.pageTitle(entry);
  }

  // Find in this page: each match is marked, and Next and Previous move between them.
  // The marks go again before the next search, so the page's text is as it came.
  function mountFind(form, body) {
    const box = form.querySelector('input'), found = form.querySelector('[data-manual-found]');
    let hits = [], at = -1, last = '';
    const clear = () => {
      for (const mark of body.querySelectorAll('mark.manual-hit')) mark.replaceWith(...mark.childNodes);
      body.normalize();
      hits = []; at = -1;
    };
    const go = step => {
      if (!hits.length) return;
      hits[at]?.classList.remove('is-current');
      at = (at + step + hits.length) % hits.length;
      hits[at].classList.add('is-current');
      hits[at].scrollIntoView({block: 'center'});
      found.textContent = text.found(at + 1, hits.length);
    };
    const run = () => {
      const word = box.value.trim().toLowerCase();
      if (word === last) return go(1);
      last = word;
      clear();
      if (!word) { found.textContent = ''; return; }
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes = [];
      while (walker.nextNode()) if (walker.currentNode.nodeValue.toLowerCase().includes(word)) nodes.push(walker.currentNode);
      for (const node of nodes) {
        let rest = node;
        for (let i; (i = rest.nodeValue.toLowerCase().indexOf(word)) >= 0;) {
          const hit = rest.splitText(i);
          rest = hit.splitText(word.length);
          const mark = document.createElement('mark');
          mark.className = 'manual-hit';
          hit.replaceWith(mark);
          mark.append(hit);
          hits.push(mark);
        }
      }
      if (!hits.length) found.textContent = text.notFound(box.value.trim());
      else go(1);
    };
    form.addEventListener('submit', event => { event.preventDefault(); run(); });
    form.querySelector('[data-manual-previous]').addEventListener('click', () => { if (box.value.trim().toLowerCase() !== last) run(); else go(-1); });
    box.addEventListener('keydown', event => { if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); go(-1); } });
  }

  // Marks the target of a link to one part of a page, and brings it into view.
  function mark(anchor, focus) {
    for (const old of view.querySelectorAll('.is-target')) old.classList.remove('is-target');
    const body = view.querySelector('[data-manual-body]');
    const target = anchor && body && [...body.querySelectorAll('[id]')].find(node => node.id === anchor);
    const top = view.querySelector('.manual-title');
    if (!target) {
      top?.scrollIntoView({block: 'start'});
      if (focus) top?.focus({preventScroll: true});
      return null;
    }
    target.classList.add('is-target');
    // An option's text follows its name: a dd after a dt, or an indented block after a paragraph.
    const next = target.nextElementSibling;
    if (target.matches('dt') && next?.matches('dd') || target.matches('.Pp') && next?.matches('.Bd-indent')) next.classList.add('is-target');
    if (target.matches('h1, h2, h3')) target.closest('section')?.classList.add('is-target');
    target.closest('details')?.setAttribute('open', '');
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.scrollIntoView({block: 'start'});
    if (focus) target.focus({preventScroll: true});
    return target;
  }

  // Shows a page and a part of it, or every page (id null).
  let queue = Promise.resolve();
  function show(id, anchor = null, {focus = false, push = false} = {}) {
    queue = queue.then(async () => {
      try {
        hideResults();
        if (!id) await drawIndex();
        else if (id !== shown) await drawPage(id);
        if (mode === 'page' && push) {
          const url = pageHref(id, anchor);
          if (url !== location.href) history.pushState({id, anchor}, '', url);
        }
        root.dataset.page = shown ?? '';
        // What is around the reader may change with it, so it goes first, then the scroll.
        onShow(shown);
        const target = mark(anchor, focus);
        if (keepAll) loaded.then(keepManualSet).catch(() => {});
        return target;
      } catch (error) {
        view.innerHTML = `${title(heading, esc(text.failed))}<p>${esc(text.failedText(error.message))}</p>`;
        shown = null;
        root.dataset.page = '';
        if (focus) view.querySelector('.manual-title').focus({preventScroll: true});
        onShow(null);
        return null;
      }
    });
    return queue;
  }
  function hideResults() { results.hidden = true; results.innerHTML = ''; status.textContent = ''; }

  // Searches every page: a page's title and description, its options and settings, its
  // headings, then its text. Every word has to be there.
  async function find(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return hideResults();
    let index;
    try {
      const set = await loaded;
      search ??= fetch(new URL('search.json', set.url)).then(response => {
        if (!response.ok) throw new Error(`search.json: HTTP ${response.status}`);
        return response.json();
      }).catch(error => { search = null; throw error; });
      index = await search;
    } catch (error) {
      results.hidden = false;
      results.textContent = text.searchFailed(error.message);
      return;
    }
    const has = value => { const low = value.toLowerCase(); return words.every(word => low.includes(word)); };
    const plain = value => value.replace(/<[^>]*>?/g, ' ').replace(/\s+/g, ' ').trim();
    const hits = [], whole = query.trim().toLowerCase();
    for (const page of index.pages ?? []) {
      if (!data.byId.has(page.id)) continue;
      const t = page.t ?? data.byId.get(page.id).title;
      if (has(`${t} ${page.d ?? ''}`)) hits.push({rank: 1, page, t, anchor: null, label: page.d ?? ''});
      for (const [label, anchor] of page.o ?? []) if (has(label)) hits.push({rank: anchor.toLowerCase() === whole || label.toLowerCase().split(/[\s,]+/)[0] === whole ? 0 : 2, page, t, anchor, label});
      for (const [label, anchor] of page.h ?? []) if (has(label)) hits.push({rank: 3, page, t, anchor, label});
      for (const [anchor, value] of page.c ?? []) if (has(plain(value)) && !hits.some(hit => hit.page === page && hit.anchor === anchor)) hits.push({rank: 4, page, t, anchor, label: plain(value)});
    }
    // The shorter of two equal options first: it is the entry for that name, not a mention.
    hits.sort((a, b) => a.rank - b.rank || (a.rank <= 2 ? a.label.length - b.label.length : 0));
    const top = hits.slice(0, 50);
    results.hidden = false;
    results.innerHTML = `<p class="manual-results-head"><span>${esc(hits.length ? text.places(hits.length, top.length) : text.nothing(query.trim()))}</span> <button type="button" class="button" data-manual-results-close>${esc(text.closeResults)}</button></p>
${hits.length ? `<p class="manual-results-note">${esc(text.excerpts())}</p>` : ''}
<ol class="manual-results-list">${top.map(({page, t, anchor, label}) => `<li>${link(page.id, anchor, `<span class="manual-name">${esc(t)}${anchor ? ` <span class="manual-at">${esc(anchor)}</span>` : ''}</span><span class="manual-result-text">${esc(label.length > 160 ? label.slice(0, 157) + '…' : label)}</span>`)} ${link(page.id, 'licence-notice', esc(text.resultLicence()), ` class="manual-result-licence" aria-label="${esc(`${text.resultLicence()}: ${t}`)}"`)}</li>`).join('')}</ol>`;
    status.textContent = hits.length ? text.placesStatus(hits.length) : text.nothingStatus;
    results.querySelector('[data-manual-results-close]').addEventListener('click', () => { hideResults(); searchBox.focus(); });
  }
  searchForm.addEventListener('submit', event => { event.preventDefault(); find(searchBox.value); });
  let timer;
  searchBox.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => find(searchBox.value), 250); });
  $('[data-manual-index]').addEventListener('click', () => show(null, null, {focus: true, push: true}));

  // Links inside the reader open in the reader. With a key held they open as links do.
  root.addEventListener('click', event => {
    const a = event.target.closest?.('a[data-manual-page], a[data-manual-all]');
    if (!a || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    show(a.dataset.manualPage ?? null, a.dataset.manualAnchor ?? null, {focus: true, push: true});
  });

  // Empties the view, for a panel that shows something else in its place.
  function clear() {
    queue = queue.then(() => { hideResults(); view.innerHTML = ''; shown = null; delete root.dataset.page; });
    return queue;
  }
  return {show, find, clear, get page() { return shown; }, set: loaded, root, pageHref: (id, anchor) => loaded.then(() => pageHref(id, anchor))};
}

// The reader's own page, such as manuals/?page=ip-route.8#via. A course that
// has one passes its address to mountManuals as set.pageUrl.
export function mountManualPage(element, options = {}) {
  const reader = createReader(element, {...options, mode: 'page', pageUrl: options.pageUrl ?? location.pathname, heading: options.heading ?? 'h2'});
  const fromAddress = focus => {
    const id = new URLSearchParams(location.search).get('page');
    let anchor = null;
    try { anchor = decodeURIComponent(location.hash.slice(1)) || null; } catch {}
    return reader.show(id, anchor, {focus});
  };
  addEventListener('popstate', () => fromAddress(true));
  addEventListener('hashchange', () => fromAddress(true));
  reader.ready = fromAddress(false);
  return reader;
}
