# First program startup benchmark

Run this private experiment on a trusted Linux x86-64 machine. The live
control only loads the published lesson. Everything else uses a local
copy of that same lesson and an in-memory test server. The benchmark
never sends an experimental image to GitHub or writes one as a result.
Do not use a shared computer or a browser with learner data.

## Set up

1. Build the reviewed RC.4 fixture using the repository README. Run
   from the C Foundry root with the locked Playwright harness installed.
   The published inventory hash is checked before the experiment.
2. Set SHARED to the absolute path of the shared RC.6 research checkout.
   The normal site build retains its original shared revision. This
   separate checkout supplies only the opt-in benchmark runtime.
3. Set MUSL to a local static installation of musl 1.2.3. The test used
   musl-1.2.3.tar.gz from musl.libc.org, SHA-256
   7d5b0b6062521e4627e099e4c9dc8248d32a30285e959b7eecaa780cf8cfd4a4,
   configured with `--disable-shared` and an absolute prefix. The build
   used Debian GCC 14.2.0-19. Verify any helper mismatch before proceeding.
4. Set TCC_DEB to Debian amd64 tcc 0.9.27+git20200814.62c30a4a-1.
   Use a verified Debian package. The script checks its SHA-256 and
   the fixture checks the extracted inputs again. No binary is in Git.
5. Set CHROMIUM if the executable is outside /usr/bin/chromium. Use a
   Chromium version with Uint8Array base64 and hex conversion support.

~~~sh
bash experiments/rc6/run.sh > .work/times.jsonl
python3 experiments/rc6/report.py .work/times.jsonl
~~~

For a shorter run use `bash experiments/rc6/run.sh block +staged rc4 staged raw`.
A plus creates a new clean guest. Every timed trial starts a fresh browser.
Set NETWORK=limited for a loopback-only run with Chromium emulating
100 Mbps down, 20 Mbps up and 40 ms latency. Do not use that setting
with the live control. Each trial is independent. Preserve failures and
check the process exit code before interpreting results.

## Comparisons

| Mode | Boot | Compiler |
|---|---|---|
| live | Deployed RC.4 on Pages | GCC |
| rc4 | Exact RC.4 lesson on loopback | GCC |
| tinyboot | Conventional Linux, install tools after boot | TinyCC |
| cold | Restore at agent readiness | GCC packs |
| warm | Restore after disposable GCC compile | GCC packs |
| packed | Same warmed state, rely on individual verified blocks | GCC |
| tiny | Restore after installing TinyCC | TinyCC |
| primed | Restore after disposable TinyCC compile | TinyCC |
| eager | Same primed state plus GCC packs | TinyCC |
| staged | Also install the session helper before capture | TinyCC |
| raw | Same staged machine without gzip wrapping | TinyCC |
| stdin | Same staged gzip state, compile directly from standard input | TinyCC |

The lesson checks source availability on every start. The harness
replaces only the pinned lesson's boot call and labels the alternative
compiler in the local page. It checks North, edits the actual C source,
then checks South. There is no reading delay, early VM start in the trial,
or precomputed learner output. A disposable capture compile does not run
the program. Compile error recovery and GCC fallback use the check case.
Broken state and wrong machine identity use broken and badkey. All three
need +staged first. Those controls are separate from the speed cohorts.

TinyCC is a test choice for this small exercise. Other prefixes and
compiler failures use GCC, and further compiles stay on GCC in that VM.
The simple prefix check is not a compatibility guarantee. The actual
course promises GCC. An alternative requires differential tests for
diagnostics, headers, flags and generated code and clear learner wording.

## Keep it private

The runtime is a shared dependency. The course owns its compiler inputs.
The local server reconstructs omitted blocks in memory and serves only
the test fixture. The default Pages output, published source links and
deployment workflow exclude the experiment. The source offer for the
original machine does not cover this new combination. Keep the original
Debian package, copyright, sources, packaging and relinking evidence.
Review TinyCC, libtcc1, included headers, generated code, musl, guest
state, notices, privacy, isolation and retention before distribution.
The original libtcc1 file exception cannot be applied to the entire
toolchain. No new distribution approval is implied.

## Repeat the follow-up runs

Run the main command above without NETWORK set. Then run these two
short comparisons separately on an otherwise idle host.

~~~sh
NETWORK=limited bash experiments/rc6/run.sh \
  block +staged rc4 staged raw block +staged staged raw rc4 \
  block +staged raw rc4 staged > .work/limited.jsonl
bash experiments/rc6/run.sh \
  block +staged rc4 staged stdin block +staged staged stdin rc4 \
  block +staged stdin rc4 staged stdincheck > .work/stdin.jsonl
~~~

Repeat the second command with NETWORK=limited and write the log to
.work/limited-stdin.jsonl.

Use report.py on each log separately. The stdin comparison removes
the temporary main.c write. It keeps the rename after successful
compilation and sends the original text to GCC on a TinyCC error.
The stdincheck trial exercises the same recovery cases as check.
Run `python3 experiments/rc6/verify.py` to audit the recorded [results](RESULTS.md).
