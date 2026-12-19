// Private adapter. The build checks the original lesson digest before composing it.
async function start(owner) {
  const {signal} = owner.controller;
  if (location.hostname !== '127.0.0.1') throw Error('Private test only');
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
    if (digest.toHex() !== 'SOURCE_SHA256') throw Error('RC.6 source mismatch.');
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
