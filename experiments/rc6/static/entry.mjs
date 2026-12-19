// RC.6 lesson adapter. The build checks the original lesson digest before composing it.
async function start(owner) {
  const {signal} = owner.controller;
  const local = location.hostname === '127.0.0.1';
  if ((!local && location.origin !== 'https://snowch-labs.github.io') ||
      !['/c-foundry/', '/c-foundry/index.html'].includes(location.pathname))
    throw Error('Open C Foundry on its approved site or use the offline preview.');
  if (typeof WebAssembly === 'undefined')
    throw Error('Linux needs WebAssembly. Enable it or open this lesson in a supported browser.');
  if (!globalThis.crypto?.subtle)
    throw Error('This browser cannot verify the runtime. Open the lesson in a secure browser context.');
  el('status').textContent = 'Checking access to the RC.4 base source…';
  const source = await fetch(el('source').href,
    {method:'HEAD', cache:'no-store', redirect:'error', signal});
  if (source.status !== 200 || source.headers.get('content-length') !== '790303732' ||
      source.headers.get('content-type')?.includes('text/html'))
    throw Error('Runtime source unavailable.');
  const prepared = el('prepared').checked;
  if (prepared) {
    el('status').textContent = 'Checking the RC.6 source supplement…';
    const extra = await fetch('./review/rc6-source.tar', {cache:'no-store', redirect:'error',signal});
    if (extra.status !== 200 || extra.headers.get('content-length') !== 'SOURCE_BYTES')
      throw Error('RC.6 source unavailable.');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',await extra.arrayBuffer()));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== 'SOURCE_SHA256') throw Error('RC.6 source mismatch.');
  }
  el('status').textContent = prepared ? 'Restoring Linux…' : 'Starting Linux…';
  const [runtime] = await Promise.all(
    ['start','eligibility','runtime','trial','loader','profile-data','ping','session','profiles']
      .map(name => import('../../linux/site/'+name+'.mjs')));
  signal.throwIfAborted();
  const guest = await runtime.launch(signal, error => fail(owner,error), {
    prepared,
    notify: text => { if (owner === session) el('compiler').textContent = text; }
  });
  if (signal.aborted) {
    await guest.close();
    signal.throwIfAborted();
  }
  owner.guest = guest;
}
