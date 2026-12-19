const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const course = '/c-foundry/';
const releases = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';

// The shared manifest at the runtime revision names the release being built.
function release(text) {
  const manifest = JSON.parse(text);
  assert.equal(manifest?.course?.repository, 'snowch-labs/c-foundry', 'Not a C Foundry release');
  const number = /^v\d+\.\d+\.\d+-rc\.(\d+)$/.exec(manifest.tag);
  assert.ok(number, 'Unexpected release tag');
  assert.match(String(manifest.assets?.source), /^[a-z0-9][a-z0-9.-]*\.tar$/);
  return { tag: manifest.tag, label: 'RC.' + number[1], source: manifest.assets.source };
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

function assemble({ files: base, prefix, lesson, html, image }, info, reviewed) {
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
  files.set('/c-foundry/review/rc6-source.tar', archive);
  // The reviewed lesson shows its release controls and notices once this loads.
  const supplement = { bytes: archive.length, sha256: sha(archive) };
  files.set(
    '/c-foundry/linux/release.mjs',
    Buffer.from(
      'export const tag=' + JSON.stringify(info.tag) + ',label=' + JSON.stringify(info.label) +
        ',source=' + JSON.stringify(info.source) + ',supplement=' + JSON.stringify(supplement) + ';\n',
    ),
  );
  for (const hook of ['id="prepared"', 'id="compiler"', 'id="release-source"', 'id="release-page"',
    'href="review/rc6-source.tar" download', 'href="review/index.html"', 'class="release-label"'])
    assert.ok(html.includes(hook), 'Lesson page lacks ' + hook);
  assert.ok(files.get(lesson).includes("import('../../linux/release.mjs')"));
  const downloads = '<a href="' + releases + 'download/' + info.tag + '/' + info.source + '">Complete ' +
    info.label + ' course source (tar)</a> · ' +
    '<a href="' + releases + 'tag/' + info.tag + '">' + info.label + ' release and offline bundle</a>';
  const index = prefix + 'index.html';
  const originalIndex = files.get(index);
  const updated = originalIndex.toString().replace('</h1>',
    '</h1><p>This RC.4 base is part of the modified ' + info.label + ' course guest. ' +
    'For the session helper and TinyCC, also get the <a href="../../review/rc6-source.tar">' +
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
        'Use the RC.4 base sources together with the ' + info.label + ' supplement below. See BUILD-LICENSE.txt for the MIT build scripts. Lesson rights are unchanged.</p><ul>' +
        links +
        '</ul>',
    ),
  );
  checkCourse(files, reviewed);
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
