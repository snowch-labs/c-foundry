// SPIKE. Talks to the pinned runtime's frame (runtime release contract,
// section 3, "Offline copies", and runtime-linux offline/README.md,
// "Commands"). The course never imports the runtime into its own page: it
// loads frame.html from runtime_url in a same-origin frame, so the runtime's
// own worker sees every request the runtime makes, and sends commands over
// a MessagePort.
//
// The frame element is made once per document and never moved, hidden with
// display: none or removed: moving or removing a frame unloads its document,
// and Linux with it. The router swaps only the page's nav and main, so the
// frame, a child of body, lives as long as the reading document.

let opened = null;

// One frame for the document. runtimeUrl is runtime_url from runtime.json.
export function runtimeFrame(runtimeUrl) {
  if (opened) {
    if (opened.url !== runtimeUrl) throw Error('A page runs one runtime version.');
    return opened;
  }
  const url = new URL(runtimeUrl, location.href).href;
  if (new URL(url).origin !== location.origin) throw Error('The runtime must be on this site.');
  const frame = document.createElement('iframe');
  frame.className = 'runtime-frame';
  frame.title = 'Linux runtime';
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('inert', '');
  // Visually hidden but rendered: a display: none frame still runs, but some
  // engines slow timers in frames they do not render.
  Object.assign(frame.style, {position: 'fixed', width: '1px', height: '1px', border: '0',
    left: '0', bottom: '0', opacity: '0', pointerEvents: 'none'});
  let replies = new Map(), next = 1;
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('The runtime frame did not load.')), 60000);
    addEventListener('message', function waitReady(event) {
      if (event.source !== frame.contentWindow || event.origin !== location.origin ||
          event.data?.type !== 'runtime-frame-ready') return;
      removeEventListener('message', waitReady);
      const channel = new MessageChannel();
      channel.port1.onmessage = ({data}) => {
        const waiting = replies.get(data?.id);
        if (!waiting) return;
        if (data.progress) return waiting.progress?.(...data.progress);
        replies.delete(data.id);
        if (data.ok) waiting.resolve(data.result);
        else waiting.reject(Object.assign(Error(data.error), {code: data.code, detail: data.detail}));
      };
      replies.set(0, {resolve: result => { clearTimeout(timer); resolve(result); }, reject});
      frame.contentWindow.postMessage({type: 'connect'}, location.origin, [channel.port2]);
      opened.port = channel.port1;
    });
  });
  frame.src = new URL('frame.html', url).href;
  document.body.append(frame);
  opened = {
    url: runtimeUrl,
    frame,
    ready,
    // {id, cmd, args} in; the result, or an Error with code and detail.
    async call(cmd, args = {}, progress) {
      await ready;
      const id = next++;
      return new Promise((resolve, reject) => {
        replies.set(id, {resolve, reject, progress});
        opened.port.postMessage({id, cmd, args});
      });
    },
  };
  return opened;
}

// runtime.json, written by the course and copied to the site root by its
// deploy. The course reads the runtime's address only from runtime_url.
export async function readPin(url) {
  const response = await fetch(url, {cache: 'no-cache'});
  if (!response.ok) throw Error('Runtime pin unavailable (HTTP ' + response.status + ').');
  const pin = (await response.json())?.runtimes?.[0];
  if (!pin || typeof pin.runtime_url !== 'string' || !pin.runtime_url.endsWith('/') ||
      !/^runtime-linux-v\d+\.\d+\.\d+(-rc\.\d+)?$/.test(pin.tag))
    throw Error('Runtime pin is not valid.');
  return pin;
}
