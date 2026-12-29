// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: a course's own part of its offline copy, for a
// course whose lessons each have a page of their own
// (docs/offline-update-design.md, "A course of small pages"). It saves every
// lesson that course-files.json lists, checks each file, and brings a saved
// copy up to date by itself. course-worker.js reads the copy. The Settings
// panel is runtime-offline.mjs, which takes the object that this gives as its
// course option, or course-offline.mjs for a course that pins no runtime.
import {digest, LIST, readCourseFiles} from './course-files.mjs';

const TRIES = 4;
// Where each course copy of this page says when its list of files is written (listed, below).
export const LISTED = Symbol.for('lab-shell:course-files-listed');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// appId: the course's id, the same as COURSE_ID in its sw.js. root: the
// address of the course's first page. runtimeSaved: a function that says
// whether the learner's saved runtime is the version named (runtime-offline.mjs
// remembers it), so that saved lessons never move on to a runtime that is
// not on this device. stallMs: how long a file may send no bytes before its
// download stops and is tried again. A limit on the whole file would never let
// a large one, such as a saved machine, finish on a slow connection.
export function mountCourseCopy({appId, root, worker = 'sw.js', runtimeSaved = savedRuntime(appId), pauseMs = 1000, stallMs = 30_000,
  storage = globalThis.caches, container = globalThis.navigator?.serviceWorker, locks = globalThis.navigator?.locks,
  online = () => globalThis.navigator?.onLine !== false} = {}) {
  const base = new URL('./', root), prefix = `${appId}:${base.pathname}:`;
  const COPY = prefix + 'lessons-', KEPT = prefix + 'visited', READERS = prefix + 'readers';
  const mark = new URL('__saved__', base).href, known = new URL('__files__', base).href, at = path => new URL(path, base).href;
  // Settled once the worker has the list of files it may keep from visits, or once
  // this page's update ends without one (a saved copy, no worker, no connection).
  // The manual reader waits for it before it reads a lesson's pages in the background.
  let listedNow;
  const listed = new Promise(resolve => { listedNow = resolve; });
  (globalThis[LISTED] ??= new Map()).set(base.href, listed);
  const supported = Boolean(storage && container);
  const registered = supported ? container.register(new URL(worker, base), {scope: base.href, updateViaCache: 'none'}).then(() => true, () => false)
    : Promise.resolve(false);
  // What this page has loaded from the course: its own address, and its scripts
  // and styles, also with the version that a page writes behind their names (?v=).
  const loaded = () => [...new Set([location.href, ...performance.getEntriesByType('resource').map(entry => entry.name)])].map(name => new URL(name))
    .filter(url => url.origin === base.origin && url.pathname.startsWith(base.pathname) && /^(\?v=\w+)?$/.test(url.search) && !/\/(course-files\.json|sw\.js)$/.test(url.pathname));
  const nameOf = url => url.origin + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '');
  // The SHA-256 of each of them, taken once and now, while the browser still has
  // the very files that this page runs (force-cache: not what the site has by now). null: not known, so the page counts as another version.
  const shown = !supported ? Promise.resolve(null) : Promise.all(loaded().map(async url => {
    const answer = await fetch(url.origin + url.pathname + url.search, {cache: 'force-cache'});
    if (!answer.ok) throw new Error('Not read');
    return [nameOf(url), await digest(await answer.arrayBuffer())];
  })).catch(() => null);
  let wish = false;  // whether the learner asked for the copy that is being saved

  async function list(ms = 8000) {
    const url = new URL(LIST, base);
    url.searchParams.set('check', crypto.randomUUID());
    const answer = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(ms)});
    if (!answer.ok) throw new Error('The list of the course’s files did not load.');
    return readCourseFiles(await answer.json());
  }
  // At each visit the list says what may be kept, so one lost answer is not the end.
  async function listAgain() {
    for (let turn = 1; ; turn++) {
      try { return await list(); } catch (error) {
        if (turn === TRIES || !online()) throw error;
        await wait(pauseMs * 2 ** turn);
      }
    }
  }
  // The copies on this device, newest first: {name, id, runtime, savedAt}, with
  // id null for one that is not complete.
  async function copies() {
    if (!supported) return [];
    const found = [];
    for (const name of await storage.keys()) {
      if (!name.startsWith(COPY)) continue;
      // Not storage.open, which would bring back a copy that another tab removes just now.
      const row = await storage.match(mark, {cacheName: name});
      found.push({name, id: null, savedAt: 0, ...(row ? await row.json().catch(() => ({})) : {})});
    }
    return found.sort((one, two) => two.savedAt - one.savedAt);
  }
  const saved = async () => (await copies()).find(copy => copy.id) ?? null;
  const good = async (answer, file) => {
    const bytes = await answer.arrayBuffer();
    return bytes.byteLength === file.bytes && await digest(bytes) === file.sha256 ? bytes : null;
  };
  // The body of an answer, read as it arrives. It stops when no bytes come for
  // stallMs, or when more come than the list says. arrived(n) hears each part.
  async function body(answer, file, stop, arm, arrived) {
    const reader = answer.body.getReader(), parts = [];
    let size = 0;
    for (let part; !(part = await reader.read()).done;) {
      arm();
      size += part.value.byteLength;
      if (size > file.bytes) { stop(); break; }
      parts.push(part.value);
      arrived(part.value.byteLength);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes.buffer;
  }
  async function fetched(file, arrived = () => {}) {
    for (let turn = 1; ; turn++) {
      let answer = null, got = 0, timer = 0;
      const control = new AbortController(), stop = () => control.abort();
      const arm = () => { clearTimeout(timer); timer = setTimeout(stop, stallMs); };
      try {
        arm();
        // The SHA-256 in the address passes a cache that still holds the file of before.
        answer = await fetch(at(file.path) + '?v=' + file.sha256.slice(0, 16), {cache: 'no-store', signal: control.signal});
        const bytes = answer.ok && answer.body ? await body(answer, file, stop, arm, n => { got += n; arrived(n); }) : null;
        if (bytes && bytes.byteLength === file.bytes && await digest(bytes) === file.sha256) {
          return new Response(bytes, {headers: {'Content-Type': answer.headers.get('Content-Type') ?? ''}});
        }
      } catch { /* No answer, or it stopped: tried again below. */ } finally { clearTimeout(timer); }
      arrived(-got);
      if (turn === TRIES || !online()) throw new Error('A file of the course did not load: ' + file.path);
      await wait(pauseMs * 2 ** turn * (answer?.status === 429 ? 4 : 1));
    }
  }
  // Fills a copy with the files of the list. What is here already, in any
  // copy, is used again once its SHA-256 matches. The mark comes last, and
  // only then do the other copies and the pages kept from visits go.
  async function fill(files, progress) {
    const name = COPY + files.id, cache = await storage.open(name);
    const others = await Promise.all((await copies()).filter(copy => copy.name !== name).map(copy => storage.open(copy.name)));
    if (await storage.has(KEPT)) others.push(await storage.open(KEPT));
    const queue = [...files.files], bytes = files.files.reduce((sum, file) => sum + file.bytes, 0);
    // progress(files done, files, bytes here, bytes): the bytes move while a large file arrives.
    let done = 0, here = 0;
    const arrived = count => { here += count; if (count) progress?.(done, files.files.length, here, bytes); };
    await Promise.all(Array.from({length: 6}, async () => {
      for (let file; (file = queue.shift());) {
        try {
          const href = at(file.path);
          const own = await cache.match(href);
          if (!own || !await good(own, file)) {
            let answer = null;
            for (const other of others) {
              const old = await other.match(href);
              if (old && await good(old.clone(), file)) { answer = old; break; }
            }
            if (answer) await cache.put(href, answer);
            else {
              await cache.put(href, await fetched(file, arrived));
              here -= file.bytes;  // Counted as they arrived.
            }
          }
        } catch (error) {
          queue.length = 0;
          throw error;
        }
        here += file.bytes;
        progress?.(++done, files.files.length, here, bytes);
      }
    }));
    // Once more, as the files lie on this device.
    for (const file of files.files) {
      const here = await cache.match(at(file.path));
      if (!here || !await good(here, file)) throw new Error('A saved file of the course is damaged: ' + file.path);
    }
    await cache.put(mark, new Response(JSON.stringify({id: files.id, runtime: files.runtime, savedAt: Date.now()})));
    await use(name, files);
    await tidy(name);
  }
  // Whether this page's own files are those of the list.
  async function matches(files) {
    const now = new Map(files.files.map(file => [at(file.path), file.sha256])), rows = await shown;
    return Boolean(rows?.length) && rows.every(([name, sha]) => now.get(name) === sha);
  }
  // Tells the worker that this page may read from a copy, because they are the
  // same version. In every case the worker forgets the pages that are closed.
  async function use(name, files) {
    const copy = await matches(files) ? name : null, active = (await container.getRegistration(base.href))?.active;
    if (!active) return;
    const {port1, port2} = new MessageChannel();
    const done = new Promise(resolve => { port1.onmessage = resolve; });
    active.postMessage({copy}, [port2]);
    await Promise.race([done, wait(2000)]);
    port1.close();
  }
  // Removes the copies from before, but none that an open page still reads.
  async function tidy(name) {
    const read = new Set();
    if (await storage.has(READERS)) {
      const cache = await storage.open(READERS);
      for (const request of await cache.keys()) read.add(await (await cache.match(request))?.text());
    }
    for (const copy of await copies()) if (copy.name !== name && !read.has(copy.name)) await storage.delete(copy.name);
    if (!read.has(KEPT)) await storage.delete(KEPT);
  }
  // One tab at a time saves, updates or removes.
  const alone = work => locks ? locks.request(prefix + 'copy', work) : work();

  // Saves every lesson. It rejects when a file is missing; the files already
  // here stay for the next try. It also rejects, with the code 'changed', when
  // the course has moved to a runtime that is not here since this page was
  // opened: its lessons would replace those that work.
  function save({progress} = {}) {
    wish = true;
    return alone(async () => {
      if (!await registered) throw new Error('This browser cannot save the course.');
      const files = await list();
      if (files.runtime !== null && !runtimeSaved(files.runtime)) {
        throw Object.assign(new Error('The course now needs a runtime that is not saved here.'), {code: 'changed'});
      }
      await fill(files, progress);
      return true;
    }).finally(() => { wish = false; });
  }
  // The bytes that a save would still fetch: 0 when the lessons are saved.
  // Without a connection a saved copy counts as it is.
  async function missingBytes() {
    if (!await registered) throw new Error('This browser cannot save the course.');
    const copy = await saved();
    let files;
    try { files = await list(copy ? 3000 : 8000); } catch (error) { if (copy) return 0; throw error; }
    if (copy && (copy.id === files.id || copy.runtime === files.runtime)) return 0;
    const name = COPY + files.id;
    // A first save: no file of this version is here, so none is looked up. A
    // course has hundreds of files, and on a slow device, while Linux starts,
    // one lookup after another takes longer than Settings waits (shared#138).
    if (!await storage.has(name)) return Math.max(1, files.bytes);
    // Otherwise all lookups go at once. Not storage.open and keys(): open would
    // bring back a copy that another tab removes just now.
    const here = await Promise.all(files.files.map(file => storage.match(at(file.path), {cacheName: name})));
    const bytes = files.files.reduce((sum, file, index) => here[index] ? sum : sum + file.bytes, 0);
    return Math.max(1, bytes);
  }
  // Whether the course is saved here: {saved: 'none', 'partial' or
  // 'complete', missing: the bytes a save would still fetch}. 'partial' is a
  // save that did not finish, or a copy of an earlier version that waits for
  // a save. Rejects as missingBytes() does.
  async function status() {
    const missing = await missingBytes();
    if (missing === 0) return {saved: 'complete', missing};
    return {saved: (await copies()).length ? 'partial' : 'none', missing};
  }
  // Brings the pages kept from visits up to date: what the course no longer has
  // goes, and what this page has loaded comes in, because a first page loads
  // before the worker is there. The list tells the worker what it may keep.
  async function keepVisited(files) {
    const cache = await storage.open(KEPT), now = new Map(files.files.map(file => [at(file.path), file]));
    for (const request of await cache.keys()) {
      const file = now.get(request.url), answer = await cache.match(request);
      if (answer && !(file && await good(answer, file))) await cache.delete(request);
    }
    await cache.put(known, new Response(JSON.stringify(Object.fromEntries([...now].map(([name, file]) => [name, file.sha256])))));
    listedNow(true);
    for (const url of loaded()) {
      const file = now.get(nameOf(url));
      if (!file || await cache.match(nameOf(url))) continue;
      const answer = await fetch(url.origin + url.pathname + url.search, {cache: 'force-cache'});
      if (answer.ok && await good(answer.clone(), file)) await cache.put(nameOf(url), answer);
    }
  }
  // Brings a saved copy up to date without a question, and finishes a save that
  // the learner started. It changes no open page. Pages kept from visits that
  // the course no longer has go, so that old and new never mix.
  async function update() {
    if (!await registered || !online()) return false;
    const here = await copies(), copy = here.find(one => one.id);
    const files = await listAgain();
    if (!here.length) {
      await alone(async () => {
        // A save may have finished while this waited for its turn.
        if (await saved()) return;
        await keepVisited(files);
        await use(KEPT, files);
      });
      return false;
    }
    if (copy?.id === files.id) {
      await alone(async () => { if (await storage.has(copy.name)) { await use(copy.name, files); await tidy(copy.name); } });
      return false;
    }
    if (wish) return false;
    // A new runtime is large and is asked for, so the lessons wait for the learner's yes.
    if (files.runtime !== null && !runtimeSaved(files.runtime)) return false;
    await alone(async () => {
      // The learner may have removed the course while this waited.
      const now = await copies();
      if (now.length && now.find(one => one.id)?.id !== files.id) await fill(files);
    });
    return true;
  }
  // The lessons' copy goes, and the pages kept from visits. The learner's work stays.
  const remove = () => alone(async () => {
    for (const name of await storage.keys()) if (name.startsWith(prefix)) await storage.delete(name);
  });
  const updated = update().catch(() => false);
  updated.then(() => listedNow(false));
  return {whole: true, save, missingBytes, status, remove, update, updated, saved, listed};
}

// Whether the runtime version that this course's learner saved is the one named.
export function savedRuntime(appId) {
  return version => {
    try { return JSON.parse(localStorage.getItem(`${appId}:runtime:saved`))?.version === version; } catch { return false; }
  };
}
