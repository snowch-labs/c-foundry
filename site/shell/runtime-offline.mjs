// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: the pinned runtime's part of App status. The
// runtime saves itself for offline use through its frame (runtime-frame.mjs;
// runtime release contract, section 3). This section shows whether this
// device has the runtime saved, saves it on the learner's click with progress
// in the header's Offline control, checks it, removes it after a warning, and
// carries the source items in one closed line under Save (RRC-8). It says what clearing
// site data removes (OU-10) and shows what the site's status says about the
// version (OU-12 to OU-14).
//
// From runtime-linux v0.2.0-rc.2 the frame keeps the files a start fetches
// ("keep as you go", contract decision 46; offline design, "Keep as you go").
// With such a frame the section also shows the keep checkbox, what is kept,
// the core save with the size still missing, each add-on set, and other
// versions' files (OU-17). Remove stops Linux first. The mount also returns
// built(), the offer after the first successful build (OU-15, OU-16, OU-19),
// and needSet(), the add-on offer and offline guard (OU-18).

import {sourceText} from './code-runner-host.mjs';
import {blockedError, capabilities, openedRuntimeFrame, plainError, storageBlocked, within} from './runtime-frame.mjs';

// A status note without its closing full stop, to sit inside a sentence.
const sentence = note => String(note).trim().replace(/\.+$/, '');

export const defaultRuntimeText = {
  title: 'Linux',
  saved: {
    none: 'Linux is not saved on this device. Lessons download it when they start.',
    partial: 'The saved copy of Linux is incomplete. Save again to finish it; the files already here stay.',
    complete: 'Linux is saved on this device.',
  },
  // As the lesson says it when a start refuses the files.
  damaged: 'The Linux files on this device are damaged. Save Linux again to repair them.',
  // Before the learner asks for this part, from what the page itself knows.
  canSave: 'You can save Linux on this device, to use it without a connection.',
  wasSaved: 'Linux was saved on this device.',
  cannotSave: 'Your browser blocks storage for this site, so Linux cannot be saved.',
  look: 'Show details',
  lookSave: 'Show details and save',
  reading: 'Checking which Linux files are on this device…',
  unread: 'The Linux files on this device could not be read.',
  sizeUnknown: 'The download size could not be read, so saving is off.',
  sizeMissing: 'This course does not say how large the download is, so saving is off.',
  siteReading: 'Checking whether this version can be saved…',
  siteUnread: 'The site did not say whether this version can still be saved, so saving is off.',
  siteUnreachable: 'The site could not be reached, so saving is off.',
  retry: 'Try again',
  save: 'Save Linux for offline use',
  repair: 'Save again to finish',
  pause: 'Pause saving',
  resume: 'Resume saving',
  progressName: 'Saving Linux',
  savedSize: bytes => `${megabytes(bytes)}.`,
  size: bytes => `About ${roundMegabytes(bytes)} MB.`,
  saveStarting: 'Saving Linux…',
  saveStalled: 'No file has finished for a while. The save carries on when the network answers. ' +
    'You can keep working, or reload the page to try again.',
  // Firefox asks whether the site may keep data, and the save waits for the
  // answer. No page can see that question, so this line says "may".
  saveAsking: 'No file has arrived yet. Your browser may be asking whether this site can keep data. Look for the question ' +
    'near the address bar and answer it. Saving starts after either answer. If there is no question, the connection may be slow.',
  // Without a connection no file can finish, whatever the frame reports.
  savingOffline: (done, total, bytes = null) => savingCount(done, total, bytes) + ' There is no connection, so nothing more ' +
    'arrives. The files already here stay. If saving stops, save again when you are connected.',
  saveBusy: 'Linux is already being saved or checked. Try again when that ends.',
  saveElsewhere: 'Linux is already being saved in another tab.',
  saveGone: 'Linux is not saved: its files were removed while they were being saved.',
  saveUnread: 'The download ended, but the files on this device could not be read, so Linux may not be saved.',
  saveFailed: 'Saving stopped. Save again to finish; the files already here stay.',
  actionFailed: 'That did not work. Try again.',
  sizeChanged: 'There is more to download than this page showed. Nothing was downloaded. Look at the new size, then choose again.',
  // bytes: the size of all of these files, or null. The frame counts files only.
  saving: (done, total, bytes = null) => savingCount(done, total, bytes) + ' You can close this and keep working.',
  // total is 0 while no file has been reported yet.
  savingStalled: (done, total, bytes = null) => savingCount(done, total, bytes) + ' ' + defaultRuntimeText.saveStalled,
  savingAsking: (bytes = null) => savingCount(0, 0, bytes) + ' ' + defaultRuntimeText.saveAsking,
  paused: (done, total) => `Saving is paused${total ? ` at ${done.toLocaleString('en')} of ${total.toLocaleString('en')} files` : ''}. ` +
    'The files already here stay.',
  savedAll: 'Linux is saved on this device, and every file was checked.',
  savedSome: count => `Saving stopped: ${count.toLocaleString('en')} ${count === 1 ? 'file' : 'files'} could not be saved. ` +
    'Save again to finish; the files already here stay.',
  verify: 'Check saved files',
  verified: 'Every saved Linux file was checked and is complete.',
  verifyFailed: (missing, damaged) => `${missing + damaged} saved Linux ${missing + damaged === 1 ? 'file is' : 'files are'} ` +
    'missing or damaged. Save again to repair the copy.',
  // Files kept from visits are never called saved (save rule 11).
  verifyKept: 'Check kept files',
  verifiedKept: 'Every Linux file kept on this device was checked and is undamaged. Linux is not saved for offline use.',
  verifyKeptFailed: damaged => `${damaged} kept Linux ${damaged === 1 ? 'file is' : 'files are'} damaged. ` +
    'Remove the kept files, or save Linux, which replaces them.',
  verifyNothing: 'There are no Linux files on this device to check.',
  remove: 'Remove saved Linux files',
  removeQuestion: () => `Remove the saved copy of Linux from this device? Linux stops first if it is running. ` +
    `Your code and progress are kept. Other courses on this site that use the same version of Linux will download it again.`,
  removeKept: 'Remove kept Linux files',
  removeKeptQuestion: () => `Remove the kept Linux files from this device? Linux stops first if it is running. ` +
    `Your code and progress are kept. Other courses on this site that use the same version of Linux will download it again.`,
  removeShared: 'Remove also affects other courses on this site.',
  removeCourse: 'This course’s own offline copy goes too.',
  confirmRemove: 'Remove',
  cancelRemove: 'Keep the files',
  removed: 'The saved copy of Linux was removed.',
  removedKept: 'The kept Linux files were removed.',
  removedCourseFailed: 'The course’s own offline copy could not be removed, so it may still be here.',
  // Only when space is short. fits: whether what a save still needs fits.
  storage: (free, fits) => `About ${roundMegabytes(free)} MB of space is left for this site.` +
    (fits ? '' : ' That is not enough for this save.'),
  // exports: whether this course has Export work. Without it, all work goes.
  clearing: exports => 'Clearing this site’s data in the browser removes every course’s offline copy, ' +
    `saved and kept Linux files, and ${exports ? 'work that you have not exported' : 'your work in every course'}.`,
  sources: 'Source and licences',
  // The runtime release contract's own words (section 5), above the files.
  sourceFiles: 'Complete corresponding source for exactly this version:',
  archive: 'Offline archive',
  // Keep as you go (rc.2 and later).
  keep: 'Keep Linux files from my visits',
  kept: bytes => `Linux files kept from your visits: ${megabytes(bytes)}. They let Linux start without downloading again.`,
  onDevice: bytes => `Linux files on this device, saved and kept: ${megabytes(bytes)}.`,
  keepOff: 'Nothing more is kept. Files kept already stay until you remove them.',
  sizeMore: bytes => `About ${roundMegabytes(bytes)} MB more to save.`,
  sizeUpTo: bytes => `Up to about ${roundMegabytes(bytes)} MB more to save.`,
  sizeNone: 'Every file is already here. Saving checks them and downloads nothing more.',
  sizeRepair: bytes => `Saving again downloads the missing and damaged files, at most about ${roundMegabytes(bytes)} MB.`,
  persist: 'This browser may remove saved files when your device is short of space.',
  // Beside the main Save, when it leaves add-ons out.
  setsNotIncluded: some => `${some ? 'Other add-on' : 'Add-on'} tools are not included.`,
  // The closed line over the add-ons: what is there, then what is saved or
  // being saved. names, saving and saved hold short names (shortTitle).
  setsLine: names => `Add-on tools: ${names.slice(0, 3).join(', ')}${names.length > 3 ? `, and ${names.length - 3} more` : ''}`,
  setsState: (saving, saved) => [saving.length ? `Saving: ${saving.join(', ')}.` : '', saved.length ? `Saved: ${saved.join(', ')}.` : '']
    .filter(Boolean).join(' '),
  // What saving an add-on downloads. withLinux: some of the core files it
  // needs are missing too, and come with it (save rule 10).
  setRow: (name, size) => `${name}: ${size}`,
  setSize: (missing, {withLinux, upTo}) => missing === 0 ? 'every file is already here.'
    : `downloads ${upTo ? 'up to ' : ''}about ${roundMegabytes(missing)} MB${withLinux ? ', with the Linux files it needs' : ''}.`,
  setUnknown: 'the download size could not be read.',
  setSaved: 'saved.',
  // The button in the row, and its whole name for a screen reader.
  setButton: 'Save',
  setSave: title => `Save ${title}`,
  othersTitle: 'Other versions of Linux',
  other: (version, bytes, files) => `Linux ${version}: ${bytes === null ? `${files.toLocaleString('en')} files` : megabytes(bytes)}. ` +
    'This course does not use it. Other courses on this site may.',
  otherRelease: version => `Source files and release page for Linux ${version}`,
  otherNotices: version => `Notices and licences for Linux ${version}`,
  otherRemove: version => `Remove Linux ${version}`,
  otherQuestion: version => `Remove Linux ${version} from this device? Other courses on this site that use it will download it again.`,
  otherRemoved: version => `Linux ${version} was removed from this device.`,
  // The offers in the lesson.
  offer: missing => offerText(missing),
  offerAddons: title => `Add-ons, such as ${title}, are offered when a lesson needs them.`,
  offerSave: 'Save for offline use',
  offerLater: 'Not now',
  offerSaving: 'Saving for offline use. Settings in the header shows the progress. You can keep working.',
  offerDeclined: 'You can still save it for offline use in Settings.',
  offerOffline: 'You are offline, so nothing was downloaded. Connect to the internet, then choose again.',
  courseSaving: 'Linux is saved for offline use. The course’s own pages are still being saved.',
  courseSaved: 'This course and Linux are saved for offline use, and every Linux file was checked.',
  courseFailed: 'The course’s own pages could not be saved, so this course is not ready offline. It is offered again after a later build.',
  setOffer: (title, missing, {withLinux, upTo}) => `This lesson uses ${title}. Save it for offline use too? ` +
    `${upTo ? 'Up to about' : 'About'} ${roundMegabytes(missing)} MB more${withLinux ? ', with the Linux files it needs' : ''}.`,
  setMissing: title => `This needs ${title}, which is not saved on this device. Connect to the internet to save it for offline use.`,
  setUnread: name => `This needs the add-on “${name}”. Whether it is on this device could not be read. ` +
    'Connect to the internet, then reload the page.',
  updateOffer: (label, missing) => `This course now uses another version of Linux. Update your offline copy? About ${roundMegabytes(missing)} MB.`,
  updateSave: 'Update offline copy',
  status: {
    withdrawn: notice => `This version of Linux was withdrawn${notice ? ': ' + sentence(notice) : ''}. It will not start. ` +
      'No update is available yet.',
    warn: (state, notice) => `This version of Linux is ${state}${notice ? ': ' + sentence(notice) : ''}. It still runs.`,
    report: 'Report a concern',
    update: 'A newer version of Linux is pinned by this course.',
    noSave: 'It cannot be saved for offline use.',
  },
};

// The words of a course whose own lessons are saved together with the runtime,
// as one thing (the course option). A course's own text goes over these.
export const wholeCourseText = {
  title: 'Use without a connection',
  saved: {
    none: 'This course is not saved on this device.',
    partial: 'The saved copy of this course is not complete. Save again to finish it. The files already here stay.',
    complete: 'Every lesson and Linux are saved on this device. You can use this course without a connection.',
  },
  lessonsLeft: 'Linux is saved on this device, but the lessons are not.',
  canSave: 'You can save this course on this device, to use every lesson without a connection.',
  wasSaved: 'This course is saved on this device.',
  cannotSave: 'Your browser blocks storage for this site, so this course cannot be saved.',
  lookSave: 'Save this course',
  save: 'Save now',
  lessonsSave: 'Save the lessons',
  lessonsSize: bytes => `About ${megabytes(bytes)}.`,
  lessonsSaving: 'Saving the lessons…',
  lessonsFailed: 'The lessons could not be saved, so this course does not work without a connection yet. Save again to finish.',
  lessonsChanged: 'The course has changed since you opened this page. Reload the page, then save the course again.',
  savedAll: 'Every lesson and Linux are saved on this device, and every file was checked.',
  remove: 'Remove the saved course',
  removeQuestion: () => `Remove the saved lessons and Linux from this device? Linux stops first if it is running. ` +
    `Your code and progress are kept. Other courses on this site that use the same version of Linux will download it again.`,
  removeCourse: '',
  removed: 'The saved course was removed.',
};

function savingCount(done, total, bytes) {
  return (total ? `Saving Linux: ${done.toLocaleString('en')} of ${total.toLocaleString('en')} files` : 'Saving Linux') +
    `${bytes === null ? '' : `, about ${roundMegabytes(bytes)} MB in all`}.`;
}

// A size in whole megabytes, for what is kept and other versions' files.
export function megabytes(bytes) {
  const value = Math.round(Number(bytes) / 1e6);
  return value < 1 ? 'less than 1 MB' : `${value.toLocaleString('en')} MB`;
}

// An add-on's title without the list of examples that may follow its name.
export function shortTitle(title) {
  return String(title).split(/[:,]/)[0].trim() || String(title);
}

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

// When to announce save progress: the first report, each tenth of the files,
// at least every `every` ms, and the last. The line and the bar on screen show
// every file; a screen reader hears a dozen or so lines instead.
export function progressAnnouncer({now = Date.now, every = 20_000, steps = 10} = {}) {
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
  if (result?.code === 'quota' || /quota/i.test(errors)) return plainError('quota').message;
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

// The frame's usage reply (v0.2.0-rc.2 and later) in the form the panel
// uses, or null when it is missing or malformed. sets: core first, then each
// add-on {name, title, bytes, missing, present, saved}. present: every file of
// the set is on this device, kept or saved, so its commands work offline
// (save rule 12). saved: the learner asked for it and it is complete; kept
// files alone never count as saved (save rule 11).
export function readUsage(usage) {
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const pair = value => value && count(value.files) && count(value.bytes) ? {files: value.files, bytes: value.bytes} : null;
  if (!usage || typeof usage !== 'object' || !['none', 'partial', 'complete'].includes(usage.saved)) return null;
  const chosen = usage.chosen === 'all' || Array.isArray(usage.chosen) ? usage.chosen : null;
  const asked = name => chosen === 'all' || Array.isArray(chosen) && (name === 'core' || chosen.includes(name));
  const sets = [];
  if (usage.sets && typeof usage.sets === 'object') {
    for (const [name, set] of Object.entries(usage.sets)) {
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(name) || !set || !count(set.bytes) || !pair(set.kept)) continue;
      const missing = Math.max(0, set.bytes - set.kept.bytes);
      const present = set.saved === true;
      sets.push({name, title: typeof set.title === 'string' ? set.title : name, bytes: set.bytes, missing, present,
        saved: present && asked(name)});
    }
    sets.sort((a, b) => (b.name === 'core') - (a.name === 'core'));
  }
  const others = Array.isArray(usage.others) ? usage.others.filter(other => other && typeof other.version === 'string' &&
    /^v\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(other.version) && typeof other.base === 'string' && count(other.files))
    .map(other => ({version: other.version, base: other.base, files: other.files, bytes: count(other.bytes) ? other.bytes : null}))
    : [];
  return {saved: usage.saved, kept: pair(usage.kept) ?? {files: 0, bytes: 0}, total: pair(usage.total), keep: usage.keep !== false,
    chosen, sets, others};
}

// What a save of the core set, or of the named add-ons, really downloads now
// (save rule 10), or null when it cannot be worked out. The frame joins the
// add-ons named with those asked for before, and every save brings the core
// set, so all of these count. args: what the frame's save takes. sets: the
// whole scope the learner agrees to, 'all' or add-on names. bytes: the
// scope's size; missing: what is not here yet. withLinux: an add-on save that
// also brings core files. upTo: add-ons may share files, so missing is the
// most it can be.
export function savePlan(usage, names = []) {
  if (!usage) return null;
  const core = usage.sets.find(set => set.name === 'core');
  const addons = usage.sets.filter(set => set.name !== 'core');
  if (!names.every(name => addons.some(set => set.name === name))) return null;
  if (!core || !addons.length || usage.chosen === 'all') {
    if (!usage.total) return null;
    return {args: core && addons.length ? {sets: names} : {}, sets: 'all', bytes: usage.total.bytes,
      missing: Math.max(0, usage.total.bytes - usage.kept.bytes), withLinux: names.length > 0 && core.missing > 0, upTo: false};
  }
  const sets = [...new Set([...(usage.chosen ?? []), ...names])].sort();
  const wanted = [core, ...addons.filter(set => sets.includes(set.name))];
  const sum = field => wanted.reduce((total, set) => total + set[field], 0);
  // Sets may share files, so the sum can pass what the whole version lacks.
  const most = field => Math.min(sum(field), usage.total ? field === 'bytes' ? usage.total.bytes
    : Math.max(0, usage.total.bytes - usage.kept.bytes) : Infinity);
  return {args: {sets: names}, sets, bytes: most('bytes'), missing: most('missing'),
    withLinux: names.length > 0 && core.missing > 0, upTo: wanted.filter(set => set !== core && set.missing > 0).length > 1};
}

// Whether a save cut off earlier may carry on without a new yes: only when it
// downloads no more than the learner agreed to. agreed: {sets, bytes} as
// remembered at the yes; plan: savePlan for those sets now.
export function resumeAllowed(agreed, plan) {
  if (!plan || !agreed || !Number.isSafeInteger(agreed.bytes)) return false;
  const within = agreed.sets === 'all' || Array.isArray(agreed.sets) && plan.sets !== 'all' &&
    plan.sets.every(name => agreed.sets.includes(name));
  return within && roundMegabytes(plan.missing) <= roundMegabytes(agreed.bytes);
}

// The size of another version's saved copy that the frame could only count:
// v0.2.0-rc.2 does not read v0.2.0-rc.1's manifest. That manifest is in the
// copy itself. This reads it and changes nothing (match, unlike open, never
// makes a cache). null when it cannot be read or the copy is not whole, so no
// size is ever guessed.
export async function otherSize({base, files}, storage = globalThis.caches) {
  try {
    const hit = await storage.match(new URL('offline-manifest.json', base).href, {cacheName: 'runtime ' + base});
    const listed = (await hit.json()).files;
    if (!Array.isArray(listed) || files < listed.length) return null;
    const bytes = listed.reduce((sum, file) => sum + file.size, 0);
    return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
  } catch {
    return null;
  }
}

// The notices page of another version's copy, or null when the copy has none.
export async function otherNotices({base}, storage = globalThis.caches) {
  try {
    const page = new URL('index.html', base).href;
    return await storage.match(page, {cacheName: 'runtime ' + base}) ? page : null;
  } catch {
    return null;
  }
}

// The release page of another version of the runtime, from the page's own link
// to the release of the version it uses: .../releases/tag/<name>-<version>.
// base: the used version's folder, .../<name>/<version>/. The whole tag must
// match, because a page may link two runtimes that share a version number.
export function otherRelease(hrefs, base, version) {
  let name, current;
  try { [name, current] = new URL(base).pathname.split('/').slice(-3); } catch { return null; }
  const own = name && current && hrefs.find(href => href.endsWith(`/releases/tag/${name}-${current}`));
  return own ? own.slice(0, -current.length) + version : null;
}

// Whether version one is older than version two: v0.2.0-rc.2 is older than
// v0.2.0-rc.3, and that is older than v0.2.0. False when either cannot be read.
export function olderVersion(one, two) {
  const parts = [one, two].map(version => /^v(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/.exec(version)?.slice(1)
    .map(part => part === undefined ? Infinity : Number(part)));
  if (!parts[0] || !parts[1]) return false;
  const at = parts[0].findIndex((part, index) => part !== parts[1][index]);
  return at >= 0 && parts[0][at] < parts[1][at];
}

// The versions that a course on this site saved for its learner, or is saving,
// from what each course remembers (<appId>:runtime:saved and :saving). null
// when that cannot be read, so nothing is ever removed on a guess.
export function savedVersions(storage) {
  try {
    const versions = new Set();
    for (let at = 0; at < storage.length; at++) {
      const key = storage.key(at);
      if (!/:runtime:sav(ed|ing)$/.test(key)) continue;
      const version = JSON.parse(storage.getItem(key))?.version;
      if (typeof version === 'string') versions.add(version);
    }
    return versions;
  } catch {
    return null;
  }
}

// Whether the learner asked for this copy, whole or not. A runtime marks a save
// in the copy itself. runtime-linux v0.2.0-rc.1 kept nothing from visits, so
// every copy of it was saved. True when the copy cannot be read.
export async function savedCopy(base, storage = globalThis.caches) {
  if (/\/runtime-linux\/v0\.2\.0-rc\.1\/$/.test(base)) return true;
  try {
    const name = 'runtime ' + base;
    if (!await storage.has(name)) return false;
    return (await (await storage.open(name)).keys()).some(request => new URL(request.url).search === '?consent');
  } catch {
    return true;
  }
}

// Whether a cache folder from usage.others is another version of the same
// runtime as base (a sibling version folder on the same site).
export function sameRuntime(base, other) {
  try {
    const one = new URL(base), two = new URL(other);
    return one.origin === two.origin && new URL('..', one).href === new URL('..', two).href && one.href !== two.href;
  } catch {
    return false;
  }
}

// The browser's storage, or null. Where the learner blocks storage, even
// reading globalThis.localStorage throws.
function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

// Mount the runtime section in App status.
// runtime: a function that returns openRuntimeFrame's object (or a promise
//   of it). It is called only when the panel opens, the learner saves, a
//   lesson asks for the offer, or a save the learner started is resumed, so
//   App status never loads the frame on its own.
// label: "runtime-linux v0.2.0-rc.1", shown only inside "Source and licences"
//   (RRC-8: a learner has no use for it above); bytes: the full save's size, for a
//   frame that reports no sizes (rc.1). Without a size, Save stays off.
// sources: selector of the page's runtime source block part, whose links are
//   copied under Save; archive: {url, size, sha256} of the offline archive.
// control: the header's Offline control, which shows save progress.
// appId: names what this course remembers in localStorage (the offer's
//   answer, a save to resume, the version saved).
// stop: the course's way to stop Linux before Remove, such as
//   () => runner.release(), so its runner knows Linux stopped.
// course: the course's own offline copy, for the offer: {missingBytes(),
//   save(), remove()}, each optional and each may return a promise, as
//   course-copy.mjs gives them. A save that rejects, or gives false, failed.
//   With whole: true, which needs missingBytes() and save(), the panel shows the lessons and the runtime
//   as one copy with one button, and says that the course is saved only when
//   both are. The runtime is saved first, and an older one goes only once the
//   lessons are saved too, so the lessons that are here always have theirs.
//   While missingBytes() fails or gives no number, saving is off and no offer
//   shows, because the size would be wrong.
// addons: false for a course whose lessons need no add-on: the panel then
//   does not name them.
// exportsWork: true when Settings has Export work, so that the line on what
//   clearing the site's data removes speaks of work that was not exported.
// labels: plain labels for the source files, by file name, the same as
//   mountCodeRunner's sources.labels.
// offerAfter: a selector, or a function returning an element, after which
//   built() and needSet() put their notice (the lesson's status line).
// frameMs: how long to wait for the frame to load; waitMs: how long to wait for each answer from the frame or the course;
//   countMs: how long the course's count of its own missing bytes may take in all,
//   on a slow device while Linux starts, before the panel says the size is unknown;
//   slowMs: for a check or a removal of all files;
//   checkMs: for the last look at the size after a click; stallMs: how long a
//   save may finish no file before the panel says so; askMs: the same before
//   the first file, when the browser may be asking about keeping data.
export function mountRuntimeOffline({runtime, label, bytes = null, report, archive = null, sources = '.runtime-sources', labels = {},
  dialog = '#app-status-dialog', after = '#course-status', control = '#app-status-open', text: custom = {},
  appId = 'course', stop = null, course = null, exportsWork = false, addons: showAddons = true, offerAfter = '[data-offline-offer-after]',
  storage = browserStorage(), online = () => globalThis.navigator?.onLine !== false,
  frameMs = 65_000, waitMs = 10_000, countMs = 60_000, slowMs = 300_000, checkMs = 3000, stallMs = 30_000, askMs = 5000, recountMs = 10_000, document: doc = globalThis.document} = {}) {
  const together = course?.whole === true, base = {...defaultRuntimeText, ...(together ? wholeCourseText : {})};
  const text = {...base, ...custom, saved: {...base.saved, ...custom.saved},
    status: {...defaultRuntimeText.status, ...custom.status}};
  const panel = doc.querySelector(dialog);
  if (!panel) throw new Error('App status is missing: mount it before the runtime section.');
  // The source items must sit under Save (RRC-8): no links, no section.
  const links = [...doc.querySelectorAll(sources + ' a[href]')];
  if (!links.length) throw new Error(`The runtime source links (${sources}) are missing: put the source block on the page ` +
    'before the runtime section.');
  const header = doc.querySelector(control);
  const section = doc.createElement('section');
  section.id = 'runtime-status';
  section.setAttribute('aria-labelledby', 'runtime-status-title');
  section.innerHTML = `<div class="runtime-heading"><h3 id="runtime-status-title">${escape(text.title)}</h3></div>
<div class="runtime-state"><span id="runtime-saved-icon" aria-hidden="true" hidden><svg viewBox="0 0 24 24" width="20" height="20"><path d="m5 12 4 4L19 6"/></svg></span>
<p><span id="runtime-offline-status" tabindex="-1"></span> <span id="runtime-size"></span>
<span id="runtime-sets-left"></span></p></div>
<p id="runtime-announcement" role="status"></p>
<progress id="runtime-progress-bar" aria-label="${escape(text.progressName)}" hidden></progress>
<p id="runtime-warning" class="runtime-warning" hidden></p>
<div id="runtime-keep-rows" hidden><p><label class="runtime-keep"><input type="checkbox" id="runtime-keep">
<span>${escape(text.keep)}</span></label></p><p id="runtime-kept"></p></div>
<p id="runtime-storage" hidden></p>
<p id="runtime-save-note" hidden></p>
<div class="status-actions runtime-look"><button id="runtime-look" type="button"></button></div>
<div class="status-actions"><button id="runtime-save" class="primary" type="button"
aria-describedby="runtime-size runtime-sets-left runtime-storage runtime-save-note">${escape(text.save)}</button>
<button id="runtime-pause" type="button" hidden>${escape(text.pause)}</button>
<button id="runtime-retry" type="button" hidden>${escape(text.retry)}</button></div>
<details id="runtime-sources-line" class="source-line"><summary>${escape(text.sources)}</summary>
<p id="runtime-name">${escape(label)}</p>
<ul id="runtime-sources" class="runtime-source-list"></ul></details>
<p id="runtime-persist" hidden>${escape(text.persist)}</p>
<div id="runtime-others" hidden><h4 id="runtime-others-title">${escape(text.othersTitle)}</h4>
<ul id="runtime-other-list" aria-labelledby="runtime-others-title"></ul></div>
<details id="runtime-sets" class="source-line" hidden><summary><span id="runtime-sets-title"></span>
<span id="runtime-sets-state"></span></summary>
<ul id="runtime-set-list" aria-labelledby="runtime-sets-title"></ul></details>
<p class="runtime-storage-note"><span id="runtime-clearing">${escape(typeof text.clearing === 'function' ? text.clearing(exportsWork) : text.clearing)}</span>
<span id="runtime-remove-shared" hidden>${escape(text.removeShared)}</span></p>
<div class="status-actions"><button id="runtime-verify" type="button">${escape(text.verify)}</button>
<button id="runtime-remove" type="button" aria-describedby="runtime-remove-shared">${escape(text.remove)}</button></div>
<div id="runtime-remove-confirmation" hidden><p id="runtime-remove-question"></p>
<button id="runtime-confirm-remove" type="button">${escape(text.confirmRemove)}</button>
<button id="runtime-cancel-remove" type="button">${escape(text.cancelRemove)}</button></div>`;
  const anchor = panel.querySelector(after);
  if (anchor) anchor.after(section); else panel.append(section);
  const $ = id => section.querySelector('#' + id);

  // The source items under Save, in one line that is closed until the learner
  // opens it. All of it is in the page while closed: the page's runtime block links in their
  // order, with the source files under the contract's line, then the offline
  // archive with its size and SHA-256 (RRC-8). A source file is a row of the
  // block's .source-files list, or any row that states a SHA-256.
  const list = $('runtime-sources');
  const files = doc.createElement('ul');
  files.id = 'runtime-source-files';
  files.setAttribute('aria-labelledby', 'runtime-source-files-title');
  const copied = [];
  for (const link of links) {
    const item = doc.createElement('li');
    const copy = doc.createElement('a');
    copy.href = link.href;
    copy.textContent = sourceText(link, labels);
    item.append(copy);
    const row = link.closest('li');
    if (row) item.append(doc.createTextNode(row.textContent.slice(link.textContent.length)));
    if (!row || !row.closest('.source-files') && !/\b[0-9a-f]{64}\b/i.test(row.textContent)) { copied.push(item); continue; }
    if (!files.parentNode) {
      const group = doc.createElement('li');
      const line = doc.createElement('p');
      line.id = 'runtime-source-files-title';
      line.textContent = text.sourceFiles;
      group.append(line, files);
      copied.push(group);
    }
    files.append(item);
  }
  if (archive) {
    const item = doc.createElement('li');
    item.innerHTML = `<a href="${escape(archive.url)}">${escape(text.archive)}</a>, ` +
      `${Number(archive.size).toLocaleString('en')} bytes. SHA-256 <code>${escape(archive.sha256)}</code>`;
    copied.push(item);
  }
  list.replaceChildren(...copied);

  // What this course remembers in the browser. Storage may be refused, as in
  // some private windows; the section then works without remembering.
  const key = name => `${appId}:runtime:${name}`;
  const recall = name => { try { return JSON.parse(storage?.getItem(key(name)) ?? 'null'); } catch { return null; } };
  const remember = (name, value) => {
    try { if (value === null) storage?.removeItem(key(name)); else storage?.setItem(key(name), JSON.stringify(value)); }
    catch { /* Not remembered: the offer may show again. */ }
  };

  // read: whether the files on this device were read ('reading', 'ok' or
  // 'failed'); site: whether the site says this version may be saved
  // ('reading', 'ok', 'unlisted', 'unreachable' or 'failed'). message: what
  // the last action said, until App status opens again. damaged: a start
  // refused the files; bad: a check found some missing or damaged. outdated:
  // trying again cannot help (an old runtime, or one that needs the storage
  // that is blocked). blocked: Linux works without that storage, and only
  // saving does not.
  const state = {read: 'reading', readError: null, outdated: false, blocked: false, site: 'reading', message: null, saved: 'none', busy: false,
    capabilities: capabilities(null), warning: null, damaged: false, bad: false, usage: null, version: null, base: null,
    persisted: null, saving: null, paused: null, again: [], free: null,
    // The bytes of the course's own lessons that are not here yet. null: not known.
    // counting: that count takes longer than waitMs, and the panel still waits for it.
    own: together ? null : 0, counting: false};
  const status = $('runtime-offline-status');
  const setHeader = value => { if (header) header.dataset.runtimeState = value; };
  // A failure of an action here, in plain words. An unknown one is not a
  // stopped Linux, which is what the frame's general message says.
  const plain = (error, otherwise = text.actionFailed) =>
    error?.code === 'not-hosted' && error.detail?.reachable === false ? text.siteUnreachable
      : error?.code && error.code !== 'failed' ? error.message : otherwise;
  // What a save of the core set, or of the add-ons named, downloads now, or
  // null when that is not known. Every offer, row and button states this, and
  // a save is sent only for a figure the learner saw. Damaged files count as
  // here in usage, so with any of them the figure is the whole of the save.
  function price(names = [], usage = state.usage) {
    const faulty = state.damaged || state.bad;
    if (state.read !== 'ok') return null;
    if (!state.capabilities.keep) {
      if (bytes === null || names.length) return null;
      return {args: {}, sets: 'all', bytes, missing: state.saved === 'complete' && !faulty ? 0 : bytes, withLinux: false,
        upTo: state.saved === 'partial'};
    }
    const plan = savePlan(usage, names);
    return plan && faulty ? {...plan, missing: plan.bytes, upTo: true} : plan;
  }
  // The add-ons of a save that was paused or stopped: finishing it saves them
  // too. The frame remembers them only once its notices are here.
  const unfinished = () => state.again.filter(name => state.usage?.sets.some(set => set.name === name));
  // A frame that reports no sizes, on a page that gives none: only the
  // course's author can put that right, so the learner gets no Try again.
  const unsized = () => state.read === 'ok' && !state.capabilities.keep && bytes === null;
  const sizeNote = () => unsized() ? text.sizeMissing : text.sizeUnknown;
  let warned = false;
  const savable = () => state.read === 'ok' && state.site === 'ok' && !state.warning && !state.blocked;
  // Turn a control off without losing the keyboard's place: a focused control
  // stays focusable and says it is off, until the focus leaves it.
  function setOff(control, off) {
    const focused = off && control === doc.activeElement;
    control.disabled = off && !focused;
    if (focused) control.setAttribute('aria-disabled', 'true'); else control.removeAttribute('aria-disabled');
  }
  section.addEventListener('click', event => {
    if (!event.target.closest('[aria-disabled="true"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  section.addEventListener('focusout', event => {
    if (event.target.getAttribute('aria-disabled') !== 'true') return;
    event.target.removeAttribute('aria-disabled');
    event.target.disabled = true;
  });
  const write = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  // The choices show once it is known which of them there are, so that none
  // moves under a finger. A slow site holds them up for two seconds at most.
  let settled = false, keepBox = false;
  section.dataset.settling = '';
  // Opening Settings downloads nothing (HC-29). What is here, what the site says
  // and how much is missing all need the runtime's frame, and so does a save:
  // the frame must be here before the click. So the frame opens with one more
  // button, and until then this part says only what the page knows by itself.
  // The line with the source items shows from the start.
  let asked = false;
  section.dataset.unasked = '';
  const look = $('runtime-look');
  function reveal(on) {
    asked = on;
    // The button goes, also when a save carries on by itself.
    if (on && look === doc.activeElement) status.focus();
    section.toggleAttribute('data-unasked', !on);
  }
  const keepRoom = on => {
    const line = $('runtime-save-note');
    line.style.minHeight = on ? line.offsetHeight + 'px' : '';
    line.style.marginBottom = on ? getComputedStyle(line).marginBottom : '';
  };
  // Nothing that can be tapped shows for a moment after that button, so that a
  // double click or a double tap on it does nothing else.
  let holdUntil = 0, held = null;
  // While the course's count of its lessons is slow, the part stays as it is in
  // its first seconds, and settles once the count ends.
  let settleAfterCount = false;
  const checkingNow = () => state.read === 'ok' && together && state.own === null && state.counting;
  const settle = () => {
    if (settled) return;
    if (checkingNow() && !state.busy) {
      settleAfterCount = true;
      return;
    }
    const left = holdUntil - Date.now();
    clearTimeout(held);
    if (left > 0) {
      held = setTimeout(() => { settle(); render(); }, left);
      return;
    }
    settled = true;
    delete section.dataset.settling;
  };
  // What a screen reader hears. The line on screen may change with every file,
  // so it is not a live region itself. This one is emptied after a while, so
  // that nobody reads the same words twice.
  const announcement = $('runtime-announcement');
  // Set here, not in the markup: a page's content security policy may refuse
  // style attributes, and the words would then show twice.
  Object.assign(announcement.style, {position: 'absolute', width: '1px', height: '1px', margin: '-1px', overflow: 'hidden',
    clipPath: 'inset(50%)', whiteSpace: 'nowrap'});
  let told = null, quiet = null;
  function tell(message) {
    if (message === told) return;
    told = message;
    announcement.textContent = message;
    clearTimeout(quiet);
    quiet = setTimeout(() => { announcement.textContent = ''; }, 10_000);
  }
  function render() {
    const active = section.contains(doc.activeElement) ? doc.activeElement : null;
    // The course's count of its lessons is slow, and its size is still to come:
    // the part shows what it shows while it reads the device, folded as then.
    const checking = checkingNow();
    const ready = state.read === 'ok' && !checking;
    if (checking && settled && !state.busy) {
      settled = false;
      section.dataset.settling = '';
      settleAfterCount = true;
    }
    if (state.busy || state.read === 'failed') settle();
    if (state.busy && !asked) reveal(true);
    // The runtime is here in full, and only the course's own lessons are not.
    const lessonsLeft = ready && together && state.saved === 'complete' && state.own !== 0;
    const saving = state.saving !== null, complete = ready && state.saved === 'complete' && !lessonsLeft && !saving &&
      // An add-on paused beside a saved core set still has its Resume.
      !(state.paused && unfinished().length);
    if (complete) state.paused = null;
    const was = !state.damaged && !state.bad && (complete || recall('saved')?.label === label && (!together || state.own === 0));
    const closed = state.blocked || storageBlocked();
    write(look, was || closed || state.warning ? text.look : text.lookSave);
    // A version with a warning cannot be saved, so the warning stands alone.
    write(status, !asked ? (closed ? text.cannotSave : was ? text.wasSaved : state.warning ? '' : state.damaged ? text.damaged
      : state.bad ? text.saved.partial : text.canSave)
      : state.message ?? (state.read === 'reading' || checking ? text.reading : !ready ? state.readError
      : state.blocked ? plainError('storage-blocked').message : state.paused ?? (state.damaged ? text.damaged : lessonsLeft ? text.lessonsLeft : text.saved[state.saved])));
    if (!saving && asked) tell(status.textContent);
    $('runtime-saved-icon').toggleAttribute('hidden', !complete || !asked);
    write($('runtime-save'), state.paused ? text.resume : lessonsLeft ? text.lessonsSave : state.saved === 'partial' ? text.repair : text.save);
    // One size for the lessons and the runtime.
    const runtimePlan = together && state.own === null ? null : price(unfinished());
    const planned = runtimePlan && together && !complete ? {...runtimePlan, bytes: runtimePlan.bytes + state.own, missing: runtimePlan.missing + state.own} : runtimePlan;
    const done = Boolean(planned) && complete && planned.missing === 0;
    // The frame refuses a save of a version the site does not host (save
    // rule 7), so Save is off unless the site says it is hosted.
    setOff($('runtime-save'), state.busy || !savable() || !planned || done);
    const left = showAddons && planned && planned.sets !== 'all' && state.usage?.sets.some(set => set.name !== 'core' && !planned.sets.includes(set.name));
    write($('runtime-size'), !planned || saving || state.blocked ? '' : lessonsLeft && runtimePlan.missing === 0 ? text.lessonsSize(state.own) : done ? text.savedSize(planned.bytes) : state.damaged || state.bad ? text.sizeRepair(planned.bytes)
      : planned.missing === 0 ? text.sizeNone : planned.upTo ? text.sizeUpTo(planned.missing)
        : planned.missing >= planned.bytes ? text.size(planned.bytes) : text.sizeMore(planned.missing));
    write($('runtime-sets-left'), left && !saving && !done && !state.blocked ? text.setsNotIncluded(planned.sets.length > 0) : '');
    const siteNote = {reading: text.siteReading, unreachable: text.siteUnreachable}[state.site] ?? text.siteUnread;
    const note = !ready || state.warning || state.blocked || complete || saving ? '' : !planned ? sizeNote() : state.site === 'ok' ? '' : siteNote;
    write($('runtime-save-note'), note);
    // Its room stays when "Checking…" goes, for the same reason.
    const noteLine = $('runtime-save-note');
    if (state.site === 'reading' && note) keepRoom(settled && panel.open);
    else if (note || state.site !== 'ok' || !panel.open || saving) keepRoom(false);
    noteLine.hidden = !note && !noteLine.style.minHeight;
    // Every failed reading can be tried again, and its words say so, except
    // where only an update of the course can help.
    $('runtime-retry').hidden = state.busy || state.outdated || !(state.read === 'failed' || Boolean(note) && !unsized() && state.site !== 'reading');
    // One main action at a time: Save, Pause or Try again. A complete copy
    // needs none, and a withdrawn or refused version has none.
    $('runtime-save').hidden = saving || complete || state.outdated || state.blocked || Boolean(state.warning) || !$('runtime-retry').hidden;
    $('runtime-pause').hidden = !state.saving?.stop;
    $('runtime-progress-bar').hidden = !saving;
    const kept = state.usage?.kept.files ?? 0, keptOnly = state.saved === 'none';
    $('runtime-remove').hidden = $('runtime-remove-shared').hidden = !ready || saving || state.blocked || keptOnly && kept === 0 && !(together && state.own === 0);
    // A check is of use only when something may be wrong with the files.
    $('runtime-verify').hidden = $('runtime-remove').hidden || !(state.damaged || state.bad || state.saved === 'partial');
    // Space is worth a line only when it is short, or a save will not fit.
    const needs = planned && !done ? planned.missing : 0, fits = state.free === null || state.free >= needs;
    write($('runtime-storage'), state.free === null || fits && state.free >= needs + 500_000_000 ? '' : text.storage(state.free, fits));
    $('runtime-storage').hidden = saving || state.blocked || !$('runtime-storage').textContent;
    write($('runtime-verify'), keptOnly ? text.verifyKept : text.verify);
    write($('runtime-remove'), keptOnly ? text.removeKept : text.remove);
    write($('runtime-remove-question'), (keptOnly ? text.removeKeptQuestion : text.removeQuestion)() +
      (course?.remove && text.removeCourse ? ' ' + text.removeCourse : ''));
    setOff($('runtime-verify'), state.busy);
    setOff($('runtime-remove'), state.busy);
    // Files are kept without a question. The box shows only to a learner who
    // turned that off before, and stays until Settings closes.
    const keeping = state.capabilities.keep && state.usage && !state.blocked;
    if (keeping && !state.usage.keep) keepBox = true;
    $('runtime-keep-rows').hidden = !keeping;
    $('runtime-keep').closest('p').hidden = !keepBox;
    if (keeping) {
      $('runtime-keep').checked = state.usage.keep;
      setOff($('runtime-keep'), state.busy);
      // A complete copy already states this size, in the line above.
      const same = done && megabytes(state.usage.kept.bytes) === megabytes(planned.bytes);
      write($('runtime-kept'), [kept && !same ? (keptOnly ? text.kept : text.onDevice)(state.usage.kept.bytes) : '',
        state.usage.keep ? '' : text.keepOff].filter(Boolean).join(' '));
      $('runtime-kept').hidden = !$('runtime-kept').textContent;
    }
    $('runtime-persist').hidden = state.persisted !== false || keptOnly;
    // The add-ons' closed line. A save also carries on every add-on asked for
    // before (savePlan), so all of those count as being saved.
    const addons = state.usage?.sets.filter(set => set.name !== 'core') ?? [];
    const whole = set => set.saved && !state.damaged && !state.bad;
    const under = set => saving && !whole(set) && (state.saving.sets === 'all' || state.saving.sets.includes(set.name));
    const short = sets => sets.map(set => shortTitle(set.title));
    write($('runtime-sets-title'), addons.length ? text.setsLine(short(addons)) : '');
    write($('runtime-sets-state'), text.setsState(short(addons.filter(under)), short(addons.filter(whole))));
    for (const button of section.querySelectorAll('[data-set-save]')) {
      setOff(button, state.busy || !savable() || !price([button.dataset.setSave]));
    }
    for (const button of section.querySelectorAll('[data-other-remove]')) setOff(button, state.busy);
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
    setHeader(state.busy ? 'busy' : complete ? 'saved' : state.paused ? 'paused' : 'none');
    if (active && active !== status && active.closest('[hidden]')) {
      const other = {'runtime-save': 'runtime-pause', 'runtime-pause': 'runtime-save'}[active.id];
      const next = other && $(other);
      (next && !next.hidden && !next.disabled ? next : status).focus();
    }
  }
  // The add-on rows and other versions' rows, rebuilt when what they say
  // changes, with the focus kept in the row it was in.
  let drawn = null;
  function renderUsage() {
    const usage = state.usage;
    const addons = (usage?.sets.filter(set => set.name !== 'core') ?? []).map(set => {
      const plan = price([set.name]);
      return {name: set.name, title: set.title, saved: set.saved && !state.damaged && !state.bad,
        size: plan ? text.setSize(plan.missing, plan) : text.setUnknown};
    });
    // An older version that is only kept goes by itself (tidy). One that the
    // learner saved stays, and shows here, until the learner saves the new one.
    const others = usage && state.base ? usage.others.filter(other => sameRuntime(state.base, other.base) &&
      (other.asked || recall('saved')?.version === other.version)) : [];
    const view = JSON.stringify([addons, others, state.blocked]);
    if (view === drawn) return render();
    drawn = view;
    const active = section.contains(doc.activeElement) ? doc.activeElement : null;
    $('runtime-sets').hidden = !showAddons || !addons.length || state.blocked;
    $('runtime-set-list').replaceChildren(...addons.map(set => {
      const item = doc.createElement('li');
      item.dataset.set = set.name;
      item.tabIndex = -1;
      item.append(doc.createTextNode(text.setRow(shortTitle(set.title), set.saved ? text.setSaved : set.size + ' ')));
      const actions = doc.createElement('div');
      actions.className = 'runtime-offer-actions';
      if (!set.saved) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.dataset.setSave = set.name;
        button.textContent = text.setButton;
        button.setAttribute('aria-label', text.setSave(set.title));
        button.addEventListener('click', () => runSave([set.name]));
        actions.append(button);
      }
      // The runtime's source items cover every add-on. They are in this panel,
      // so the link opens them here; in a new tab it goes to the page's block.
      const source = doc.createElement('a');
      source.href = '#source-and-licences';
      source.textContent = text.sources;
      source.addEventListener('click', event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const line = $('runtime-sources-line');
        line.open = true;
        line.scrollIntoView({block: 'start'});
        line.querySelector('summary').focus({preventScroll: true});
      });
      actions.append(source);
      item.append(actions);
      return item;
    }));
    $('runtime-others').hidden = !others.length;
    $('runtime-other-list').replaceChildren(...others.map(other => {
      const item = doc.createElement('li');
      const line = doc.createElement('span');
      line.textContent = text.other(other.version, other.bytes, other.files) + ' ';
      // This version's own source and notices: the line by Save covers the
      // version the course uses now, not this one.
      const sources = doc.createElement('div');
      sources.className = 'runtime-other-links';
      for (const [href, words] of [[other.release, text.otherRelease], [other.notices, text.otherNotices]]) {
        if (!href) continue;
        const link = doc.createElement('a');
        link.href = href;
        link.textContent = words(other.version);
        sources.append(link);
      }
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.otherRemove = other.version;
      button.textContent = text.otherRemove(other.version);
      const confirm = doc.createElement('div');
      confirm.hidden = true;
      confirm.innerHTML = `<p>${escape(text.otherQuestion(other.version))}</p>` +
        `<button type="button" data-confirm>${escape(text.confirmRemove)}</button> ` +
        `<button type="button" data-cancel>${escape(text.cancelRemove)}</button>`;
      button.addEventListener('click', () => { confirm.hidden = false; confirm.querySelector('[data-confirm]').focus(); });
      confirm.querySelector('[data-cancel]').addEventListener('click', () => { confirm.hidden = true; button.focus(); });
      confirm.querySelector('[data-confirm]').addEventListener('click', () => {
        status.focus();
        confirm.hidden = true;
        removeOther(other.version);
      });
      item.append(line, sources, button, confirm);
      return item;
    }));
    if (active && !active.isConnected) {
      const name = active.dataset.setSave ?? active.dataset.set;
      const row = name && section.querySelector(`[data-set="${name}"]`);
      (row ? row.querySelector('button') ?? row : status).focus();
    }
    render();
  }
  // A start refused as damaged marks the saved copy incomplete until a save
  // completes (openRuntimeFrame's damaged and its damaged event).
  const known = new WeakSet();
  const shown = saved => saved === 'complete' && (state.damaged || state.bad) ? 'partial' : saved;
  let latest = null;  // the frame that frame() gave last
  function attend(opened) {
    if (known.has(opened)) return;
    known.add(opened);
    opened.onEvent?.(event => {
      if (event?.event === 'site' && !asked) {
        learn();
        render();
      }
      if (event?.event !== 'damaged') return;
      state.damaged = true;
      state.saved = shown(state.saved);
      if (!state.busy) renderUsage();
    });
  }
  // What a start on this page found out about the files and the version, from
  // the frame that is here already. It asks nothing.
  function learn() {
    const opened = openedRuntimeFrame(doc);
    if (!opened) return;
    attend(opened);
    state.damaged = opened.damaged === true;
    state.saved = shown(state.saved);
    if (opened.entry) state.warning = describeStatus(opened.entry, text.status);
  }
  async function frame() {
    const opened = await within((async () => {
      const made = await (typeof runtime === 'function' ? runtime() : runtime);
      await (made.retry?.() ?? made.ready);
      return made;
    })(), frameMs);
    attend(opened);
    state.damaged = opened.damaged === true;
    return latest = opened;
  }
  const ask = (opened, cmd, args = {}, ms = waitMs) => within(opened.call(cmd, args), ms);
  async function storageLine(opened) {
    const estimate = await ask(opened, 'estimate').catch(() => null);
    state.free = estimate?.quota ? Math.max(0, estimate.quota - (estimate.usage ?? 0)) : null;
    if (typeof estimate?.persisted === 'boolean') state.persisted = estimate.persisted;
  }
  // What is on this device: hello, then usage from a frame that keeps as you
  // go. Neither needs status.json, which may never answer. An unread usage is
  // forgotten, so no size is shown from an earlier one.
  async function readDevice(opened) {
    const hello = await ask(opened, 'hello');
    state.capabilities = capabilities(hello);
    state.blocked = hello?.storage === 'blocked';
    state.version = typeof hello?.version === 'string' ? hello.version : null;
    state.base = typeof hello?.base === 'string' ? hello.base : null;
    let saved = ['none', 'partial', 'complete'].includes(hello?.saved) ? hello.saved : 'none';
    let usage = null;
    if (state.capabilities.keep) {
      usage = readUsage(await ask(opened, 'usage').catch(() => null));
      if (usage) {
        saved = usage.saved;
        for (const other of usage.others) {
          other.bytes ??= await within(otherSize(other), waitMs).catch(() => null);
          other.asked = await within(savedCopy(other.base), waitMs).catch(() => true);
          other.notices = await within(otherNotices(other), waitMs).catch(() => null);
          other.release = otherRelease(links.map(link => link.href), state.base, other.version);
        }
        opened.setTitles = Object.fromEntries(usage.sets.map(set => [set.name, set.title]));
      }
    }
    state.usage = usage;
    state.saved = shown(saved);
    state.read = 'ok';
    if (unsized() && !warned) {
      warned = true;
      console.warn('mountRuntimeOffline: this runtime version reports no sizes, so saving is off. ' +
        'Pass bytes, the sum of the sizes in its offline-manifest.json.');
    }
  }
  function unread(message) {
    state.read = 'failed';
    state.usage = null;
    state.readError = message;
  }
  const reread = opened => readDevice(opened).catch(() => unread(text.unread));
  const once = work => { let going = null; return () => going ??= work().finally(() => { going = null; }); };
  const readFiles = once(async () => {
    try {
      const own = readOwn();
      await readDevice(await frame());
      await own;
    } catch (error) {
      // The runtime's own words for an unknown failure speak of a Linux that
      // stopped. Here none was started: only the reading failed.
      const known = error?.code && !['failed', 'no-answer', 'frame-load'].includes(error.code);
      // hello itself failed, so there is nobody else to ask.
      const cause = await blockedError(error, {call: async () => { throw error; }});
      state.outdated = ['start-blocked', 'outdated'].includes(cause?.code);
      unread(known || cause !== error ? cause.message
        : !error?.code || error.code === 'frame-load' ? plainError('frame-load').message : text.unread);
    }
    renderUsage();
  });
  const readSite = once(async () => {
    const site = await frame().then(opened => ask(opened, 'status')).catch(() => null);
    const entry = site?.entry ?? null;
    // A warning read earlier stands until the site says otherwise.
    if (entry) state.warning = describeStatus(entry, text.status);
    if (site && entry && !state.warning && toSave()) await prepare();
    state.site = !site ? 'failed' : entry ? 'ok' : site.reachable === false ? 'unreachable' : 'unlisted';
    render();
  });
  // opening: App status has just opened. What was known at the last visit may
  // have grown, as with files kept since, so the choices wait again until the
  // device is read. The site's answer from before stands until it says otherwise.
  async function refresh({opening = false} = {}) {
    if (state.busy) return;
    const known = state.read === 'ok' && state.site === 'ok';
    if (opening) {
      settled = false;
      section.dataset.settling = '';
    }
    let slow = known ? setTimeout(() => { settle(); render(); }, 2000) : null;
    state.message = null;
    if (state.read === 'failed') state.read = 'reading';
    if (state.site !== 'ok') state.site = 'reading';
    keepRoom(false);
    render();
    await readFiles();
    if (state.read !== 'ok') return clearTimeout(slow);
    await storageLine(await frame());
    if (known) settle();
    render();
    clearTimeout(slow);
    slow = setTimeout(() => { settle(); render(); }, 2000);
    await readSite();
    clearTimeout(slow);
    settle();
  }
  // One action at a time: work(opened) gives the message to show.
  async function act(work) {
    if (state.busy) return;
    state.busy = true;
    state.message = null;
    render();
    try {
      const opened = await frame();
      state.message = await work(opened);
      await storageLine(opened);
    } catch (error) {
      state.message = plain(error);
    }
    state.busy = false;
    renderUsage();
  }

  // One save of a version at a time across this site's tabs, where the
  // browser has locks, so two tabs never download the same files twice.
  // Gives a function that lets go, or null when another tab holds it. What
  // that function returns settles once the lock is really free.
  function claimSave() {
    const locks = globalThis.navigator?.locks;
    if (!locks || !state.base) return Promise.resolve(() => {});
    return new Promise(resolve => {
      const freed = locks.request('lab-runtime-save ' + state.base, {ifAvailable: true}, held =>
        held ? new Promise(release => resolve(() => { release(); return freed; })) : resolve(null)).catch(() => resolve(() => {}));
    });
  }
  // Settles once this tab's own resume() has let go of that lock, so a click on
  // Save meanwhile waits for it and does not take it for another tab's save.
  let looked = Promise.resolve();
  // The frame that a save runs in, so that Pause can end it while Linux goes
  // on in the other one (runtime-frame.mjs, another()). It is opened before
  // the click, because the runtime saves only just after one, and a frame made
  // later has not seen it. Without it a save runs in the first frame, and Pause
  // puts a new frame in its place, unless Linux was started there.
  let saver = null;
  // Whether there is anything left to save, an add-on included.
  const toSave = () => !state.blocked && (state.saved !== 'complete' || Boolean(state.usage?.sets.some(set => !set.saved)));
  // The worker of v0.2.0-rc.2 keeps the files of a frame that opens after the
  // first one, and fetches every notice and licence file before it does: 7 MB
  // in 260 files. Opening Settings downloads nothing (HC-29), so while nothing
  // is kept the save has no frame of its own. A later version says what it can
  // do (hello.features), and its worker does not do this.
  const costly = () => state.capabilities.keep && !state.capabilities.features && state.usage?.keep && state.usage.kept.files === 0;
  async function prepare({needed = false} = {}) {
    const opened = await frame().catch(() => null);
    if (!opened?.another || !saver && !needed && costly()) return;
    if (!saver) {
      const made = saver = opened.another();
      made.ready.catch(() => { if (saver === made) { made.close(); saver = null; } });
    }
    await within(saver.ready, 3000).catch(() => {});
  }
  // Save the core set and the add-ons named, for a figure the learner saw.
  // agreed: price() as it was shown. resume: the save is one the learner
  // started earlier and no click is needed. onStart: called once the save is
  // really sent. onStall: called with a message when no file finishes.
  // Gives {started, complete, changed, message, result}. changed: there is
  // more to download than agreed, so nothing was sent.
  // With a course option the lessons follow, once the runtime is here in full.
  // lessons: whether they are saved, or null when there was nothing to try.
  async function runSave(names = [], options = {}) {
    if (state.busy) return {started: false, complete: false, changed: false, message: text.saveBusy, result: null, lessons: null};
    const here = !names.length && state.read === 'ok' && state.saved === 'complete' && price()?.missing === 0;
    const outcome = {lessons: null, ...await saveRuntime(names, options)};
    if (!outcome.complete) return outcome;
    if (course?.save && (together ? state.own !== 0 : options.lessons)) {
      // The runtime may be here from another course, or from before. The lessons' copy goes by this note.
      if (together) remember('saved', {version: state.version, label});
      if (here) options.onStart?.();
      outcome.started = true;
      state.busy = true;
      state.message = together ? text.lessonsSaving : text.courseSaving;
      options.onStall?.(state.message);
      render();
      let moved = false;  // whether the course changed after this page was opened
      outcome.lessons = await Promise.resolve().then(() => course.save()).then(value => value !== false, error => { moved = error?.code === 'changed'; return false; });
      ownChanged();
      if (outcome.lessons && together) state.own = 0;
      state.busy = false;
      if (together) outcome.message = outcome.lessons ? text.savedAll : moved ? text.lessonsChanged : text.lessonsFailed;
      else outcome.message = outcome.lessons ? text.courseSaved : outcome.message + ' ' + text.courseFailed;
      state.message = outcome.message;
      renderUsage();
    }
    if (outcome.lessons !== false) await tidy({replaced: true}).catch(() => []);
    return outcome;
  }
  async function saveRuntime(names = [], {agreed = price(names), resume = false, onStart, onStall} = {}) {
    const outcome = {started: false, complete: false, changed: false, message: null, result: null};
    if (state.busy) return {...outcome, message: text.saveBusy};
    // Nothing to save: a complete copy is never fetched or checked again here.
    if (!names.length && state.read === 'ok' && state.saved === 'complete' && price()?.missing === 0) {
      return {...outcome, complete: true, message: text.saved.complete};
    }
    if (!agreed || !savable()) {
      outcome.message = state.warning ? state.warning.text + ' ' + text.status.noSave
        : state.blocked ? plainError('storage-blocked').message
        : !agreed ? sizeNote() : state.site === 'unreachable' ? text.siteUnreachable : text.siteUnread;
      return outcome;
    }
    const bar = $('runtime-progress-bar'), own = saver?.isReady ? saver : null;
    // The first frame, when the save runs there. Known before the first render, so
    // that Pause is there at once and takes the focus from Save.
    let only = !own && latest?.another ? latest : null;
    // done: files that are here and checked. reported: what the frame says,
    // which also counts the files it could not fetch. lost: the difference.
    const saving = {done: 0, total: 0, reported: 0, lost: 0, paused: false, stalled: false, bytes: agreed.bytes, sets: agreed.sets,
      // What Pause does, or null while it can do nothing. Linux in the first
      // frame must go on, also when it was started after this save.
      get stop() {
        if (own) return () => { saving.paused = true; if (saver === own) saver = null; own.close(); };
        return only && !only.inUse ? () => { saving.paused = true; only.retry({force: true}).catch(() => {}); } : null;
      }};
    state.busy = true;
    state.saving = saving;
    state.paused = null;
    state.message = text.saveStarting;
    bar.removeAttribute('value');
    render();
    tell(state.message);
    const announce = progressAnnouncer();
    let stall = null, release = null, recount = null, sent = false;
    const watch = () => {
      clearTimeout(stall);
      if (!online()) return;
      // Before the first file the browser may be waiting for the learner, unless
      // it has already agreed to keep this site's data.
      const asking = !saving.total && state.persisted !== true;
      stall = setTimeout(() => {
        saving.stalled = true;
        state.message = asking ? text.savingAsking(saving.bytes) : text.savingStalled(saving.done, saving.total, saving.bytes);
        render();
        tell(state.message);
        onStall?.(asking ? text.saveAsking : text.saveStalled);
      }, asking ? askMs : stallMs);
    };
    // The browser says when the connection goes and comes back.
    const view = doc.defaultView;
    const connection = () => {
      if (!sent || saving.paused) return;
      saving.stalled = false;
      state.message = (online() ? text.saving : text.savingOffline)(saving.done, saving.total, saving.bytes);
      write(status, state.message);
      tell(state.message);
      onStall?.(online() ? text.offerSaving : state.message);
      watch();
    };
    // Files that failed while the browser says it is online show up as a count
    // above what is on the device. The frame fetches six files at a time.
    const checkCount = async opened => {
      const usage = await ask(opened, 'usage').catch(() => null);
      const sets = usage?.sets && Object.entries(usage.sets).filter(([name]) => name === 'core' || saving.sets === 'all' || saving.sets.includes(name));
      const here = sets?.reduce((sum, [, set]) => sum + (set?.kept?.files ?? NaN), 0);
      if (saving.reported - here > 6) saving.lost = Math.max(saving.lost, saving.reported - here);
    };
    for (const name of ['online', 'offline']) view?.addEventListener(name, connection);
    try {
      const opened = await frame();
      if (!own && opened.another) only = opened;
      await looked;
      release = await claimSave();
      if (!release) {
        outcome.message = text.saveElsewhere;
        return outcome;
      }
      let now = agreed;
      if (state.capabilities.keep) {
        // Look once more: files may have gone since the figure was shown. If
        // that cannot be read, go on only when all of it was agreed to.
        const usage = readUsage(await ask(opened, 'usage', {}, checkMs).catch(() => null));
        if (saving.paused) throw plainError('stopped');
        if (usage) {
          state.usage = usage;
          now = price(names);
        }
        if (usage ? !now || roundMegabytes(now.missing) > roundMegabytes(agreed.missing) : agreed.missing < agreed.bytes) {
          outcome.changed = Boolean(usage);
          outcome.message = usage ? text.sizeChanged : text.sizeUnknown;
          return outcome;
        }
        remember('saving', {version: state.version, sets: now.sets, bytes: now.missing});
      }
      if (saving.paused) throw plainError('stopped');
      // A save carried on without a click names no add-ons. The frame would take
      // any click on the page at that moment as a new request for every file, so
      // there clicks do not count until this save ends. Without that, not now:
      // the yes stays for the next visit.
      if (resume && !own?.ignoreClicks(true)) return outcome;
      outcome.started = true;
      saving.bytes = now.bytes;
      sent = true;
      if (names.length) state.again = names;
      onStart?.();
      watch();
      if (state.capabilities.keep) recount = setInterval(() => checkCount(opened), recountMs);
      if (!online()) connection();
      // One count: the line and the bar show the same report.
      const send = args => (own ?? opened).call('save', args, (done, total) => {
        if (saving.paused) return;
        if (!online()) saving.lost += done - saving.reported;
        saving.reported = done;
        $('runtime-pause').hidden = !saving.stop;
        const here = Math.max(saving.done, done - saving.lost), more = here > saving.done;
        Object.assign(saving, {done: here, total});
        bar.max = total;
        bar.value = here;
        // A file that failed is no progress: what the line says stands.
        if (!more) return;
        watch();
        const {stalled} = saving;
        saving.stalled = false;
        if (stalled) onStall?.(text.offerSaving);
        state.message = text.saving(here, total, now.bytes);
        write(status, state.message);
        if (announce(here, total) || stalled) tell(state.message);
      });
      const result = outcome.result = await send(resume ? {resume: true} : now.args);
      clearTimeout(stall);
      if (typeof result?.persisted === 'boolean') state.persisted = result.persisted;
      outcome.message = saveSummary(result, text);
      if (result?.complete) {
        // The frame checked every file; another tab may have removed them
        // since, so only what is here now is called saved.
        opened.damaged = state.damaged = state.bad = false;
        state.again = [];
        remember('saving', null);
        try {
          await readDevice(opened);
          outcome.complete = state.saved === 'complete';
          if (outcome.complete) remember('saved', {version: state.version, label});
          else outcome.message = state.saved === 'none' ? text.saveGone : text.saved.partial;
        } catch {
          unread(text.unread);
          outcome.message = text.saveUnread;
        }
      } else await reread(opened);
      await storageLine(opened);
    } catch (error) {
      if (saving.paused) {
        // The learner's Pause also ends the yes, so no later visit carries on
        // by itself. Resume is a new one.
        state.paused = outcome.message = text.paused(saving.done, saving.total);
        remember('saving', null);
        await prepare();
      } else outcome.message = plain(error, text.saveFailed);
      // Refused before anything was sent for: there is nothing to carry on.
      if (['needs-user-action', 'not-hosted'].includes(error?.code)) {
        outcome.started = false;
        if (!resume) remember('saving', null);
      }
      await frame().then(reread).catch(() => {});
    } finally {
      clearTimeout(stall);
      clearInterval(recount);
      for (const name of ['online', 'offline']) view?.removeEventListener(name, connection);
      if (resume) own?.ignoreClicks(false);
      release?.();
      state.busy = false;
      state.saving = null;
      state.message = state.paused ? null : outcome.message;
      renderUsage();
    }
    return outcome;
  }
  const verify = () => act(async opened => {
    const keptOnly = state.saved === 'none';
    const result = await ask(opened, 'verify', {}, slowMs);
    if (typeof result?.complete !== 'boolean') return text.verifyNothing;
    state.bad = !result.complete;
    state.saved = shown(state.saved);
    const missing = result.missing?.length ?? 0, damaged = result.damaged?.length ?? 0;
    if (keptOnly) return result.complete ? text.verifiedKept : text.verifyKeptFailed(damaged);
    return result.complete ? text.verified : text.verifyFailed(missing, damaged);
  });
  // Stop Linux before removing its files: a running Linux would keep the files
  // it reads next again (owner decision; runtime-linux offline/README.md).
  async function stopLinux(opened) {
    try { await within(Promise.resolve(stop?.()), waitMs); } catch { /* The frame's stop below still runs. */ }
    await ask(opened, 'stop').catch(() => {});
  }
  const remove = () => act(async opened => {
    const keptOnly = state.saved === 'none';
    await stopLinux(opened);
    await ask(opened, 'remove', {}, slowMs);
    opened.damaged = state.damaged = state.bad = false;
    state.paused = null;
    state.again = [];
    remember('saving', null);
    remember('saved', null);
    let message = keptOnly ? text.removedKept : text.removed;
    try { await within(Promise.resolve(course?.remove?.()), slowMs); }
    catch { message += ' ' + text.removedCourseFailed; }
    // What was counted before is no longer so.
    ownChanged();
    if (together) state.own = null;
    await reread(opened);
    await readOwn();
    return message;
  });
  const removeOther = version => act(async opened => {
    await ask(opened, 'remove', {version}, slowMs);
    await reread(opened);
    return text.otherRemoved(version);
  });
  // Remove what a course's move to a newer version of the runtime left on this
  // device. Not a copy that the learner saved, nor a version that any course on
  // this site saved or is saving, nor a newer one. replaced: the learner has
  // just saved this version, so an older saved copy goes too, unless a course
  // still counts on it. The runtime itself removes files only after
  // a click, so this uses the browser's storage. A course calls it when a
  // program has run, so the new version is known to work here; built() and a
  // complete save call it too. Gives the versions removed.
  async function tidy({replaced = false} = {}) {
    const usage = await current();
    if (!usage || state.busy || !state.base || !state.version) return [];
    const wanted = savedVersions(storage);
    if (!wanted) return [];
    const gone = [];
    for (const {version, base} of usage.others) {
      if (!sameRuntime(state.base, base) || !olderVersion(version, state.version) || wanted.has(version)) continue;
      if (!replaced && await savedCopy(base)) continue;
      if (await caches.delete('runtime ' + base).catch(() => false)) gone.push(version);
    }
    if (gone.length && !state.busy) {
      usage.others = usage.others.filter(other => !gone.includes(other.version));
      renderUsage();
    }
    return gone;
  }
  const setKeep = on => {
    if (state.busy) return;
    // Show the learner's choice while the frame records it; reread then
    // shows the frame's own setting, also after a refusal.
    if (state.usage) state.usage.keep = on;
    return act(async opened => {
      try { await ask(opened, 'keep', {on}); } finally { await reread(opened); }
      return null;
    });
  };

  // The offers in the lesson: a notice after the lesson's status line, which
  // takes no focus and blocks nothing (offline design, "The offer"). One at
  // a time. Each carries a Source and licences link (RRC-15, OU-15). A
  // screen reader hears an offer from this line, which was on the page before.
  const announcer = doc.createElement('p');
  announcer.setAttribute('role', 'status');
  announcer.dataset.runtimeAnnouncer = '';
  Object.assign(announcer.style, {position: 'absolute', width: '1px', height: '1px', margin: '-1px', padding: '0',
    overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', border: '0'});
  doc.body.append(announcer);
  let hush = null;
  function speak(message) {
    announcer.textContent = message;
    clearTimeout(hush);
    hush = setTimeout(() => { announcer.textContent = ''; }, 10_000);
  }
  let notice = null, missingNote = null;
  const placeOf = where => typeof where === 'function' ? where() : typeof where === 'string' ? doc.querySelector(where) : where;
  function addNotice(where) {
    const target = placeOf(where);
    if (!target?.isConnected) return null;
    const box = doc.createElement('div');
    box.className = 'runtime-offer';
    target.after(box);
    return box;
  }
  // Whether an offer is on the page and unanswered, or its save still runs.
  const offering = () => Boolean(notice?.isConnected) && notice.dataset.state !== 'done';
  // Show an offer. quote(): {lines, label, plan} as things are now, or null.
  // names: the add-ons; own: the course's own missing bytes, or null when the
  // offer is for Linux alone. accept(): the save was sent; decline(): Not now.
  function offerNotice(where, {quote, names = [], own = null, accept, decline}) {
    if (offering()) return false;
    let current = quote();
    if (!current) return false;
    // An answered notice makes way, unless the learner is reading it.
    if (notice?.isConnected && !notice.contains(doc.activeElement)) notice.remove();
    const box = addNotice(where);
    if (!box) return false;
    notice = box;
    const say = message => {
      box.innerHTML = '<p role="status" tabindex="-1"></p>';
      box.firstChild.textContent = message;
      box.firstChild.focus();
      return box.firstChild;
    };
    function fill(message) {
      box.dataset.state = 'open';
      box.innerHTML = current.lines.map(line => `<p>${escape(line)}</p>`).join('') +
        '<p role="status" data-offer-note></p>' +
        `<div class="runtime-offer-actions"><button type="button" class="primary" data-offer-save>${escape(current.label)}</button>` +
        `<button type="button" data-offer-later>${escape(text.offerLater)}</button>` +
        `<a href="#source-and-licences" data-source-link>${escape(text.sources)}</a></div>`;
      const note = box.querySelector('[data-offer-note]');
      if (message) {
        note.textContent = message;
        box.querySelector('[data-offer-save]').focus();
      }
      box.querySelector('[data-offer-save]').addEventListener('click', async () => {
        if (!online()) { note.textContent = text.offerOffline; return; }
        if (state.busy) { note.textContent = text.saveBusy; return; }
        box.dataset.state = 'busy';
        const line = say(text.offerSaving);
        const outcome = await saveBoth(names, current.plan, own, accept, value => { line.textContent = value; });
        if (outcome.changed) {
          const fresh = quote();
          if (fresh) {
            current = fresh;
            return fill(outcome.message);
          }
        }
        box.dataset.state = 'done';
        line.textContent = outcome.message;
      });
      box.querySelector('[data-offer-later]').addEventListener('click', () => {
        decline();
        box.dataset.state = 'done';
        say(text.offerDeclined);
      });
      box.querySelector('[data-source-link]').addEventListener('click', event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openSourceBlock(doc);
      });
    }
    fill('');
    speak(current.lines.join(' '));
    return true;
  }
  // The runtime's save and the course's own part, from one yes. show: puts
  // progress in the notice. Saved is said only of what is saved.
  async function saveBoth(names, agreed, own, accept, show) {
    const outcome = await runSave(names, {agreed, onStart: accept, onStall: show, lessons: own !== null});
    if (outcome.lessons === false) remember('offer', null);
    return outcome;
  }
  // What is on this device now: hello once, usage each time (it grows as
  // Linux runs), or null when it could not be read. Never waits for the site.
  async function current() {
    if (!state.busy) await readFiles();
    return state.read === 'ok' ? state.usage : null;
  }
  // The course's own count, for the panel: this waits for it up to waitMs,
  // and a later answer shows when it comes.
  function readOwn() {
    if (!together) return Promise.resolve();
    const known = ownMissing();
    let timer;
    return Promise.race([known, new Promise(resolve => { timer = setTimeout(resolve, waitMs); })]).finally(() => clearTimeout(timer));
  }
  // Whether the site says this version may be saved.
  async function hosted() {
    if (state.site !== 'ok') await readSite(); else if (toSave()) await prepare();
    return savable();
  }
  // The course's own bytes still missing, or null when that is not known.
  // One count runs at a time, and all who ask share it (shared#138): opening
  // Settings asks twice. A count may look up every file of the course, and on
  // a slow device, while Linux starts, that can take longer than waitMs. The
  // part then goes on saying that it checks, and waits for the same count, up
  // to countMs in all. A count that fails after waitMs is tried once more, in
  // the time that is left. One that is still running after countMs goes on, and
  // the next count waits for it rather than start another beside it.
  // A count that began before the lessons were saved or removed is not used.
  let ownTurn = 0, asking = null;  // asking: the course's count running now, {turn, answer}
  const ownChanged = () => { ownTurn++; };
  function missing() {
    if (!asking) {
      const now = asking = {turn: ownTurn, answer: Promise.resolve().then(() => course.missingBytes())};
      now.answer.then(() => {}, () => {}).then(() => { if (asking === now) asking = null; });
    }
    return asking;
  }
  // The count's answer, {value} or {error}, or null when ms pass first.
  async function by(answer, ms) {
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, ms), null); });
    try { return await Promise.race([answer.then(value => ({value}), error => ({error: error ?? true})), late]); }
    finally { clearTimeout(timer); }
  }
  const counted = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : null;
  const countOwn = once(async () => {
    const end = Date.now() + countMs, slow = setTimeout(() => { state.counting = true; render(); }, waitMs);
    let value = null, run = null;
    try {
      for (let tried = false; ;) {
        run = missing();
        const result = await by(run.answer, end - Date.now());
        if (!result) break;
        if (asking === run) asking = null;
        // The lessons were saved or removed meanwhile: count again.
        if (run.turn !== ownTurn) continue;
        if (!result.error) { value = counted(result.value); break; }
        if (tried || !state.counting || !online()) break;
        tried = true;
      }
    } finally {
      clearTimeout(slow);
      state.counting = false;
      // Not over what a save or a removal since has said.
      if (together && run?.turn === ownTurn) state.own = value;
      if (settleAfterCount) { settleAfterCount = false; settle(); }
      render();
    }
    return value;
  });
  async function ownMissing() {
    if (!course?.missingBytes) return 0;
    return countOwn();
  }
  // After the learner's first successful build: offer the rest (OU-15,
  // OU-16), or, when the course pins a new version and the learner saved an
  // earlier one, offer the update (OU-19). An offer the learner did not answer
  // shows again after a later successful build; an answered one does not.
  // Nothing is downloaded until the learner says yes. Returns whether it
  // showed one.
  async function built({after: where = offerAfter} = {}) {
    await tidy().catch(() => []);
    if (offering() || !online()) return false;
    const usage = await current();
    if (!usage || state.busy || !await hosted()) return false;
    const own = await ownMissing();
    if (own === null || state.busy) return false;
    const missing = () => { const plan = price(); return plan && {plan, bytes: plan.missing + own}; };
    if (!(missing()?.bytes > 0)) return false;
    const earlier = recall('saved');
    const updated = 'update-offered:' + state.version;
    if (earlier && earlier.version !== state.version && state.saved === 'none' && !recall(updated)) {
      // The update takes the place of the first offer: one answer for both.
      const answer = value => { remember(updated, true); remember('offer', value); };
      return offerNotice(where, {own, accept: () => answer('saved'), decline: () => answer('declined'),
        quote: () => { const now = missing(); return now && {plan: now.plan, label: text.updateSave,
          lines: [text.updateOffer(label, now.bytes)]}; }});
    }
    if (recall('offer')) return false;
    const addon = usage.sets.find(set => set.name !== 'core');
    return offerNotice(where, {own, accept: () => remember('offer', 'saved'), decline: () => remember('offer', 'declined'),
      quote: () => { const now = missing(); return now && {plan: now.plan, label: text.offerSave,
        lines: [text.offer(now.bytes), ...(addon ? [text.offerAddons(addon.title)] : [])]}; }});
  }
  // Before a lesson offers a command whose files are in an add-on set: online,
  // offer the set, until the learner answers, when it is not on this device;
  // offline, say which set the command needs, and return ready: false so the
  // lesson does not offer the command (save rule 12, OU-18). The offline line
  // shows beside any offer still on the page. An unknown set, or a frame
  // without sets, is ready. Always resolves: a set that could not be read is
  // not ready offline, and the
  // site's status is never waited for.
  async function needSet(name, {after: where = offerAfter} = {}) {
    const usage = await current();
    if (missingNote && !missingNote.contains(doc.activeElement)) missingNote.remove();
    missingNote = null;
    const lacking = (message, title) => {
      missingNote = addNotice(where);
      if (missingNote) {
        missingNote.innerHTML = '<p></p>';
        missingNote.firstChild.textContent = message;
        speak(message);
      }
      return {ready: false, title};
    };
    const set = usage?.sets.find(one => one.name === name && name !== 'core');
    if (!set) {
      const unread = !usage ? state.read !== 'ok' || state.capabilities.keep : !usage.sets.length && !usage.total;
      return unread && !online() ? lacking(text.setUnread(name), null) : {ready: true, title: null};
    }
    if (set.present) return {ready: true, title: set.title};
    if (!online()) return lacking(text.setMissing(set.title), set.title);
    const offered = 'set-offered:' + name;
    if (!recall(offered) && !offering() && !state.busy) {
      // The lesson does not wait for the site's answer. The offer follows it,
      // if the same lesson is still on the page.
      const place = placeOf(where);
      hosted().then(yes => yes && !state.busy && offerNotice(place, {names: [name], accept: () => remember(offered, 'saved'), decline: () => remember(offered, true), quote: () => {
        const plan = price([name]);
        return plan && {plan, label: text.setSave(set.title), lines: [text.setOffer(set.title, plan.missing, plan)]};
      }})).catch(() => {});
    }
    return {ready: true, title: set.title};
  }
  // A save the learner started, cut off when the tab closed, carries on at
  // the next visit (offline design, "The offer"), for the sets and no more
  // than the size they agreed to. What was agreed to is forgotten when it no
  // longer fits; without it nothing resumes. (rc.2's frame cannot carry on a
  // save cut off before its notices were all here: it then says none.)
  async function resume() {
    if (!online()) return false;
    await refresh();
    if (!state.capabilities.keep || !savable() || !state.usage) return false;
    // Another tab may be running that very save, with little here yet. Its
    // yes is not this tab's to forget, so look again once no tab saves.
    let done, release, agreed, plan;
    looked = new Promise(resolve => { done = resolve; });
    try {
      release = await claimSave();
      if (!release) {
        state.message = text.saveElsewhere;
        render();
        return false;
      }
      agreed = recall('saving');
      // Forget it only when two readings agree: one that failed, or was taken
      // while the device was busy, says nothing about the learner's yes.
      for (let look = 1; look <= 2 && !plan; look++) {
        if (look === 2) await new Promise(resolve => setTimeout(resolve, 1000));
        await frame().then(reread);
        renderUsage();
        if (agreed && state.usage) plan = agreedPlan(agreed, look === 2);
      }
    } finally {
      await release?.();
      done();
    }
    if (!plan) return false;
    // It runs in the frame for saves alone, however long that takes to load.
    await prepare({needed: true});
    await within(saver?.ready ?? Promise.reject(), frameMs).catch(() => {});
    return saver?.isReady ? (await runSave(Array.isArray(agreed.sets) ? agreed.sets : [], {agreed: plan, resume: true})).started : false;
  }
  // What the remembered save downloads now, or null when it no longer fits
  // what was agreed to. forget: it is then forgotten.
  function agreedPlan(agreed, forget) {
    const plan = agreed.version === state.version && state.saved === 'partial'
      ? price(Array.isArray(agreed.sets) ? agreed.sets : []) : null;
    if (resumeAllowed(agreed, plan)) return plan;
    if (!forget) return null;
    remember('saving', null);
    if (state.saved !== 'complete') {
      // The yes came to nothing, so the offers it answered may show again.
      // Not now still hides an offer for good.
      for (const name of ['offer', ...state.usage.sets.map(set => 'set-offered:' + set.name)]) {
        if (recall(name) === 'saved') remember(name, null);
      }
    }
    return null;
  }

  look.addEventListener('click', () => {
    holdUntil = Date.now() + 700;
    reveal(true);
    status.focus();
    refresh({opening: true});
  });
  // A slower double click on that button: its later clicks do nothing here.
  let follows = false;
  section.addEventListener('click', event => {
    if (event.target.closest('#runtime-look')) follows = true;
    else if (follows && event.detail > 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
    } else if (event.detail) follows = false;
  }, true);
  $('runtime-save').addEventListener('click', event => { if (event.detail < 2) runSave(unfinished()); });
  // The second click of a double click on Save lands on Pause: not a pause.
  $('runtime-pause').addEventListener('click', event => { if (event.detail < 2) state.saving?.stop?.(); });
  $('runtime-retry').addEventListener('click', () => { status.focus(); refresh(); });
  $('runtime-verify').addEventListener('click', verify);
  $('runtime-keep').addEventListener('change', event => setKeep(event.target.checked));
  $('runtime-remove').addEventListener('click', () => {
    $('runtime-remove-confirmation').hidden = false;
    $('runtime-confirm-remove').focus();
  });
  $('runtime-cancel-remove').addEventListener('click', () => {
    $('runtime-remove-confirmation').hidden = true;
    $('runtime-remove').focus();
  });
  $('runtime-confirm-remove').addEventListener('click', () => {
    status.focus();
    $('runtime-remove-confirmation').hidden = true;
    remove();
  });
  render();
  // Each time Settings opens, this part waits for its button again, unless a
  // save runs or was paused on this page.
  new MutationObserver(() => {
    if (!panel.open || state.busy || state.paused) return;
    state.message = null;
    keepBox = false;
    reveal(false);
    learn();
    render();
    if (together) readOwn().then(render);
  }).observe(panel, {attributes: true, attributeFilter: ['open']});
  const resumed = recall('saving') ? resume().catch(() => false) : Promise.resolve(false);
  return {state, refresh: () => { reveal(true); return refresh(); }, save: async () => (await runSave()).result, verify, remove, section, built, needSet, tidy, resumed};
}
