# Moving C Foundry onto runtime-linux v0.2.0-rc.1

## Status

Design and spike. Nothing here changes what a learner sees. `site/` is
unchanged. The spike lives in `experiments/runtime-v0.2/` and runs only
under its own local server. `runtime.json` at the repository root is the
pin the migration would use. No build, check or deploy reads it here.
Step 1 (#18) brings the same pin to `main` with its checks.

The spike targets the published prerelease `runtime-linux-v0.2.0-rc.1`.
Keeping files as you go needs a later runtime version (section 6).
runtime-linux `main` is `228c9a7`; its offline files and `runtime/` match
the tag. Release v0.2.0-rc.1:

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
- **Offline.** At the switch, on rc.1, one offer to save the course,
  about 320 MB. With the next runtime version, keep as you go: Linux
  files that a visit fetches are kept, checked, so the next visit
  downloads no runtime file. After the first successful build, the
  course offers the core set: "Save this course for offline use? About
  90 MB more." Add-ons such as GDB are offered when a lesson needs them
  (section 6).
- **A shorter footer.** "Source and licences" is one closed line on each
  lesson page. It opens without scripts. The safety line moves beside
  Build and run (section 5).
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
| Source and licences | Links to the footer block | Still links to the block. The link now also opens it, because the block is closed by default (section 5). |
| Manuals | GCC and printf pages | Unchanged. A lesson built with TinyCC still links GCC's manual for the language. |
| App status (info icon) | Online-only text and RC.4 links | Becomes **Offline** with the cloud-download icon (section 6). It shows the background download's progress, and opens App status with the offline settings rows. |
| Theme | | Unchanged. |

The first-start introduction keeps copying the block's links. The
existing code in `app.mjs` reads them from the block and skips only
links under a `hidden` attribute. A closed `<details>` is not
`hidden`, so this code needs no change. The click handler for
`data-source-link` links gains one line: it opens the block's
`<details>` before it scrolls and moves focus.

## 5. The source block

**Content.** Every page that can start Linux carries one block, headed
"Source and licences", in the footer. It is static HTML. Its runtime
part is written from `runtime.json` and the pinned `inventory.json`:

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
- the course's own MIT licence and the Material Symbols licence, as
  today.

The base source has the same bytes as the RC.4 base source on shared
Pages today, so the learner's download does not change.

**One closed line (owner decision, 2026-12-21).** The block is
collapsed to one line, closed by default:

- The line "Source and licences" stays visible on every lesson page. It
  opens without scripts, because it is a standard `<details>` and
  `<summary>`.
- The content inside stays complete, and stays in the offline copy.
- The safety line "Use trusted code only. Keep secrets out of the
  guest." leaves the block. It sits beside Build and run, once per
  page, as visible static text.

This needs a shared rule change with a licensing recheck first. The
shared docs author is drafting it. The course change ships with the
switch (step 5), not before, and not until that rule change has merged.

*Where the wrapper goes.* The `<section id="source-and-licences">`
keeps its id, `tabindex` and `aria-labelledby`, so every link to it
still works. Inside it:

```html
<section id="source-and-licences" class="source-block" tabindex="-1" aria-labelledby="source-and-licences-title">
<details class="source-details">
<summary><h2 id="source-and-licences-title">Source and licences</h2></summary>
<!-- runtime_pin.py block output, unchanged -->
<!-- until step 7: <div id="release-sources" data-release hidden>…</div>, unchanged -->
<p class="source-links"><span>This course:</span> …</p>
</details>
</section>
```

- The wrapper sits outside `#release-sources`. Shared #56 lets shared's
  stage accept a bundle page that differs from the reviewed page only
  inside that element. The wrapper is part of the reviewed page, so
  that allow-list is untouched. Nothing adds `open` to a page in the
  bundle or at deploy.
- `runtime_pin.py block` writes no heading, disclosure or `hidden`
  attribute, so the page decides how the block shows. A unit test
  places it in a closed `<details>` and runs check 5.
- The header link, the runner panel's short link and the home lesson's
  link open the `<details>` before moving to it. Without scripts, the
  link lands on the summary line, one click from the content.

*Phone layout.* The summary is one line with a tap target at least
44 px high, as the block's links are today. Open, the content is one
column below 56rem, with SHA-256 values wrapping (the existing
`word-break: break-all`). From 56rem it keeps today's two columns. The
runner panel covers a phone's screen, so its link still closes the
panel first, then opens the block.

*Checks that test visibility, and how they change.*

| Check | Today | At the switch |
| --- | --- | --- |
| `experiments/rc6/static/check.cjs` | The block, the warning and the notices link are visible; `#release-sources` is visible in the bundle | The summary is visible and the `<details>` is closed on load. The warning is visible beside Build and run. After a click on the summary, the notices link and every source link are visible. Removed at step 7 with the old path. |
| `release.py` (`reviewed`) | The home page says both warning sentences and links to `linux/site/index.html` in static HTML. Its parser cannot see a closed `<details>` | The warning check still passes: the sentences move, but stay visible static text. The link check passes, because the link is still in the static HTML. Removed at step 7. |
| `tests/test_pilot.py` | The warning is inside the block, once | The warning is beside Build and run, once, and not in the block. The block's `<details>` has no `open`, and its `<summary>` holds the heading. |
| `tests/browser.cjs`, `tests/release-browser.cjs` | The block and the warning are visible | The summary is visible and closed. The warning is visible beside Build and run. The links are visible once opened by the summary, and by the header link. One extra run with scripts off checks that the summary opens. |
| `runtime_pin.py html` (check 5) | Not run | Each page carries the block once, inside the section. |

**What is static and what is filled at deploy.** All of it is static,
and nothing is filled at deploy:

- A pin changes only in a reviewed pull request (contract section 5,
  "Pins").
- `runtime_pin.py block` writes the runtime part of the block from
  `runtime.json` and the pinned inventory (step 1, #18). The switch
  writes it into every page. A pull request that changes the pin
  commits the new block with it.
- CI fails if any page's block differs from what the script would write
  (contract step 5, `runtime_pin.py html`).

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

## 6. Offline: keep as you go

The owner decided this on 2026-12-21. It replaces a single "Save offline
copy" button as the first step. Later the same day the owner also
decided the offline save is split into sets: a core set first, and
add-on sets offered when a lesson needs them (see "Sets" below).

Both need the next runtime version (question 14). C Foundry switches on
v0.2.0-rc.1 first. With rc.1 there is no keeping, and the offer is
rc.1's full save: "Save this course for offline use? About 320 MB."
The design below is what the course does once it pins that next
version.

### The four steps

1. **Start at once, as now.** No prompt, no download question.
2. **Keep what the lesson fetches.** Every runtime file that a visit
   fetches is kept in the site's own storage, checked against its
   SHA-256. A repeat visit then fetches no runtime file, and does not
   depend on the browser's ordinary cache. There is one extra download,
   so that no kept binary is in the browser without its notices: before
   it keeps any other file of a version, keeping fetches and checks the
   version's offline manifest and every notice and licence file. For
   v0.2.0-rc.1 that is 256 files, 6.73 MB (241 `notice` rows and 15
   `licence` rows in `inventory.json`). The owner chose every notice
   and licence file on 2026-12-21. It replaces the earlier answer to
   question 13. The licensing recheck corrected the count from 244
   files, 6.4 MB. This download is small and needs no consent, but the
   offline design no longer says "nothing extra is downloaded".
3. **Offer the core set after the first successful build:**

   > Save this course for offline use? About 90 MB more.
   >
   > [Save for offline use] [Not now]

   The core set is everything Chapters 1 and 2 need, about 126 MB in
   all. The size is worked out on the page from the core set's files
   still missing, with shared blocks counted once, and rounded to the
   nearest 10 MB. After a first visit keeps about 31 MB of runtime
   files and 6.7 MB of notices, about 88 MB is left, which shows as
   "About 90 MB more". It was 290 MB for the full save before the sets.
   The offer says "this course", not "the whole course", because add-on
   sets come later. The offer is a
   notice under the lesson's status line. It takes no focus and does not
   block the page. If the learner says yes, the rest downloads in the
   background while they keep working. Progress shows in the header's
   Offline control.
4. **Remember the answer in course settings,** and show there how much is
   saved, with a button to remove it.

### Sets

Decided 2026-12-21, by the simple route: one disk, as today, with only the
offline save split into sets. The disk is not slimmed. The sizes were
measured on the v0.2.0-rc.1 archive by restoring the machine and mapping
every file of the c-dev disk image to its 256 KiB blocks.

| Set | What it holds | Size |
| --- | --- | --- |
| Core | Machine, modules, pages, the warm snapshot, the base disk, all licences, common licences and notices, and 213 c-dev blocks: GCC, TinyCC, make, binutils, nano | 126.1 MB (156.6 MB with the boot packs) |
| GDB | GDB with its Python library | 40.9 MB |
| Clang and LLVM | Clang, LLVM and libLLVM | 106.7 MB |
| GCC extras | Static libraries, sanitizers and similar | 30.4 MB |
| Other | Blocks no set above uses | 3.4 MB |

Some blocks belong to more than one set: 18.9 MB are shared by GDB and
Clang, for example. So a set is a block list, and a size is the bytes of
the set's blocks not saved yet, each block counted once.

**Why the simple route.** A disk cannot be attached after the snapshot
restores, so a separate add-on disk would lose the fast start or need a
new machine. Splitting only the save keeps the same machine and the
same 1.3 to 1.9 s restore.

**The rule that guards add-on commands.** When the guest reads a block
that is neither saved nor reachable, the loader gets an error, stops
the whole machine, and the command never returns. There is no error
inside the guest. So:

- a lesson declares the sets it needs, for example `data-needs="gdb"`;
- online, the lesson works as now, and its blocks are kept as you go;
- when the runtime host cannot be reached and the set is not saved, the
  lesson does not offer the command. Its button is disabled and says:

  > GDB is not saved on this device. Connect to the internet to use it,
  > or save it for offline use in Offline settings.

- "Cannot be reached" is the frame's `status` answer, `reachable:
  false`, read when the lesson opens and again before each run.

**Add-on offers at first need.** After the first successful run of a
lesson that needs an add-on, and only if the learner said yes to the
core offer:

> Save GDB for offline use too? About 40 MB more.
>
> [Save for offline use] [Not now]

The same rules as the core offer apply: it is shown once, Not now is
remembered, and the settings row keeps the button.

**Two runtime fixes in the same version.**

- `ar`, `nm` and `ranlib` load the LLVM linker plugin and so read
  libLLVM, about 36 MB, which is outside Core. The session hides that
  plugin at start with a bind mount that holds only GCC's plugin.
  Tested: `ar`, `ranlib`, `nm`, `gcc -flto` and `gcc-ar` all work with
  the Clang blocks absent. This needs review.
- Python writes `.pyc` files, and the guest's 48 KB file limit cuts one
  short, so a second Python run fails. Guest runs set
  `PYTHONDONTWRITEBYTECODE=1`.

Chapters 1 and 2 need no add-on today. The set lists were tested with
TinyCC, a GCC build with `-O2 -g -pthread -lm`, `c99`, `c11`, `cpp`,
make, the binutils and nano, with every other c-dev block refused. Later
chapters must be checked against Core when they are migrated.

### Facts this rests on

Read from runtime-linux at `228c9a7` (main, after PR 9). The offline files
and `runtime/` there are the same as at the v0.2.0-rc.1 tag; PRs 8 and 9
changed only release tooling and the manifest.

**Where runtime files come from today on a repeat visit.**

- The loader reads every data file with `fetch(..., {cache: 'no-store'})`
  (`receive()` in `runtime/loader.mjs`):
  - the snapshot;
  - `v86.wasm`, `libv86.mjs` and the BIOS files;
  - the profile JSON and the disk chunks.
  
  `no-store` bypasses the HTTP cache both ways. So today every page load
  that starts Linux downloads them again: 26.7 MB as Pages compresses it,
  measured. A lesson change inside one document does not, because Linux
  is kept.
- The six start modules (`runtime.mjs`, `loader.mjs`, `profile-data.mjs`,
  `session.mjs`, `guest.mjs`, `ping.mjs`), `frame.html` and `frame.mjs`
  load normally. They use the HTTP cache under Pages'
  `cache-control: max-age=600`. They are a few hundred KB.
- Nothing the site controls keeps a file between visits unless the
  learner pressed Save.

**What `offline/sw.js` does, and when.**

- `frame.mjs` registers it on every load of the frame, with the version
  folder as its scope. So it is installed on the first start, saved or
  not.
- It answers a request in its scope from the version's cache when that
  cache holds the file. Otherwise it passes the request to the network.
- It never stores anything. A visitor who never saved has no cache: it
  opens none.
- Requests with `cache: 'no-store'` still go through it. A worker sees
  every fetch from a page it controls, whatever the cache mode.

**Can step 2 be done outside the capture paths? Yes.** Only these files
change, all under `offline/`, which `offline/README.md` says is outside
every capture path:

- `offline/sw.js` keeps each verified response, and, when installed, the
  manifest, `frame.html` and `frame.mjs`;
- `offline/frame.mjs` gets the protocol additions below;
- `offline/frame.html` gets the new state wording;
- `offline/README.md`, `offline/check.cjs` and `offline/offline.test.mjs`
  are updated to match.

`runtime/`, `tools/base/`, `tools/capture/`, `tools/supplement/`,
`release/site.json` and the capture workflow do not change. The snapshot
bytes do not change. `frame.mjs` and `sw.js` are not start modules, so
the start check is unchanged.

**But it still needs a new runtime version, and, under today's tooling, a
new capture and its own review.**

- A hosted version folder never changes. `sw.js` and `frame.mjs` are
  rows of the attested inventory. A tag cannot be moved. So the change
  ships as a new version, such as `v0.2.0-rc.2`.
- A snapshot is bound to its version:
  - `profile-data.mjs` binds the descriptor to the exact hosted folder
    (`stage.cjs`, `hostedDirectory(version)`). The loader refuses a
    restore when the folder differs.
  - `carry.cjs` refuses a capture report that names another version.
  - The start modules carry a header that names the version, so the
    captured tree's `SHA256SUMS` differs too.
- So a new version means a new capture, and the capture rules say a
  recapture "is a new binary" that "needs its own licensing review
  before any release" (`tools/capture/README.md`).
- The only way to avoid that is a reviewed change to `carry.cjs` and
  `stage.cjs` that re-binds an already reviewed snapshot to a new
  version folder. Those are capture-path files, so that change needs its
  own review too. Question 12 asks which way to go.

**Whose storage, and one origin.**

- The course (`/c-foundry/`) and the runtime frame
  (`/runtime-linux/v0.2.0-rc.1/`) are on one origin,
  `https://snowch-labs.github.io`. Paths do not make origins. The frame
  is same-origin, not cross-origin, so storage partitioning does not
  apply in Chrome, Firefox or Safari: partitioning keys a third-party
  frame's storage by the top-level site, and here the frame is
  first-party.
- So the kept files sit in that origin's Cache Storage, in the cache
  `runtime <version folder URL>`. Every course on the origin that pins
  the same version uses the same files.
- One origin also means one quota, and one "clear site data". Clearing
  removes every course's saved pages, the runtime's files and every
  course's unsaved work at once (offline design, "One origin holds every
  course"). Keeping as you go does not change that. Export work stays the
  only protection for work.
- Partitioning would matter only if a course moved to its own domain or
  subdomain. The runtime frame would then be third-party. All three
  engines would give it storage per course, so the kept files would no
  longer be shared, and the restore and the frame would need the rework
  the contract lists for an address move. This is reasoned, not tested.

**Storage limits and eviction.** What the learner sees in each case:

| Case | What happens | What the learner sees |
| --- | --- | --- |
| `persist()` refused or not asked | Storage is best-effort. Under storage pressure the browser may evict the whole origin. No test browser granted it on 2026-12-20. | Settings: "This browser may remove saved files when your device is short of space." Kept files are asked for persistence only when the learner says yes to step 3. |
| Safari, site not used for 7 days | Safari removes script-written storage, Cache Storage included, for sites without user interaction in 7 days of browser use. A web app added to the Home Screen is exempt. Reasoned from Safari's published policy, not tested. | The next visit fetches again, as a first visit, and keeps again. Settings shows the smaller size. |
| Quota reached while keeping (step 2) | `cache.put` fails. The worker drops that copy and still answers the page. | Nothing in the lesson. Settings shows what is kept. |
| Quota reached during the full save (step 3) | The frame stops at the first quota error. Today it would try every remaining file. It returns `code: 'quota'` with what was saved. | Header: "Offline download stopped: not enough storage on this device." Settings: "Saved 120 MB of 317 MB." [Try again] [Remove saved files] |
| Quota | Measured on 2026-12-20: about 1 GB in WebKit on Linux, far more in desktop Chrome, Firefox and Safari. Phones not tested. | |

**The course's own pages.** These are 42 files and 323 KB: 16 HTML pages,
CSS and modules. The shared shell's worker already keeps the files of a
visited page, checked against `release.json` (`rememberPage()` in
`service-worker.js`, "a visited-page cache, not a background download of
the rest of the app or offline consent"). So the course side of step 2
exists. Step 3's yes also saves the rest of the course release, with the
shell's own transfer (Save, Repair and Update).

- **CDG-61** ("every course offers offline support") is met by the offer
  and the settings row.
- **The offline design's promises hold:**
  - "Downloaded and ready to use offline" shows only after every course
    file and every runtime file verify.
  - A copy kept from visits is never called ready.
  - Remove keeps work.

### Protocol additions to the frame

| Command or change | Why |
| --- | --- |
| `usage` returns files and bytes kept for this version, the manifest's totals, and the other `runtime …` caches on the origin with their sizes. | The offer's "about N MB more" and the settings rows. `estimate` gives only the whole origin. |
| `save` returns `code: 'quota'` at the first quota error and stops. | A clear message, instead of 1,200 failed files. |
| `save({resume: true})` is allowed without a fresh user action when this version's cache holds a consent mark written by an earlier `save` that had one. | Step 3 resumes on the next visit after a closed tab, as the offline design's consented resume does. |
| `keep({on})` stores whether the worker keeps files, as a mark in the version's cache: the worker cannot read `localStorage`. | Settings can turn keeping off (question 11). |
| `remove({version})` removes another version's cache, only on a user action. | Files left by a version change. |
| The frame waits for its worker to control it, up to a few seconds, before it imports the runtime. | On a first visit, so that the start's own requests are kept. The spike's worker also fetches `frame.html` and `frame.mjs` again when installed, because they loaded first. |
| `hello` reports `kept` alongside `saved`. | `partial` today means "a save stopped". After this change it is normal. |
| `offline-manifest.json` gains `sets`: each set's name and its file list. `save({set})` saves one set; `usage` reports each set's saved and missing bytes, shared blocks counted once. | The core offer, add-on offers and the settings rows per set. |
| `status` reports `reachable`, as today, and the course reads it before an add-on command. | The guard rule above. |

### Settings rows

These go in App status, under "Offline", for the course:

- Before the offer, or after Not now:
  - "Linux files kept from your visits: 38 MB. They let Linux start without downloading again."
  - [Save this course for offline use (about 90 MB more)]
- While saving:
  - "Saving for offline use: 212 of 599 files (60 MB of 126 MB). You can keep working."
  - [Pause]
- When complete:
  - "Saved for offline use: 126 MB, every file checked."
  - [Remove saved files]
- One row per add-on set that a lesson of this course needs. Sets no
  lesson needs are not listed. Chapters 1 and 2 list none.
  - "GDB debugger: not saved, about 40 MB more. Needed by Lesson N."
    [Save for offline use]
  - "GDB debugger: saved, 41 MB." [Remove]
- "Keep Linux files from my visits on this device" (a checkbox, on by
  default).
- Always:
  - "Saved files and your work are kept in this browser. Clearing site data for snowch-labs.github.io removes both, for every course on the site. Export your work to keep a copy."
  - [Export work] [Import work]
- On remove:
  - "Remove saved files? Your code and progress are kept. Other courses on this site that use Linux v0.2.0-rc.1 will download it again."
- After a version change:
  - "Linux v0.2.0-rc.1, from an earlier version of this course: 126 MB."
  - [Remove]

### Failure cases

- **Partial keep.** A visit that stops early keeps what verified. The
  next visit fetches only the rest.
- **Partial save.** The full save reuses every verified file. "Try again"
  and an automatic resume fetch only the rest.
- **A damaged or changed file.** It is never kept, because its digest does
  not match. The page still gets the network response. The loader checks
  its own copy too.
- **Version change.** When the course pins a new version, the new
  version's frame uses a new cache, and starts keeping again. The old
  cache stays until the learner removes it. The contract allows removal
  only on the learner's request, and other courses may use it. A
  learner who said yes is offered the update once (question 10).
- **Remove.** This removes the course's caches and this version's runtime
  cache. It never touches work. Keeping goes on at the next visit, unless
  it is turned off.

### Contract changes this needs

Section 3 of the runtime release contract says the save "starts only on
the learner's explicit request. Nothing saves the runtime in advance",
and that `sw.js` saves "on the learner's explicit request". Keeping as
you go stores files the learner did not ask to save. So the contract
needs an amendment in shared: keeping fetched, verified files is allowed
without a request, and the full save still needs one.

It also raises one licensing point, decided by the owner (question 13,
changed on 2026-12-21). Kept files carry every notice and licence file
of the version, with its offline manifest, kept first and checked: 256
files, 6.73 MB for v0.2.0-rc.1. This replaces the earlier answer (the
notices page, `terms.html` and the 15 licence texts, 0.34 MB). Core
holds every notice, licence and common-licence file, so every saved set
travels with all of them.

The licensing recheck of shared #58 asks for two more things:

- The next runtime version's offline manifest carries each row's
  `kind`, so the worker can pick out the notice and licence rows. In
  rc.1 the manifest has no `kind`.
- The offline design's step 2 no longer says "nothing extra is
  downloaded". Section 6 above is already worded that way.

The contract amendment is drafted in shared #58. Its final wording
needs the owner's approval.

**A gap in course check 6.** The course's `site/LICENSE.txt` (MIT)
has the same bytes as the runtime's `LICENSE` row, of kind `licence`.
The contract says a course never ships "any file whose SHA-256 matches
a row of a runtime inventory". Read literally, that refuses the
course's own licence. `runtime_pin.py site` allows a match only for a
course file it names (`LICENSE.txt`) against the `licence` row it names
(`LICENSE`), and prints each match. Any other match fails, including
every match on a `notice` row. Shared #59 proposes the same as decision
48: "The check allows the match only on a `licence` row, and prints the
course path and the row. A person confirms that the course serves the
file as a licence text."

### How it is tested

- **The spike's `keep` scenario,** on the release's own bytes, with
  `keep-sw.js` in place of the release's `sw.js` (section 8):
  - a first visit;
  - a second visit online, where only `status.json` reached the server;
  - a third with every runtime request refused, which still built with
    GCC and TinyCC;
  - every kept file checked against the manifest.
- **In runtime-linux:**
  - `check.cjs` adds the same visit, refuse and reload sequence, and the
    `usage`, `resume` and `quota` cases;
  - `offline.test.mjs` covers the worker's keep with a fake cache, a
    wrong digest, a quota error and a redirect.
- **In C Foundry:**
  - a browser test: the offer appears once, after the first successful
    build; Not now hides it; yes shows progress in the header; Remove
    keeps work;
  - CI's local-archive mode serves the new version's own `sw.js`.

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
| `release.pin`, `release.py`, the shared-release parts of `RELEASE.md`, `rc6_release.py`, `experiments/rc6/` | Retired one release after the switch (pull request 7, section 11). Until then they stay, so a rollback to the last shared release still works. |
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

**CI.** A `runtime` workflow (`runtime.yml`, step 1, #18) runs the
contract's six checks with `runtime_pin.py`. It runs on every pull
request, on each push to `main` and weekly, and the deploy calls it
first from the switch on. It replaces `release-candidate` at step 7.
The checks:

1. The tag is a published prerelease at `commit`. This is a REST
   lookup.
2. `inventory.json` from the release has `inventory_sha256`.
3. `gh attestation verify inventory.json`, with the identity in section
   5 of the contract and `--source-digest` set to the commit.
4. Every Pages row is served at `runtime_url` with status 200, no
   redirect and the listed bytes. Every source file downloads
   anonymously with the listed bytes.
5. The static HTML rules hold, with each page's block equal to
   `runtime_pin.py block`'s output, inside the Source and licences
   section. The TinyCC string equals the pinned `runtime.mjs`. This
   starts at the switch.
6. `site/` holds no forbidden file: none by name, by content signature
   (ELF, WebAssembly, gzip, tar or cpio) or by digest against the
   inventory.

For check 4, a pull request checks each source file's size by HEAD,
or by a one-byte range request when the signed release address refuses
HEAD, and does not download the bytes. A push to `main`, the weekly run
and, from the switch on, the pre-deploy run download them in full
(question 4). In step 1 the deploy still ships RC.12 and does not use
this runtime, so step 1 does not change the deploy path. Step 5 adds
the call.

**Check 5 today.** `runtime_pin.py html` is a plain text match. It
accepts the block inside a `hidden` element, a `<template>` or an HTML
comment, and it does not check that every runtime link elsewhere on the
page matches `runtime.json`. Before step 5 turns it on, it must parse
the page as shared's `platform/release/pipeline.py` `Visible` class
does, and check every runtime link (contract section 5).

**Follow-ups for step 5** (from the review of #18):

- Download the sources in full only before a deploy that will go
  ahead, not on each 30-minute planning run of `release.yml`.
- Whether `runtime` becomes a required check is for the owner. The
  "Protect main" ruleset lists only `course`, so a red `runtime` run
  does not block a merge today.
- Check 6 also covers what the build places on the site, not only
  `site/`. That matters once `linux/` leaves at step 7.
- Check 5 parses the page and checks every runtime link (above).
- The contract's check 4 still says every source file "downloads
  anonymously with the listed bytes" on every pull request. The owner's
  decision 4 is a size check on pull requests and a full download
  before each deploy and weekly. The contract and RRC-4 need that
  written in, by the shared docs author.

**Browser test.** The browser test runs the lessons against the
release's own bytes. It downloads the offline archive asset, checks it
against the release's asset digest and the inventory, and serves it at
the same path on 127.0.0.1, as this spike does. Pull requests then do
not depend on Pages. The pre-deploy run and the weekly run repeat it
against the hosted `runtime_url`. Pages serves the runtime and the
course on one origin, so the frame is same-origin there too.

## 8. The spike

`experiments/runtime-v0.2/` has five files:

- `frame-client.mjs`;
- `machine.mjs`, a stand-in for `site/machine.mjs`;
- `keep-sw.js`, a candidate `sw.js` for the next runtime version, which
  keeps each fetched file that matches `offline-manifest.json`;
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
- For the `keep` scenario, it serves `keep-sw.js` in place of the
  version's `sw.js`. That one file is not the release's. It logs every
  runtime request that reaches it.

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
  main tinycc-first no-snapshot slow-40 slow-20 slow-10 keep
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
- **Run-to-run spread.** In a later session on the same machine, the
  first GCC compile after a restore took 8.3 s, not 6.7 s. Read the
  first-build figures as 6.7 to 8.3 s.

**Keep as you go (`keep` scenario), two runs.** `keep-sw.js` replaced the
release's `sw.js`. Every other file was the release's own.

| Visit | Click to result | Start | Runtime requests that reached the server |
| --- | --- | --- | --- |
| First (nothing kept) | 10.1 s, 11.2 s | 2.0 s, 2.3 s (`saved: none`) | all, 27.3 MB |
| Kept after the first visit | 16 of 1,214 files, 31.1 MB of 316.5 MB, every one matching the manifest | | |
| Second, online | 10.6 s, 9.8 s | 1.6 s (`saved: partial`, status hosted) | `status.json` only |
| Third, every runtime request refused | 10.5 s, 9.8 s; then TinyCC 1.5 s, 1.7 s | 1.5 s, 1.6 s | `status.json` only, refused |

- **Repeat visits download no runtime file.** Both online and with the
  runtime host refused, the second and third visits fetched nothing but
  `status.json`, which the frame reads from the network by design, and
  which may fail. The start restored the warm snapshot from the kept
  copy.
- **The offer's size can be worked out on the page.** Before the sets,
  316.5 MB minus the 31.1 MB kept left 285 MB, or "about 290 MB more".
  With the sets, the core set's 126.1 MB minus what is kept leaves about
  95 MB, so "about 100 MB more". Keeping every notice and licence file
  first (6.73 MB, all in the core set) lowers this to about 88 MB, so
  "about 90 MB more". That figure is worked out, not measured.
- **Keeping cost about 0.5 s of start on the first visit.** The start
  took 2.0 to 2.3 s against 1.5 to 1.6 s without keeping. The worker
  hashes 31 MB alongside the start. This is within the spread, so it is
  not proven.

### What was tested against real bytes, and what was not

**Tested against the release's own bytes,** served from 127.0.0.1 at the
Pages paths:

- the frame, its worker, the restore, GCC and TinyCC;
- Linux kept across Next;
- the save, and the refusal of a save without a learner action;
- keep as you go: zero runtime downloads on later visits, with every
  kept file checked, using the candidate worker (the one file that is
  not the release's);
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
- **The candidate worker under a version change, a quota error, Safari's
  7-day rule or eviction.** The protocol additions in section 6 are
  designed, not built.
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
- **New:** `c-foundry:offline`, the answer to the offer: `yes` or
  `not-now`. When it is absent, the offer has not been shown. Whether
  keeping is on lives in the runtime's cache, as a mark the worker can
  read (section 6).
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
  request and deploy `main`. The old path still works until pull request 7,
  because it is still in the tree and RC.12 is still published.
  `release.pin latest` deploys RC.12 again. Learner work is untouched.
  The runtime's saved copy stays in Cache Storage, unused, until the
  learner removes it.
- **A suspended or retired runtime version.**
  - Online, the frame warns and still starts.
  - For a rights withdrawal, the frame refuses with the notice, and the
    course shows it. The fix is a reviewed pull request that pins
    another version, or the rollback above while RC.12 is published.
- **After pull request 7,** a rollback is a revert of pull requests 7
  and 5 together. So pull request 7 waits until the switch has run for
  one weekly cycle with no fault.
- **Kept and saved runtime files** are never removed by a rollback or a
  pin change. They stay in Cache Storage until the learner removes them
  in settings. They are inert: nothing starts them unless a course pins
  that version.

## 11. Pull requests, in order

The switch goes on v0.2.0-rc.1 (question 14). Keep as you go, the sets
and the runtime fixes come with the next runtime version, which does
not block the switch. Step 3 runs in parallel, and step 9 is added for
the course's move to it.

| # | Repository | Pull request | What a learner sees after it |
| --- | --- | --- | --- |
| 0 | C Foundry | This design and spike (draft) | Nothing |
| 1 | C Foundry | #18 (draft): `runtime.json`, `runtime_pin.py` (the checks and the source-block writer), the `runtime` workflow (question 4: size by HEAD on pull requests, a full download on push to `main` and weekly, callable by the deploy) | Nothing |
| 2 | shared | Contract amendment (#58): keeping fetched, verified files without a request, every notice and licence file kept first, and the offline save in sets (section 6), for the owner's approval. Separately, the rule change for the one-line Source and licences block, with a licensing recheck (section 5). The offline design and header design: the offer, the settings rows, runtime progress in the Offline control. The guidance line on the compiler choice. | Nothing |
| 3 | runtime-linux | The next version, `v0.2.0-rc.2`: the keeping worker, the protocol additions and the sets (section 6); the restore deadline (question 5); `tinycc` in `hello`, memory in `status`, a crash event (question 6); the hidden LLVM plugin; the Python fix. A fresh capture with its review (question 12). | Nothing until a course pins it |
| 4 | shared | The shell: the runtime hook in `offline.mjs` (save, verify, usage, resume and progress from the frame), the offer, the settings rows, and a per-build cancel if wanted | Nothing in C Foundry |
| 5 | C Foundry | **The switch**, on rc.1: `machine.mjs` on the frame; the compiler choice on every lesson; the static source block in its one-line `<details>`, with the safety line beside Build and run, once the shared rule change has merged; check 5 on; the deploy calls the `runtime` workflow with a full download first; Offline with the course worker, the offer of rc.1's full save, settings, export and import; `build.py` without `linux/`; the new deploy with a tag per deploy (question 8); `release.pin off` | The fast start, the TinyCC choice, Offline in the header with one offer of about 320 MB, the new source links behind one closed "Source and licences" line. Lessons and saved work unchanged. |
| 6 | C Foundry | The browser test against the hosted runtime before every deploy and weekly | Nothing |
| 7 | C Foundry | Remove the old bundle path (`release.py`'s shared-release parts, `rc6_release.py`, `experiments/rc6/`, `release-candidate`, the shared-release parts of `RELEASE.md`) and trim `shared.sha256` | Nothing |
| 8 | shared | Drop C Foundry from the release manifest. RC.4 leaves shared Pages only when no live C Foundry release lists it. | Nothing |
| 9 | C Foundry | Pin rc.2: keep as you go, the core offer (about 90 MB more), add-on offers and the guard rule, settings rows per set | Repeat visits download no Linux file; a smaller offer |

**Pull request #16** (`fix/offline-source-links`, head `1f5d5f2`) fills
`#release-sources` in the old bundle's pages. The owner decided it is
finished and merged, not closed (question 7). It has merged, after
shared #56, which lets shared's stage accept that one element. C
Foundry `main` was then `6d1404f`. Step 1 (#18) touches none of its
files; `main` was merged into #18 with no conflict.

#16 changed the same files as steps 5 and 7:

- `site/chapters/first-program/lesson.mjs`;
- `release.py`;
- `RELEASE.md`;
- `tests/release-candidate.sh`;
- `course.sha256` and `pages.sha256`.

How the switch handles that:

- Step 5 starts from `main` after #16 and #18 have merged, so there is
  no conflict to resolve in the branch itself.
- In `lesson.mjs`, the switch keeps #16's rule that the script does not
  rewrite links already in the page, and replaces the start code.
- In step 5, `release.py`, #16's bundle filling and its tests stay as
  they are. They are the rollback path to the last shared release
  (section 10).
- Step 7 removes them with the rest of the old path.
- The pin files are regenerated in each step, with the reason in the
  pull request.

## 12. Questions for the owner

### Decided

- **2026-12-21, offline is "keep as you go".** The owner decided:
  1. start at once, as now, with no prompt;
  2. keep every runtime file the lesson fetches in the site's own
     storage, checked against its SHA-256, with no extra download and so
     no consent needed;
  3. after the first successful build, offer the rest. On yes, download
     in the background while the learner keeps working, with progress
     in the header;
  4. remember the answer in course settings, and show there how much is
     saved, with a button to remove it.

  Section 6 designs it. It replaces the single Save button.
- **2026-12-21, add-ons by the simple route.** One disk, with the
  offline save split into sets as block lists. The first offer is the
  core set, about 126 MB in all. GDB, Clang and LLVM, and GCC extras are
  offered when a lesson needs them. A lesson never offers an add-on's
  commands offline until its set is saved. The disk is not slimmed.
  This ships in the next runtime version, with the Python `.pyc` fix.
- **2026-12-21, questions 1 to 14.** The owner agreed with every
  recommendation, except question 7:
  1. The switch and the course's own offline copy ship together.
  2. About 9 s for the first GCC build is accepted for now, and GCC
     stays the default. Measure on the hosted site, a mid-range laptop
     and a phone, and revisit if it is over 10 s there.
  3. One course-wide compiler setting, shown on every lesson, with
     GCC-only lessons marked.
  4. Pull requests check that each source file exists with the right
     size. A full download runs before each deploy and weekly.
  5. The fixed 15 s restore cap is fixed in the next runtime version.
     Until then the course says why TinyCC is unavailable.
  6. That version adds `tinycc` in `hello`, emulator memory in
     `status`, and a crash event.
  7. #16 is finished and merged, not closed. The design had recommended
     closing it.
  8. Each course deploy is tagged `c-foundry-<date>-<short sha>`. There
     is no GitHub release.
  9. The offline offer is not shown again after "Not now". The settings
     button stays.
  10. On a runtime version change, the update is offered once. There is
      no silent download.
  11. A learner may turn keeping off, with a settings checkbox that is
      on by default.
  12. The next runtime version gets a fresh capture with its review,
      not a re-binding tool.
  13. Kept files carry the notices page, terms and the 15 licence texts.
      Changed later the same day, below.
  14. C Foundry switches on v0.2.0-rc.1 now. Keep as you go follows with
      the next runtime version.

- **2026-12-21, kept files carry every notice and licence file.** This
  replaces the answer to question 13. Before keeping any other file of
  a version, keeping keeps and checks its offline manifest and every
  notice and licence file: 256 files, 6.73 MB for v0.2.0-rc.1. It is the
  one extra download that keeping makes (section 6).
- **2026-12-21, the offer and Remove.** The offer reads "Save this
  course for offline use? About N MB more.", with N worked out from
  what is missing. Remove also removes the runtime version's kept and
  saved files, after a warning that other courses will download them
  again, because all courses share one runtime copy.
- **2026-12-21, "Source and licences" is one closed line.** The block
  on lesson pages is collapsed to one line, closed by default, and opens
  without scripts. The content stays complete, and stays in the offline
  copy. The safety line moves beside Build and run. It needs a shared
  rule change with a licensing recheck, then ships with the switch
  (section 5).

### Still needed from the owner

- Approval of the contract amendment's final wording (shared #58).
- The shared rule change for the one-line block, after its licensing
  recheck.
