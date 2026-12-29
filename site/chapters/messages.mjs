// Learner-facing messages of the chapter runner. No DOM, so tests can import it.
import { C_FILES, programFiles } from '../shell/program-files.mjs';

// A program of several files is one text with a line `#file NAME` before each file
// (site/shell/program-files.mjs). Chapter 14 has such programs: .c and .h files.
export const files = programFiles(C_FILES);
// Words for a place: "line 4 of count.c", or "line 4" in a program of one file.
export const where = (line, file) => file ? 'line ' + line + ' of ' + file : 'line ' + line;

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

// For the fix step: what happened, before any word about the output.
export function failedRun(status) {
  return EXIT_MEANINGS[status] ? 'Your program did not end as it should: ' + EXIT_MEANINGS[status] + '. Look at the line that you changed last.' :
    'Your program handed back ' + status + ' from main. A program that ends well hands back 0.';
}

// files: the program's files, [{name, text}], when it has several. Each must fit.
export function sizeMessage(text, files = null) {
  for (const {name, text: own} of files ?? [{name: 'main.c', text}]) {
    const bytes = encoder.encode(own + '\n').length;
    if (bytes > MAX_SOURCE_BYTES) return name + ' is ' + Math.ceil(bytes / 1024) + ' KB. This page builds files up to ' +
      MAX_SOURCE_BYTES / 1024 + ' KB. Make ' + name + ' shorter, then build again.';
  }
  return '';
}

// GCC reports the file limit as an internal compiler error and asks for a bug
// report. Neither is true here, so the page explains the limit instead.
const FILE_LIMIT = /File size limit exceeded/;
export const COMPILER_LIMIT_OUTPUT = 'GCC stopped because the files it makes for this program grew past ' +
  COMPILER_FILE_KB / 1024 + ' MB, the limit on this page. The cause is not a mistake in your code. ' +
  'Make the program smaller, then build again.';

export function compilerLimitReached(errors) {
  return FILE_LIMIT.test(errors);
}

// A file of Linux's disk that did not arrive, as the shell or the compiler
// reports it. A compiler message about a file of the program starts with its name, such as main.c.
export const FILE_MISSING = 'A file that Linux needs did not arrive. The cause is not a mistake in your code. ' +
  'Check your connection, then choose Build and run to start Linux again.';
export function fileMissing(errors) {
  return /^(?![A-Za-z_][\w-]*\.(?:[ch]|cu):)(?!\s).*: Input\/output error$/m.test(errors);
}

// Curly quotation marks, often pasted from a document. C needs straight ones.
// Inside a comment or a text in straight ones they are no mistake.
export const CURLY_QUOTES = /[\u2018\u2019\u201C\u201D]/;
export function curlyQuotes(source) {
  return CURLY_QUOTES.test(source.replace(/\/\/.*|\/\*[\s\S]*?\*\/|(["'])(?:(?!\1)[^\\\n]|\\.)*\1/g, ' '));
}
// GCC's linker, then TinyCC's.
const NO_MAIN = /undefined reference to `main'|undefined symbol 'main'/;

// A plain hint for a failed build, or '' when there is none.
export function buildHint(source, errors, compiler = 'gcc') {
  const curly = (files.split(source) ?? [{name: compiler === 'gpu' ? 'main.cu' : 'main.c', text: source}]).find(file => curlyQuotes(file.text));
  if (curly)
    return curly.name + ' contains curly quotation marks (“ ” or ‘ ’). Curly quotation marks often come from copying code out of a document. ' +
      'C needs straight quotation marks, so retype the curly ones in the editor.';
  // The linker's two messages in a program of several files. They name a function and the
  // files, but no line. A program of one file gets no such words, as before Chapter 14.
  const several = files.split(source) !== null;
  const [, caller, missing] = several ? /^([A-Za-z_][\w-]*\.c):\([^)]*\): undefined reference to `(\w+)'/m.exec(errors) ?? [] : [];
  if (missing && missing !== 'main')
    return 'The linker found no definition of ' + missing + ' in any file. ' + caller + ' uses it. The linker names no line.';
  const [, again, twice, first] = several ? /^([A-Za-z_][\w-]*\.c):\([^)]*\): multiple definition of `(\w+)'; (?:\S*?:)?([A-Za-z_][\w-]*\.c):/m.exec(errors) ?? [] : [];
  if (twice)
    return 'The linker found two definitions of ' + twice + ': in ' + first + ' and in ' + again + '. The linker names no line.';
  if (NO_MAIN.test(errors))
    return ({tinycc: 'TinyCC', gpu: 'Clang'}[compiler] ?? 'GCC') + ' found no function called main. Every program needs a function with that name, because the program starts in main. ' +
      'The error message in Output has no line number. ' +
      'Start with the include line and main as in Lesson 1.1, and check the spelling of main.';
  return '';
}

// The compiler's first error: its file, its line and its words, or null. A build
// can also fail without one that names a line, as when there is no main, when the
// linker finds no definition, or when it takes too long.
export function errorPlace(errors) {
  const [, file, line, words] = /^([A-Za-z_][\w-]*\.(?:[ch]|cu)):(\d+)(?::\d+)?: (?:fatal )?error: (.*)$/m.exec(errors ?? '') ?? [];
  return file ? {file, line: Number(line), words} : null;
}
// The files that the compiler's errors name, for the marks on the tabs.
export const errorFiles = errors => [...new Set([...String(errors ?? '').matchAll(/^([A-Za-z_][\w-]*\.[ch]):\d+(?::\d+)?: (?:fatal )?error: /gm)].map(found => found[1]))];

// The first error in a sentence. In a program of several files it names the file too.
export function firstError(compile, several = false) {
  const place = errorPlace(compile.err);
  return place ? 'The first error names ' + where(place.line, several ? place.file : undefined) + ': ' + place.words : 'The reason is below Build and run.';
}

// The text without the characters at its end that are among chars. A loop, not a
// pattern such as /[ \t]+$/: the pattern tries again from each space of a run that
// is not at the end, so its time grows with the square of the run. A program that
// prints 48 KB of spaces and then a letter would hold the page for a second or more.
function trimEnd(text, chars) {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1])) end -= 1;
  return text.slice(0, end);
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
  const trimmed = got.map(line => trimEnd(line, ' \t'));
  for (let index = 0; index < Math.max(want.length, trimmed.length); index += 1) {
    if (trimmed[index] === want[index]) continue;
    if (index >= want.length)
      return trimmed.slice(index).every(line => line === '') ?
        'Your output has an extra empty line after line ' + index + '. Check for one \\n too many.' :
        'Your output has more lines than ' + noun + '. Your output should end after line ' + index + '.';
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
// a run of a copy with one value changed. Returns the phase the attempt
// reached ('pass' when it is fixed) and the index of the hint to show, or -1
// for the lesson's general hint. A hint names its phase and may also need a
// pattern in the errors, the output, the warnings or the source. The patterns
// only choose a hint; they never pass an attempt. A source rule can stop one.
export function fixVerdict(result, spec) {
  const {compile = null, run = null, variant, warnings = '', source = ''} = result;
  const matches = (out, target) => compareOutput(out, target).startsWith('Your output matches');
  let phase, judged = null, rule = null, unreached = null;
  if (compile && (compile.expired || compile.status)) phase = 'build';
  else if (spec.inputs) {
    judged = judgeInputs(spec.inputs, result.results ?? []);
    if (!judged.pass) phase = judged.phase;
    // After the output here, so its hint can say that the output is right.
    else if ((rule = sourceRule(spec, source))) phase = 'source';
    else if (spec.noWarnings && warnings.trim()) phase = 'warning';
    else return {phase: 'pass', pass: true, hint: -1, praise: praise(spec, source), judged};
  } else if (!run || run.expired || run.status === 124) phase = 'timeout';
  else if (run.status) phase = 'status';
  // A source rule: a hint with phase "source" names a construct the fix must not
  // use, such as a conversion for another type that prints the right value only
  // by luck. It blocks the pass whatever the output, and gives its own hint.
  else if ((rule = sourceRule(spec, source))) phase = 'source';
  else if (!matches(run.out, spec.target)) phase = 'output';
  // The output is right, but the simulated GPU reported a mistake, such as a write past the end.
  else if (spec.gpu && run.err?.trim()) phase = 'gpu';
  else if (spec.noWarnings && warnings.trim()) phase = 'warning';
  // The line that the re-run changes must run: after a return, a change to it changes nothing.
  // The page sends no re-run then (pilot.mjs), so this is asked first.
  else if (spec.variant && ((unreached = unreachedVariant(spec.variant, source)) || !variant || variant.missing)) phase = 'variant-missing';
  else if (spec.variant && (!variant.compile || variant.compile.status || variant.compile.expired || !variant.run)) phase = 'variant-error';
  else if (spec.variant && (variant.run.status || variant.run.expired || !matches(variant.run.out, spec.variant.target))) phase = 'variant-fail';
  else if (spec.gpu && spec.variant && variant.run.err?.trim()) phase = 'gpu-variant';
  else return {phase: 'pass', pass: true, hint: -1, praise: praise(spec, source)};
  // The words for a line that never runs, put before the hint.
  const after = rule?.after ?? unreached?.word;
  // The faulty program as given gets the general hint.
  if (asGiven(source, spec)) return {phase, pass: false, hint: -1, judged};
  const output = judged ? result.results?.[judged.first]?.turns[judged.turn] ?? '' : run ? trimEnd(run.out.split('\n').map(line => trimEnd(line, ' \t')).join('\n'), '\n') : '';
  const tests = {error: compile?.err ?? '', output, warning: warnings, source, code: splitSource(source).code, turn: String(judged?.turn ?? '')};
  // A rule that only the part that runs breaks: its hint, which the whole program does not match.
  const hint = rule?.after ? rule.hint : (spec.hints ?? []).findIndex(item => item.phase === phase &&
    ['error', 'output', 'warning', 'source', 'code', 'turn'].every(name => item[name] === undefined || new RegExp(item[name], 'm').test(tests[name])) &&
    (item.sourceNot === undefined || !new RegExp(item.sourceNot, 'm').test(source)));
  return {phase, pass: false, hint, judged, ...after && {after}};
}

// The check of a fix whose program asks for input. sets: what the page typed, and
// what the program should show, {lines, turns, end}. turns[0] is what it prints
// before the first line, and turns[n] what it prints after line n. results: the
// runtime's result for each set. Every turn of every set must match. The page
// types a line only when the program waits, so the turns do not depend on speed.
// As in compareOutput, spaces at the ends of lines and one last newline are not
// compared. first and turn say where the first difference is, and phase what it is:
//   time, flood  it ran on without asking or ending, or kept printing
//   status       it crashed, or ended with an exit status other than 0
//   early        it ended while the set had more to type
//   more         it asked for more after the last line
//   output       it printed something else, or a message on standard error
// passed holds null for a set that was not run, because an earlier one ran out of time.
export function judgeInputs(sets, results) {
  const shown = text => text.split('\n').map(line => trimEnd(line, ' \t')).join('\n').replace(/\n$/, '');
  const judge = (set, result) => {
    const last = result.turns.length - 1;
    for (let turn = 0; turn < last; turn += 1)
      if (shown(result.turns[turn]) !== shown(set.turns[turn] ?? '')) return {phase: 'output', turn};
    const phase = result.state === 'time' ? 'time' : result.state === 'output' ? 'flood' : result.state === 'wait' ? 'more' :
      result.state !== 'exit' || result.status ? 'status' : last < set.turns.length - 1 ? 'early' :
      shown(result.turns[last]) !== shown(set.turns[last] ?? '') || result.err ? 'output' : null;
    return phase && {phase, turn: last};
  };
  if (!sets.length || results.length !== sets.length) return {pass: false, passed: sets.map(() => false), first: 0, phase: 'status', turn: 0};
  const verdicts = sets.map((set, index) => judge(set, results[index]));
  const first = verdicts.findIndex(Boolean);
  return {pass: first < 0, passed: verdicts.map((item, index) => results[index].state === 'skip' ? null : !item), first, ...(first < 0 ? {} : verdicts[first])};
}

// What the page typed and what the program did, in one sentence: the learner can
// type the same and see it.
export function inputFailure(set, result, {phase, turn}) {
  const before = !turn ? 'Before the page typed anything, your program ' :
    'The page typed ' + many(set.lines.slice(0, turn).map(line => line || 'an empty line'), list) + ', and your program ';
  return before + {
    time: 'ran on without ending or asking for more input.',
    flood: 'kept printing and never stopped.',
    status: EXIT_MEANINGS[result?.status] ? 'stopped with an error: ' + EXIT_MEANINGS[result.status] + '.' :
      result?.status ? 'handed back ' + result.status + ' from main. A program that ends well hands back 0.' : 'stopped with an error.',
    early: 'ended too soon.',
    more: 'asked for more input.',
    output: result?.err?.trim() && result.turns[turn]?.trim() === set.turns[turn]?.trim() ? 'printed the right lines, but also a message about a mistake.' :
      difference(result?.turns[turn] ?? '', set.turns[turn] ?? ''),
  }[phase];
}
// What it printed and what it should print, when each is one short line that looks different on the page.
function difference(got, want) {
  const [mine, right] = [got, want].map(text => text.trim().replace(/[^\S\n]+/g, ' ')), short = text => /^.{1,40}$/.test(text);
  if (!mine) return 'printed nothing' + (short(right) ? ', and should print “' + right + '”.' : '.');
  return short(mine) && short(right) && mine !== right ? 'printed “' + mine + '”, not “' + right + '”.' : 'printed something else.';
}
// What the page typed in all its runs, for a pass. With several lines in a run, the runs stand apart.
// More than ten lines are too long to read: the first three and the last one stand for them.
function many(lines, join) {
  return lines.length > 10 ? `${lines.slice(0, 3).join(', ')} and so on to ${lines.at(-1)}` : join(lines);
}
export const typedSets = sets => 'The page typed ' + (sets.some(set => set.lines.length > 1) ?
  sets.map(set => many(set.lines, lines => lines.join(', '))).join('; then ') : list(sets.map(set => set.lines[0]))) + ', and your program was right each time.';
export const list = words => words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1);

// What the status line says when a program that asks for input has ended.
export function endMessage(turn, timeout) {
  if (turn.state === 'time') return 'The program ran for ' + timeout + ' seconds without ending or waiting for you, so the page stopped the program. Look for a loop that never ends.';
  if (turn.state === 'output') return 'The program kept printing and never waited for you, so the page stopped the program. Look for a loop that never ends.';
  if (turn.state === 'stop') return 'You stopped the program.';
  if (turn.state === 'gone') return 'The program is no longer running. Choose Build and run to run the program again.';
  return turn.status ? exitMessage(turn.status) : 'The program ended.';
}

// Is this the faulty program as the page gave it? Empty lines and spaces
// change nothing, except for spaces inside quotation marks, a word or a sign like <=.
// A comment counts as a change: one that never ends stops the build.
function bare(text) {
  let out = '', gap = false, word = false;
  for (const part of text.match(/#.*|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\/\/.*|\/\*[^]*?(?:\*\/|$)|\s+|\w+|[^]/g) ?? []) {
    if (/^\s/.test(part)) { gap = true; continue; }
    // A line that starts with # ends with its line: the next line cannot move up to it.
    if (part[0] === '#') { out += part.replace(/\s+/g, '') + '\n'; [gap, word] = [false, false]; continue; }
    const now = /^\w/.test(part);
    out += (gap && out && now === word ? ' ' : '') + part;
    [gap, word] = [false, now];
  }
  return out;
}
export const asGiven = (source, spec) => bare(source) === bare(spec.faulty ?? '');
// A source rule reads the program with its comments dropped. Its "source" pattern
// reads only the text of the string literals, one per line, with each %% (a literal
// percent sign) removed, so a rule about printf conversions never fires on the %
// operator. Its "code" pattern reads only the rest, so a rule about an operator
// never fires on a text.
// A rule reads the whole program, and then the part of it that runs (deadCode): a
// required line that stands only after a return is no line, as if it were not there.
// after: the word that ended the dead part, when only the part that runs breaks the rule.
const ruleIn = (spec, source) => {
  const {strings, code} = splitSource(source);
  return (spec.hints ?? []).findIndex(item => item.phase === 'source' && (item.source !== undefined || item.code !== undefined) &&
    (item.source === undefined || new RegExp(item.source, 'm').test(strings)) &&
    (item.code === undefined || new RegExp(item.code, 'm').test(code)) &&
    (item.sourceNot === undefined || !new RegExp(item.sourceNot, 'm').test(strings)));
};
const sourceRule = (spec, source) => {
  const whole = ruleIn(spec, source);
  if (whole >= 0) return {hint: whole};
  const {live, word} = deadCode(source);
  const running = live === source ? -1 : ruleIn(spec, live);
  return running >= 0 ? {hint: running, after: word} : null;
};

// Which words a right program gets: a fix may be right in more than one way, and the
// page's words for one way would be false for another. spec.passes holds a "code" pattern
// (read as a source rule's) for each other text; -1 is the page's usual text.
const praise = (spec, source) => {
  const {code} = splitSource(source);
  return (spec.passes ?? []).findIndex(pattern => new RegExp(pattern, 'm').test(code));
};

export const stringText = source => splitSource(source).strings;

// A line that never runs does not meet a rule (CDG-196). In a block between { and },
// the statements after a return, exit, abort, break, continue or goto never run, up
// to the block's } or to the next label (case, default or a goto label), where the
// program can come in again. A return inside an if or a loop without braces, as in
// `if (p == NULL) return 1;`, ends nothing: the next line runs when the if is false.
// A return in braces of its own, as in `if (p == NULL) { return 1; }`, ends only those braces.
// Returns the program with the dead statements blanked out (their newlines kept, so
// lines keep their numbers), and the word that ended the first dead part.
const ENDS = new Set(['return', 'break', 'continue', 'goto']);
const STOPS = new Set(['exit', 'abort', '_Exit', 'quick_exit']);
export function deadCode(source) {
  const tokens = [];
  for (let index = 0, lineStart = true; index < source.length;) {
    const char = source[index];
    if (char === '\n') { lineStart = true; index += 1; continue; }
    if (/\s/.test(char)) { index += 1; continue; }
    // A line of the preprocessor, or a #file line, is not code in a block.
    if (lineStart && char === '#') {
      while (index < source.length && source[index] !== '\n') index += source[index] === '\\' ? 2 : 1;
      continue;
    }
    lineStart = false;
    if (char === '/' && source[index + 1] === '/') {
      while (index < source.length && source[index] !== '\n') index += 1;
    } else if (char === '/' && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2);
      index = end < 0 ? source.length : end + 2;
    } else if (char === '"' || char === "'") {
      const start = index;
      for (index += 1; index < source.length && source[index] !== char && source[index] !== '\n'; index += 1)
        if (source[index] === '\\') index += 1;
      index += 1;
      tokens.push({text: char, start});
    } else {
      const word = /^(?:[A-Za-z_]\w*|\d[\w.]*)/.exec(source.slice(index, index + 64))?.[0] ?? char;
      tokens.push({text: word, start: index});
      index += word.length;
    }
  }
  const text = at => tokens[at]?.text;
  // The : that ends case 2:, default: or a goto label such as again:, but not the : of a ?: (or of
  // a bit-field). Found in order, since a label starts a statement only after an earlier ; { } or label.
  const labelColons = new Set();
  const begins = at => at === 0 || [';', '{', '}'].includes(text(at - 1)) || labelColons.has(at - 1);
  for (let at = 0; at < tokens.length; at += 1) {
    if (!begins(at)) continue;
    if (text(at) === 'case') {
      for (let end = at + 1, depth = 0; end < tokens.length && text(end) !== ';'; end += 1) {
        if (['(', '['].includes(text(end))) depth += 1;
        else if ([')', ']'].includes(text(end))) depth -= 1;
        else if (text(end) === '?') depth += 1;  // a ?: inside the case value
        else if (text(end) === ':' && !depth) { labelColons.add(end); break; }
        else if (text(end) === ':') depth -= 1;
      }
    } else if (/^[A-Za-z_]/.test(text(at)) && text(at + 1) === ':') labelColons.add(at + 1);
  }
  const label = at => begins(at) && (text(at) === 'case' || /^[A-Za-z_]/.test(text(at)) && labelColons.has(at + 1));
  // A goto label (not case or default) in a block nested in a dead part: goto can jump in there.
  const gotoLabel = at => label(at) && text(at) !== 'case' && text(at) !== 'default';
  const ranges = [], blocks = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const block = blocks.at(-1), token = tokens[at];
    if (block?.dead) {
      if (token.text === '{') { block.nested += 1; continue; }
      if (token.text === '}' && block.nested) { block.nested -= 1; continue; }
      if (token.text === '}' || !block.nested && label(at) || block.nested && gotoLabel(at)) {
        ranges.push({start: block.dead.start, end: token.start, word: block.dead.word});
        block.dead = null;
        // Past a label in nested braces, those braces are open blocks again.
        for (; block.nested; block.nested -= 1) blocks.push({dead: null, nested: 0});
      } else continue;
    }
    if (token.text === '{') blocks.push({dead: null, nested: 0});
    else if (token.text === '}') blocks.pop();
    else if (blocks.length && begins(at) && (ENDS.has(token.text) || STOPS.has(token.text) && text(at + 1) === '(')) {
      // The end of this statement: its ; outside any brackets.
      let depth = 0, end = at + 1;
      for (; end < tokens.length; end += 1) {
        if (['(', '[', '{'].includes(text(end))) depth += 1;
        else if ([')', ']', '}'].includes(text(end))) { if (--depth < 0) break; }
        else if (text(end) === ';' && !depth) break;
      }
      if (text(end) !== ';') continue;
      blocks.at(-1).dead = {start: tokens[end].start + 1, word: token.text};
      at = end;
    }
  }
  for (const block of blocks) if (block.dead) ranges.push({start: block.dead.start, end: source.length, word: block.dead.word});
  // Only a part that holds more than spaces and comments counts.
  const dead = ranges.filter(range => splitSource(source.slice(range.start, range.end)).code.trim());
  let live = '', from = 0;
  for (const range of dead.sort((a, b) => a.start - b.start)) {
    live += source.slice(from, range.start) + source.slice(range.start, range.end).replace(/[^\n]/g, ' ');
    from = range.end;
  }
  return {live: live + source.slice(from), word: dead[0]?.word ?? ''};
}

// Words for a check that the program meets only in lines that never run.
export const neverRuns = word => 'A line after ' + word + ' never runs, so the page does not count it.';

// A changed-value re-run changes a line that runs. Where a line for it (the second
// change first, as pilot.mjs makes it) stands only after a return, returns which it
// is and the word that ends the part, so the page refuses the re-run. Else null.
export function unreachedVariant(variant, source) {
  if (!variant) return null;
  const {live, word} = deadCode(source);
  for (const item of [variant.also, variant].filter(Boolean)) {
    if (!new RegExp(item.pattern).test(source)) return null;
    if (!new RegExp(item.pattern).test(live)) return {find: item.find, word};
  }
  return null;
}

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
