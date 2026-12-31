# C Foundry

A course for learning C through small experiments in the browser.

[runtime-linux](https://github.com/snowch-labs/runtime-linux) provides Linux and its compilers.
[course-and-lab-shared](https://github.com/snowch-labs/course-and-lab-shared) provides the page shell. Course lessons and checks live here.

## The home page

The home page lists the course by part, with one row for each chapter. A chapter
that is ready is a link, with how much of it the learner has done. Its lessons and
its task are on the chapter's page. A chapter that is not written yet is plain text,
marked Planned. Every part is in the same list, in the same form, and the optional
parts stand last. A
lesson is done when its fix step passes, and a task when its
output matches the target. One link starts the course at Lesson 1.1, or continues
at the first lesson not done. The counts come from the work each lesson keeps
in this browser. The page has the lessons as data for this. Without scripts it
still leads to every chapter, and each chapter's page to its lessons.

`plan.json` holds every part and chapter in order. A chapter's number is its
place in that file. `contents.py` writes the page's contents from the plan and the
chapter pages, and `site/course.json`, the number of chapters that the
[home page of all courses](https://snowch-labs.github.io/) shows. A chapter becomes a link when `site/chapters/` has a folder with
its name. Nothing in the plan needs to change for that.

- To move, split or rename a chapter that is not written, change `plan.json`.
- To make a part optional, give it `"optional": true`. The main course ends before
  the first optional part, and the page puts the part under Optional.

After changing the plan or a chapter's lessons, run `python3 -B contents.py`, then
`python3 -B build.py seal`. `tests/test_home.py` fails if the page is
out of date, if a chapter is missing from the plan, or if a planned chapter is a link.

`manuals.py` holds the entries of the Manuals button: each function and part of C that the lessons use, with a small
example that the tests build and run. It writes `site/manuals.mjs`, and the lessons' own programs decide where an
entry shows. After changing an entry or a lesson's program, run `python3 -B manuals.py`, then `python3 -B build.py seal`.

Some entries have a button that opens a manual page in the panel, to read without a connection. The pages are
in `site/manuals/`: 22 pages of the Linux man-pages project, version 6.03, as Debian 12 ships them in `manpages-dev`
and `manpages`. Each page ends with its licence, its authors and a link to its unmodified source, which is in the
same folder. `READ` in `manuals.py` says which page and which part of it each entry opens, and the button
names that part, as in "Read printf(3) at DESCRIPTION". An entry of the Linux manual with a page has no link to
man7.org, which has the newer man-pages 6.20. Only fclose(3) keeps that link, because its page is not in the set.
CUDA, the GNU C manual, GCC and GDB stay links only.

`site/manuals/pages.json` lists the pages and where each licence was read. `site/manuals/packages.lock` pins
the Debian packages by version and SHA-256. Shared's
[`platform/manuals`](https://github.com/snowch-labs/course-and-lab-shared/tree/f5872ec01cd70eba0784598d1ecb4143b902467d/platform/manuals)
builds the set from them. To build it again, which needs Docker, then check it as CI does:

~~~sh
python3 -B manual_set.py build
python3 -B build.py seal
python3 -B manual_set.py check
~~~

The check fails when a page lacks its notice, its licence text or its source, or when an entry names a
page or a part that the set does not have.

Each lesson has its own page, and moving between pages keeps Linux running.
Only run code you trust. One limit remains: leaving a page while a build
compiles or runs stops that build and Linux, until the shared code runner
can stop one build alone.

## Runtime and source

The course pins one release of
[runtime-linux](https://github.com/snowch-labs/runtime-linux) in
`runtime.json`: Linux, GCC 12.2 and TinyCC, served from its own Pages site.
This repository holds no runtime binaries. `runtime_pin.py` checks the pin,
the release, its attestation, its source files and the block below.

Chapter 15 runs GDB 13.1 from the same release: its add-on set `gdb` (GDB and
Python 3.11, about 41 MB), which Linux downloads the first time GDB starts.
`site/gdb.mjs` says how a lesson types into GDB, and why it goes through a
small script.

Every page has one closed "Source and licences" line in its footer. It opens
to the runtime's version, notices and source files, with sizes and SHA-256.
After a pin change, write the new block into every page and check it:

~~~sh
python3 -B runtime_pin.py release .work/runtime
python3 -B runtime_pin.py fill .work/runtime
python3 -B runtime_pin.py html .work/runtime
~~~

The app shell comes from
[course-and-lab-shared](https://github.com/snowch-labs/course-and-lab-shared/tree/f5872ec01cd70eba0784598d1ecb4143b902467d).
To take a newer one, read its changes, then run this with the full commit id:

~~~sh
python3 -B shell_import.py COMMIT
~~~

It copies the files, names the commit everywhere and writes the checksums.

`CONFORMANCE.json` has the course's answers to the shared rules at that commit.
The script does not change it, so a test fails until someone has read the rules
again:

1. List what changed: `git -C .work/shared diff OLD NEW -- conformance/rules.json`.
2. Answer the new rules and the changed ones again. An answer
   "partly" or "does-not-meet" needs an issue.
3. Write the new commit as `shared_revision`, then run the check:

~~~sh
python3 -B .work/shared/conformance/validate.py CONFORMANCE.json --rules .work/shared/conformance/rules.json
~~~

## Licence and reporting

Original course work is under the [MIT licence](LICENSE), matching the shared
project. It covers all original work in this repository, including the lessons,
the tests and the release scripts. Third-party material, including the
guest, emulator, GCC and other runtime components, retains its own terms. The
app shell in `site/shell/` is copied unchanged from the shared project, under
the same MIT licence. Its Material Symbols icons are under the Apache License
2.0 (`site/shell/header-controls.LICENSE.txt`). The manual pages in `site/manuals/` are
under their own licences, which `site/manuals/NOTICE.md` lists page by page. See
the [release evidence and pending reviews](REVIEW.md) for provenance and
distribution obligations; a licence file does not constitute publication
approval.

`served-files.json` lists every file that the site serves, by path or pattern, with its SPDX licence and
its origin; the manual set is covered by its own `checksums.json`. The `licence` job of
[Verification](https://github.com/snowch-labs/c-foundry/actions/workflows/verify.yml) runs shared's
[licence check](https://github.com/snowch-labs/course-and-lab-shared/tree/f5872ec01cd70eba0784598d1ecb4143b902467d/platform/licence-check)
on the built site, at the shared commit the course pins. It fails on a served file the inventory does not list, a
page that does not link the notices and the reporting route, a manual set that fails shared's check, and a
`CONFORMANCE.json` that does not validate. The check `course` needs it, so nothing deploys without it (LC-27).
After adding, moving or removing a served file, change the inventory and check it as CI does:

~~~sh
python3 -B build.py
python3 -B .work/shared/platform/licence-check/check.py --site .work/web/c-foundry \
  --conformance CONFORMANCE.json --shared-git .work/shared --workflows .github/workflows --base-path /c-foundry/
~~~

A pass is technical evidence, not a legal opinion: the licence review of each change still happens.

Report a licence concern or report missing source through the
[shared compliance and remediation policy](https://github.com/snowch-labs/course-and-lab-shared/blob/e1382c1aeb0f15947f680edb66516131026f79d4/docs/licence-compliance-and-remediation.md#report-a-concern),
which lists the private reporting route. Every course page links the runtime's
notices, build instructions and reporting route. On 2026-12-18 the owner
confirmed monitoring the reporting mailbox, as [recorded in shared](https://github.com/snowch-labs/course-and-lab-shared/blob/e1382c1aeb0f15947f680edb66516131026f79d4/docs/licensing/decisions.md#current-owner-decision-for-rc4-and-retained-versions).

## Verify locally

Use Linux with Python 3.11+, Git, curl, coreutils, Node 22+, npm and
Chromium or Chrome. Run in a fresh checkout. The build downloads nothing:
the course site is the reviewed lessons, the shared shell copies and
`runtime.json`. Linux is the pinned runtime's own folder, never part of it.

~~~sh
set -eu
mkdir -p .work
git clone --no-checkout https://github.com/snowch-labs/course-and-lab-shared.git .work/shared
git -C .work/shared checkout --detach f5872ec01cd70eba0784598d1ecb4143b902467d
python3 -B build.py preflight
python3 -B tests/run_tests.py
npm ci --prefix .work/shared/templates/minimal-lab/tests --ignore-scripts --no-audit --no-fund
python3 -B build.py
export NODE_PATH="$PWD/.work/shared/templates/minimal-lab/tests/node_modules"
export CHROMIUM=/usr/bin/chromium
# The pinned runtime release's offline archive, as verify.yml fetches it:
# SHA256SUMS and runtime-linux/<version>/ from its tar.
export RUNTIME_ROOT=/path/to/runtime-linux-v0.2.0-rc.5
bash tests/check-browser.sh          # all parts, or name one: values, all-pages, repeat, linux
python3 -B build.py verify
~~~

Adjust CHROMIUM for the installed browser. To explore the lessons, run
`node tests/serve-runtime.cjs "$RUNTIME_ROOT"` and open
[the course](http://127.0.0.1:8156/c-foundry/). It serves the built course
and the runtime's version folder on one origin, as GitHub Pages does.
Use a fresh output directory for each build. Only `.work/web/c-foundry/`
is the proposed course payload.

Read the [release checklist and evidence](REVIEW.md) before proposing a change.

## Source monitoring

The runtime's source files are checked by `runtime_pin.py` in the
[Runtime pin](https://github.com/snowch-labs/c-foundry/actions/workflows/runtime.yml)
workflow: by size on pull requests, and downloaded in full on pushes to
main and weekly.

[Verification](https://github.com/snowch-labs/c-foundry/actions/workflows/verify.yml) runs on pull requests,
main pushes and manual dispatch. Once on the default branch it also runs
weekly on Tuesdays at 05:37 UTC. It checks a local build on the pinned
runtime. See [the source delivery review](REVIEW.md) for owner actions.

## Migration pilot

The current pilot adds draft migrations of old Chapters 1–2 (`first-program` and
`values`) alongside the original prototype. See [the pilot scope and review
notes](MIGRATION-PILOT.md) for included material, omissions and pending checks.
Merging it is the release approval described in [RELEASE.md](RELEASE.md). Each lesson has its own page, and each chapter page lists its lessons. Each chapter page has a short line saying which parts of the course are not included yet.

## Deploy an approved course

Merging to main is the approval. When Verify C Foundry passes on main,
the [deploy workflow](RELEASE.md) checks the runtime pin, deploys main's
lessons and compares every public file with them. It checks the live site
again every week. A pull request cannot deploy. Main must be protected and
the `github-pages` environment must allow main only. Review the source
delivery conditions in [REVIEW.md](REVIEW.md) before merging.

To roll back, revert the pull request at fault. Investigate any failed
check immediately. See [RELEASE.md](RELEASE.md#going-live-and-rolling-back).

After changing `site/` or `runtime.json`, run `python3 -B build.py seal`. It writes
`site/course-files.json`, `course.sha256` and `pages.sha256` again. CI refuses a stale one.

`site/course-files.json` lists every file of the course for the learner's saved copy.
`site/sw.js` reads that copy when there is no connection.
`tests/offline-browser.cjs` saves the course, ends every connection, and opens
every page.
