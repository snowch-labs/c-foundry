// The lesson's check for linux/release.mjs. Only a 404 means the plain site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseLoader } from '../../site/chapters/first-program/release-loader.mjs';

const url = 'https://example.invalid/c-foundry/linux/release.mjs';
const module = 'export const tag="v0.1.0-rc.7",label="RC.7",source="c-foundry-source.tar",' +
  'supplement={"bytes":10,"sha256":"' + 'a'.repeat(64) + '"};\n';
const load = (text) => import('data:text/javascript,' + encodeURIComponent(text));
const answer = (status, body = '') => ({ status, text: async () => body });

// AbortSignal.timeout does not keep Node's event loop alive. A real request would.
function hang(signal) {
  return new Promise((_, reject) => {
    const alive = setTimeout(() => reject(Error('test timed out')), 10000);
    signal.addEventListener('abort', () => {
      clearTimeout(alive);
      reject(signal.reason);
    });
  });
}

function server(...replies) {
  const calls = [];
  const fetch = async (target, options) => {
    calls.push([target, options]);
    const reply = replies.shift();
    if (reply === 'hang') return hang(options.signal);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { fetch, calls };
}

test('a release module names the release and is read once', async () => {
  const { fetch, calls } = server(answer(200, module));
  const release = releaseLoader(url, { fetch, load });
  const info = await release();
  assert.deepEqual({ ...info }, { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar',
    supplement: { bytes: 10, sha256: 'a'.repeat(64) } });
  assert.equal(await release(), info);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], url);
  assert.equal(calls[0][1].cache, 'no-store');
  assert.equal(calls[0][1].redirect, 'error');
  assert.ok(calls[0][1].signal instanceof AbortSignal);
});

test('only a 404 means the plain site, and that answer is kept', async () => {
  const { fetch, calls } = server(answer(404));
  const release = releaseLoader(url, { fetch, load });
  assert.equal(await release(), null);
  assert.equal(await release(), null);
  assert.equal(calls.length, 1);
});

test('after a 404, one call with recheck asks again', async () => {
  // A 404 during a deployment, then the release.
  let { fetch, calls } = server(answer(404), answer(200, module));
  let release = releaseLoader(url, { fetch, load });
  assert.equal(await release(), null);
  assert.equal((await release({ recheck: true })).tag, 'v0.1.0-rc.7');
  assert.equal((await release({ recheck: true })).tag, 'v0.1.0-rc.7');
  assert.equal(calls.length, 2);
  // Only one recheck: a second 404 is kept.
  ({ fetch, calls } = server(answer(404), answer(404), answer(200, module)));
  release = releaseLoader(url, { fetch, load });
  assert.equal(await release(), null);
  assert.equal(await release({ recheck: true }), null);
  assert.equal(await release({ recheck: true }), null);
  assert.equal(await release(), null);
  assert.equal(calls.length, 2);
  // A recheck after a found release or an error asks nothing extra.
  ({ fetch, calls } = server(answer(503), answer(404), answer(200, module)));
  release = releaseLoader(url, { fetch, load });
  await assert.rejects(release(), /HTTP 503/);
  assert.equal(await release({ recheck: true }), null);
  assert.equal((await release({ recheck: true })).tag, 'v0.1.0-rc.7');
  assert.equal(calls.length, 3);
});

test('any other answer is an error and the next call tries again', async () => {
  for (const [first, message] of [
    [answer(500), /Release details unavailable \(HTTP 500\)/],
    [answer(503), /HTTP 503/],
    [answer(403), /HTTP 403/],
    [answer(301), /HTTP 301/],
    [new TypeError('Failed to fetch'), /Could not check for release details/],
    [answer(200, 'export const tag = 1;'), /not valid/],
    [answer(200, 'not javascript {'), /not valid/],
  ]) {
    const { fetch, calls } = server(first, answer(200, module));
    const release = releaseLoader(url, { fetch, load });
    await assert.rejects(release(), message);
    assert.equal((await release()).tag, 'v0.1.0-rc.7');
    assert.equal(calls.length, 2);
  }
});

test('a request that hangs times out and is retried', async () => {
  const { fetch, calls } = server('hang', answer(404));
  const release = releaseLoader(url, { fetch, load, timeout: 50 });
  const started = Date.now();
  await assert.rejects(release(), /Could not check for release details/);
  assert.ok(Date.now() - started < 5000);
  assert.equal(await release(), null);
  assert.equal(calls.length, 2);
});

test('a body that hangs also times out', async () => {
  const fetch = async (target, options) => ({
    status: 200,
    text: () => hang(options.signal),
  });
  await assert.rejects(releaseLoader(url, { fetch, load, timeout: 50 })(), /Could not check/);
});

test('release details must have the expected shape', async () => {
  const good = { tag: 'v0.1.0-rc.7', label: 'RC.7', source: 'c-foundry-source.tar',
    supplement: { bytes: 10, sha256: 'a'.repeat(64) } };
  for (const bad of [
    { ...good, tag: 'latest' }, { ...good, tag: ['v0.1.0-rc.7'] }, { ...good, label: '' },
    { ...good, label: 'x'.repeat(33) }, { ...good, source: '../x.tar' }, { ...good, supplement: null },
    { ...good, supplement: { bytes: 0, sha256: 'a'.repeat(64) } },
    { ...good, supplement: { bytes: '10', sha256: 'a'.repeat(64) } },
    { ...good, supplement: { bytes: 10, sha256: 'A'.repeat(64) } }, null,
  ]) {
    const { fetch } = server(answer(200, 'x'));
    await assert.rejects(releaseLoader(url, { fetch, load: async () => bad })(), /not valid/, JSON.stringify(bad));
  }
});
