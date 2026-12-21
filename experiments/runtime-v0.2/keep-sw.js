// SPDX-License-Identifier: MIT
// SPIKE: a candidate for the runtime's service worker in its next version,
// to show "keep as you go". Changed from runtime-linux offline/sw.js at
// 228c9a7 (MIT). The spike server serves it in place of the release's
// sw.js; nothing else in the version folder changes.
//
// What it adds to sw.js: when the runtime fetches a file of this version
// from the network, the worker keeps a copy in the version's cache, but
// only if the decoded bytes have the size and SHA-256 that
// offline-manifest.json lists. When it is installed, it also keeps the
// manifest and the frame's own two files, which loaded before it took
// control. It keeps nothing else and downloads nothing extra. The full
// save stays frame.mjs's, on the learner's request.
'use strict';

const SCOPE = new URL('./', self.location).href;
// The same name as cacheName() in frame.mjs.
const CACHE = 'runtime ' + SCOPE;
const SAVE_HEADER = 'x-runtime-save';
const MANIFEST = SCOPE + 'offline-manifest.json';
const SAFE = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._+\/-]+$/;
const DIGEST = /^[0-9a-f]{64}$/;
// Loaded by the frame before this worker controls it.
const FIRST = ['frame.html', 'frame.mjs'];

let rows = null;

const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
async function matches(entry, buffer) {
  return buffer.byteLength === entry.size && hex(await crypto.subtle.digest('SHA-256', buffer)) === entry.sha256;
}

// The manifest's rows by URL. Read from the cache, or from the network once
// and then kept. The same checks as readManifest() in frame.mjs.
function manifest() {
  return rows ??= (async () => {
    const cache = await caches.open(CACHE);
    let response = await cache.match(MANIFEST);
    const fresh = !response;
    if (fresh) response = await fetch(MANIFEST, {cache: 'no-store', redirect: 'error', headers: {[SAVE_HEADER]: '1'}});
    if (!response.ok) throw Error('No offline manifest');
    const bytes = await response.arrayBuffer();
    const m = JSON.parse(new TextDecoder().decode(bytes));
    const version = new URL(SCOPE).pathname.split('/').at(-2);
    if (m?.version !== version || !Array.isArray(m.files)) throw Error('Unexpected offline manifest');
    const map = new Map();
    for (const f of m.files) {
      if (!f || !SAFE.test(f.path) || !Number.isSafeInteger(f.size) || !DIGEST.test(f.sha256) || map.has(SCOPE + f.path))
        throw Error('Unexpected offline manifest row');
      map.set(SCOPE + f.path, f);
    }
    if (fresh) await cache.put(MANIFEST, new Response(bytes, {headers: {'content-type': 'application/json'}}));
    return map;
  })().catch((error) => { rows = null; throw error; });
}

// Keep one response's bytes if they match the manifest. Never throws.
async function keep(url, response) {
  try {
    const entry = (await manifest()).get(url);
    if (!entry || !response.ok || response.redirected || response.type !== 'basic') return false;
    const buffer = await response.arrayBuffer();
    if (!await matches(entry, buffer)) return false;
    await (await caches.open(CACHE)).put(url, new Response(buffer, {headers: {
      'content-type': response.headers.get('content-type') || 'application/octet-stream',
      'x-sha256': entry.sha256}}));
    return true;
  } catch {
    // A full disk, a quota error or a changed file: the page still has its response.
    return false;
  }
}

self.addEventListener('install', (event) => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  for (const name of FIRST) {
    const url = SCOPE + name;
    if (await cache.match(url)) continue;
    await keep(url, await fetch(url, {redirect: 'error', headers: {[SAVE_HEADER]: '1'}}).catch(() => Response.error()));
  }
})().catch(() => {})));

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has(SAVE_HEADER)) return;
  const url = new URL(request.url);
  if (!url.href.startsWith(SCOPE)) return;
  event.respondWith(answer(event, request, url));
});

async function answer(event, request, url) {
  const path = url.origin + url.pathname === SCOPE ? SCOPE + 'index.html' : url.origin + url.pathname;
  const saved = await self.caches.match(path, {cacheName: CACHE});
  if (saved) return saved;
  const response = await fetch(request);
  // Keep a copy while the page reads its own. The loader checks its copy too.
  if (response.ok && !url.search) event.waitUntil(keep(path, response.clone()));
  return response;
}
