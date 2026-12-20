// Learner-facing messages of the chapter runner. No DOM, so tests can import it.

// The whole of main.c goes to the guest, never cut short. The guest limits
// every file a command writes to 48 KB (ulimit -f 96 in the shared guest
// interface), so a larger main.c, with the newline the page adds, is refused.
export const MAX_SOURCE_BYTES = 48 * 1024;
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

// Curly quotation marks, often pasted from a document. C needs straight ones.
export const CURLY_QUOTES = /[\u2018\u2019\u201C\u201D]/;
