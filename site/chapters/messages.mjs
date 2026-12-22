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

// Compares a program's output with a chapter task's target, or with the
// expected output of a lesson's fix step (noun). Spaces at the end of a line
// and the newline at the end of the output are not checked, because they are
// invisible in Output, but the learner is told when they differ.
export function compareOutput(out, target, noun = 'the target') {
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  if (out === target + '\n') return 'Your output matches ' + noun + '.';
  if (out === '') return 'Your program printed nothing. ' + Noun + ' has ' + lines(target.split('\n').length) + '.';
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
        'Your output has more lines than ' + noun + '. It should end after line ' + index + '.';
    if (index >= trimmed.length)
      return 'Your output stops after line ' + index + '. ' + Noun + ' has ' + lines(want.length) + '.';
    const line = 'Line ' + (index + 1) + ' of your output differs from ' + noun;
    if (trimmed[index].toLowerCase() === want[index].toLowerCase()) return line + ' in capital letters.';
    if (trimmed[index].replace(/\s+/g, '') === want[index].replace(/\s+/g, '')) return line + ' in its spaces.';
    return line + '.';
  }
  const ignored = [];
  const spaced = got.findIndex((text, index) => text !== trimmed[index]);
  if (spaced >= 0) ignored.push('a space at the end of line ' + (spaced + 1));
  if (!finalNewline) ignored.push('no newline at the end of the last line');
  return 'Your output matches ' + noun + ', apart from ' + ignored.join(' and ') + ', which the check ignores.';
}

function lines(count) {
  return count + (count === 1 ? ' line' : ' lines');
}

// The check of a lesson's "Fix this code" step, on the runtime's real reply:
// the build, the run, the compiler's warnings and, where the step asks for it,
// runs of copies with a value changed. The runner makes these re-runs in order
// and stops at the first that goes wrong, so the last one made decides. Returns
// the phase the attempt reached ('pass' when it is fixed) and the index of the hint to show, or -1
// for the lesson's general hint. A hint names its phase and may also need a
// pattern in the errors, the output, the warnings or the source. The patterns
// only choose a hint; they never pass an attempt. A source rule can stop one.
export function fixVerdict(result, spec) {
  const {compile = null, run = null, variant, warnings = '', source = ''} = result;
  const matches = (out, target) => compareOutput(out, target).startsWith('Your output matches');
  const reruns = allVariants(spec.variant);
  const last = variant?.index ?? 0;
  let phase;
  if (compile && (compile.expired || compile.status)) phase = 'build';
  else if (!run || run.expired || run.status === 124) phase = 'timeout';
  else if (run.status) phase = 'status';
  // A source rule: a hint with phase "source" names a construct the fix must not
  // use, such as a conversion for another type that prints the right value only
  // by luck, or one & in place of two. It blocks the pass whatever the output,
  // and gives its own hint.
  else if (sourceRule(spec, source) >= 0) phase = 'source';
  else if (!matches(run.out, spec.target)) phase = 'output';
  else if (spec.noWarnings && warnings.trim()) phase = 'warning';
  else if (spec.variant && (!variant || variant.missing)) phase = 'variant-missing';
  else if (spec.variant && (!variant.compile || variant.compile.status || variant.compile.expired || !variant.run)) phase = 'variant-error';
  else if (spec.variant && (variant.run.status || variant.run.expired || !matches(variant.run.out, reruns[last].target))) phase = 'variant-fail';
  // Every re-run must have been made, not only the first ones.
  else if (last < reruns.length - 1) phase = 'variant-missing';
  else return {phase: 'pass', pass: true, hint: -1};
  // The faulty program as given gets the general hint.
  if (normalise(source) === normalise(spec.faulty ?? '')) return {phase, pass: false, hint: -1};
  const output = run ? run.out.split('\n').map(line => line.replace(/[ \t]+$/, '')).join('\n').replace(/\n+$/, '') : '';
  if (phase === 'source') return {phase, pass: false, hint: sourceRule(spec, source)};
  const tests = {error: compile?.err ?? '', output, warning: warnings, source, code: splitSource(source).code};
  const hint = (spec.hints ?? []).findIndex(item => item.phase === phase &&
    ['error', 'output', 'warning', 'source', 'code'].every(name => item[name] === undefined || new RegExp(item[name], 'm').test(tests[name])) &&
    (item.sourceNot === undefined || !new RegExp(item.sourceNot, 'm').test(source)));
  return {phase, pass: false, hint};
}

// A check's re-runs with a changed value, in order: the first, then any more.
export function allVariants(variant) {
  return variant ? [variant, ...(variant.more ?? [])] : [];
}

const normalise = text => text.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
// A source rule reads one of two parts of the program. Its "source" pattern reads
// only the text of the string literals, one per line, with each %% (a literal
// percent sign) removed. So a rule about printf conversions never fires on the %
// operator. Its "code" pattern reads only the rest, so a rule about an operator
// never fires on a message that the program prints. Neither reads a comment.
const sourceRule = (spec, source) => {
  const {strings, code} = splitSource(source);
  return (spec.hints ?? []).findIndex(item => item.phase === 'source' && (item.source !== undefined || item.code !== undefined) &&
    (item.source === undefined || new RegExp(item.source, 'm').test(strings)) &&
    (item.code === undefined || new RegExp(item.code, 'm').test(code)) &&
    (item.sourceNot === undefined || !new RegExp(item.sourceNot, 'm').test(strings)));
};

export const stringText = source => splitSource(source).strings;

// The program's string literals, and its code with comments removed and the
// text inside quotes left out.
export function splitSource(source) {
  const strings = [];
  let code = '';
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '/' && source[index + 1] === '/') {
      while (index < source.length && source[index] !== '\n') index += 1;
      code += '\n';
    } else if (char === '/' && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2);
      index = end < 0 ? source.length : end + 1;
      code += ' ';
    } else if (char === '"' || char === "'") {
      let text = '';
      for (index += 1; index < source.length && source[index] !== char && source[index] !== '\n'; index += 1) {
        if (source[index] === '\\') text += source[index++];
        text += source[index] ?? '';
      }
      if (char === '"') strings.push(text.replace(/%%/g, ''));
      code += char + char + (source[index] === '\n' ? '\n' : '');
    } else code += char;
  }
  return {strings: strings.join('\n'), code};
}
