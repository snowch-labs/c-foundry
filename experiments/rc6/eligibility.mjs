// The lesson asks learners to change one message. Preserve GCC semantics elsewhere.
const before = '#include <stdio.h>\n\nint main(void)\n{\n    puts("';
const after = '");\n    return 0;\n}\n';

export function messageOnly(input) {
  if (!input.startsWith(before)) return false;
  const suffix = input.endsWith(after + '\n') ? after + '\n' : after;
  if (!input.endsWith(suffix)) return false;
  const message = input.slice(before.length, -suffix.length);
  // No escapes, directives, trigraphs or additional statements.
  return !/[^A-Za-z0-9 ,.!_-]/.test(message);
}
