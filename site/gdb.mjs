// GDB for the lessons that teach it (Chapter 15). GDB is in runtime-linux's
// add-on set gdb (GDB and Python 3.11, about 41 MB): Linux downloads those
// files the first time GDB starts. The lesson says so before its first build.
//
// The page types into a program on a terminal of its own (program-input.mjs,
// and the runtime's console). The runtime takes a program as waiting only when
// it is blocked reading that terminal. GDB itself waits in poll(), so the
// learner's lines go through a small script, debug: the script waits on the
// terminal, and GDB reads each line from a pipe. Before each prompt GDB tells
// the script, in gdb-ready, that it has finished the line before. GDB and the
// program write to the terminal themselves, so what the learner sees is GDB's
// own output, in order.
//
// course.gdb makes GDB quiet in two places, and changes nothing else:
// - GDB's start-up lines between run and the first stop (Starting program,
//   and two lines about the C library's threads) go nowhere. The reason for
//   that first stop, a signal or the end of the program, is then said again
//   in GDB's own words, because those lines were in the part that went nowhere.
// - The program reads from /dev/null: GDB's commands come through its own
//   standard input, which the program would otherwise share.
// Commands that read more lines after their own (commands, define, python and
// the like) would wait for a prompt that never comes, so the script refuses
// them, as does a command that starts a shell or an editor.

export const GDB_SETTINGS = String.raw`set confirm off
set pagination off
set width 0
set exec-wrapper sh -c 'exec "$0" "$@" < /dev/null'
python
import gdb

def ready():
    with open("gdb-ready", "w") as f:
        f.write("\n")
gdb.events.before_prompt.connect(ready)

quiet = False
pid = 0
NAMES = {11: "SIGSEGV, Segmentation fault", 8: "SIGFPE, Arithmetic exception", 6: "SIGABRT, Aborted"}
def started(event):
    global pid
    pid = gdb.selected_inferior().pid or pid
gdb.events.new_objfile.connect(started)
def said():
    global quiet
    if not quiet:
        return
    quiet = False
    if gdb.selected_inferior().pid == 0:
        code = gdb.convenience_variable("_exitcode")
        if code is None:
            return
        code = int(code)
        print("[Inferior 1 (process %d) exited %s]" % (pid, "normally" if code == 0 else "with code %02o" % code))
        return
    try:
        number = int(gdb.parse_and_eval("$_siginfo.si_signo"))
    except gdb.error:
        return
    if number in NAMES:
        print("\nProgram received signal " + NAMES[number] + ".")
end
define hook-run
python quiet = True
set logging redirect on
set logging file /dev/null
set logging enabled on
end
define hook-stop
set logging enabled off
python said()
end
`;

export const GDB_SCRIPT = String.raw`#!/bin/sh
rm -f gdb-in gdb-ready && mkfifo gdb-in gdb-ready || exit 1
{ gdb -q -nx -iex 'set style enabled off' -x course.gdb ./program < gdb-in; kill -USR1 $$; } &
exec 4<> gdb-ready 3> gdb-in
trap 'exit 0' USR1
while IFS= read -r ok <&4; do
  while IFS= read -r line || exit 0; do
    set -f; set -- $line; set +f
    case "${'$'}{1:-}" in
      comm|comma|comman|command|commands|def|defi|defin|define|doc|docu|docum|docume|documen|document|\
py|pyt|pyth|pytho|python|pi|python-interactive|if|wh|whi|whil|while|she|shel|shell|!*|ed|edi|edit|tui|\
comp|compi|compil|compile|expression)
        echo "This page's GDB does not take $1. Type another command."
        printf '(gdb) ' ;;
      *) break ;;
    esac
  done
  printf '%s\n' "$line" >&3
done
`;

// Writes both files into the lesson's folder. Course text only: the learner's
// code reaches the guest on standard input, never as a command.
export function gdbFiles(directory) {
  return ['cd ' + directory + ' || exit 1',
    "cat > course.gdb <<'COURSE_GDB'", GDB_SETTINGS + 'COURSE_GDB',
    "cat > debug <<'COURSE_DEBUG'", GDB_SCRIPT + 'COURSE_DEBUG',
    'chmod +x debug'].join('\n');
}

// GDB's first start in a Linux reads its files, which come from the network the
// first time. This start has no time limit of the lesson's.
export const GDB_FIRST = 'timeout -s TERM -k 5 600 gdb -q -nx -batch -ex "python import gdb" >/dev/null 2>&1';
export const GDB_DOWNLOAD = 'Starting GDB. The first time, Linux downloads it: about 41 MB…';
export const GDB_STARTING = 'Starting GDB…';
