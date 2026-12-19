import test from 'node:test';
import assert from 'node:assert/strict';
import {messageOnly} from './eligibility.mjs';

const program = message =>
  '#include <stdio.h>\n\nint main(void)\n{\n    puts("' + message + '");\n    return 0;\n}\n';

test('the starter and plain message edits are eligible', () => {
  for (const msg of ['North', 'South', '', 'Hello, world!', 'East-West 2']) {
    assert.ok(messageOnly(program(msg)));
    assert.ok(messageOnly(program(msg) + '\n'));
  }
});

test('other C constructs and diagnostics stay with GCC', () => {
  const src = program('North');
  for (const input of [
    src.replace('"North"', '__FILE__'),
    src.replace('puts(', 'int unused; puts('),
    src.replace('return 0', 'return 7'),
    src + '#error unexpected\n',
    program('North"); puts("South'),
    program('??/n'), program('a\\nb'), program('a\nb'), program('café'),
  ]) assert.equal(messageOnly(input), false);
});
