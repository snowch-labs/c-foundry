// A release adds linux/release.mjs, which names it and pins its source
// supplement. Only a 404 for that file means this site is not a release.
// Any other failure is an error. Nothing is remembered after an error, so
// the next call tries again. A 404 is kept. A call with recheck asks once
// more, in case the page loaded during a deployment.
const TAG = /^v\d+\.\d+\.\d+-rc\.\d+$/;
const ASSET = /^[a-z0-9][a-z0-9.-]*\.tar$/;
const DIGEST = /^[0-9a-f]{64}$/;

async function evaluate(text) {
  const url = URL.createObjectURL(new Blob([text], {type: 'text/javascript'}));
  try {
    return {...await import(url)};
  } finally {
    URL.revokeObjectURL(url);
  }
}

function valid(info) {
  const extra = info?.supplement;
  return typeof info?.tag === 'string' && TAG.test(info.tag) &&
    typeof info.label === 'string' && info.label.length > 0 && info.label.length <= 32 &&
    typeof info.source === 'string' && ASSET.test(info.source) &&
    Number.isSafeInteger(extra?.bytes) && extra.bytes > 0 &&
    typeof extra.sha256 === 'string' && DIGEST.test(extra.sha256);
}

export function releaseLoader(url, {fetch = (...args) => globalThis.fetch(...args), load = evaluate,
  timeout = 20000} = {}) {
  let found, missing = false, rechecks = 1;
  async function read() {
    let response, text;
    try {
      const signal = AbortSignal.timeout(timeout);
      response = await fetch(url, {cache: 'no-store', redirect: 'error', signal});
      if (response.status === 404) return null;
      if (response.status === 200) text = await response.text();
    } catch {
      throw Error('Could not check for release details. Check your connection, then choose Build and run again.');
    }
    if (text === undefined)
      throw Error('Release details unavailable (HTTP ' + response.status + '). Choose Build and run to retry.');
    const info = await load(text).catch(() => undefined);
    if (!valid(info)) throw Error('Release details are not valid. Report this to the course maintainers.');
    return info;
  }
  return ({recheck = false} = {}) => {
    if (recheck && missing && rechecks > 0) {
      rechecks -= 1;
      missing = false;
      found = undefined;
    }
    return found ??= read().then(info => {
      missing = info === null;
      return info;
    }, error => {
      found = undefined;
      throw error;
    });
  };
}
