// Only the private harness can supply the pinned, separately obtained Debian toolchain.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
function tiny(root) {
  const dir = 'lib/x86_64-linux-gnu/tcc/';
  const names = [
    'bin/tcc',
    ...['float', 'stdalign', 'stdarg', 'stdbool', 'stddef', 'stdnoreturn', 'tcclib', 'varargs'].map(
      (n) => dir + 'include/' + n + '.h',
    ),
    dir + 'libtcc1.a',
  ];
  const hash = createHash('sha256');
  const input = names.map((n) => {
    const data = fs.readFileSync(path.join(root, 'usr', n));
    hash.update(createHash('sha256').update(data).digest('hex') + '  ' + n + '\n');
    return [path.basename(n), data.toString('base64')];
  });
  assert.equal(hash.digest('hex'), 'e9910a323f19b69e88d2fb9b2d0112515bac3cb9a297452445c24c49f9687341');
  return input;
}
module.exports = { tiny };
