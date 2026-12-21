// SPIKE. Serve the course and a runtime version folder on one 127.0.0.1
// origin, at the paths snowch-labs.github.io uses:
//
//   /c-foundry/                    the course's site/, with this folder's
//                                  machine.mjs and frame-client.mjs in place
//                                  of site/machine.mjs, and runtime.json
//   /runtime-linux/status.json     "hosted" for the pinned version
//   /runtime-linux/<version>/      the version folder, as the release's
//                                  offline archive holds it
//
// runtime.json is served with its runtime_url moved from
// https://snowch-labs.github.io/ to this origin, path unchanged. Nothing
// else is rewritten. Files are gzipped when the browser accepts it, except
// .gz, as Pages does. A folder address without its slash gets a 301, as on
// Pages.
//
// state.keepWorker serves keep-sw.js, the spike's candidate worker, in
// place of the version's sw.js. state.log lists every runtime request that
// reached the server, refused or not.
//
// Usage: node serve.cjs RUNTIME_ROOT [PORT]
//   RUNTIME_ROOT holds runtime-linux/<version>/ (the archive's top folder).
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {gzipSync} = require('node:zlib');

const HERE = __dirname;
const REPO = path.resolve(HERE, '../..');
const SITE = path.join(REPO, 'site');
const TYPES = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8'};
const zipped = new Map();
const OVERRIDES = {
  '/c-foundry/machine.mjs': path.join(HERE, 'machine.mjs'),
  '/c-foundry/frame-client.mjs': path.join(HERE, 'frame-client.mjs'),
};

function serve(runtimeRoot, port) {
  const pin = JSON.parse(fs.readFileSync(path.join(REPO, 'runtime.json'), 'utf8')).runtimes[0];
  const runtimePath = new URL(pin.runtime_url).pathname;
  const version = runtimePath.split('/').at(-2);
  const state = {online: true, runtimeOnline: true, missing: new Set(), rate: 0, keepWorker: false, log: [], bytes: 0, runtimeBytes: 0, requests: 0, refused: 0};
  const server = http.createServer((req, res) => {
    state.requests++;
    const name = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    const runtimeRequest = name.startsWith('/runtime-linux/');
    if (runtimeRequest) state.log.push(name);
    if (!state.online || (runtimeRequest && !state.runtimeOnline)) {
      state.refused++;
      return req.socket.destroy();
    }
    if (state.missing.has(name)) return res.writeHead(404).end();
    let body, file;
    if (name === '/c-foundry/runtime.json') {
      const local = structuredClone(JSON.parse(fs.readFileSync(path.join(REPO, 'runtime.json'), 'utf8')));
      local.runtimes[0].runtime_url = `http://127.0.0.1:${port}${runtimePath}`;
      body = Buffer.from(JSON.stringify(local, null, 2));
    } else if (name === '/runtime-linux/status.json') {
      body = Buffer.from(JSON.stringify({runtime: 'runtime-linux', versions: {[version]: {state: 'hosted'}}}));
    } else {
      // keepWorker: the spike's candidate worker in place of the release's sw.js.
      const keepWorker = state.keepWorker && name === runtimePath + 'sw.js';
      if (keepWorker) file = path.join(HERE, 'keep-sw.js');
      else if (OVERRIDES[name]) file = OVERRIDES[name];
      else if (name.startsWith('/c-foundry/')) file = path.join(SITE, name.slice('/c-foundry/'.length));
      else if (runtimeRequest) file = path.join(runtimeRoot, name);
      const base = OVERRIDES[name] || keepWorker ? HERE : runtimeRequest ? runtimeRoot : SITE;
      const rel = file && path.relative(base, file);
      if (!file || req.method !== 'GET' || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file))
        return res.writeHead(404).end();
      if (fs.statSync(file).isDirectory()) {
        if (!name.endsWith('/')) return res.writeHead(301, {Location: name + '/'}).end();
        file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) return res.writeHead(404).end();
      }
      body = fs.readFileSync(file);
    }
    const headers = {'Content-Type': TYPES[path.extname(file ?? name)] || 'application/octet-stream',
      'Cache-Control': 'max-age=600'};
    if (!name.endsWith('.gz') && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      const key = file && runtimeRequest ? file : null;
      body = (key && zipped.get(key)) || gzipSync(body, {level: 6});
      if (key) zipped.set(key, body);
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    state.bytes += body.length;
    if (runtimeRequest) state.runtimeBytes += body.length;
    res.writeHead(200, headers);
    // state.rate: bytes per second for runtime files, shared by every
    // response in flight, to model a slower connection. 0 means no limit.
    if (!runtimeRequest || !state.rate) return res.end(body);
    let offset = 0;
    const chunk = 16384;
    const send = () => {
      if (offset >= body.length || res.destroyed) return res.end();
      const piece = body.subarray(offset, offset + chunk);
      offset += piece.length;
      state.queued = Math.max(state.queued ?? 0, Date.now()) + piece.length / state.rate * 1000;
      res.write(piece);
      setTimeout(send, Math.max(0, state.queued - Date.now()));
    };
    send();
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({server, state, origin: `http://127.0.0.1:${port}`}));
  });
}

module.exports = {serve};

if (require.main === module) {
  const [root, port = '8156'] = process.argv.slice(2);
  if (!root) throw Error('Usage: node serve.cjs RUNTIME_ROOT [PORT]');
  serve(path.resolve(root), Number(port)).then(({origin}) =>
    console.log(`Course: ${origin}/c-foundry/chapters/first-program/lesson-1/`));
}
