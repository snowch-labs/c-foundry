// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: the service worker of a course whose lessons each
// have a page of their own (docs/offline-update-design.md, "A course of small
// pages"). It only reads the saved copy; course-copy.mjs writes and checks it.
// The course's own sw.js, beside its first page, holds two lines:
//
//   self.COURSE_ID = 'c-foundry';
//   importScripts('shell/course-worker.js');
//
// The network comes first, so a learner with a connection reads the course as
// it is now. Without an answer the saved copy is used, and then a page kept
// from a visit. A page that came from the saved copy gets its files from there,
// and a page from the site gets them from the site, so that two versions of the
// course never mix in one page.
'use strict';
const SCOPE = new URL('./', self.registration.scope);
const PREFIX = `${self.COURSE_ID}:${SCOPE.pathname}:`;
const COPY = PREFIX + 'lessons-', KEPT = PREFIX + 'visited', READERS = PREFIX + 'readers';
const MARK = new URL('__saved__', SCOPE).href;
// Which files the course has: {address: SHA-256}, written by course-copy.mjs at each visit.
const KNOWN = new URL('__files__', SCOPE).href;
// How long the network may stay silent before the page on this device is used.
const PAGE_MS = 8000;
// After a silence the copy comes first for a while, so that the next page does
// not wait again.
const REST_MS = 30_000;
let silentUntil = 0;
// Which copy each open page came from. Also kept in a cache, because the
// browser stops an idle worker and starts it again.
const readers = new Map();

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// The name of a file in the copy: an address that ends in / is that folder's page.
function fileAt(url) {
  const path = decodeURIComponent(url.pathname.slice(SCOPE.pathname.length));
  return new URL(path === '' || path.endsWith('/') ? path + 'index.html' : path, SCOPE).href;
}
const response = async found => new Response(await found.blob(), {headers: {'Content-Type': found.headers.get('Content-Type') ?? ''}});

// The complete copy, newest first. The mark is written last, once every file was checked.
async function savedCopy() {
  let best = null;
  for (const name of await caches.keys()) {
    if (!name.startsWith(COPY)) continue;
    const mark = await caches.match(MARK, {cacheName: name});
    if (!mark) continue;
    const {savedAt} = await mark.json().catch(() => ({}));
    if (!savedAt) continue;
    if (!best || savedAt > best.savedAt) best = {name, savedAt};
  }
  return best?.name ?? null;
}
async function readerOf(id) {
  if (!id) return null;
  if (readers.has(id)) return readers.get(id);
  const row = await from(READERS, new URL('__reader__/' + id, SCOPE).href);
  const name = row ? await row.text() : null;
  readers.set(id, name);
  return name;
}
// Writes down which copy a page or its worker reads, and forgets the pages and
// workers that are closed: type 'all', or an open worker would be forgotten.
// course-copy.mjs leaves a copy that is written down here.
async function setReader(id, name) {
  if (id) readers.set(id, name);
  const cache = await caches.open(READERS), open = new Set((await self.clients.matchAll({includeUncontrolled: true, type: 'all'})).map(client => client.id));
  for (const request of await cache.keys()) if (!open.has(request.url.split('/').pop())) await cache.delete(request);
  if (id) await cache.put(new URL('__reader__/' + id, SCOPE), new Response(name));
}
async function from(name, href) {
  // Not caches.open, which would bring back a copy that another tab removes just now.
  return name ? await caches.match(href, {cacheName: name}) ?? null : null;
}

// The site lets a browser use a file for some minutes without asking (GitHub
// Pages: ten). After a new version of the course, a new page would then get the
// old styles and scripts. So the worker asks the site about each file; for a
// file that did not change the answer is short. A reload that already goes past
// the browser's cache stays as it is.
const fresh = request => ({cache: request.cache === 'default' ? 'no-cache' : request.cache});

// The whole answer, or null: no connection, a site that is down, or no answer
// within the time. ms: null for no limit.
async function ask(request, ms) {
  const stop = new AbortController();
  const timer = ms === null ? null : setTimeout(() => stop.abort(), ms);
  try {
    const answer = await fetch(request, {...fresh(request), signal: stop.signal});
    if (answer.status >= 500) return null;
    if (ms === null || answer.type === 'opaqueredirect') return answer;
    const body = await answer.blob();
    silentUntil = 0;
    // The body is unpacked by now, so what these two say of it is no longer true.
    const headers = new Headers(answer.headers);
    for (const name of ['Content-Encoding', 'Content-Length']) headers.delete(name);
    return new Response(body, {status: answer.status, statusText: answer.statusText, headers});
  } catch {
    if (stop.signal.aborted) silentUntil = Date.now() + REST_MS;
    return null;
  } finally {
    clearTimeout(timer);
  }
}
// A page or file that a learner without a saved copy has opened is kept, so
// that the lessons already read open again without a connection. Only a file of
// the course is kept: not the page of a network that wants a sign-in, and not a
// file of another version. course-copy.mjs keeps what a page loaded before this
// list was here.
async function keep(href, answer) {
  if (answer.status !== 200 || answer.redirected || await savedCopy()) return;
  const known = await (await from(KEPT, KNOWN))?.json(), bytes = known?.[href] && await answer.clone().arrayBuffer();
  if (!bytes) return;
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (sha === known[href]) await (await caches.open(KEPT)).put(href, answer);
}

const notHere = (page, saved) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>This page is not on this device</title><style>:root{color-scheme:light dark}body{max-width:34rem;margin:15vh auto;padding:0 1rem;font:1.1rem/1.6 system-ui,sans-serif}a{display:inline-block;margin-right:1.5rem;padding:.8rem 0}</style>
<h1>This page is not on this device</h1><p>The site did not answer, and this page was not saved. Your work is still on this device.</p>
<p>Check your connection, then try again.${saved ? '' : ' To use every lesson without a connection, save the course in Settings.'}</p>
<p><a href="">Try again</a>${page ? `<a href="${SCOPE.pathname}">Open the course’s first page</a>` : ''}</p></html>`,
{status: 503, headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}});

async function page(event) {
  const url = new URL(event.request.url), href = fileAt(url);
  const copy = await savedCopy(), name = copy ?? KEPT;
  const found = await from(name, href);
  // Without a copy of the page there is nothing better than a slow site, so only then is there no limit.
  const answer = found && Date.now() < silentUntil ? null : await ask(event.request, found ? PAGE_MS : null);
  if (answer) {
    event.waitUntil(keep(href, answer.clone()).catch(() => {}));
    return answer;
  }
  if (found) {
    await setReader(event.resultingClientId, name).catch(() => {});
    return response(found);
  }
  // A folder's address without its last /, as the site itself would answer.
  if (!href.endsWith('/index.html') && await from(name, href + '/index.html')) return Response.redirect(url.pathname + '/' + url.search);
  return notHere(Boolean(await from(name, fileAt(SCOPE))), Boolean(copy));
}
// A page gets a file from a copy only when the page has the version of that
// copy: it came from there, or it has said so (below). Every other page came
// from the site, and gets its files from the site alone.
async function file(event) {
  const href = fileAt(new URL(event.request.url));
  const name = await readerOf(event.clientId), found = await from(name, href);
  // A worker that a page starts reads the copy that the page reads. Its script
  // comes with the page's id, and resultingClientId is the worker's own, which
  // its imports and importScripts come with. A shared worker reads the copy of
  // the page that started it.
  if (name && event.resultingClientId && /worker$/.test(event.request.destination)) await setReader(event.resultingClientId, name).catch(() => {});
  if (found) return response(found);
  const answer = await fetch(event.request, fresh(event.request));
  event.waitUntil(keep(href, answer.clone()).catch(() => {}));
  return answer;
}

self.addEventListener('fetch', event => {
  const {request} = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  // The list of files is only ever read from the site, and a check asks past every cache.
  if (/\/(course-files\.json|sw\.js)$/.test(url.pathname) || request.cache === 'no-store' || request.headers.has('range')) return;
  // A fault here, such as a browser that refuses its storage, leaves the site as it would be without a worker.
  event.respondWith((request.mode === 'navigate' ? page(event) : file(event)).catch(() => fetch(request)));
});
// A page from the site that has checked its files against a copy says that it
// has that version (course-copy.mjs). Without a copy's name, only the list of
// open pages is brought up to date.
self.addEventListener('message', event => {
  const {copy} = event.data ?? {};
  if (copy !== null && !(typeof copy === 'string' && copy.startsWith(PREFIX))) return;
  event.waitUntil(setReader(copy && event.source?.id, copy).catch(() => {}).then(() => event.ports[0]?.postMessage('done')));
});
