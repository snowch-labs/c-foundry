const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { stage } = require(path.resolve(process.env.SHARED, 'platform/experiments/rc6/static.cjs'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function assemble({ files: base, prefix, lesson, html, image }) {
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
  const original = files.get(lesson).toString();
  const code =
    original.slice(original.indexOf('const el ='), original.indexOf('async function start(owner)')) +
    fs
      .readFileSync(path.join(__dirname, 'entry.mjs'), 'utf8')
      .replace('SOURCE_BYTES', String(archive.length))
      .replace('SOURCE_SHA256', sha(archive)) +
    '\n' +
    original.slice(original.indexOf('// Keep source'));
  files.set(
    lesson,
    Buffer.from(
      code
        .replace(
          'code.readOnly = busy;',
          "code.readOnly = busy;\n  el('prepared').disabled = Boolean(session);",
        )
        .replace(
          'session = undefined;',
          "session = undefined;\n  el('compiler').textContent = 'Stopped';",
        ),
    ),
  );
  const releases = 'https://github.com/snowch-labs/course-and-lab-shared/releases/';
  const downloads = '<a href="' + releases + 'download/v0.1.0-rc.6/c-foundry-source.tar">Complete RC.6 course source (tar)</a> · ' +
    '<a href="' + releases + 'tag/v0.1.0-rc.6">RC.6 release and offline bundle</a>';
  const home = html
    .replace('GCC compiles', 'The selected compiler builds')
    .replace(
      '<div class="controls">',
      `<p><strong>RC.6</strong> · Use trusted code only. Keep secrets out of the guest.</p>
      <label><input type="checkbox" id="prepared"> Restore a clean snapshot and use TinyCC for simple message edits</label>
      <p>Leave unchecked for GCC. Other edits switch to GCC for the rest of this session. Stop Linux to change modes.</p>
      <p>Compiler <output id="compiler" aria-live="polite">Stopped</output></p>
      <div class="controls">`,
    )
    .replace('Complete source (gzip', 'RC.4 base source (gzip')
    .replace('GCC runs in', 'The RC.6 guest adds a session helper and TinyCC to')
    .replace(
      '<nav id="runtime"',
      `<p>${downloads}</p>
      <p>For same-site source, download both the RC.4 base and the
      <a href="review/rc6-source.tar" download>RC.6 source supplement (tar)</a>.
      <a href="review/index.html">Added licences and rebuild instructions</a></p>
      <nav id="runtime"`,
    );
  assert.ok(home.includes('id="prepared"') && files.get(lesson).includes("el('prepared').disabled"));
  files.set('/c-foundry/index.html', Buffer.from(home));
  const index = prefix + 'index.html';
  const originalIndex = files.get(index);
  const updated = originalIndex.toString().replace('</h1>',
    '</h1><p>This RC.4 base is part of the modified RC.6 course guest. ' +
    'For the session helper and TinyCC, also get the <a href="../../review/rc6-source.tar">RC.6 supplement</a> ' +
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
      '<!doctype html><meta charset="utf-8"><title>RC.6 source and licences</title>' +
        '<h1>RC.6 changes and source</h1><p>The guest adds TinyCC rebuilt from Debian sources, a puts declaration and a session helper. Both tools link musl statically. ' +
        'Use the RC.4 base sources together with the RC.6 supplement below. See BUILD-LICENSE.txt for the MIT build scripts. Lesson rights are unchanged.</p><ul>' +
        links +
        '</ul>',
    ),
  );
  return { files, disks, descriptor };
}

module.exports = function build(input) {
  process.umask(0o077);
  assert.equal(fs.statfsSync('/dev/shm').type, 0x01021994);
  const dir = fs.mkdtempSync('/dev/shm/rc6-private-');
  try {
    function write(name) {
      const { files, disks, descriptor } = assemble(input);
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
};
