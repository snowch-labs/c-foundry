const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const course = '/c-foundry/';
const releases = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
const supplementPath = course + 'review/source-supplement.tar';
// The home page shows these in its own HTML in both modes. C Foundry and shared check them.
const WARNING = ['Use trusted code only', 'Keep secrets out of the guest'];
const LAUNCH = 'linux/site/index.html';
// Each lesson page holds this hidden element in its Source and licences block.
// The offline bundle's pages get it filled with the source carried in the bundle.
const SOURCES = '<div id="release-sources" data-release hidden>';

// The shared manifest at the runtime revision names the release being built.
// Label rule: a tag v0.1.0-rc.N with N of 7 or more is labelled RC.N. Each label
// then names one release, and none can be read as RC.4, the base, or RC.6, the
// legacy release. Any other tag fails until a new rule is agreed.
function release(text) {
  const manifest = JSON.parse(text);
  assert.ok(manifest && typeof manifest === 'object' && !Array.isArray(manifest), 'Manifest is not an object');
  assert.equal(manifest.course?.repository, 'snowch-labs/c-foundry', 'Not a C Foundry release');
  assert.equal(typeof manifest.tag, 'string', 'Release tag is not a string');
  const number = /^v0\.1\.0-rc\.([1-9]\d{0,3})$/.exec(manifest.tag);
  assert.ok(number && Number(number[1]) >= 7, 'Unexpected release tag. The label rule covers v0.1.0-rc.7 and later');
  const source = manifest.assets?.source;
  assert.equal(typeof source, 'string', 'Source file name is not a string');
  assert.match(source, /^[a-z0-9][a-z0-9.-]*\.tar$/, 'Unexpected source file name');
  return { tag: manifest.tag, label: 'RC.' + number[1], source };
}

// Check the bytes that ship, after every change the build makes.
function checkHooks(files, prefix, lesson, info) {
  const html = files.get(course + 'index.html').toString();
  for (const hook of ['id="prepared"', 'id="compiler"', 'id="release-source"', 'id="release-page"',
    'href="review/source-supplement.tar" download', 'href="review/index.html"', 'class="release-label"',
    'href="' + LAUNCH + '"', ...WARNING])
    assert.ok(html.includes(hook), 'Lesson page lacks ' + hook);
  const code = files.get(lesson).toString();
  assert.ok(code.includes("releaseLoader(new URL('../../linux/release.mjs', import.meta.url))"),
    'Lesson does not load linux/release.mjs');
  assert.ok(code.includes("fetch('./review/source-supplement.tar'"), 'Lesson does not check the supplement');
  const url = releases + 'download/' + info.tag + '/' + info.source;
  assert.ok(files.get(prefix + 'index.html').toString().includes('href="' + url + '"'),
    'Notices page lacks ' + url);
}

// Bytes in full, then rounded, as the pages show the RC.4 files.
function size(count) {
  const full = count.toLocaleString('en-US') + ' bytes';
  if (count >= 1e7) return full + ' (' + Math.round(count / 1e6) + ' MB)';
  if (count >= 1e6) return full + ' (' + (count / 1e6).toFixed(1) + ' MB)';
  return full;
}

// Static HTML for the offline bundle's pages. It links the source files the
// bundle itself carries, served beside the pages once OFFLINE.md's steps have
// extracted them: the RC.4 base row above it already shows that file's size
// and SHA-256, and this adds the supplement's. Both values are known before
// the pages are sealed. The page cannot name the offline archive's digest,
// because that archive holds the page. source.tar is made after the pages
// are sealed and is not served by the preview, so the release page gives its
// digest. info and supplement come from this build; the tag and label match
// release()'s rule, so they need no escaping.
function offlineSources(info, supplement, up) {
  const span = '<span class="release-label">' + info.label + '</span>';
  return '<div id="release-sources">\n' +
    '<p>The ' + span + ' guest adds a session helper and TinyCC to this guest. ' +
    'Complete corresponding source for exactly this version, in this offline copy: ' +
    'the RC.4 base source above and this supplement.</p>\n' +
    '<ul class="source-files">\n' +
    '<li><a href="' + up + 'review/source-supplement.tar" download>' + span + ' source supplement (tar)</a>, ' +
    'in this offline copy, ' + size(supplement.bytes) + '. SHA-256 <code>' + supplement.sha256 + '</code></li>\n' +
    '</ul>\n' +
    '<p>Both files are also inside source.tar, beside the web folder of the offline copy. ' +
    'OFFLINE.md says how to extract them. source.tar is the same file as ' + info.source +
    ' on the ' + info.label + ' release. The release page lists its SHA-256.</p>\n' +
    '<p class="source-links"><a id="release-page" href="' + releases + 'tag/' + info.tag + '">' + span +
    ' release and offline bundle</a> <a href="' + up + 'review/index.html">Added licences and rebuild instructions</a></p>\n' +
    '</div>';
}

// Replace the hidden element in each reviewed lesson page. Nothing else in the page changes.
function fillOffline(files, info, supplement, reviewed) {
  for (const name of [...reviewed.keys()].filter((key) => key.endsWith('.html')).sort()) {
    const html = files.get(course + name).toString();
    const start = html.indexOf(SOURCES);
    const end = html.indexOf('</div>', start);
    assert.ok(start >= 0 && html.indexOf(SOURCES, start + 1) < 0 && end > 0 &&
      !html.slice(start + SOURCES.length, end).includes('<div'), 'No single release source element in ' + name);
    const up = '../'.repeat(name.split('/').length - 1);
    files.set(course + name, Buffer.from(html.slice(0, start) + offlineSources(info, supplement, up) +
      html.slice(end + '</div>'.length)));
  }
}

function pins(text) {
  return new Map(text.trimEnd().split('\n').map((row) => row.split('  ').reverse()));
}

// Every reviewed lesson file ships unchanged. Anything else is runtime or review.
function checkCourse(files, reviewed) {
  for (const [name, pin] of reviewed) {
    assert.ok(files.has(course + name), 'Missing lesson file ' + name);
    assert.equal(sha(files.get(course + name)), pin, 'Changed lesson file ' + name);
  }
  for (const key of files.keys()) {
    assert.ok(key.startsWith(course), 'Outside the course ' + key);
    const name = key.slice(course.length);
    assert.ok(reviewed.has(name) || /^(linux|review)\//.test(name), 'Unreviewed course file ' + name);
  }
}

function assemble({ files: base, prefix, lesson, image }, info, reviewed) {
  const { stage } = require(path.resolve(process.env.SHARED, 'platform/experiments/rc6/static.cjs'));
  const files = new Map(base);
  files.delete('/blank');
  files.delete(prefix + 'install.mjs');
  const { descriptor, disks } = stage(
    files, prefix, image, 'https://snowch-labs.github.io/c-foundry/linux/site/',
  );
  files.set(
    prefix + 'trial.mjs',
    Buffer.from(
      'export const spec=' + JSON.stringify(descriptor) + ',options={tiny:true,stdin:true};\n',
    ),
  );
  const archive = require('node:child_process').execFileSync(
    'python3',
    ['-B', path.join(__dirname, 'source.py')],
    { maxBuffer: 8 * 1024 ** 2 },
  );
  files.set(supplementPath, archive);
  // The reviewed lesson shows its release controls and notices once this loads.
  const supplement = { bytes: archive.length, sha256: sha(archive) };
  files.set(
    '/c-foundry/linux/release.mjs',
    Buffer.from(
      'export const tag=' + JSON.stringify(info.tag) + ',label=' + JSON.stringify(info.label) +
        ',source=' + JSON.stringify(info.source) + ',supplement=' + JSON.stringify(supplement) + ';\n',
    ),
  );
  const downloads = '<a href="' + releases + 'download/' + info.tag + '/' + info.source + '">Complete ' +
    info.label + ' course source (tar)</a> · ' +
    '<a href="' + releases + 'tag/' + info.tag + '">' + info.label + ' release and offline bundle</a>';
  const index = prefix + 'index.html';
  const originalIndex = files.get(index);
  const updated = originalIndex.toString().replace('</h1>',
    '</h1><p>This RC.4 base is part of the modified ' + info.label + ' course guest. ' +
    'For the session helper and TinyCC, also get the <a href="../../review/source-supplement.tar">' +
    info.label + ' supplement</a> ' +
    'and <a href="../../review/index.html">added notices</a>.</p><p>' + downloads + '</p>');
  assert.ok(updated.includes(downloads));
  const sums = prefix + 'SHA256SUMS';
  const row = sha(originalIndex) + '  index.html';
  assert.ok(files.get(sums).toString().split('\n').includes(row));
  files.set(index, Buffer.from(updated));
  files.set(sums, Buffer.from(files.get(sums).toString().replace(row, sha(updated) + '  index.html')));
  const review = '/c-foundry/review/';
  files.set(review + 'BUILD-LICENSE.txt', fs.readFileSync(path.join(__dirname, 'BUILD-LICENSE.txt')));
  for (const name of ['GPL-2', 'LGPL-2', 'LGPL-2.1']) {
    files.set(review + name + '.txt', fs.readFileSync('/usr/share/common-licenses/' + name));
  }
  files.set(review + 'tinycc.txt', fs.readFileSync(path.join(process.env.TCC, 'debian/copyright')));
  files.set(
    review + 'musl.txt',
    fs.readFileSync(path.join(process.env.TCC, '../musl-1.2.3/COPYRIGHT')),
  );
  files.set(review + 'rebuild.txt', fs.readFileSync(path.join(__dirname, 'README.md')));
  const links = [...files.keys()]
    .filter((k) => k.startsWith(review))
    .sort()
    .map((k) => '<li><a href="' + path.basename(k) + '">' + path.basename(k) + '</a></li>')
    .join('');
  files.set(
    review + 'index.html',
    Buffer.from(
      '<!doctype html><meta charset="utf-8"><title>' + info.label + ' source and licences</title>' +
        '<h1>' + info.label + ' changes and source</h1><p>The guest adds TinyCC rebuilt from Debian sources, a puts declaration and a session helper. Both tools link musl statically. ' +
        'Use the RC.4 base sources together with the ' + info.label + ' supplement below. See BUILD-LICENSE.txt for the MIT build scripts. Original course work is under the MIT licence in <a href="../LICENSE.txt">LICENSE.txt</a>. Third-party terms are unchanged.</p><ul>' +
        links +
        '</ul>',
    ),
  );
  checkHooks(files, prefix, lesson, info);
  checkCourse(files, reviewed);
  // Last, so every check above saw the reviewed bytes.
  fillOffline(files, info, supplement, reviewed);
  return { files, disks, descriptor };
}

function build(input) {
  process.umask(0o077);
  const named = release(
    fs.readFileSync(path.join(process.env.SHARED, 'platform/release/manifest.json'), 'utf8'),
  );
  const reviewed = pins(fs.readFileSync('course.sha256', 'utf8'));
  assert.equal(fs.statfsSync('/dev/shm').type, 0x01021994);
  const dir = fs.mkdtempSync('/dev/shm/rc6-private-');
  try {
    function write(name) {
      const { files, disks, descriptor } = assemble(input, named, reviewed);
      const root = path.join(dir, name);
      let bytes = 0;
      const inventory = [...files.keys(), input.head]
        .sort()
        .map((key) => {
          assert.ok(key.startsWith('/') && path.posix.normalize(key) === key);
          const dest = path.join(root, key);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          if (key === input.head) {
            // The unchanged sibling mirror is one input shared by both course assemblies.
            if (name === 'web') fs.copyFileSync('.work/web' + key, dest, fs.constants.COPYFILE_EXCL);
            else fs.linkSync(path.join(dir,'web',key), dest);
          }
          else {
            fs.writeFileSync(dest, files.get(key), { flag: 'wx' });
            bytes += files.get(key).length;
          }
          const digest = sha(fs.readFileSync(dest));
          assert.equal(
            digest,
            key === input.head
              ? 'ad14eda8be42ba91b8c35626e9b8aba6dd160884ef2262201fd6e680023a7613'
              : sha(files.get(key)),
          );
          return digest + '  ' + key.slice(1) + '\n';
        })
        .join('');
      return { bytes, count: files.size, disks, descriptor, inventory };
    }
    const first = write('web');
    assert.deepEqual(write('repeat'), first);
    fs.rmSync(path.join(dir, 'repeat'), { recursive: true });
    const { inventory, ...info } = first;
    fs.writeFileSync(path.join(dir, 'SHA256SUMS'), inventory);
    console.log(JSON.stringify({ dir, ...info, sha256: sha(inventory) }));
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
module.exports = build;
module.exports.release = release;
module.exports.checkCourse = checkCourse;
module.exports.assemble = assemble;
module.exports.fillOffline = fillOffline;
module.exports.SOURCES = SOURCES;
