# C Foundry

A course for learning C through small experiments in the browser.

The [shared runtime](https://github.com/snowch-labs/course-and-lab-shared) provides Browser Linux. Course lessons and checks live here.

## First program

Predict what happens when you edit a C file and run its previous executable.
Use **Build and run** to compile with GCC inside the browser. Try a syntax
error, fix it and rebuild. This lesson requires an internet connection to
load the guest. Only run code you trust. Reset clears the saved draft.

Each lesson has its own page, and moving between pages keeps Linux running.
One limit remains: leaving a page while a build compiles or runs stops that
build and Linux, until the shared code runner can stop one build alone.

## Runtime and source

The only project dependency is [course-and-lab-shared](https://github.com/snowch-labs/course-and-lab-shared/tree/216e43d5f68d7645f1b9d15c6faae065f0214144).
Its Pages assembler installs [Browser Linux v0.1.0-rc.4](https://github.com/snowch-labs/course-and-lab-shared/releases/tag/v0.1.0-rc.4)
and the matching [complete corresponding source](https://github.com/snowch-labs/course-and-lab-shared/releases/download/v0.1.0-rc.4/complete-corresponding-source.tar).
The course calls the shared v64 C development profile and guest protocol.
This repository tracks no runtime binaries.

## Licence and reporting

Original course work is under the [MIT licence](LICENSE), matching the shared
project. It covers all original work in this repository, including the home
lesson, the tests and the release scripts. Third-party material, including the
guest, emulator, GCC and other runtime components, retains its own terms. The
app shell in `site/shell/` is copied unchanged from the shared project, under
the same MIT licence. Its Material Symbols icons are under the Apache License
2.0 (`site/shell/header-controls.LICENSE.txt`). See
the [release evidence and pending reviews](REVIEW.md) for provenance and
distribution obligations; a licence file does not constitute publication
approval.

Report a licence concern or report missing source through the
[shared compliance and remediation policy](https://github.com/snowch-labs/course-and-lab-shared/blob/e1382c1aeb0f15947f680edb66516131026f79d4/docs/licence-compliance-and-remediation.md#report-a-concern),
which lists the private reporting route. Every course page links the runtime's
notices, build instructions and reporting route. On 2026-12-18 the owner
confirmed monitoring the reporting mailbox, as [recorded in shared](https://github.com/snowch-labs/course-and-lab-shared/blob/e1382c1aeb0f15947f680edb66516131026f79d4/docs/licensing/decisions.md#current-owner-decision-for-rc4-and-retained-versions).

## Verify locally

Use Linux with Python 3.11+, Git, curl, gzip, GNU tar and coreutils, Node 22+,
npm, Chromium or Chrome and at least 5 GB free. Run in a fresh checkout.
Allow about 2 GB of downloads on the first build.

~~~sh
set -eu
mkdir -p .work
git clone --no-checkout https://github.com/snowch-labs/course-and-lab-shared.git .work/shared
git -C .work/shared checkout --detach 216e43d5f68d7645f1b9d15c6faae065f0214144
python3 -B build.py preflight
python3 -B -m unittest discover -s tests
npm ci --prefix .work/shared/templates/minimal-lab/tests --ignore-scripts --no-audit --no-fund
python3 -B build.py
export NODE_PATH="$PWD/.work/shared/templates/minimal-lab/tests/node_modules"
export CHROMIUM=/usr/bin/chromium
bash tests/check-browser.sh
python3 -B build.py verify
~~~

Adjust CHROMIUM for the installed browser. To explore the lesson, run
`python3 -m http.server 8156 --bind 127.0.0.1 --directory .work/web`
and open [the course](http://127.0.0.1:8156/c-foundry/).
Use a fresh output directory for each build. You can retain .work/cache.
The assembler checks both cached downloads every time. Only
`.work/web/c-foundry/` is the proposed course payload. The sibling
shared project simulates the existing same-site source for local tests.
Never upload the parent directory.

Read the [release checklist and evidence](REVIEW.md) before proposing a change.

## Source monitoring

In a fresh checkout, use `python3 -B build.py live` in place of the regular
build to check the RC.4 release page and both release downloads without
reusing the cache. This also retrieves the [shared Pages source](https://snowch-labs.github.io/course-and-lab-shared/linux/complete-corresponding-source.tar.gz)
without redirects and checks both compressed and expanded hashes. Allow
about 2.7 GB of downloads and 2 GB of additional space for temporary
inputs if keeping a populated cache. The pinned assembler rejects a wrong
size or SHA-256 and compares the complete source to the embedded copy.

[Verification](https://github.com/snowch-labs/c-foundry/actions/workflows/verify.yml) runs on pull requests,
main pushes and manual dispatch. Once on the default branch it also runs
weekly on Tuesdays at 05:37 UTC. It checks the upstream release and a
local build. See [the source delivery review](REVIEW.md) for owner actions.

## Migration pilot

The current pilot adds draft migrations of old Chapters 1–2 (`first-program` and
`values`) alongside the original prototype. See [the pilot scope and review
notes](MIGRATION-PILOT.md) for included material, omissions and pending checks.
Merging it is the release approval described in [RELEASE.md](RELEASE.md). Each lesson has its own page, and each chapter page lists its lessons. Each chapter page has a short line saying which parts of the course are not included yet.

## Deploy an approved course

Merging to main is the approval. When the shared project publishes an
attested release built from a reviewed revision of main,
[the release workflow](RELEASE.md) verifies it and deploys it. A pull
request cannot deploy. Main must be protected and the `github-pages`
environment must allow main only. Review the source delivery conditions
in [REVIEW.md](REVIEW.md) before merging.

After each deployment and weekly, the workflow checks every public file
against the release that should be live. A merge to main does not change
that check. Investigate any failed check immediately and follow the
source recovery procedure. The manual deployment in verify.yml deploys
main's plain build, or [RC.6](RC6-RELEASE.md). It checks the built course
against `pages.sha256` first. It refuses unless `release.pin` on main is
`off`, whether or not a pipeline release is live. So it needs a merged
pull request that sets the pin to `off` first. See [RELEASE.md](RELEASE.md).
