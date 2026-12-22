// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: the pinned runtime's part of App status. The
// runtime saves itself for offline use through its frame (runtime-frame.mjs;
// runtime release contract, section 3). This section shows whether this
// device has the runtime saved, saves it on the learner's click with progress
// in the header's Offline control, checks it, removes it after a warning, and
// carries the source items beside Save (RRC-8, RRC-15). It says what clearing
// site data removes (OU-10) and shows what the site's status says about the
// version (OU-12 to OU-14).
//
// Keep as you go, add-on sets and the offer after the first build need a
// later runtime version. capabilities() reads them from the frame's hello;
// this version shows nothing for them yet.

import {capabilities, plainError} from './runtime-frame.mjs';

// A status note without its closing full stop, to sit inside a sentence.
const sentence = note => String(note).trim().replace(/\.+$/, '');

export const defaultRuntimeText = {
  title: 'Linux',
  saved: {
    none: 'Linux is not saved on this device. Lessons download it when they start.',
    partial: 'The saved copy of Linux is incomplete. Save again to finish it; saved files are kept.',
    complete: 'Linux is saved on this device for offline use.',
  },
  save: 'Save Linux for offline use',
  repair: 'Save again to finish',
  size: bytes => `About ${roundMegabytes(bytes)} MB.`,
  saving: (done, total) => `Saving Linux: ${done.toLocaleString('en')} of ${total.toLocaleString('en')} files.`,
  savedAll: 'Linux is saved for offline use, and every file was checked.',
  savedSome: count => `Saving stopped: ${count.toLocaleString('en')} ${count === 1 ? 'file' : 'files'} could not be saved. ` +
    'Save again to finish; saved files are kept.',
  verify: 'Check saved files',
  verified: 'Every saved Linux file was checked and is complete.',
  verifyFailed: (missing, damaged) => `${missing + damaged} saved Linux ${missing + damaged === 1 ? 'file is' : 'files are'} ` +
    'missing or damaged. Save again to repair the copy.',
  remove: 'Remove saved Linux files',
  removeQuestion: label => `Remove the saved copy of ${label} from this device? Your code and progress are kept. ` +
    `Other courses on this site that use ${label} will download it again.`,
  confirmRemove: 'Remove',
  cancelRemove: 'Keep saved files',
  removed: 'The saved copy of Linux was removed.',
  storage: (usage, quota) => `This site uses ${roundMegabytes(usage)} MB of ${roundMegabytes(quota)} MB the browser allows.`,
  clearing: 'Clearing this site’s data in the browser removes every course’s offline copy and the saved Linux, ' +
    'any Linux files kept from visits, and work you have not exported, for every course on this site.',
  sources: 'Source and licences',
  archive: 'Offline archive',
  status: {
    withdrawn: notice => `This version of Linux was withdrawn${notice ? ': ' + sentence(notice) : ''}. It will not start. ` +
      'No update is available yet.',
    warn: (state, notice) => `This version of Linux is ${state}${notice ? ': ' + sentence(notice) : ''}. It still runs.`,
    report: 'Report a concern',
    update: 'A newer version of Linux is pinned by this course.',
    noSave: 'It cannot be saved for offline use.',
  },
};

// Sizes shown to the learner are rounded to 10 MB, never below 10 MB.
export function roundMegabytes(bytes) {
  return Math.max(10, Math.round(bytes / 1e7) * 10);
}

// The offer text for a later runtime version's offer after the first build.
export function offerText(missingBytes) {
  return `Save this course for offline use? About ${roundMegabytes(missingBytes)} MB more.`;
}

// What the site's status.json row says about the version, for the panel.
// entry is the frame's status result's entry (null when unreadable).
export function describeStatus(entry, text = defaultRuntimeText.status) {
  if (!entry || entry.state === 'hosted' && !entry.withdrawn) return null;
  if (entry.withdrawn) return {level: 'withdrawn', text: text.withdrawn(entry.notice ?? ''), update: false};
  if (entry.state === 'retired' && entry.superseded) return {level: 'update', text: text.update, update: true};
  return {level: 'warn', text: text.warn(String(entry.state), entry.reason ?? ''), update: true,
    correction: entry.correction ?? null, source: entry.source ?? null};
}

// When to announce save progress in the panel's role="status" line: the
// first report, each tenth of the files, at least every `every` ms, and the
// last. The progress bar still shows every file; a screen reader hears a
// dozen or so lines instead of one per file.
export function progressAnnouncer({now = Date.now, every = 5000, steps = 10} = {}) {
  let step = -1, at = -Infinity;
  return (done, total) => {
    const current = total > 0 ? Math.floor(done * steps / total) : 0;
    const time = now();
    if (step >= 0 && current === step && time - at < every && done !== total) return false;
    step = current;
    at = time;
    return true;
  };
}

// The panel text for a save result.
export function saveSummary(result, text = defaultRuntimeText) {
  if (result?.complete) return text.savedAll;
  const errors = (result?.errors ?? []).join(' ');
  if (/quota/i.test(errors)) return plainError('quota').message;
  return text.savedSome(result?.errorCount ?? result?.errors?.length ?? 0);
}

const escape = value => String(value).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

// Open the page's source block (a details element once collapsed), move to
// it and focus it. Used by the panel's Source and licences link; a course may
// use it for its header link too (HC-35, HC-38, RRC-16).
export function openSourceBlock(doc = document, id = 'source-and-licences') {
  const block = doc.getElementById(id);
  if (!block) return false;
  const details = block.matches('details') ? block : block.querySelector(':scope > details');
  if (details) details.open = true;
  block.scrollIntoView({block: 'start'});
  block.focus({preventScroll: true});
  return true;
}

// Mount the runtime section in App status.
// runtime: a function that returns openRuntimeFrame's object (or a promise
//   of it). It is called only when the panel opens or the learner saves, so
//   App status never loads the frame on its own.
// label: "runtime-linux v0.2.0-rc.1"; bytes: the full save's size.
// sources: selector of the page's runtime source block part, whose links are
//   copied beside Save; archive: {url, size, sha256} of the offline archive.
// control: the header's Offline control, which shows save progress.
export function mountRuntimeOffline({runtime, label, bytes, report, archive = null, sources = '.runtime-sources',
  dialog = '#app-status-dialog', after = '#course-status', control = '#app-status-open', text: custom = {},
  document: doc = globalThis.document} = {}) {
  const text = {...defaultRuntimeText, ...custom, saved: {...defaultRuntimeText.saved, ...custom.saved},
    status: {...defaultRuntimeText.status, ...custom.status}};
  const panel = doc.querySelector(dialog);
  if (!panel) throw new Error('App status is missing: mount it before the runtime section.');
  // The source items must sit beside Save (RRC-8): no links, no section.
  const links = [...doc.querySelectorAll(sources + ' a[href]')];
  if (!links.length) throw new Error(`The runtime source links (${sources}) are missing: put the source block on the page ` +
    'before the runtime section.');
  const header = doc.querySelector(control);
  const section = doc.createElement('section');
  section.id = 'runtime-status';
  section.setAttribute('aria-labelledby', 'runtime-status-title');
  section.innerHTML = `<h3 id="runtime-status-title">${escape(text.title)}</h3>
<p id="runtime-name">${escape(label)}</p>
<p id="runtime-offline-status" role="status"></p>
<p id="runtime-warning" class="runtime-warning" hidden></p>
<p id="runtime-size">${escape(text.size(bytes))}</p>
<div class="status-actions"><button id="runtime-save" class="primary" type="button">${escape(text.save)}</button>
<a href="#source-and-licences" id="runtime-sources-link" data-source-link>${escape(text.sources)}</a></div>
<div id="runtime-progress" hidden><label for="runtime-progress-bar">${escape(text.save)}</label>
<progress id="runtime-progress-bar"></progress><p id="runtime-progress-text"></p></div>
<ul id="runtime-sources" class="runtime-source-list"></ul>
<p id="runtime-storage"></p>
<p id="runtime-clearing">${escape(text.clearing)}</p>
<div class="status-actions"><button id="runtime-verify" type="button">${escape(text.verify)}</button>
<button id="runtime-remove" type="button">${escape(text.remove)}</button></div>
<div id="runtime-remove-confirmation" hidden><p>${escape(text.removeQuestion(label))}</p>
<button id="runtime-confirm-remove" type="button">${escape(text.confirmRemove)}</button>
<button id="runtime-cancel-remove" type="button">${escape(text.cancelRemove)}</button></div>`;
  const anchor = panel.querySelector(after);
  if (anchor) anchor.after(section); else panel.append(section);
  const $ = id => section.querySelector('#' + id);

  // The source items beside Save: the page's runtime block links, then the
  // offline archive with its size and SHA-256 (RRC-8).
  const list = $('runtime-sources');
  const copied = links.map(link => {
    const item = doc.createElement('li');
    const copy = doc.createElement('a');
    copy.href = link.href;
    copy.textContent = link.textContent;
    item.append(copy);
    const row = link.closest('li');
    if (row) item.append(doc.createTextNode(row.textContent.slice(link.textContent.length)));
    return item;
  });
  if (archive) {
    const item = doc.createElement('li');
    item.innerHTML = `<a href="${escape(archive.url)}">${escape(text.archive)}</a>, ` +
      `${Number(archive.size).toLocaleString('en')} bytes. SHA-256 <code>${escape(archive.sha256)}</code>`;
    copied.push(item);
  }
  list.replaceChildren(...copied);
  list.hidden = !copied.length;

  const state = {saved: 'none', busy: false, capabilities: capabilities(null), warning: null, damaged: false};
  const status = $('runtime-offline-status');
  const setHeader = value => { if (header) header.dataset.runtimeState = value; };
  function render(message) {
    status.textContent = message ?? text.saved[state.saved] ?? text.saved.none;
    $('runtime-save').textContent = state.saved === 'partial' ? text.repair : text.save;
    // The frame refuses a save of a version the site does not host (save
    // rule 7), so Save is off whenever the status warns.
    $('runtime-save').disabled = state.busy || Boolean(state.warning);
    $('runtime-verify').hidden = $('runtime-remove').hidden = state.saved === 'none';
    $('runtime-verify').disabled = $('runtime-remove').disabled = state.busy;
    const warning = $('runtime-warning');
    warning.hidden = !state.warning;
    if (state.warning) {
      warning.textContent = state.warning.text + (state.warning.level === 'withdrawn' ? ' ' : ' ' + text.status.noSave + ' ');
      if (report && state.warning.level !== 'update') {
        const link = doc.createElement('a');
        link.href = report;
        link.textContent = text.status.report;
        warning.append(link);
      }
    }
    setHeader(state.busy ? 'busy' : state.saved === 'complete' ? 'saved' : 'none');
  }
  // A start refused as damaged marks the saved copy incomplete until a save
  // completes (openRuntimeFrame's damaged and its damaged event).
  const known = new WeakSet();
  const shown = saved => saved === 'complete' && state.damaged ? 'partial' : saved;
  async function frame() {
    const opened = await (typeof runtime === 'function' ? runtime() : runtime);
    await opened.ready;
    if (!known.has(opened)) {
      known.add(opened);
      opened.onEvent?.(event => {
        if (event?.event !== 'damaged') return;
        state.damaged = true;
        if (state.saved === 'complete') state.saved = 'partial';
        if (!state.busy) render();
      });
    }
    state.damaged = opened.damaged === true;
    return opened;
  }
  async function storage(opened) {
    const estimate = await opened.call('estimate').catch(() => null);
    $('runtime-storage').textContent = estimate?.quota ? text.storage(estimate.usage ?? 0, estimate.quota) : '';
  }
  async function refresh() {
    try {
      const opened = await frame();
      const hello = await opened.call('hello');
      state.saved = shown(['none', 'partial', 'complete'].includes(hello?.saved) ? hello.saved : 'none');
      state.capabilities = capabilities(hello);
      const site = await opened.call('status').catch(() => null);
      state.warning = describeStatus(site?.entry ?? null, text.status);
      await storage(opened);
      render();
    } catch (error) {
      render(error?.code ? error.message : plainError('frame-load').message);
    }
  }
  async function save() {
    if (state.busy) return null;
    state.busy = true;
    const progress = $('runtime-progress'), bar = $('runtime-progress-bar'), note = $('runtime-progress-text');
    progress.hidden = false;
    bar.removeAttribute('value');
    note.textContent = '';
    render();
    let result = null, message;
    const announce = progressAnnouncer();
    try {
      const opened = await frame();
      result = await opened.call('save', {}, (done, total) => {
        bar.max = total;
        bar.value = done;
        note.textContent = text.saving(done, total);
        if (announce(done, total)) status.textContent = note.textContent;
      });
      message = saveSummary(result, text);
      if (result.complete) state.damaged = false;
      state.saved = result.complete ? 'complete' : 'partial';
      await storage(opened);
    } catch (error) {
      message = error?.code ? error.message : plainError('failed').message;
    } finally {
      state.busy = false;
      progress.hidden = true;
    }
    render(message);
    return result;
  }
  async function verify() {
    state.busy = true;
    render();
    let message;
    try {
      const result = await (await frame()).call('verify');
      message = result.complete ? text.verified : text.verifyFailed(result.missing?.length ?? 0, result.damaged?.length ?? 0);
      if (!result.complete && state.saved === 'complete') state.saved = 'partial';
    } catch (error) {
      message = error?.code ? error.message : plainError('failed').message;
    }
    state.busy = false;
    render(message);
  }
  async function remove() {
    state.busy = true;
    render();
    let message;
    try {
      await (await frame()).call('remove');
      state.saved = 'none';
      message = text.removed;
    } catch (error) {
      message = error?.code ? error.message : plainError('failed').message;
    }
    state.busy = false;
    render(message);
  }
  $('runtime-save').addEventListener('click', save);
  $('runtime-verify').addEventListener('click', verify);
  $('runtime-remove').addEventListener('click', () => {
    $('runtime-remove-confirmation').hidden = false;
    $('runtime-confirm-remove').focus();
  });
  $('runtime-cancel-remove').addEventListener('click', () => {
    $('runtime-remove-confirmation').hidden = true;
    $('runtime-remove').focus();
  });
  $('runtime-confirm-remove').addEventListener('click', () => {
    $('runtime-remove-confirmation').hidden = true;
    remove().then(() => $('runtime-save').focus());
  });
  $('runtime-sources-link').addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    panel.close?.();
    openSourceBlock(doc);
  });
  render();
  // Read the frame's state each time App status opens.
  new MutationObserver(() => { if (panel.open) refresh(); }).observe(panel, {attributes: true, attributeFilter: ['open']});
  if (panel.open) refresh();
  return {state, refresh, save, verify, remove, section};
}
