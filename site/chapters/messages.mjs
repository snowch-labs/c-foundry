// Learner-facing messages of the chapter runner. No DOM, so tests can import it.

// The whole of main.c goes to the guest, never cut short. The guest limits
// every file a command writes to 48 KB (ulimit -f 96 in the shared guest
// interface), so a larger main.c, with the newline the page adds, is refused.
export const MAX_SOURCE_BYTES = 48 * 1024;
// GCC writes working files (assembly, object file) and the program, which are
// often twice the size of main.c. The page lets the compiler step alone write
// up to 1 MB; the program itself still runs under the 48 KB limit.
export const COMPILER_FILE_KB = 1024;
const encoder = new TextEncoder();

// Exit statuses above 128 mean the program was stopped by a signal.
const EXIT_MEANINGS = {
  134: 'the program stopped itself (abort)',
  136: 'arithmetic error, such as dividing a whole number by zero',
  137: 'the program was stopped by force',
  139: 'segmentation fault (the program used memory it is not allowed to use)',
  153: 'output limit reached (the program wrote more than about 48 KB)'
};

export function exitMessage(status) {
  const meaning = EXIT_MEANINGS[status];
  return 'Program exited with status ' + status + (meaning ? ': ' + meaning + '.' : '.');
}

export function sizeMessage(text) {
  const bytes = encoder.encode(text + '\n').length;
  if (bytes <= MAX_SOURCE_BYTES) return '';
  return 'main.c is ' + Math.ceil(bytes / 1024) + ' KB. This page builds files up to ' +
    MAX_SOURCE_BYTES / 1024 + ' KB. Make it shorter, then build again.';
}

// GCC reports the file limit as an internal compiler error and asks for a bug
// report. Neither is true here, so the page explains the limit instead.
const FILE_LIMIT = /File size limit exceeded/;
export const COMPILER_LIMIT_OUTPUT = 'GCC stopped because the files it makes for this program grew past ' +
  COMPILER_FILE_KB / 1024 + ' MB, the limit on this page. This is not a mistake in your code. ' +
  'Make the program smaller, then build again.';

export function compilerLimitReached(errors) {
  return FILE_LIMIT.test(errors);
}

// Curly quotation marks, often pasted from a document. C needs straight ones.
export const CURLY_QUOTES = /[\u2018\u2019\u201C\u201D]/;
// GCC's linker, then TinyCC's.
const NO_MAIN = /undefined reference to `main'|undefined symbol 'main'/;

// A plain hint for a failed build, or '' when there is none.
export function buildHint(source, errors, compiler = 'gcc') {
  if (CURLY_QUOTES.test(source))
    return 'main.c contains curly quotation marks (“ ” or ‘ ’). They often come from copying code out of a document. ' +
      'C needs straight quotation marks: retype them in the editor.';
  if (NO_MAIN.test(errors))
    return (compiler === 'tinycc' ? 'TinyCC' : 'GCC') + ' found no function called main. Every program needs one, because the program starts there. ' +
      'This message comes from the linker, the last step of a build, so it has no line number. ' +
      'Start with the include line and main as in Lesson 1.1, and check the spelling of main.';
  return '';
}

// Compares a program's output with a chapter task's target. Spaces at the end
// of a line and the newline at the end of the output are not checked, because
// they are invisible in Output, but the learner is told when they differ.
export function compareOutput(out, target) {
  if (out === target + '\n') return 'Your output matches the target.';
  if (out === '') return 'Your program printed nothing. The target has ' + lines(target.split('\n').length) + '.';
  const want = target.split('\n');
  const got = out.split('\n');
  const finalNewline = out.endsWith('\n');
  if (finalNewline) got.pop();
  const trimmed = got.map(line => line.replace(/[ \t]+$/, ''));
  for (let index = 0; index < Math.max(want.length, trimmed.length); index += 1) {
    if (trimmed[index] === want[index]) continue;
    if (index >= want.length)
      return trimmed.slice(index).every(line => line === '') ?
        'Your output has an extra empty line after line ' + index + '. Check for one \\n too many.' :
        'Your output has more lines than the target. It should end after line ' + index + '.';
    if (index >= trimmed.length)
      return 'Your output stops after line ' + index + '. The target has ' + lines(want.length) + '.';
    const line = 'Line ' + (index + 1) + ' of your output differs from the target';
    if (trimmed[index].toLowerCase() === want[index].toLowerCase()) return line + ' in capital letters.';
    if (trimmed[index].replace(/\s+/g, '') === want[index].replace(/\s+/g, '')) return line + ' in its spaces.';
    return line + '.';
  }
  const ignored = [];
  const spaced = got.findIndex((text, index) => text !== trimmed[index]);
  if (spaced >= 0) ignored.push('a space at the end of line ' + (spaced + 1));
  if (!finalNewline) ignored.push('no newline at the end of the last line');
  return 'Your output matches the target, apart from ' + ignored.join(' and ') + ', which the check ignores.';
}

function lines(count) {
  return count + (count === 1 ? ' line' : ' lines');
}
