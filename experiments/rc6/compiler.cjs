// Ship no TinyCC startup objects or bundled headers in the private guest.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
function tiny(root) {
  const data = fs.readFileSync(path.join(root, 'tcc'));
  assert.equal(
    createHash('sha256').update(data).digest('hex'),
    '6df1f92c4c2dfd930b8ab79b2d0096629c4fbdd8f894fe77a1d08b48a96232e0',
  );
  return [
    ['tcc', data.toString('base64')],
    ['stdio.h', Buffer.from('extern int puts(const char *);\n').toString('base64')],
  ];
}
module.exports = { tiny };
