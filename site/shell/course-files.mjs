// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: the list of a course's files, for a course whose
// lessons each have a page of their own (docs/offline-update-design.md, "A
// course of small pages"). course-files.json stands beside the course's first
// page and names every file with its size and SHA-256, so that a saved copy
// can be checked file by file.
//
//   node course-files.mjs SITE            write SITE/course-files.json
//   node course-files.mjs SITE --check    exit 1 unless the file is current
//   ... --add runtime.json=../runtime.json   a file that the build adds to the site
//   ... --no-runtime                         a course that pins no runtime
//
// A page and the service worker read the list with readCourseFiles.
export const LIST = 'course-files.json';
// The worker and the list are not in the list: a saved copy needs neither.
const LEFT_OUT = new Set([LIST, 'sw.js']);

const hex = buffer => Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, '0')).join('');
export const digest = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));

// The version that runtime.json pins, as runtime-frame.mjs reads it. A pin
// that cannot be read is an error: saved lessons wait for a new version of the
// runtime only when the list names it.
export function pinnedVersion(pin) {
  const found = pin?.runtimes?.length === 1 ? pin.runtimes[0] : null;
  const version = /-(v\d[\w.-]*)$/.exec(found?.tag ?? '')?.[1];
  if (!version || !String(found.runtime_url).endsWith(`/${version}/`)) throw new Error('runtime.json does not pin one runtime version.');
  return version;
}

// The list as an object, checked, or an error. Paths are relative to the course.
export function readCourseFiles(value) {
  const bad = why => { throw new Error('course-files.json: ' + why); };
  if (value?.schema !== 1 || !/^[0-9a-f]{64}$/.test(value.id)) bad('not a list of schema 1');
  if (value.runtime !== null && !/^[\w.-]+$/.test(value.runtime ?? '')) bad('bad runtime version');
  if (!Array.isArray(value.files) || !value.files.length || value.files.length > 10_000) bad('no files');
  const seen = new Set();
  let total = 0;
  for (const file of value.files) {
    // A name of a folder or a file starts with a letter, a digit, _, - or +, so
    // that no path leaves the course. Later characters may also be . or ~: a
    // manual set's sources and licences have names such as
    // iputils-20221126-1+deb12u1 and apache2_2.4.72-1~deb12u1.copyright.txt.
    // A name never ends in ~, so an editor's backup fails the build.
    if (!/^(?:[\w+-](?:[\w.+~-]*[\w.+-])?\/)*[\w+-](?:[\w.+~-]*[\w.+-])?$/.test(file?.path ?? '') || LEFT_OUT.has(file.path) || seen.has(file.path) ||
        !Number.isSafeInteger(file.bytes) || file.bytes < 0 || !/^[0-9a-f]{64}$/.test(file.sha256)) bad('bad file ' + file?.path);
    seen.add(file.path);
    total += file.bytes;
  }
  if (!seen.has('index.html') || total !== value.bytes) bad('no first page, or a wrong total');
  return value;
}

// The list for files: {path: bytes}. runtime: false for a course that pins
// none, whose machine is among its own files; it then has no runtime.json.
export async function listCourseFiles(files, {runtime = true} = {}) {
  const rows = [];
  for (const path of Object.keys(files).filter(path => !LEFT_OUT.has(path)).sort()) {
    rows.push({path, bytes: files[path].length, sha256: await digest(files[path])});
  }
  const id = await digest(new TextEncoder().encode(rows.map(row => `${row.sha256}  ${row.path}\n`).join('')));
  if (!runtime && files['runtime.json']) throw new Error('runtime.json pins a runtime: leave out --no-runtime.');
  const pin = files['runtime.json'] ? JSON.parse(new TextDecoder().decode(files['runtime.json'])) : null;
  return readCourseFiles({schema: 1, id, runtime: runtime ? pinnedVersion(pin) : null, bytes: rows.reduce((sum, row) => sum + row.bytes, 0), files: rows});
}

if (globalThis.process?.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const {readdir, readFile, writeFile} = await import('node:fs/promises');
  const [site, ...rest] = process.argv.slice(2), files = {};
  if (!site) throw new Error('Name the folder of the site.');
  for (const entry of await readdir(site, {recursive: true, withFileTypes: true})) {
    if (!entry.isFile()) continue;
    const path = `${entry.parentPath}/${entry.name}`;
    files[path.slice(site.replace(/\/$/, '').length + 1)] = await readFile(path);
  }
  for (let at = 0; at < rest.length; at++) {
    if (rest[at] !== '--add') continue;
    const [name, from] = rest[++at].split('=');
    files[name] = await readFile(from);
  }
  const text = JSON.stringify(await listCourseFiles(files, {runtime: !rest.includes('--no-runtime')}), null, 1) + '\n';
  if (!rest.includes('--check')) await writeFile(`${site}/${LIST}`, text);
  else if (files[LIST]?.toString() !== text) {
    console.error(`${site}/${LIST} is not current. Run course-files.mjs without --check.`);
    process.exit(1);
  }
}
