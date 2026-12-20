// Same-document navigation between the course's pages. Each page is a whole
// HTML document that loads on its own, with or without scripts. With scripts,
// a link to another course page fetches that page and swaps in its navigation
// and main content. The document, its header, the footer's Source and licences
// block and the Linux guest stay.
// Anything else (another site, a new tab, a download, a modified click, a page
// that fails to load) is an ordinary page load.
export function createRouter({root, routes, appId, leave, enter}) {
  const pages = new Map();
  // The router restores scroll itself, after the page is swapped in.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  let current = route(location.href);
  let sequence = 0;

  function route(href) {
    let url;
    try { url = new URL(href, location.href); } catch { return null; }
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname) || url.search) return null;
    const path = url.pathname.slice(root.pathname.length).replace(/(^|\/)index\.html$/, '$1');
    return routes.includes(path) ? path : null;
  }

  async function load(path) {
    if (!pages.has(path)) {
      const loading = fetch(new URL(path, root), {credentials: 'same-origin', redirect: 'error'}).then(async response => {
        if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw Error('Not a course page');
        return response.text();
      });
      pages.set(path, loading);
      loading.catch(() => pages.delete(path));
    }
    const doc = new DOMParser().parseFromString(await pages.get(path), 'text/html');
    if (!doc.querySelector('body > main') || !doc.querySelector('header .header-actions')) throw Error('Not a course page');
    return doc;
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
    const focus = target || document.querySelector('main h1');
    if (focus) {
      if (!focus.matches('a[href], button, input, select, textarea, [tabindex]')) focus.tabIndex = -1;
      focus.focus({preventScroll: true});
    }
    if (target) target.scrollIntoView();
    else scrollTo(0, scroll ?? 0);
  }

  async function navigate(href, {push = true, scroll} = {}) {
    const url = new URL(href, location.href);
    const path = route(url.href);
    const token = ++sequence;
    let doc;
    try {
      doc = await load(path);
    } catch {
      if (token === sequence) location.assign(url.href);
      return;
    }
    if (token !== sequence) return;
    leave();
    if (push) {
      history.replaceState({...history.state, scroll: scrollY}, '');
      history.pushState({route: path}, '', url.href);
    }
    swap(doc);
    current = path;
    dispatchEvent(new Event(appId + ':lesson-changed'));
    enter();
    arrive(url, scroll);
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const path = route(link.href);
    if (path === null) return;
    const url = new URL(link.href);
    // A link to a part of this page is the browser's own jump.
    if (path === current && url.hash) return;
    event.preventDefault();
    if (path === current) {
      if (url.href !== location.href) history.pushState({route: path}, '', url.href);
      arrive(url, 0);
      return;
    }
    navigate(url.href);
  });

  addEventListener('popstate', event => {
    const path = route(location.href);
    if (path === current) return;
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
