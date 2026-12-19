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
  const { descriptor, disks } = stage(files, prefix, image);
  files.set(
    prefix + 'trial.mjs',
    Buffer.from(
      'export const spec=' + JSON.stringify(descriptor) + ',options={tiny:true,stdin:true};\n',
    ),
  );
  const original = files.get(lesson).toString();
  const code =
    original.slice(original.indexOf('const el ='), original.indexOf('async function start(owner)')) +
    fs.readFileSync(path.join(__dirname, 'entry.mjs'), 'utf8') +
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
  const home = html
    .replace('GCC compiles', 'The selected compiler builds')
    .replace(
      '<div class="controls">',
      `<p><strong>Private RC.6 test</strong> · Distribution on hold</p>
      <label><input type="checkbox" id="prepared"> Restore a clean snapshot and use TinyCC for simple message edits</label>
      <p>Leave unchecked for GCC. Other edits switch to GCC for the rest of this session. Stop Linux to change modes.</p>
      <p>Compiler <output id="compiler" aria-live="polite">Stopped</output></p>
      <div class="controls">`,
    )
    .replace('Complete source (gzip', 'RC.4 base source (gzip')
    .replace('GCC runs in', 'This test adds experimental files to')
    .replace(
      '<nav id="runtime"',
      `<p>The RC.4 links cover the base only. <a href="review/index.html">Review added inputs and open issues</a></p>
      <nav id="runtime"`,
    );
  assert.ok(home.includes('id="prepared"') && files.get(lesson).includes("el('prepared').disabled"));
  files.set('/c-foundry/index.html', Buffer.from(home));
  const review = '/c-foundry/review/';
  const inputs = {
    'musl.tar.gz': '7d5b0b6062521e4627e099e4c9dc8248d32a30285e959b7eecaa780cf8cfd4a4',
    'musl-1.2.3/COPYRIGHT': 'f9bc4423732350eb0b3f7ed7e91d530298476f8fec0c6c427a1c04ade22655af',
    'tcc-signed.dsc': '4a1ec4ede08df2d25f1d057866343a4baf12925bd52db9aea8379d9a9d7a91ea',
    'tcc_0.9.27+git20200814.62c30a4a.orig.tar.bz2':
      'd63c113bcdd657f51c8ee197a0b0a24203603313e19a52b5f678d40ab7f5df35',
    'tcc_0.9.27+git20200814.62c30a4a-1.debian.tar.xz':
      '27036dd5f67b6ce3b8212080d1d6e55b1f7b2e54a23d0f2a4af38090a8d75716',
  };
  for (const [name, digest] of Object.entries(inputs)) {
    const data = fs.readFileSync(path.join(process.env.REVIEW_INPUTS, name));
    assert.equal(sha(data), digest);
    files.set(review + path.basename(name), data);
  }
  const copyright = fs.readFileSync(path.join(process.env.TCC, 'usr/share/doc/tcc/copyright'));
  assert.equal(sha(copyright), 'cbc67ed9530ac30b60e382b02968efc5a7de2895f50cd7c51e6c70811a8df115');
  files.set(review + 'tinycc.txt', copyright);
  files.set(
    review + 'session.c',
    fs.readFileSync(path.join(process.env.SHARED, 'platform/experiments/rc5-profile/session.c')),
  );
  files.set(review + 'build.sh', fs.readFileSync(path.join(__dirname, '../run.sh')));
  const links = [...files.keys()]
    .filter((k) => k.startsWith(review))
    .sort()
    .map((k) => '<li><a href="' + path.basename(k) + '">' + path.basename(k) + '</a></li>')
    .join('');
  files.set(
    review + 'index.html',
    Buffer.from(
      '<!doctype html><meta charset="utf-8"><title>Private RC.6 inputs</title>' +
        '<h1>Private review only</h1><p>The guest adds Debian TinyCC, headers, libtcc1 and a static musl session helper. ' +
        'These inputs support review. Source completeness, relinking, isolation and distribution rights remain open.</p><ul>' +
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
          if (key === input.head) fs.copyFileSync('.work/web' + key, dest, fs.constants.COPYFILE_EXCL);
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
