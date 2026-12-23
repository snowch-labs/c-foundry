// Same-document navigation between the course's pages. Each page is a whole
// HTML document that loads on its own, with or without scripts. With scripts,
// a link to another course page fetches that page and swaps in its navigation
// and main content. The document, its header, the footer's Source and licences
// block and the Linux guest stay.
// Anything else (another site, a new tab, a download, a modified click) is an
// ordinary page load.
// A page that does not load costs the learner nothing: the open page, its
// address and Linux stay, and a message beside the link says so.
// Each lesson has its own page. A chapter page lists its lessons, and an old
// link to a lesson's part of the chapter page (#lesson-3) leads to the lesson.
// A page's old address (renamed: {old: new}) leads to its new one.
import { begin, follow, push as pushEntry, replace as replaceEntry } from './entries.mjs';

// A page that sends nothing for this long counts as one that did not load.
const SILENCE_MS = 8000;

export function createRouter({root, routes, renamed = {}, appId, leave, enter, linuxRuns = () => false}) {
  const pages = new Map();
  // A page change is announced once the new page is in place.
  const announcer = document.createElement('p');
  announcer.className = 'visually-hidden';
  announcer.setAttribute('aria-live', 'polite');
  announcer.dataset.routeAnnouncer = '';
  document.body.append(announcer);
  // The router restores scroll itself, after the page is swapped in.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  begin();
  let current = route(location.href);
  let sequence = 0;
  // How many entries Back and Forward have moved from the open page, while the
  // page that they lead to is on its way.
  let away = 0, returning = false;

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
      loading.catch(() => pages.delete(path));
    }
    const doc = new DOMParser().parseFromString(await pages.get(path), 'text/html');
    if (!doc.querySelector('body > main') || !doc.querySelector('header .header-actions')) {
      pages.delete(path);
      throw otherPage();
    }
    return doc;
  }

  // The site answered, but not with a page of this course: the page is gone, or
  // a network's own page came. Only a full page load can show what is there.
  function otherPage() {
    return Object.assign(Error('Not a course page'), {answered: true});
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
      if (response.status === 404 || response.status === 410) throw otherPage();
      if (!response.ok) throw Error('Status ' + response.status);
      if (!response.headers.get('content-type')?.includes('text/html')) throw otherPage();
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

  // Says that a page did not load: under the link that was chosen, or at the foot
  // of the window for a link in a list or the header, and for Back and Forward.
  function stay(url, link, answered) {
    document.querySelector('[data-not-loaded]')?.remove();
    const box = document.createElement('div'), words = document.createElement('p');
    box.className = 'not-loaded';
    box.dataset.notLoaded = '';
    const runs = linuxRuns();
    words.textContent = (answered ? 'The page you chose was not found' : 'The page you chose did not load') + ', so this page stays open. Your work is still here' +
      (runs ? ', and Linux is still running. ' : '. ') + (answered ? 'The page may have moved.' : 'Check your connection, then try again.');
    box.append(words);
    if (answered) {
      const line = document.createElement('p'), open = document.createElement('a');
      open.href = url.href;
      open.dataset.fullLoad = '';
      open.textContent = 'Load the address as a new page';
      line.append(open, runs ? '. Linux then stops, and your work is kept.' : '. Your work is kept.');
      box.append(line);
    }
    const main = document.querySelector('body > main');
    const near = link && main.contains(link) ? link.closest('nav, p') : null;
    if (near) near.after(box);
    else {
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Close this message';
      close.addEventListener('click', () => box.remove());
      box.classList.add('at-foot');
      box.append(close);
      main.append(box);
    }
    box.scrollIntoView({block: 'nearest', behavior: 'instant'});
    // The same words again are read again.
    announcer.textContent = '';
    setTimeout(() => { announcer.textContent = words.textContent; }, 100);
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

  function swap(doc) {
    document.title = doc.title;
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

  async function navigate(href, {push = true, replace = false, scroll, link = null} = {}) {
    let url = new URL(href, location.href);
    const next = rename(url);
    if (next) {
      url = next;
      if (!push) replace = true;
    }
    let path = route(url.href);
    const token = ++sequence;
    let doc;
    try {
      doc = await load(path);
      const lesson = moved(doc, url);
      if (lesson) {
        url = lesson;
        path = route(url.href);
        doc = await load(path);
        if (!push) replace = true;
      }
    } catch (error) {
      if (token !== sequence) return;
      // Back and Forward changed the address already. Going the same way back
      // keeps every entry of the history.
      if (away) {
        returning = true;
        history.go(-away);
      }
      stay(url, link, Boolean(error.answered));
      return;
    }
    if (token !== sequence) return;
    away = 0;
    leave();
    if (push) {
      replaceEntry({...history.state, scroll: scrollY});
      pushEntry({route: path}, url.href);
    } else if (replace) replaceEntry({route: path}, url.href);
    swap(doc);
    current = path;
    dispatchEvent(new Event(appId + ':lesson-changed'));
    enter();
    arrive(url, scroll);
    announcer.textContent = document.title;
  }

  // A page opened at an old chapter link moves to the lesson in place.
  const start = moved(document, new URL(location.href));
  if (start) queueMicrotask(() => navigate(start.href, {push: false, replace: true}));

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self') || link.dataset.fullLoad !== undefined) return;
    const target = new URL(link.href);
    const url = rename(target) ?? target;
    const path = route(url.href);
    if (path === null) return;
    // A link to a part of this page is the browser's own jump.
    if (path === current && url.hash && url === target) return;
    event.preventDefault();
    if (path === current) {
      if (url.href !== location.href) pushEntry({route: path}, url.href);
      arrive(url, 0);
      return;
    }
    navigate(url.href, {link});
  });

  addEventListener('popstate', event => {
    away += follow();
    if (returning) {
      returning = false;
      // In any case the address is that of the open page.
      if (route(location.href) !== current) replaceEntry({route: current}, new URL(current, root).href);
    }
    if (rename(new URL(location.href))) {
      navigate(location.href, {push: false});
      return;
    }
    const path = route(location.href);
    if (path === current) {
      // A page that is still on its way is not wanted any more.
      sequence += 1;
      away = 0;
      return;
    }
    if (path === null) {
      location.reload();
      return;
    }
    navigate(location.href, {push: false, scroll: event.state?.scroll});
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
