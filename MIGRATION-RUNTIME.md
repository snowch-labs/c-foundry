# Moving C Foundry onto runtime-linux v0.2.0-rc.1

## Status

Design and spike. Nothing here changes what a learner sees. `site/` is
unchanged. The spike lives in `experiments/runtime-v0.2/` and runs only
under its own local server. `runtime.json` at the repository root is the
pin the migration would use. No build, check or deploy reads it yet.

The target is the published prerelease `runtime-linux-v0.2.0-rc.1`:

- tag commit `ee56ff33fae72056af85d7a52d8ce80fc525749e`;
- `inventory.json` SHA-256
  `26c04f57cbf7bec96134b222b79f36f2dcaec6c1b1982721dbff61d28fd6c15e`;
- served at `https://snowch-labs.github.io/runtime-linux/v0.2.0-rc.1/`.

The rules come from shared's runtime release contract
(`docs/design/runtime-release-contract.md`, sections 3 and 5), the
offline design (`docs/offline-update-design.md`), the shared environment
design, the header design and course guide rules CDG-61 to CDG-67.

## What a learner gets

- **A fast start.** Linux starts from the release's warm GCC snapshot.
  On loopback, a first Build and run took 8.7 s, against about 12 s for
  the current site measured the same way. Every later build took 2 to
  3 s. The hosted figures are not measured yet (section 8).
- **A compiler choice on every lesson.** GCC by default. TinyCC on
  request: builds in about 1 s, with fewer warnings.
- **Linux kept across lesson changes,** as today.
- **A complete offline copy.** Save offline copy saves the lessons and
  asks the runtime to save itself. After that, lessons open and Build
  and run works with no connection.
- **Source links that never change at deploy.** Every page names the
  runtime release's own source files, with size and SHA-256, as static
  HTML.

## 1. How the course talks to the runtime

**Through the runtime's frame, not by importing the runtime.** The
course loads `frame.html` from `runtime_url` in a same-origin frame. It
sends commands to the frame over a `MessagePort`:

- `hello`, `status`, `start`, `run`, `stop`;
- `save`, `verify`, `remove`, `estimate`.

The course never imports `runtime.mjs` into its own page. The reasons:

- **The contract requires it.** The owner decided that a course always
  starts the runtime in its frame (contract section 5, "Its own HTML",
  and section 3, "Offline copies").
- **Offline works only this way.** Only a start in the frame reaches the
  runtime's own worker, `sw.js`, whose scope is the version folder. A
  start in the course page goes through the course's worker to the
  network, and fails offline. This was tested on 2026-12-20 and again
  by this spike (section 8).
- **The loader needs a document.** The frame is a document the runtime
  owns. Its CSP, worker and start checks are the runtime's, not the
  course's.
- **The course ships no runtime file.** It never fetches, stores or
  serves a runtime byte. Its checks can reject every runtime file by
  name, signature and digest (contract section 5, "What a course never
  ships").

**The adapter** is `frame-client.mjs`, about 80 lines:

- `readPin()` reads `runtime.json`. The course reads the runtime's
  address only from `runtime_url`.
- `runtimeFrame(url)` makes the one frame for the document. It waits
  for the frame's `runtime-frame-ready` message, connects a
  `MessageChannel`, and returns `call(cmd, args, progress)`.

`machine.mjs` keeps the shell's machine interface (`boot`, `exec`,
`destroy` and `memoryBytes`) and the course tasks. Only the start and the
guest change:

- `boot` calls `start` in the frame;
- `guest.run(script, input)` is `run` in the frame;
- `guest.close()` is `stop`.

The frame returns what `guest.run` returns today: `status`, `expired`,
`out` and `err`. So `pilot.mjs` and the home lesson need almost no
change.

**What goes away:**

- the course's own boot of the RC.4 profile (`base-runtime.mjs`) and its
  `linux/` folder;
- the HEAD request that checks the shared base source before a start.

Source availability is now checked in three places, none of them the
learner's page:

- the runtime's weekly source check;
- the runtime's `status.json`, which the frame reads before it starts a
  saved copy;
- the course's own checks on every pull request, before every deploy,
  and weekly (section 7).

## 2. Linux across lesson changes

The router swaps the page's `nav` and `main`, and keeps the footer and
everything else in `body`. The frame is a child of `body`, made once per
reading document. So the frame and its Linux live as long as the
document. The code runner, its idle timer and its Stop and Free controls
are the shell's, as today.

One rule matters: **the frame element is never moved, removed or set to
`display: none`.** Moving or removing a frame unloads its document, and
Linux with it. The frame is made 1 px, transparent, `inert` and
`aria-hidden`, at a fixed position. It is not hidden with `display`,
because some engines slow timers in frames they do not render.

In the spike, Next from Lesson 1.1 to Lesson 1.2 kept the same frame
window and the same Linux, with one start for the whole visit. A TinyCC
build on Lesson 1.2 took 0.6 s.

CDG-66 still has the known limit that the shell cannot cancel a single
build. Stop run stops Linux. The frame's `stop` does the same. A
per-build cancel would need a new runtime command, such as
`run({cancel})`.

## 3. The compiler choice

The owner decided: GCC by default, TinyCC as an opt-in fast build.

**Where.** Each lesson page carries, as static HTML beside Build and run:

```html
<label class="compiler-choice"><input type="checkbox" data-compiler> Build with TinyCC <small>(faster builds, fewer warnings)</small></label>
```

**State.** The choice is one course-wide setting,
`c-foundry:compiler`:

- `tinycc` means TinyCC;
- an absent key means GCC;
- every checkbox on the page follows it;
- a storage failure means GCC, with the shell's usual note.

A per-lesson memory would make a learner re-choose on every page, and
would make "which compiler built this?" harder to answer. The runner
panel shows the same setting as "Compiler for new builds".

**Lessons that need GCC** carry `data-compiler="gcc"` and a one-line
reason, for example "This lesson reads GCC's -Wextra warnings". There
the checkbox is disabled with that reason as its description, and the
build uses GCC. The per-chapter classification of the remaining old
lessons is separate work.

**Requests.** `pilot.mjs` passes `compiler` with each build. The
variant check uses the same compiler. The output names the compiler:
"Built with GCC 12.2" or "Built with TinyCC".

**When TinyCC cannot run.** TinyCC is in the warm snapshot. A normal
boot has GCC only. When the frame reports `restored: false`, a TinyCC
build ends with a status line, not compiler output, and does not say
"fix the first error":

> TinyCC is not available: Linux started without its fast start on this
> device. Clear "Build with TinyCC" to build with GCC.

The spike uses the compile-error path for this. The migration gives it
its own reply.

**The command.** It is the runtime's `tinycc` export, at the pinned
commit:

- the command;
- then `-o next main.c`;
- then the libraries.

The course cannot import `runtime.mjs`, so it carries the string. The
course check compares it with `runtime.mjs` from the pinned inventory
bytes. They are identical for v0.2.0-rc.1, checked by this spike.

**Tests.** CI builds every lesson that allows TinyCC with both compilers
and compares the output. A lesson that differs is marked GCC-only.

## 4. Header controls

| Control | Today | After the move |
| --- | --- | --- |
| Code runner | Starts the RC.4 guest in the page | Opens the same panel. Start code runner, Stop run, Stop startup and Free memory call `start` and `stop` in the frame. Keep ready works as today. Memory shows Unavailable until the frame reports the emulator's memory (question 6). |
| Source and licences | Links to the footer block | Unchanged. The block's content changes (section 5). |
| Manuals | GCC and printf pages | Unchanged. A lesson built with TinyCC still links GCC's manual for the language. |
| App status (info icon) | Online-only text and RC.4 links | Becomes **Offline** with the cloud-download icon, once the course offers a complete offline copy (section 6). It opens App status with Save offline copy. |
| Theme | | Unchanged. |

The first-start introduction keeps copying the block's links. The
existing code in `app.mjs` reads them from the block, so it needs no
change.

## 5. The source block

**Content.** Every page that can start Linux carries one block, headed
"Source and licences", in the footer. It is visible static HTML. It is
written from `runtime.json` and the pinned `inventory.json`:

- "runtime-linux v0.2.0-rc.1";
- the notices page: `runtime_url` followed by `index.html`;
- under "Complete corresponding source for exactly this version", each
  `source` row of the inventory, at its release-asset URL, with size
  and SHA-256:
  - `complete-corresponding-source.tar.gz`, 790,303,732 bytes,
    `ad14eda8be42ba91b8c35626e9b8aba6dd160884ef2262201fd6e680023a7613`;
  - `supplement-source.tar`, 1,925,120 bytes,
    `4809c7701eeba802940b56fb32c64a71f289663b6cef13c675ecfa973dafd2d3`;
  - `supplement-README.md`, 9,573 bytes,
    `411b5ee02668bf4ede6304f2f4a1269cd382caf7fc2a4c287a307b209b5525ec`;
  - `runtime-linux-source.tar.gz`, 174,164 bytes,
    `3dc347f2c1ed4fa1a4ce416471b7f11b62eb3b149804bbffe06c76cf9914c85e`;
- the release page:
  `https://github.com/snowch-labs/runtime-linux/releases/tag/runtime-linux-v0.2.0-rc.1`;
- the reporting route, the `report` address in the runtime's
  `release/site.json`;
- "Use trusted code only" and "Keep secrets out of the guest";
- the course's own MIT licence and the Material Symbols licence, as
  today.

The base source has the same bytes as the RC.4 base source on shared
Pages today, so the learner's download does not change.

**What is static and what is filled at deploy.** All of it is static,
and nothing is filled at deploy:

- A pin changes only in a reviewed pull request (contract section 5,
  "Pins").
- A script, `runtime_links.py`, writes the block into every page from
  `runtime.json` and the pinned inventory. The pull request that
  changes the pin commits the new block with it.
- CI fails if any page's block differs from what the script would write
  (contract step 5).

Today `release.py` fills `#release-sources` at deploy, because the
shared release that carries the runtime is chosen at deploy time. With
a pinned runtime, the course knows its runtime when the pull request is
reviewed, so the reviewed bytes are the deployed bytes.

**The save panel** carries the same items, plus the runtime's offline
archive:

- `runtime-linux-v0.2.0-rc.1-offline.tar`;
- 1,110,272,000 bytes;
- SHA-256 `3b02911da7f8a287733f2f6c4b8c77929fb674fe59f5724ca135772c91d39e3d`.

The archive's size and SHA-256 come from the release's asset metadata,
which the course check compares. The frame's own panel cannot show them,
because the archive holds the frame. The course page is not in the
archive, so it can.

## 6. Offline

Two copies, each saved by its owner, from one learner action.

**The runtime's copy.** Save offline copy in App status sends `save` to
the frame from the click's handler. The frame accepts a save only while
`navigator.userActivation` reports a fresh user action in the frame. A
click in the course page counts, because activation reaches same-origin
frames.

The spike tested both sides:

- a click saved all 1,214 files;
- a save sent seven seconds after the last action was refused with
  `needs-user-action`.

Where a browser does not report user activation, App status shows a
second frame, the frame's own panel, opened only for that purpose. The
running frame is never moved there.

**The course's copy.** The course adopts the shared shell's offline
support:

- `service-worker.js`, `offline.mjs` and `build-offline.mjs`;
- `release.json` with every course file;
- Save, Update, Repair and Remove;
- Export work and Import work;
- the clearing-site-data statement.

The course worker's scope is `/c-foundry/`. It never sees a runtime
request, and its caches hold no runtime file. The offline design's
verification step 10 checks this.

**"Downloaded and ready to use offline"** shows only when both copies
verify:

- the course's own release check;
- the frame's `verify`.

Remove offline copy removes only the course's caches. The runtime's copy
may serve other courses on the origin. App status offers a separate
"Remove saved Linux".

**Shared change needed.** The shared shell's `offline.mjs` has no hook
for a pinned runtime yet. It needs one: a `runtime` option whose `save`,
`verify` and `status` calls the course provides. The course passes its
frame adapter. This is a shared pull request, then a shell pin update
here.

**Measured.** The save fetched 271 MB, as Pages would compress it, in
10 s on loopback. Then, with every runtime request refused, a reload
restored Linux from the saved copy in 1.6 s. The first GCC build took
6.8 s.

## 7. Release flow, pins and CI

**Today:**

- shared's release workflow builds a C Foundry bundle from a reviewed
  C Foundry revision. The bundle holds the lessons, the RC.4 runtime,
  the supplement and the TinyCC snapshot;
- `release.py` deploys the newest attested shared release
  (`release.pin` `latest`) and fills each page's source block;
- `build.py` pins shared at `REV` for the RC.4 assembler
  (`pages/rc4.py`), the guest adapter and the test harness.
  `shared.sha256` pins those files.

**After the move, C Foundry needs no shared release.** It ships lessons
only. Its Pages site is `site/`, plus `runtime.json` at the site root,
plus the shell's offline files and `release.json`. The runtime is
released and attested by `runtime-linux`, which the course pins and
checks.

| Pin or file | After the move |
| --- | --- |
| `runtime.json` | New. The only runtime pin. It changes only in a reviewed pull request. |
| `release.pin`, `release.py`, the shared-release parts of `RELEASE.md`, `rc6_release.py`, `experiments/rc6/` | Retired one release after the switch (step 5 below). Until then they stay, so a rollback to the last shared release still works. |
| `build.py` `REV` and `shell.sha256` | Stay. They pin the shell copies and the test harness. They move only when the course adopts newer shell code, such as the offline hook. |
| `shared.sha256` | Shrinks to `LICENSE` and the harness's `package.json` and `package-lock.json`. `pages/rc4.py` and `templates/browser-linux/site/guest.mjs` leave it with the `linux/` assembly. |
| `course.sha256` | Stays: the reviewed lesson files. |
| `pages.sha256` | Stays: the digest of the built site's file list. That list now has no runtime rows. |

**Deploy.** `release.yml` builds the site from `main` after the checks,
uploads the Pages artifact and deploys. A deploy is a merge to `main`,
because the pin is in the reviewed tree. The deploy keeps the two
previous course releases under the course's release folders, as the
offline design requires, so an open tab and a saved copy keep their
files.

**CI.** A `runtime` job replaces `release-candidate`. It runs on every
pull request, before every deploy, and weekly. It runs the contract's
six checks:

1. The tag is a published prerelease at `commit`. This is a REST
   lookup.
2. `inventory.json` from the release has `inventory_sha256`.
3. `gh attestation verify inventory.json`, with the identity in section
   5 of the contract and `--source-digest` set to the commit.
4. Every Pages row is served at `runtime_url` with status 200, no
   redirect and the listed bytes. Every source file downloads
   anonymously with the listed bytes.
5. The static HTML rules hold, with each page's block equal to
   `runtime_links.py`'s output. The TinyCC string equals the pinned
   `runtime.mjs`.
6. `site/` holds no forbidden file: none by name, by content signature
   (ELF, WebAssembly, gzip, tar or cpio) or by digest against the
   inventory.

For check 4, a pull request checks each source file's status and
`Content-Length` and does not download the bytes. The weekly run and
the pre-deploy run download them in full (question 4).

**Browser test.** The browser test runs the lessons against the
release's own bytes. It downloads the offline archive asset, checks it
against the release's asset digest and the inventory, and serves it at
the same path on 127.0.0.1, as this spike does. Pull requests then do
not depend on Pages. The pre-deploy run and the weekly run repeat it
against the hosted `runtime_url`. Pages serves the runtime and the
course on one origin, so the frame is same-origin there too.

## 8. The spike

`experiments/runtime-v0.2/` has four files:

- `frame-client.mjs`;
- `machine.mjs`, a stand-in for `site/machine.mjs`;
- `serve.cjs`;
- `measure.cjs`.

`serve.cjs` serves two things on one 127.0.0.1 origin, at the same
paths as Pages:

- the course's unchanged `site/`, with the spike's `machine.mjs` and
  `frame-client.mjs` in place of `site/machine.mjs`;
- a runtime version folder.

It also does the following:

- It serves `runtime.json` with `runtime_url` moved to the local origin,
  path unchanged.
- It answers `status.json` with the version as hosted.
- It gzips as Pages does.
- It can refuse runtime requests, answer 404 for a file, and limit the
  runtime's bandwidth.

The spike's compiler checkbox is added by `machine.mjs` at run time. The
migration puts it in the static HTML.

```sh
# The release's offline archive, by REST, checked against the asset digest
gh api repos/snowch-labs/runtime-linux/releases/assets/<id> \
  -H 'Accept: application/octet-stream' > offline.tar
sha256sum offline.tar   # 3b02911d…3e3d
tar xf offline.tar --exclude='*/complete-corresponding-source.tar.gz'
export CHROMIUM=$(command -v google-chrome) NODE_PATH=<Playwright>
node experiments/runtime-v0.2/measure.cjs runtime-linux-v0.2.0-rc.1 8156 \
  main tinycc-first no-snapshot slow-40 slow-20 slow-10
```

### Measured

Chrome 158, headless, on one loopback machine:

- the runtime is v0.2.0-rc.1's own bytes;
- all 1,215 Pages rows matched `inventory.json`;
- the archive matched the release's asset digest;
- the course pages are `site/` at this branch's base.

Times are wall time from the click to the final status line. The start
and build columns are the spike's own marks around `start` and the
compile command.

| Case | Click to result | Start | Compile | Runtime bytes |
| --- | --- | --- | --- | --- |
| Lesson 1.1, first Build and run, GCC (warm restore) | 8.7 s | 1.5 s | 6.7 s | 26.7 MB to start, 0.6 MB during the build |
| Second GCC build | 2.8 s | | 2.5 s | 0 |
| Third GCC build | 2.3 s | | 2.0 s | 0 |
| TinyCC build after GCC | 1.3 s | | 1.0 s | 0 |
| Second TinyCC build | 0.9 s | | 0.6 s | 0 |
| Next to Lesson 1.2, TinyCC (same Linux) | 0.9 s | | 0.6 s | 0 |
| Lesson 1.2, GCC | 2.1 s | | 1.8 s | 0 |
| Fresh browser, TinyCC first | 4.8 s | 1.5 s | 2.7 s | as the first GCC case |
| Save for offline use | 10.1 s | | | 271 MB, 1,214 files |
| Reload with runtime requests refused, first GCC build from the saved copy | 8.9 s | 1.6 s | 6.8 s | 0 |
| Snapshot missing (normal boot), first GCC build | 15.1 s | 6.8 s | 7.8 s | 11.8 MB, then 26.4 MB during the build |
| Normal boot, TinyCC chosen | refused at once with the message above | | | |
| Runtime at 40 Mbit/s, first GCC build | 18.3 s | 7.5 s | 10.1 s | as the first case |
| Runtime at 20 Mbit/s, first GCC build | 23.6 s | 12.8 s | 10.2 s | as the first case |
| Runtime at 10 Mbit/s, first GCC build | 62.1 s | 30.6 s, **normal boot** | 30.9 s | 37.2 MB, then 26.4 MB |

What these say:

- **The start is fast. The first GCC build is not, yet.** The restore
  takes 1.5 s, but the first GCC compile after it takes 6.7 s, against
  2.0 to 2.5 s later. A normal boot's first compile took 7.8 s, so the
  warm snapshot saves about 1 s of it. The rest is probably the
  emulator compiling GCC's code paths for the first time, which no
  snapshot holds. This is reasoned, not measured.
- **TinyCC makes the first result about twice as fast**: 4.8 s against
  8.7 s.
- **Below about 15 Mbit/s, the fast start is lost.** The loader gives a
  restore 15 s in all, download included. At 10 Mbit/s the restore was
  cancelled after about 10 MB, Linux booted normally, and the learner
  waited 62 s without TinyCC. At 20 Mbit/s the restore held.
- **A saved copy removes the network from the start.** The restore from
  Cache Storage took 1.6 s, the same as from loopback.

### What was tested against real bytes, and what was not

**Tested against the release's own bytes,** served from 127.0.0.1 at the
Pages paths:

- the frame, its worker, the restore, GCC and TinyCC;
- Linux kept across Next;
- the save, and the refusal of a save without a learner action;
- a reload and start from the saved copy with the runtime host refused;
- the fallback to a normal boot;
- the TinyCC command string.

**Not tested:**

- **The hosted site.** `snowch-labs.github.io` is not reachable from the
  machine that ran the spike. Pages' real throughput, latency,
  compression and 429/503 answers are not in these numbers. The
  bandwidth cases are a model: one shared rate, no latency.
- **The attestation.** `gh attestation verify` could not reach the
  Sigstore trust roots from that machine. CI runs it.
- **Other engines and devices.** No Firefox, no Safari, no phone.
- **The course's offline copy.** There is no course worker in the spike,
  so the course pages stayed online during the offline case.
- **The home lesson.** The spike's machine serves the home task with
  GCC, untested.
- **Stop run, Free memory and the idle timer** with the frame.
- **A real course page change.** `site/` is unchanged. The spike swaps
  `machine.mjs` only in its own server.

## 9. Learner state

The origin stays `snowch-labs.github.io`, so all saved work stays:

- `c-foundry:pilot:<lesson>`;
- `c-foundry:first-program:1` and its `:work` key;
- the intro acknowledgement;
- the runner's idle choice.

No key is renamed:

- **New:** `c-foundry:compiler`. When it is absent, the build uses GCC,
  as today.
- **Retired:** the home page's "Restore a clean snapshot and use TinyCC"
  checkbox, which was never stored. The course-wide choice replaces it.
- **No offline copy to migrate:** today's site has none, so the first
  save is a first save.
- **A downloaded RC.12 offline bundle** keeps working on its own. It is
  served from the learner's machine and shares no storage with the site.

Programs built under RC.4 are in no browser storage. Each page builds
again from the saved `main.c`.

## 10. Rollback

**The runtime and the course are separate.** A course rollback never
touches `runtime-linux`. A runtime problem never needs a course change,
unless the course pins the affected version.

- **Course regression after the switch.** Revert the switch pull
  request and deploy `main`. The old path still works until step 5,
  because it is still in the tree and RC.12 is still published.
  `release.pin latest` deploys RC.12 again. Learner work is untouched.
  The runtime's saved copy stays in Cache Storage, unused, until the
  learner removes it.
- **A suspended or retired runtime version.**
  - Online, the frame warns and still starts.
  - For a rights withdrawal, the frame refuses with the notice, and the
    course shows it. The fix is a reviewed pull request that pins
    another version, or the rollback above while RC.12 is published.
- **After step 5,** a rollback is a revert of steps 5 and 3 together.
  So step 5 waits until the switch has run for one weekly cycle with no
  fault.

## 11. Pull requests, in order

| # | Pull request | What a learner sees after it |
| --- | --- | --- |
| 0 | This design and spike (draft) | Nothing |
| 1 | C Foundry: `runtime.json`, `runtime_links.py`, the `runtime` CI job with the six checks, the TinyCC string check. `frame-client.mjs` added under `site/` but not imported. | Nothing |
| 2 | Shared: the runtime hook in the shell's `offline.mjs`, a per-build cancel if wanted, and the guidance line on the compiler choice | Nothing in C Foundry |
| 3 | C Foundry, **the switch**: `machine.mjs` on the frame; the compiler choice on every lesson; the static source block; the Offline control with the course worker, release.json, export and import; `build.py` without `linux/`; the new deploy; `release.pin off` | The fast start, the TinyCC choice, Offline in the header, the new source links. Lessons and saved work unchanged. |
| 4 | C Foundry: the browser test against the hosted runtime before every deploy and weekly | Nothing |
| 5 | C Foundry: remove the old bundle path (`release.py`'s shared-release parts, `rc6_release.py`, `experiments/rc6/`, `release-candidate`, the shared-release parts of `RELEASE.md`) and trim `shared.sha256` | Nothing |
| 6 | Shared: drop C Foundry from the release manifest. RC.4 leaves shared Pages only when no live C Foundry release lists it. | Nothing |

**The draft pull request #16** (`fix/offline-source-links`) fills
`#release-sources` in the old bundle's pages. It matters only for a
shared release of C Foundry cut before step 3. It touches the same files
as steps 3 and 5:

- `site/chapters/first-program/lesson.mjs`;
- `release.py`;
- `RELEASE.md`;
- `tests/release-candidate.sh`;
- `course.sha256` and `pages.sha256`.

If no shared release of C Foundry is cut before step 3, #16 can close
as superseded: a lessons-only course has no bundle of its own. If it
merges first, step 3 rebases over it. The pin files are regenerated
anyway.

## 12. Questions for the owner

Each question has a recommendation.

1. **May the switch ship before the course's own offline copy?** CDG-61
   and the offline design require a complete offline copy from the
   first release that pins a runtime able to save itself. That needs the
   shared shell change (step 2).
   **Recommendation:** no. Keep the rule and ship the offline copy in
   the switch. The alternative is one release with online-only lessons
   and the runtime's save alone, which the rule does not allow.
2. **Is a first build of about 9 s acceptable with GCC as the default?**
   The warm snapshot made the start 1.5 s, but GCC's first compile
   still takes 6.7 s on this machine. TinyCC first takes 4.8 s in all.
   **Recommendation:** keep GCC as the default, as decided. Measure on
   the hosted site and on a mid-range laptop and phone before deciding
   anything else. Revisit if the hosted first result is over 10 s.
3. **Should the compiler choice be one course-wide setting, shown on
   every lesson?**
   **Recommendation:** yes. One setting, a checkbox beside Build and run
   on every lesson and in the runner panel, with GCC-only lessons
   marked.
4. **How much of the source check runs on every pull request?** The
   contract asks for "downloads anonymously with the listed bytes". The
   base source is 790 MB.
   **Recommendation:** on pull requests, check status and size by HEAD.
   Download every byte before every deploy and weekly.
5. **Ask runtime-linux to make the restore deadline depend on progress?**
   With a 15 s cap that covers the download, any connection under about
   15 Mbit/s pays for part of the snapshot, boots normally and loses
   TinyCC.
   **Recommendation:** yes, in the next runtime version. Cancel only
   after some seconds with no bytes received, or start the deadline
   after the download. Until then, the course says why TinyCC is not
   available and offers the saved copy.
6. **Ask runtime-linux for three small frame additions?** They are:
   - `tinycc` in `hello`, so the course stops copying the string;
   - the emulator's memory in `status`, for the runner panel;
   - a crash event, because today a crashed emulator is seen only when a
     run times out.

   **Recommendation:** yes, together, in the next runtime version. The
   course works without them.
7. **Close #16 as superseded?**
   **Recommendation:** yes, unless a shared release of C Foundry is
   wanted before the switch.
8. **Keep tags for course deploys?** With no shared release, the course
   has no tag of its own.
   **Recommendation:** tag each deploy `c-foundry-<date>-<short sha>`
   from the deploy job, for rollback and for the retained releases.
   Make no GitHub release.
