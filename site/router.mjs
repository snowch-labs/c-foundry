// Same-document navigation between the course's pages. Each page is a whole
// HTML document that loads on its own, with or without scripts. With scripts,
// a link to another course page fetches that page and swaps in its navigation
// and main content, with the style sheets of that page. The document, its header, the footer's Source and licences
// block and the Linux guest stay.
// Anything else (another site, a new tab, a download, a modified click) is an
// ordinary page load.
// A page that does not load costs the learner nothing: the open page, its
// address and Linux stay, and a message beside the link says so. Back and Forward
// go to the other page only when that page is here (entries.mjs).
// Each lesson has its own page. A chapter page lists its lessons, and an old
// link to a lesson's part of the chapter page (#lesson-3) leads to the lesson.
// A page's old address (renamed: {old: new}) leads to its new one.
import { added, adopt, atHome, away, begin, follow, openUrl, push as pushEntry, replace as replaceEntry, revise, settle, travel, whenAdded } from './entries.mjs';

// A page that sends nothing for this long counts as one that did not load.
const SILENCE_MS = 8000;
// After this long the learner gets a line that says that the page is loading.
const LOADING_MS = 1000;

export function createRouter({root, routes, renamed = {}, appId, leave, enter, linuxRuns = () => false, workKept = () => true}) {
  const pages = new Map();
  // The pages that are here in full.
  const ready = new Set();
  // A page change is announced once the new page is in place.
  const announcer = document.createElement('p');
  announcer.className = 'visually-hidden';
  announcer.setAttribute('aria-live', 'polite');
  announcer.dataset.routeAnnouncer = '';
  document.body.append(announcer);
  // The router restores scroll itself, after the page is swapped in.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  // The tab icon's address is relative to the first page. Fixed here, it stays right on every other page.
  const icon = document.querySelector('link[rel=icon]');
  if (icon) icon.setAttribute('href', icon.href);
  begin();
  // The message or the line about a page that is on its way, and the watch on its height.
  let box = null, watch = null, loadingTimer;
  // A step that the learner opens ends the wait for another page.
  whenAdded(() => { if (box?.dataset.notLoaded === undefined) clearBox(); });
  let current = route(location.href);
  let sequence = 0;
  // The version of the course that a page belongs to: it stands behind the name
  // of the page's script (build.py). This document runs the scripts of its own.
  const version = doc => doc.querySelector('script[type=module][src]')?.getAttribute('src').split('?')[1];
  const own = version(document);

  // The address of a page within the course, or null for any other address.
  function address(href) {
    let url;
    try { url = new URL(href, location.href); } catch { return null; }
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname) || url.search) return null;
    return url.pathname.slice(root.pathname.length).replace(/(^|\/)index\.html$/, '$1');
  }

  function route(href) {
    const path = address(href);
    return path !== null && routes.includes(path) ? path : null;
  }

  // The new address of a page that moved, or null.
  function rename(url) {
    const path = address(url.href);
    return path !== null && Object.hasOwn(renamed, path) ? new URL(renamed[path] + url.hash, root) : null;
  }

  async function load(path) {
    if (!pages.has(path)) {
      const loading = read(path);
      pages.set(path, loading);
      loading.then(() => ready.add(path), () => pages.delete(path));
    }
    const doc = new DOMParser().parseFromString(await pages.get(path), 'text/html');
    if (!doc.querySelector('body > main') || !doc.querySelector('header .header-actions')) {
      pages.delete(path);
      ready.delete(path);
      throw answer('other');
    }
    await sheets(doc, path);
    return doc;
  }

  // A page's own style sheets are on while that page is open. A sheet that it
  // brings loads before the page changes. The first page names its sheets by
  // relative addresses, so they are written down here, before the address changes.
  const here = new Map([...document.querySelectorAll('link[rel=stylesheet]')].map(link => [link.href, link]));

  const named = (doc, path) => [...doc.querySelectorAll('link[rel=stylesheet]')].map(link => new URL(link.getAttribute('href'), new URL(path, root)).href);

  async function sheets(doc, path) {
    const wanted = named(doc, path);
    await Promise.all(wanted.map((href, i) => {
      const old = here.get(href);
      if (old) return old.arriving;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.media = 'not all';
      link.href = href;
      link.arriving = new Promise((resolve, reject) => {
        const timer = setTimeout(fail, SILENCE_MS);
        function fail() {
          clearTimeout(timer);
          link.remove();
          here.delete(href);
          reject(Error('No style sheet'));
        }
        link.addEventListener('load', () => { clearTimeout(timer); resolve(); });
        link.addEventListener('error', fail);
      });
      here.set(href, link);
      // In the place that the page gives it, so that it need not move later.
      const before = here.get(wanted[i - 1]);
      if (before) before.after(link);
      else document.querySelector('link[rel=stylesheet]').before(link);
      return link.arriving;
    }));
  }

  // The page's sheets on, and the others off. A change to the link itself would
  // fetch the sheet again, so this sets the loaded sheet.
  function dress(doc, path) {
    const wanted = named(doc, path);
    for (const [href, {sheet}] of here) if (sheet) sheet.media.mediaText = wanted.includes(href) ? 'all' : 'not all';
  }

  // The site answered, but not with the page: 'gone' (no such page), 'other' (not
  // a page of this course, such as the sign-in page of a network) or 'error'.
  function answer(kind) {
    return Object.assign(Error('Answer: ' + kind), {kind});
  }

  async function read(path) {
    const request = new AbortController();
    let timer;
    const heard = () => {
      clearTimeout(timer);
      timer = setTimeout(() => request.abort(), SILENCE_MS);
    };
    heard();
    try {
      const response = await fetch(new URL(path, root), {credentials: 'same-origin', redirect: 'error', signal: request.signal});
      if (response.status === 404 || response.status === 410) throw answer('gone');
      if (!response.ok) throw answer('error');
      if (!response.headers.get('content-type')?.includes('text/html')) throw answer('other');
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let text = '';
      for (;;) {
        heard();
        const {done, value} = await reader.read();
        if (done) return text + decoder.decode();
        text += decoder.decode(value, {stream: true});
      }
    } finally {
      clearTimeout(timer);
      request.abort();
    }
  }

  function announce(words) {
    // The same words again are read again.
    announcer.textContent = '';
    setTimeout(() => { announcer.textContent = words; }, 100);
  }

  function clearBox() {
    clearTimeout(loadingTimer);
    watch?.disconnect();
    box?.remove();
    box = watch = null;
    document.body.style.paddingBottom = '';
  }

  // Shows a box: under the link that was chosen, or at the foot of the window for
  // a link in a list or the header, and for Back and Forward.
  function showBox(link, name, ...content) {
    clearBox();
    box = document.createElement('div');
    box.className = 'not-loaded';
    box.dataset[name] = '';
    const words = document.createElement('div');
    words.append(...content);
    box.append(words);
    const main = document.querySelector('body > main');
    const near = link && main.contains(link) ? link.closest('nav, p') : null;
    if (near) near.after(box);
    else {
      box.classList.add('at-foot');
      main.append(box);
      // The end of the page can still be scrolled out from under the box.
      watch = new ResizeObserver(() => { if (box) document.body.style.paddingBottom = box.offsetHeight + 24 + 'px'; });
      watch.observe(box);
    }
    return box;
  }

  function closeBox(link) {
    const inside = box?.contains(document.activeElement);
    clearBox();
    if (inside && link?.isConnected) link.focus({preventScroll: true});
  }

  const line = (...content) => {
    const p = document.createElement('p');
    p.append(...content);
    return p;
  };

  // Says that a page did not load, and why the open page is still here.
  function stay(url, link, kind) {
    const runs = linuxRuns();
    const words = ({gone: 'The page you chose was not found', other: 'Something else came in place of the page you chose'}[kind] ??
      'The page you chose did not load') + ', so this page stays open. Your work is still here' + (runs ? ', and Linux is still running. ' : '. ') +
      ({gone: 'The page may have moved.', other: 'Your network may want you to sign in first.', error: 'Try again in a minute.'}[kind] ??
        'Check your connection, then try again.');
    const content = [line(words)];
    if (kind === 'gone' || kind === 'other') {
      const open = document.createElement('a');
      open.href = url.href;
      open.dataset.fullLoad = '';
      open.textContent = 'Open the page anyway';
      content.push(line(open, (runs ? '. Linux then stops' : '') + (workKept() ? (runs ? ', and your' : '. Your') + ' work is kept.'
        : '. Copy your code first: this browser does not keep your code.')));
    }
    showBox(link, 'notLoaded', ...content);
    if (box.classList.contains('at-foot')) {
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Close this message';
      close.addEventListener('click', () => closeBox(link));
      box.append(close);
    }
    box.scrollIntoView({block: 'nearest', behavior: 'instant'});
    announce(words + (content.length > 1 ? ' A link in the message opens the page anyway.' : ''));
  }

  function loading(link) {
    clearBox();
    loadingTimer = setTimeout(() => {
      const words = 'Loading the page you chose. This page stays open until the new page is ready.';
      showBox(link, 'loading', line(words)).scrollIntoView({block: 'nearest', behavior: 'instant'});
      announce(words);
    }, LOADING_MS);
  }

  // The footer holds the page's Source and licences block. It is the same on
  // every page apart from relative links, so it stays in place: a lesson change
  // never hides or replaces it. Only its link targets follow the new page.
  function keepFooter(doc) {
    const old = document.querySelector('body > footer'), next = doc.querySelector('body > footer');
    if (!old?.querySelector('#source-and-licences') || !next?.querySelector('#source-and-licences')) return false;
    const links = old.querySelectorAll('a'), targets = next.querySelectorAll('a');
    if (links.length !== targets.length) return false;
    links.forEach((link, i) => {
      // A link that the page's script fills in keeps its target.
      const href = targets[i].getAttribute('href');
      if (href !== null) link.setAttribute('href', href);
    });
    return true;
  }

  function swap(doc, path) {
    document.title = doc.title;
    dress(doc, path);
    const parts = ['body > nav', 'body > main'];
    if (!keepFooter(doc)) parts.push('body > footer');
    for (const selector of parts) {
      const old = [...document.querySelectorAll(selector)];
      const next = [...doc.querySelectorAll(selector)].map(node => document.adoptNode(node));
      // Keep the order of the page: navigation, then main, then the footer.
      const anchor = old[0] ?? document.querySelector('body > header');
      if (old.length) anchor.before(...next);
      else anchor.after(...next);
      old.forEach(node => node.remove());
    }
    // The header stays. Its home link is relative to the page, so it changes with it.
    const home = doc.querySelector('header [data-home]')?.getAttribute('href');
    if (home) document.querySelector('header [data-home]')?.setAttribute('href', home);
    const subtitle = doc.querySelector('header [data-subtitle]');
    if (subtitle) document.querySelector('header [data-subtitle]')?.replaceChildren(...subtitle.childNodes);
  }

  // Focus follows the link, as on a full page load: the named part of the
  // page if there is one, otherwise the page's heading.
  function arrive(url, scroll) {
    const target = url.hash && document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (target) reveal(target);
    const focus = target || document.querySelector('main h1');
    if (focus) {
      if (!focus.matches('a[href], button, input, select, textarea, [tabindex]')) focus.tabIndex = -1;
      focus.focus({preventScroll: true});
    }
    if (target) target.scrollIntoView();
    else scrollTo(0, scroll ?? 0);
  }

  // The lesson that an old chapter link (#lesson-3) names, or null.
  function moved(doc, url) {
    if (!url.hash) return null;
    let id;
    try { id = decodeURIComponent(url.hash.slice(1)); } catch { return null; }
    const link = doc.getElementById(id)?.closest('[data-moved]')?.querySelector('a[href]');
    if (!link) return null;
    const next = new URL(link.getAttribute('href'), url);
    return route(next.href) === null ? null : next;
  }

  // entry: the entry of the history that Back or Forward chose. Without it the
  // page is a new entry, or takes the place of the open one (replace).
  async function navigate(href, {replace = false, entry = null, scroll, link = null} = {}) {
    let url = new URL(href, openUrl());
    let changed = false;
    const next = rename(url);
    if (next) {
      url = next;
      changed = true;
    }
    let path = route(url.href);
    const token = ++sequence, before = added();
    // Another choice, or a step that the learner opened meanwhile, ends this one.
    const stale = () => token !== sequence || added() !== before;
    const drop = () => { if (token === sequence) clearBox(); };
    let doc;
    loading(link);
    try {
      doc = await load(path);
      const lesson = moved(doc, url);
      if (lesson) {
        url = lesson;
        changed = true;
        path = route(url.href);
        doc = await load(path);
      }
    } catch (error) {
      if (stale()) return drop();
      stay(url, link, error.kind);
      return;
    }
    if (stale()) return drop();
    const show = () => {
      clearBox();
      // A page from after an update of the course needs its new styles and
      // scripts, so the browser loads that page in full. Linux stops, and the
      // work is kept. Where the browser keeps no work, the page opens as it can.
      if (version(doc) !== own && workKept()) {
        location.reload();
        return;
      }
      leave();
      swap(doc, path);
      current = path;
      dispatchEvent(new Event(appId + ':lesson-changed'));
      enter();
      arrive(url, scroll);
      announcer.textContent = document.title;
    };
    if (entry !== null) {
      travel(entry, there => {
        if (stale()) return atHome(drop);
        if (!there) return atHome(() => stay(url, link));
        settle();
        if (changed) replaceEntry({route: path}, url.href);
        show();
      });
      return;
    }
    atHome(() => {
      if (stale()) return drop();
      if (replace) replaceEntry({route: path}, url.href);
      else {
        revise({scroll: scrollY});
        pushEntry({route: path}, url.href);
      }
      show();
    });
  }

  // A page opened at an old chapter link moves to the lesson in place.
  const start = moved(document, new URL(location.href));
  if (start) queueMicrotask(() => navigate(start.href, {replace: true}));

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self') || link.dataset.fullLoad !== undefined) return;
    // While the browser is at another entry, its address is not that of this page.
    const target = new URL(link.getAttribute('href'), openUrl());
    const url = rename(target) ?? target;
    const path = route(url.href);
    if (path === null) return;
    // A link to a part of this page is the browser's own jump.
    if (path === current && url.hash && url === target && !away()) return;
    event.preventDefault();
    if (path === current) {
      sequence += 1;
      clearBox();
      if (url.href !== openUrl()) pushEntry({route: path}, url.href);
      atHome(() => arrive(url, 0));
      return;
    }
    navigate(url.href, {link});
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !box?.classList.contains('at-foot') || document.querySelector('dialog[open]')) return;
    box.querySelector('button')?.click();
  });

  addEventListener('popstate', event => {
    const step = follow();
    if (!step) return;
    const url = new URL(location.href), old = rename(url), path = route((old ?? url).href);
    if (path === null) {
      location.reload();
      return;
    }
    if (path === current && !old) {
      // A page that is still on its way is not wanted any more.
      sequence += 1;
      clearBox();
      settle({jump: !step.known});
      return;
    }
    const scroll = event.state?.scroll;
    if (!step.known) {
      adopt();
      navigate(url.href, {replace: true, scroll});
      return;
    }
    // The open page keeps its address until the other page is here.
    if (!ready.has(path)) atHome(() => {});
    navigate(url.href, {entry: step.entry, scroll});
  });

  return {
    get current() { return current; },
    navigate,
  };
}

// Opens every closed <details> around a node, so that a link can lead to it.
export function reveal(node) {
  for (let box = node.closest('details'); box; box = box.parentElement.closest('details')) box.open = true;
}
