// Serves a course folder at /c-foundry/ and the pinned runtime's version
// folder at its own path, on http://127.0.0.1:8156, as GitHub Pages serves
// them on one origin. runtime.json is served with runtime_url moved to this
// origin. The browser checks in tests/check-browser.sh use it.
//
// Usage: node tests/serve-runtime.cjs RUNTIME_ROOT [COURSE_DIR]
//   RUNTIME_ROOT holds SHA256SUMS and runtime-linux/<version>/ (the release's
//   unpacked offline archive). Every file is checked against SHA256SUMS first.
//   COURSE_DIR defaults to the built site, .work/web/c-foundry.
const path = require('node:path');
const {checkRelease, serve} = require('./runtime-browser.cjs');

const [root, course = path.resolve(__dirname, '../.work/web/c-foundry')] = process.argv.slice(2);
if (!root) throw Error('Usage: node tests/serve-runtime.cjs RUNTIME_ROOT [COURSE_DIR]');
const files = checkRelease(path.resolve(root));
serve(path.resolve(root), {site: path.resolve(course), port: Number(process.env.PORT) || 8156}).then(({origin}) =>
  console.log(`Serving ${course} at ${origin}/c-foundry/ and ${files} runtime files`));
