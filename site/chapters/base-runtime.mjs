// Every course page that starts Linux uses these. GCC runs in the RC.4 base
// guest, whose complete source shared Pages offers. A page checks that the
// source is there before it boots the guest. A release adds a supplement for
// its snapshot and TinyCC. Only the home page lesson offers those, and it
// checks the supplement itself.
const BASE_SOURCE_BYTES = '790303732';

export async function checkBaseSource(link, signal) {
  if (location.origin !== 'https://snowch-labs.github.io' && location.hostname !== '127.0.0.1')
    throw Error('Runtime source unavailable on this host.');
  // A gzip file is served as is, so Content-Length is the size of the file.
  // A network failure reads "Failed to fetch". Say what could not be reached.
  const source = await fetch(link.href, {method:'HEAD', cache:'no-store', redirect:'error', signal}).catch(error => {
    if (signal.aborted) throw error;
    throw Error('Runtime source unavailable.');
  });
  if (source.status !== 200 || source.headers.get('content-length') !== BASE_SOURCE_BYTES ||
      source.headers.get('content-type')?.includes('text/html'))
    throw Error('Runtime source unavailable.');
}

export async function bootGcc(root, onError, signal) {
  const {bootProfile} = await import('../linux/site/profiles.mjs');
  signal.throwIfAborted();
  return bootProfile('c-dev', root, onError, {signal});
}
