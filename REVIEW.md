# First program review

## Scope

Chapters 1, 2 and 3: 18 lessons in four steps (read and guess, run the program,
what happened, fix a program and check it) and three chapter tasks. Each lesson
runs real GCC on Linux in the browser. In chapter 3 the programs ask for input,
and the learner types while the program runs.

The learner reads a program, predicts what Output shows, builds and runs it,
compares, and then repairs one fault in another program. A correct guess alone
does not show understanding. The page marks a lesson as done when the repaired
program passes its check.

The entries below are in the order in which they were made. The first ones
describe a single lesson that the course no longer has.

## Dependency record

Shared revision `f5872ec01cd70eba0784598d1ecb4143b902467d` supplies the
app shell and the test harness. The course no longer uses shared's Pages
assembler or guest interface: Linux comes from the runtime-linux release
pinned in `runtime.json`. Third-party packages retain their respective
licences. Original course work is under the MIT licence in `LICENSE`.

The table and the dated reviews below record the RC.4 runtime that the
course used before that, at the revisions reviewed then.

| Input | SHA-256 |
|---|---|
| [RC.4 offline bundle](https://github.com/snowch-labs/course-and-lab-shared/releases/download/v0.1.0-rc.4/complete-offline-release.tar) | `0423afb6242fbd0dab8db1ab16158f88d0217785a92cb5745a1cb0ad234e3dca` |
| [Complete source](https://github.com/snowch-labs/course-and-lab-shared/releases/download/v0.1.0-rc.4/complete-corresponding-source.tar) | `9979ae93bf509671d94be769a554af8a1d70cc9c28f0adfc15f3e3780a6a7e08` |
| Assembled runtime SHA256SUMS | `0b36b8542958ac84b49ba87638ab38def203c634c328c0e15ce7a91590fdd07b` |

[Shared release](https://github.com/snowch-labs/course-and-lab-shared/releases/tag/v0.1.0-rc.4)
and [source access policy](https://github.com/snowch-labs/course-and-lab-shared/blob/216e43d5f68d7645f1b9d15c6faae065f0214144/docs/licence-compliance-and-remediation.md).
The shared assembler verifies the release inputs, embedded and standalone
source, licence inventory, packed blocks and local compressed source.
This describes shared's v0.1 releases, up to v0.1.0-rc.12. No C Foundry
site uses one any more, and nothing here can deploy one. Those sites
offered the source before Linux started, directly and on the same site.
Review the release terms, build recipes,
relinking instructions and retention obligations with an independent
reviewer before distributing any new version.

The course as built from main ships no runtime. Its pages link to the
complete source of the exact version on runtime-linux's release, and to
the runtime reporting contact. No copy of the source is on the course
site. See [the switch to runtime-linux](#2026-12-22--switch-to-runtime-linux).

The shared test lock installs Playwright Core 1.66.0 under Apache 2.0.
The checkout action uses a commit pin and the MIT licence. Both are CI
tools only. No build cache, test harness or Git data ships in the site.

## Verification before release

- Review the file list and licences before admitting a lesson. Inspect
  exact source differences before changing course.sha256 or shared.sha256.
  Reject unexpected files, symlinks, missing inputs and pin drift.
- Build the entire approved site once. Preserve its inventory outside the
  web root. Rerun verification after real browser tests. Record both Git
  commits, the workflow run, browser version, profile and tested inventory
  digest in the pull request. Rebuild from a second clean checkout before
  release. Investigate any difference before updating pins.
- Test actual GCC output, failed builds, recovery, draft persistence,
  unavailable storage, narrow widths, keyboard and emulated touch.
  Test loading from the intended project subpath.
- Pending human checks include a physical tablet, screen reader, zoom,
  light and dark contrast, beginner observation and delayed transfer.
  Keep independent licensing review and publication decisions explicit.
- Keep the full site under 1 GiB. Share one runtime across lessons.
  Verify the exact hosted asset hashes, anonymous source downloads and
  decompressed digest, notice links and the first lesson after any approved
  deployment. Preserve the prior verified site and matching source for
  rollback. If source access fails, stop affected distribution and follow
  the shared remediation procedure.

## 2026-12-19 · Initial review

One lesson, v64 c-dev, conventional startup and GCC. The local verification
path exercises the shared release without a deployment. The workflow has
read-only repository permissions. It cannot publish a release or deploy
Pages. Source availability on a live course, human checks and independent
release review remain pending. A green build does not grant release authority.

## 2026-12-19 · Review of a GitHub-only source download

**For a release-only proposal, retain the local compressed archive.** The current [RC.4 delivery
decision](https://github.com/snowch-labs/course-and-lab-shared/blob/216e43d5f68d7645f1b9d15c6faae065f0214144/docs/licensing/decisions.md)
offers the complete source beside Start on the same site. The earlier
Pages plus Releases proposal concerned RC.3. The shared demo approval
does not grant permission to deploy this course.

The guest includes Linux under GPLv2. [GPLv2 section 3](https://www.gnu.org/licenses/old-licenses/gpl-2.0.en.html#section3)
describes equivalent access from the same designated place. The
[GNU FAQ](https://www.gnu.org/licenses/old-licenses/gpl-2.0-faq.en.html#SourceAndBinaryOnDifferentSites)
discusses an arrangement for a second site with clear adjacent directions
and continued availability. Matching bytes today alone cannot establish
those arrangements. [GPLv3 section 6(d)](https://www.gnu.org/licenses/gpl-3.0.en.html#section6)
expressly allows a different server under conditions. This provision
does not cover the whole guest. See the [component review](https://github.com/snowch-labs/course-and-lab-shared/blob/216e43d5f68d7645f1b9d15c6faae065f0214144/docs/licensing/rc4-offline.md)
for the kmod and libkmod licensing choices, OpenSSL notices, GCC runtime
terms, LLVM exceptions and relinking materials. The course leaves the
guest, its notices and its linking arrangements unchanged.

The maintainer verified anonymous downloads of the direct tar (816,824,320
bytes) and the offline bundle (1,106,135,040 bytes) against the hashes above.
The course offers the local gzip and versioned GitHub tar beside Build and
run, with links to the notices and build instructions before boot. Runtime
startup checks local availability with HEAD. It does not transfer the
source archive. The shared assembler verifies the source embedded in the
bundle, the separate tar and the inflated local download against one pin.

The owner should record a reviewed delivery and retention arrangement for
any proposed alternate location before removing the mirror. Preserve source
for earlier recipients. Check actual public access after any move and weekly
while served. The course workflow tests upstream and the locally staged
site. It cannot attest to a live deployment. On any source access failure,
the owner should suspend affected binary delivery, keep lawful sources
available and follow the [shared incident procedure](https://github.com/snowch-labs/course-and-lab-shared/blob/216e43d5f68d7645f1b9d15c6faae065f0214144/docs/licence-compliance-and-remediation.md).
This is a technical review. No legal opinion or distribution approval is given.

## 2026-12-19 · Same-site access through shared Pages

The proposed [downstream policy](https://github.com/snowch-labs/course-and-lab-shared/blob/d04c5d378efdfa2f0efa0c5e9b2d1d423fa8ab7d/docs/licensing/source-distribution.md#downstream-rc4-source-access)
keeps equivalent copying available on the course origin. The proposed
course at `https://snowch-labs.github.io/c-foundry/` offers the
[shared gzip](https://snowch-labs.github.io/course-and-lab-shared/linux/complete-corresponding-source.tar.gz),
direct release tar and release page beside Build and run and in the
runtime index. No login, payment or Linux boot is required. Local notices,
terms, reporting, replacement and build directions stay accessible.

The pinned assembler first verifies the original inputs. The course changes
only the source offer in the generated runtime index and its SHA256SUMS row.
The resulting runtime inventory SHA-256 is
`2215f25b51b323c5d8005829f238da54c6c942d859e4388753712db0ceb1e185`.
The 790,303,732-byte gzip has SHA-256
`ad14eda8be42ba91b8c35626e9b8aba6dd160884ef2262201fd6e680023a7613`.
The expanded tar must match the complete source above. The local HTTP
fixture lives outside the course payload. A launch checks availability
and size only. Live CI downloads and checks the full source independently.

Before deployment, the snowch-labs owner must accept responsibility for
both paths, reporting, monitoring and retention for all affected recipients.
Keep the unversioned shared URL pinned to these bytes. Stage and verify
replacement access before moving any dependency. A new hostname, operator,
guest or licence change requires fresh review. Check the deployed course
at publication, weekly and after changes. On failure suspend direct binary
access too. Recover the pinned shared download or rebuild the course with
the verified local archive and relative links from revision `0ec7aee`.
Retest all paths, repeat review and obtain owner approval before resuming.
The course checks cannot take a deployed site offline. This PR proposes
a build only. It grants no permission to distribute.

## Pages deployment

The deployment workflow adds no files to the reviewed course. The owner
authorised deploying the first lesson. The build and hosted tests use
read-only repository access. Only the separate Pages job can request a
deployment token. The upload and download actions transfer the checksum
list between jobs. GitHub retains these temporary artifacts for one day.
The course archive excludes the sibling source fixture. The earlier
read-only workflow description records the initial review.

## Chapters 1–2 migration pilot — pending owner review

See [MIGRATION-PILOT.md](MIGRATION-PILOT.md) for the exact source revisions,
scope, omissions and review questions. No third-party manuals, no NVIDIA
documentation, headers, samples or other NVIDIA files, and no old runtime binaries
are included.

This is a draft migration, not a readiness claim or deployment approval.
An AI agent's manual wording review of 2026-12-20 is recorded in `MIGRATION-PILOT.md`; independent
humanisation, technical and learning review remain required. Current-head CI
and real shared-v64 browser evidence is recorded in the PR body; every new head
requires a fresh run. Screen-reader and physical-device checks, beginner
observation, independent transfer and delayed recall also remain required. `course.sha256`
and `pages.sha256` record the pilot, as `main` requires of every content change.
Merging is the release approval (see [RELEASE.md](RELEASE.md)).

## Shared licence adoption — requested, independent review pending

On 2026-12-19 the owner asked to adopt shared's licence and checks for this
pilot. The repository `LICENSE` and shipped `site/LICENSE.txt` now contain
shared's exact MIT text for original course work. This records the requested
relicensing; it is not independent confirmation of authorship, a legal opinion,
or publication approval. The old source revision remains marked all rights
reserved. No third-party material is relicensed.

On 2026-12-20 the owner stated, in answer to the independent review:

- The owner wrote the migrated lesson text, examples and quizzes with AI
  tools. No other person contributed. Which tools were used is not recorded.
- The MIT licence covers all original work in this repository: the lessons,
  the earlier prototype, tests and scripts. Third-party runtime files keep
  their own terms.
- The owner was not sure whether any lesson material derives from a
  textbook, another course or a website.

Because of the last answer, an automated originality check was made on
2026-12-20 at `8972d7b`. It read all ten lessons and the home page lesson and
ran 70 web searches using only text from the lesson files. It found no copied
or closely paraphrased text. The closest resemblance is lesson 2.4 on casts,
which makes the same three points as one online tutorial. That resemblance
rests on search summaries only, and no sentence matched. The check has limits.
It could not open several tutorial sites for a full comparison. It cannot
search paywalled books. AI-drafted text can echo a source without an exact
match. It does not prove originality and it is not a legal opinion. Merging
this pull request is the owner's decision to release with that uncertainty.

On 2026-12-20 the owner confirmed the scope of the MIT licence. It covers all
original work in this repository, including the home lesson, the tests and the
release scripts, as well as the chapters. Third-party terms are unchanged.
`README.md` now says so beside its licence statement. `LICENSE` and
`site/LICENSE.txt` are unchanged.

### Provenance inventory

| Material | Origin and exact revision | Terms, modifications and scope | Outstanding obligation |
| --- | --- | --- | --- |
| Migrated Chapter 1–2 prose and C examples | The owner's earlier private C Foundry repository at `91694df43ddf08da9c0ed27a93d9068ee6a72a2a` | Copyright holder as named in `LICENSE`. Source notice was all rights reserved; owner requested target MIT terms. Adaptations and omissions are listed in `MIGRATION-PILOT.md`. Shipped. | Owner's statement of 2026-12-20 and the originality check are recorded above. No one independent has confirmed the owner's rights. Preserve the MIT notice. |
| New pilot HTML, CSS, JavaScript, tests and documents | `snowch-labs/c-foundry` PR #4; exact candidate heads and inventory digests are recorded in the PR body for each candidate | Original project work under target MIT terms. Shipped, test-only and documentation scope is distinguished by path. | Independent diff and served-tree review; preserve notices and record the final digest. |
| Tab icon, `site/icon.svg` | Drawn for this course on 2026-12-23: a letter C as one stroke on a rounded square, in the two colours of the header mark. It copies no font, logo or other icon | Original project work under the MIT terms of `site/LICENSE.txt`, which the file names. Shipped. | None beyond the course's own notice. |
| Shared guest interface (before the switch to runtime-linux) | `snowch-labs/course-and-lab-shared` at `216e43d5f68d7645f1b9d15c6faae065f0214144` | MIT interface terms; unmodified adapter and licence. Shipped until then as `linux/guest.mjs` and `linux/LICENSE.txt`; no longer shipped. | Preserve interface notice and corresponding source access. |
| Shared app shell (`@lab-platform/shell` 0.1.0) | `snowch-labs/course-and-lab-shared` `platform/shell/src` at `f5872ec01cd70eba0784598d1ecb4143b902467d` | The files listed in `shell.sha256`, copied unchanged into `site/shell/` by `shell_import.py`; `build.py` checks each copy against shared at that revision. Shell code is under shared's MIT licence, the same text as `LICENSE`. `header-controls.mjs` embeds Material Symbols Rounded icons, © Google, Apache License 2.0; the licence text ships beside it as `shell/header-controls.LICENSE.txt` and the page footers link to it. `site/shell/README.txt` records this. Shipped. | Keep the copies byte for byte. Update them only together with the shared pin, and keep the Apache-2.0 text beside the icons. |
| Browser Linux, emulator, GCC and other runtime components | runtime-linux, at the release and commit in `runtime.json`; before the switch, shared RC.4, with the digests recorded above | Third-party terms remain unchanged. The course ships none of it: the runtime is served from runtime-linux's own Pages site, with its notices. | Verify component notices, corresponding source, build/relinking material, anonymous access, retention and recovery on the actual host. |
| Linux manual pages, `site/manuals/` | Debian 12 `manpages-dev` and `manpages` 6.03-2 (source package `manpages` 6.03-2), pinned by SHA-256 in `site/manuals/packages.lock`; converted with mandoc by shared's `platform/manuals` at the shared revision above | Each page under the licence its own header names: `Linux-man-pages-copyleft` (17 pages), `GPL-2.0-or-later` (printf(3), ascii(7)), `BSD-4-Clause-UC` (fopen(3), fread(3)), `BSD-3-Clause` (operator(7)). fclose(3) is left out: see the dated entry below. Format converted, anchors and links added, text unchanged. Shipped, with each licence text, Debian's copyright file and the unmodified roff. | Keep each page's notice, licence text and source with it; rebuild only from the pinned packages; keep the University of California acknowledgement in `site/manuals/NOTICE.md`. |
| Chapter 45 (41 until the part Compact columns came before it), Your first GPU program (`site/chapters/first-gpu/`, the CUDA entries of `site/manuals.mjs`, `site/gpu.mjs`) and `tests/gpu_standin.py` | `snowch-labs/c-foundry` #125 and later | Original project work under the MIT terms: the text, programs, figures and tests. It uses CUDA API names in the course's own words. Lessons build against `gpu.h` and run on the simulated GPU of runtime-linux, which come from runtime-linux under that runtime's own notices; the course ships neither. The CUDA Programming Guide is linked only. `tests/gpu_standin.py` is test-only and not shipped; it was written for this course from the API names in NVIDIA's public documentation, with no NVIDIA header or sample used. Checked against NVIDIA's documentation by the audit of 2026-12-29 (below). | Keep NVIDIA's guides linked only, and the GPU text in the course's own words. |
| Playwright Core and GitHub checkout action | Shared locked test harness and workflow action pins | Playwright Core 1.66.0 is Apache-2.0; checkout is MIT. CI/test only; neither ships in the course payload. | Retain lock and action pins; independently review changes. |

No third-party manual texts other than the Linux manual pages above, no NVIDIA
documentation, headers, samples or other NVIDIA files, no old emulator binaries, generated course archives, credentials or
private session records are included.

### Reporting and source access

The private reporting route is listed in [shared's compliance and remediation
policy](https://github.com/snowch-labs/course-and-lab-shared/blob/216e43d5f68d7645f1b9d15c6faae065f0214144/docs/licence-compliance-and-remediation.md#report-a-concern).
Every course page retains the runtime's “Notices, build instructions and
reporting” link and now links the course MIT notice. On 2026-12-18 the owner
confirmed monitoring the reporting mailbox, as [recorded in shared](https://github.com/snowch-labs/course-and-lab-shared/blob/e1382c1aeb0f15947f680edb66516131026f79d4/docs/licensing/decisions.md#current-owner-decision-for-rc4-and-retained-versions). Anonymous source retrieval, reporting,
retention and rollback on the actual hosted route remain pending; local simulations are not hosted
evidence.

### Evidence location

Exact candidate heads, tested merges, CI runs, browser versions, inventory
digests and review reports are recorded in the PR body for each candidate, not
in tracked files. This avoids documentation-only commits invalidating their own
evidence. Every new head requires fresh CI and independent review; earlier
passes do not transfer automatically.

### The machine and the checks

| | |
| --- | --- |
| Linux | runtime-linux v0.2.0-rc.5, pinned in `runtime.json` by repository, tag, commit and inventory SHA-256. The inventory holds the SHA-256 of each file |
| Machine | one x86-64 processor, machine type q35, 256 MiB of memory, as that release's `loader.mjs` sets them. The course sets none of these itself |
| Shared project | `f5872ec01cd70eba0784598d1ecb4143b902467d`, pinned in `.github/workflows/verify.yml` |
| Browser checks | `tests/check-browser.sh`, in Chrome on Linux. `tests/browser_parts.py` splits them into parts that run at the same time, and the required check `course` needs all of them. The summary of each run names the Chrome version and the time of each check |

### Review instructions

Review this course against the shared project's
[course design guide](https://github.com/snowch-labs/course-and-lab-shared/blob/f5872ec01cd70eba0784598d1ecb4143b902467d/docs/course-design-guide.md), its
[learning review worksheet](https://github.com/snowch-labs/course-and-lab-shared/blob/f5872ec01cd70eba0784598d1ecb4143b902467d/docs/learning-review.md) and its
[acceptance gates](https://github.com/snowch-labs/course-and-lab-shared/blob/f5872ec01cd70eba0784598d1ecb4143b902467d/docs/lab-acceptance.md), at the commit that this course pins.

### Shared acceptance gates

The gate structure follows shared `docs/lab-acceptance.md` at the pinned
revision. Missing applicable evidence remains pending. The owner asked the
agent to run every available verification; this does not waive independent or
human gates, and any later post-live verification would be additional evidence,
not a retroactive pre-release pass.

| Gate | Current status and evidence |
| --- | --- |
| Starter CI | **Automated gate adopted.** Current-head evidence is recorded in the PR body; every new head requires fresh CI. Hosted pilot tests remain pending actual deployment. |
| Lesson tests | **Partial.** The suite covers all ten examples with host GCC and real-v64 builds, editing, failures, warnings and timeout recovery; current-head results are recorded in the PR body. Independent technical-accuracy review is pending. |
| Teaching review | **Pending independent reviewer.** Apply shared's quality guide and worksheet; record keep, simplify, remove, defer, optional or teach-differently decisions for every section. |
| Learner validation | **Pending human participants.** Set participants and success thresholds before observation. Record uncoached first success, wrong turns, prompts, an independent changed task and recall after about a week. |
| Humanisation | **Self-review only.** On 2026-12-20 an AI coding agent reviewed all learner-facing chapter text, quiz feedback and runner messages by hand against the guide's three questions. An independent AI re-review then found remaining failures, and a second AI pass by hand revised the changed text; `MIGRATION-PILOT.md` records both passes, their methods, changes and exclusions. The Humanizer skill was not used. Independent human review is pending. |
| Accessibility and UX | **Partial automated evidence.** Keyboard, touch, narrow-layout and CSS text-contrast checks are automated; current-head results are recorded in the PR body. Actual screen reader, focus/status announcements, browser zoom, rendered both-theme contrast, physical tablet and recovery walkthroughs remain pending. |
| Distribution | **Pending.** Require a fresh independent licensing subagent, full CI, clean-checkout reproducibility, actual hosted anonymous source/reporting/rollback checks, and the owner's merge decision, which is the release approval. |

Following shared policy, the routine licensing review may be performed by a
fresh, read-only independent subagent with separate context and no implementation
role. That automated review can miss problems and cannot grant rights, provide a
legal opinion, or approve publication. An independent automated licensing
review of this pull request at `12cd7e8` was made on 2026-12-20. It is not a
legal opinion. It held the change until the owner records provenance for the
migrated lessons. The owner's statement of 2026-12-20 is now recorded under
"Shared licence adoption". The reviewer has not re-reviewed it. Its other
wording fixes were applied in the commit that records this review. The
editorial record in `MIGRATION-PILOT.md` now says who wrote the lesson prose.

### Learning review worksheet

Success criteria to validate before claiming readiness:

- By the end, I can edit, predict, build and debug small C17 programs using
  statements, `printf`, values, assignment, integer division, casts and unsigned
  wrap in the browser editor with GCC. Success is an independent changed task
  without coaching.
- I can explain or predict output and the distinction between source and the
  last successful build because I understand statement order, types at the
  moment of an operation, and signed versus unsigned behaviour.
- A week later I should still remember those mechanisms and be able to look up
  a function's contract, including `printf`'s return value.
- When a format, operand or operator changes, I can identify the type at the
  operation, predict the result, build it and compare the evidence.

| Dimension | Evidence to seek | Rating, reference and limits |
| --- | --- | --- |
| Technical accuracy | Claims, examples, edge cases and runtime limits against real behaviour or authoritative documentation. | **Unknown independent rating.** Automated examples passed previously; fresh CI and technical review pending. |
| Objectives and sequence | Prerequisites before use; learners can name the task and why it matters. | **Unknown.** Independent section review pending. |
| Mental model | Learners explain mechanisms, predict contrasting cases and identify analogy limits. | **Unknown.** Learner observation pending. |
| Learner effort | Avoidable decisions, lookups and context switches. | **Unknown.** Beginner walkthrough pending. |
| Interaction and access | Next action, results, feedback and recovery with the learner's input method. | **Partial automated evidence.** Actual screen-reader, browser-zoom, rendered-contrast and physical-device evidence pending. |
| Assessment and feedback | Tasks distinguish reasoning from copying; feedback addresses misconceptions and permits retry. | **Unknown.** Independent assessment and learner review pending. |
| Engagement and confidence | Meaningful choices and calibration of confidence against performance. | **Unknown.** Learner observation pending. |
| Retention | Unaided reconstruction after a delay. | **Unknown.** No delayed study has been performed. |
| Practical competence and transfer | Independent changed task with justification and normal tools/references. | **Unknown.** No independent transfer study has been performed. |

| Section and objective | Evidence and learner consequence | Decision and concrete edit | What stays challenging? | How to check |
| --- | --- | --- | --- | --- |
| Chapter 1 Lessons 1–4: first program, statements, formats and diagnostics | Automated examples pass; independent and learner evidence is missing. | **Pending.** Keep, simplify or reteach after review. | Prediction, edit-build cycles and diagnostic reasoning. | Independent section review and an uncoached changed task. |
| Lesson 1.5 (was 1.6): `printf` return value | Narrowed on 2026-12-20 to what `printf` returns, with a link to its manual page. The manual-reading workflow is deferred. | **Narrowed; review pending.** A fuller documentation lesson is deferred to a later change. | Counting written characters rather than source characters. | Technical/learning review and learner prediction with a new format string. |
| Chapter 2 Lessons 1–5: types, assignment, division, casts and wrap | Automated examples pass; independent and learner evidence is missing. | **Pending.** Keep, simplify or reteach after review. | Identifying types at the operation and distinguishing defined wrap from undefined overflow. | Contrasting predictions and independent transfer. |
| Omitted extensions, references and chapter practices | Not migrated; the pilot must not imply a complete course. | **Pending owner scope decision.** Restore, replace or explicitly defer them. | Independent practice and transfer without worked answers. | Owner scope review and learning assessment. |

## RC.6 candidate scope

**History.** This records the RC.6 candidate of December 2026. Its instructions
to keep the course on RC.4 and to check both same-site sources are not
current rules. For the current course, see
[the switch to runtime-linux](#2026-12-22--switch-to-runtime-linux).

The owner selected the RC.4 delivery model and authorised MIT terms for
the [listed build and relinking scripts](https://github.com/snowch-labs/c-foundry/blob/87df0da8e5d5c625aa9917d8425c4bd71fff4e2b/experiments/rc6/static/BUILD-LICENSE.txt).
That RC.6 candidate left lesson rights unchanged; the separate pilot licence
request above is recorded independently. Preserve the shared MIT notice and the
component notices, replacement rights and source in the
[rebuild instructions](https://github.com/snowch-labs/c-foundry/blob/87df0da8e5d5c625aa9917d8425c4bd71fff4e2b/experiments/rc6/static/README.md).

Keep the course on RC.4 until approved. The proposed shared v0.1.0-rc.6
release pairs c-foundry-offline.tar with c-foundry-source.tar. The latter
must match source.tar inside the bundle. The two same-site downloads
are the existing pinned base mirror and /c-foundry/review/rc6-source.tar.
Do not replace the RC.4 mirror. The course alone owns message selection
and compiler policy. Keep the combined course archives out of the shared
code tree.

Before deployment, verify public release downloads, inventory and
replacement access. Check both same-site sources at launch, weekly and
after a move. The owner maintains contact, retention and withdrawal for
affected versions. Suspend affected binaries if the source fails and preserve
lawful downloads. The course holds no runtime file; runtime-linux suspends a
runtime version. The owner will check a physical tablet after launch. Keep
device support unverified until those results are recorded.

## 2026-12-22 · Switch to runtime-linux

[Pull request 19](https://github.com/snowch-labs/c-foundry/pull/19) stops
shipping a runtime with the course. The pages load Linux from
[runtime-linux-v0.2.0-rc.1](https://github.com/snowch-labs/runtime-linux/releases/tag/runtime-linux-v0.2.0-rc.1),
pinned in `runtime.json` by tag, commit and inventory SHA-256.

This is the new source arrangement that the 2026-12-19 entries ask to have
recorded before the same-site copy goes. The rule is shared's decision,
[Runtime releases](https://github.com/snowch-labs/course-and-lab-shared/blob/75fb0fbc4e1c8c0070d921815539b43eba5395a8/docs/licensing/decisions.md#runtime-releases),
and its [runtime release contract](https://github.com/snowch-labs/course-and-lab-shared/blob/75fb0fbc4e1c8c0070d921815539b43eba5395a8/docs/design/runtime-release-contract.md):

- runtime-linux publishes each version's binaries on its Pages site and
  their complete source on the release of the same tag;
- every page here names that version and links to its notices, its source
  files with size and SHA-256, its release and the reporting contact;
- `runtime_pin.py` checks the pin and the pages. A deployment first
  downloads every source file in full and stops if one fails.

Two automated reviews by independent agents read commit
`014ade1e83a9d9f9001098ec8386a0849e6898d6`:

- [licensing](https://github.com/snowch-labs/c-foundry/pull/19#issuecomment-7931418552):
  safe to distribute, with four fixes and no hold;
- [release and learner path](https://github.com/snowch-labs/c-foundry/pull/19#issuecomment-7931631067):
  fix two items first.

Both are careful readings by a machine, not a legal opinion. The fixes they
asked for before going live came after that commit, so neither review
covers them. The sites of the v0.1 releases keep their own source offer.
The switch went live on 2026-12-22. See
[RELEASE.md](RELEASE.md#going-live-and-rolling-back).

## 2026-12-22 · The way back to shared releases removed

The owner confirmed that the switched course works on a tablet and a
phone, and asked to prepare the retirement of shared's old releases
without a waiting period. This replaces the earlier plan to keep the
shared release path for one weekly cycle.

This repository can no longer deploy a shared release. `release.pin`,
release.yml, release.py, rc6_release.py, the RC.6 checks and
`experiments/rc6` are gone from main. They stay in the history, at
[87df0da](https://github.com/snowch-labs/c-foundry/tree/87df0da8e5d5c625aa9917d8425c4bd71fff4e2b).
The MIT build and relinking scripts of the RC.6 to RC.12 supplements are
also inside those releases' source files.

No lesson, runtime pin or public file changed, so the deployed site is
the same.

## 2026-12-22 · Move to runtime-linux v0.2.0-rc.2

[Pull request 28](https://github.com/snowch-labs/c-foundry/pull/28) changes
the pin from runtime-linux-v0.2.0-rc.1 to
[runtime-linux-v0.2.0-rc.2](https://github.com/snowch-labs/runtime-linux/releases/tag/runtime-linux-v0.2.0-rc.2).
The owner decided this so that a failed disk file is reported within
seconds, not after six minutes.

Two source files, `complete-corresponding-source.tar.gz` and
`supplement-source.tar`, and `supplement-README.md` have the same SHA-256
as before. `runtime-linux-source.tar.gz` is new. The snapshot is new.
Every page's block names the new version and its files.

The new version keeps the runtime files a start fetches in the browser,
notices and licence texts first, about 38.5 MB after a first build. So the
same pull request brings in the shared shell at
[682856f](https://github.com/snowch-labs/course-and-lab-shared/tree/682856fd5362c3d8d09e753295efc7065baa5f60).
Its Settings panel shows the kept files, stops keeping them, removes them,
and removes a saved runtime-linux-v0.2.0-rc.1 on its own. The shell and the
new version are one release and one revert: this shell can pause a save, and
runtime-linux-v0.2.0-rc.1 would then hold runtime files without their
notices. The shell refuses that version, and `tests/test_shell_import.py`
refuses the pair.

The owner also decided that the two warnings, the TinyCC box and the line
that names GCC leave the reading path:

- "Use trusted code only. Keep secrets out of the guest." is now the first
  line of every page's Source and licences block, and is in plain sight in
  the first-start introduction. `introVersion` went from 1 to 2, so every
  learner sees it there once more. `runtime_pin.py html` refuses a page
  without it;
- the compiler is chosen in Settings.

An automated licensing review read the shared shell at
commit 139d9ea, an earlier state of that pull request. It found
[no licence reason against the design](https://github.com/snowch-labs/course-and-lab-shared/pull/68#issuecomment-7960738399)
and listed 13 points for this release. A second automated review then read
this pull request at commit 1396dbc and
[found it safe to go live](https://github.com/snowch-labs/c-foundry/pull/28#issuecomment-7966099736),
once the final shared shell is in and the reviewer has looked at the result.
It confirmed that the unchanged source files still cover the new snapshot.
Its one other point about the site was that a saved
runtime-linux-v0.2.0-rc.1 had no link to its own source. The shell now links
that version's release page and notices. Both are careful readings by a
machine, not legal opinions. The last looks at the final commit are in the
next entry.

## 2026-12-22 · Last looks at the move, and the save offer

Two automated reviews by independent agents read pull request 28 again at
its final commit, `c1373a841088009e8a4746909cb3d1223864c0b8`:

- [licensing](https://github.com/snowch-labs/c-foundry/pull/28#issuecomment-7969147194):
  safe to go live, with nothing to fix before the merge;
- [code](https://github.com/snowch-labs/c-foundry/pull/28#issuecomment-7970683222):
  ready to merge. Both items that its first review asked to fix are fixed.
  It leaves two small points for later. One is that Settings said "Start it
  again" when the browser blocks storage. The next entry fixes that.

Both are careful readings by a machine, not legal opinions. The pull request
was merged the same day as
[777a642](https://github.com/snowch-labs/c-foundry/commit/777a6427cefde089f81aa700d0644c24b00abbc3).

**The owner's decision on the save offer.** The
[first code review](https://github.com/snowch-labs/c-foundry/pull/28#issuecomment-7967492856)
found that the offer to save Linux after the first program gave a reason
that is not true: runtime-linux v0.2.0-rc.2 keeps what a start downloads, so
later lessons do not download it again. It also held back the offer of
TinyCC. On 2026-12-22 the owner decided:

- a new learner gets no offer to save Linux in a lesson. Saving stays in
  Settings;
- a learner with an older version saved is still offered the new one;
- the TinyCC offer no longer waits for the save offer.

Shared's texts then still asked for that offer. Its
[offline design](https://github.com/snowch-labs/course-and-lab-shared/blob/3f47e37de3da4baaf5a7b0cd5ae2335fcb80f615/docs/offline-update-design.md)
and [runtime release contract](https://github.com/snowch-labs/course-and-lab-shared/blob/3f47e37de3da4baaf5a7b0cd5ae2335fcb80f615/docs/design/runtime-release-contract.md)
now record the same decision. It is a project rule, not a licence condition:
the licensing review says that no licence asks for the offer.

## 2026-12-22 and 2026-12-23 · The ten lessons in steps

[Pull request 29](https://github.com/snowch-labs/c-foundry/pull/29) put lesson
1.2 in four steps. [Pull request
30](https://github.com/snowch-labs/c-foundry/pull/30) did the same for the other
nine lessons. It also gave six of the ten lessons a new program to fix. In those
six, a learner could pass by copying the example or a line of it.

Automated reviews by independent agents read each one, and read the final state
again after the corrections:

| Pull request | First review | Final look | Live as |
| --- | --- | --- | --- |
| 29 | [b17cbe3](https://github.com/snowch-labs/c-foundry/pull/29#issuecomment-7958401233): two points to fix first | [8560475](https://github.com/snowch-labs/c-foundry/pull/29#issuecomment-7963087420): ready | [4bf84b2](https://github.com/snowch-labs/c-foundry/commit/4bf84b2885b6a36ceebc2f6c6b57de92a18f50c3) |
| 30 | [d8cd5c4](https://github.com/snowch-labs/c-foundry/pull/30#issuecomment-7972569324) and [a52b1da](https://github.com/snowch-labs/c-foundry/pull/30#issuecomment-7977290177): one point to fix first in each | [eea9636](https://github.com/snowch-labs/c-foundry/pull/30#issuecomment-7979283316): good to merge | [2b1bec5](https://github.com/snowch-labs/c-foundry/commit/2b1bec56170f5532a041e51b7ede79f2d40d8bf0) |

The points to fix first were:

- a page that named a button out of view on a phone, and a step that showed the
  wrong program during a build (29);
- a message that did not say that an old fix had been removed, and a tab that
  could delete newer work from another tab (30).

On 2026-12-23 the owner decided the new question of lesson 1.4: what will Output
show when one line has a mistake?

**Licences.** Neither pull request had a full licensing look before its merge.
For 30, an independent automated agent only checked at `eea9636` that nothing
about licences had changed since `777a642`, and that check was not published. It
did not check the new lesson texts for copied text. An independent automated
agent made a licensing look at each one on 2026-12-23, after the merge:

- [29](https://github.com/snowch-labs/c-foundry/pull/29#issuecomment-7987459286):
  nothing new from outside, and no text in lesson 1.2 that looks copied;
- [30](https://github.com/snowch-labs/c-foundry/pull/30#issuecomment-7987459846):
  nothing new from outside, and no lesson text, program, question or hint that
  looks copied. Neither look found anything that needs a credit.

These looks are careful readings by a machine, not legal advice. The agent read
all the new text, compared it by program with the GNU C manual and the Linux
manual pages, and made ten web searches. It did not have the full text of C
textbooks or of the GNU C Library manual. A search cannot prove that a text is
original.

**Limits.** The reviews read the lessons, the fixes and the saved work. They had
no list of wording rules, so unclear words passed: issue
[43](https://github.com/snowch-labs/c-foundry/issues/43). A screen reader, a
printer and a real on-screen keyboard were not tried.

## 2026-12-23 · The shared shell's follow-up

The shared shell moves to
[3f47e37](https://github.com/snowch-labs/course-and-lab-shared/tree/3f47e37de3da4baaf5a7b0cd5ae2335fcb80f615),
the merged commit of
[shared pull request 70](https://github.com/snowch-labs/course-and-lab-shared/pull/70).
The runtime pin, the source blocks and the warnings do not change. For a
learner:

- a save that carries on after a reload fetches only what the learner agreed
  to. Before, a click at the wrong moment could make it fetch every file;
- Stop while Linux starts, then Build and run, always gives the new build a
  working Linux. The shell does this now, so `site/machine.mjs` no longer has
  its own wait;
- when the browser blocks storage, the lesson and Settings give that reason;
- the theme and compiler choices in Settings stay still while it opens, so a
  quick tap on them does not miss. Save can still move: by 45 px at 390 px
  wide, when Settings opens again after more Linux files were kept.

An automated review found the shell
[ready to merge](https://github.com/snowch-labs/course-and-lab-shared/pull/70#issuecomment-7974372144).
Two more automated reviews by independent agents then read this course change
at commit `9adc10fe8e81e3110ad99b2734fcdfc21a08597c`:

- licensing: nothing blocks it. The import, the changed save code and the 16
  pages are right. Every notice and licence file was there before the first
  runtime file, also after a pause and after a reload during a save;
- code: ready, with nothing to fix first. Its three points for later are the
  move of Save above, and two for a later move to runtime-linux v0.2.0-rc.3.

All three are careful readings by a machine, not legal opinions. The two of
this change did not cover Firefox, Safari or a real phone.

Three later commits, `bb43440`, `839e07a` and `46aa00c`, change the course's
sentences. They name the thing that "it" or "them" stood for. After a run,
the main button of step 1 now leads to what happened. Automated looks by
independent agents read these commits before the merge:

- texts and the button of step 1:
  [up to 839e07a](https://github.com/snowch-labs/c-foundry/pull/32#issuecomment-7988163606),
  change ten sentences, and the code needs nothing. `46aa00c` changes them, and
  [the second look](https://github.com/snowch-labs/c-foundry/pull/32#issuecomment-7988490724)
  finds that commit good to merge;
- licensing: [bb43440](https://github.com/snowch-labs/c-foundry/pull/32#issuecomment-7987608850)
  and [839e07a and 46aa00c](https://github.com/snowch-labs/c-foundry/pull/32#issuecomment-7988311902),
  nothing new from outside and no text that looks copied. The looks stop at
  `46aa00c`. They did not compare the full text of C textbooks or of the GNU C
  Library manual, and a search cannot prove that a text is original.

The page also moved by a line at the first edit in step 3, first because of a
longer note and then, in a wider font, because of a longer button name. Both
are short again.

One commit after these looks changes the old words of the offer of a newer Linux
in `tests/runtime-browser.cjs`, and this record. It changes nothing that a
learner gets, so it had no look of its own.

## 2026-12-23 · Conformance review

**Worst for a learner:** the lessons cannot be opened without a connection, even
with Linux saved
([issue 33](https://github.com/snowch-labs/c-foundry/issues/33)).

An automated review by an independent agent answered every shared rule that
applies to the course. The answers are in [CONFORMANCE.json](CONFORMANCE.json).

| | |
| --- | --- |
| Commit | `2b1bec56170f5532a041e51b7ede79f2d40d8bf0` |
| Rules | shared `b10f749790b037921320fab78b28a74d84688f7d` |
| Profile | in `CONFORMANCE.json` |
| Tried in | Chromium on Linux, with the released files of runtime-linux v0.2.0-rc.2 |
| Reviewer | an independent automated agent |

The answers name files and lines at that commit. The agent that wrote pull
request 32 then answered again the rules that it changes, and set the file to
the rules of shared
[3f47e37](https://github.com/snowch-labs/course-and-lab-shared/tree/3f47e37de3da4baaf5a7b0cd5ae2335fcb80f615),
which the course pinned then. Both lists have the same 247 rules; ten are worded
in another way, about the place of the link to the sources.

A second automated reader then read 60 of the "meets" answers again, all 50 of
the course design guide among them. It found 41 right, 18 only partly true and
one wrong. Of those 19 answers, 17 are changed. The other two meet their rule now
that this file has the missing records. `CONFORMANCE.json` had 142 "meets"
answers then, and 99 of them had no second reading. Two of the 99 are from the
course design guide: CDG-30 and CDG-68, which became "meets" with pull request
32.

Pull request 46 changed the fix steps and three questions, and its author
answered nine rules again. CDG-9, CDG-32, CDG-76 and CDG-77 now meet their rule.
CDG-3, CDG-12, CDG-22, CDG-29 and CDG-84 keep their verdict with new evidence.

The change that offers the answer answered five more. CDG-51, CDG-52 and CDG-69
now meet their rule. CDG-34 and CDG-84 keep their verdict with new evidence.

Each finding that nobody was working on has an issue, 33 to 45.
[Issue 47](https://github.com/snowch-labs/c-foundry/issues/47) has what the
second reading left, and smaller points of the first one.

Not tried: Firefox, Safari, a real phone, a screen reader, a printer and the
live site. The review is a careful reading by a machine. It is not a legal
opinion, and it does not replace the people that
[issue 45](https://github.com/snowch-labs/c-foundry/issues/45) asks for.

## 2026-12-23 · Move to runtime-linux v0.2.0-rc.3

The pin changes from runtime-linux-v0.2.0-rc.2 to
[runtime-linux-v0.2.0-rc.3](https://github.com/snowch-labs/runtime-linux/releases/tag/runtime-linux-v0.2.0-rc.3).
For a learner:

- a slow or broken network no longer gives "Input/output error" from the
  compiler. A late file makes the build wait. A file that does not arrive ends
  Linux with a sentence that says so;
- Linux starts when the browser blocks storage. Nothing is kept then, and
  Settings says that saving is off;
- Stop while Linux starts ends that start;
- everyone downloads Linux once more. Settings can remove the older copy.

`complete-corresponding-source.tar.gz`, `supplement-source.tar` and
`supplement-README.md` have the same SHA-256 as before.
`runtime-linux-source.tar.gz` is new. Every page's block names the new version
and its files.

The shared shell moves to
[72e9492](https://github.com/snowch-labs/course-and-lab-shared/tree/72e949299177d11a487361849eed2b695e6c7c79),
the merged commit of
[shared pull request 72](https://github.com/snowch-labs/course-and-lab-shared/pull/72).
It has words for the new version's reasons. Its field for typed input is not
copied, because no lesson in chapters 1 and 2 asks for input. The entry about
chapter 3 below changes that.

Two new checks in `tests/runtime-browser.cjs` hold what a learner gets: opening
Settings before any start downloads no Linux, and with storage blocked a program
builds and runs.

runtime-linux v0.2.0-rc.3 fetches its notices and licence texts after the first
build, not before it. It still keeps no runtime file on the device before all of
them are kept.

`CONFORMANCE.json` now answers the rules of that shared commit: 9 new ones for
lessons in steps, and 16 that are worded in another way. The answers that the new
version changes are written again too. Opening Settings before any start now
fetches 75 KB, not 6.2 MB. There are 153 "meets" answers now. The agent that made
the change wrote the new ones, and nobody has read them a second time.

## 2026-12-23 · Chapter 3, programs that ask for input

[Pull request 31](https://github.com/snowch-labs/c-foundry/pull/31) adds eight
lessons and a task. The owner agreed the form of lesson 3.1 and the order of the
chapter. The programs, the questions, the hints and the texts are project work
under the MIT terms. An independent automated agent made
[a licensing look](https://github.com/snowch-labs/c-foundry/pull/31#issuecomment-7995204355)
at `bbba55f` and found nothing to fix. It did not compare the full text of C
textbooks or of the GNU C Library manual, and it is not legal advice.

- The shared shell's field for typed input, `program-input.mjs` and
  `program-input.css`, is copied from the same shared commit as the rest of the
  shell. The runtime pin does not change.
- `CONFORMANCE.json` answers the 11 rules for programs that ask for input. The
  agent that wrote the chapter gave these answers, and nobody has read them a
  second time.
- `tests/typed-input-real.cjs` runs every lesson through its page on real Linux.

Automated reviews by independent agents read the chapter: the
[first review](https://github.com/snowch-labs/c-foundry/pull/31#issuecomment-7983453228)
found two points to fix first, and
[the recheck](https://github.com/snowch-labs/c-foundry/pull/31#issuecomment-7986768038)
found both fixed. Both are careful readings by a machine.

Not tried: Firefox, Safari, a real phone and a screen reader.

## 2026-12-23 · A calmer Settings panel

The owner found the panel hard to read and agreed what to change.

- One part on Linux, with one button. It says that lessons still need a
  connection. The heading "Offline copy", the add-on tools that no lesson needs,
  the box for keeping files and a second line on licences are gone. The block
  "Source and licences" at the foot of every page has the links, and the header
  leads to it. The runtime's licence texts are one step further, on its page of
  notices.
- Files that an older version of Linux left in the browser are removed after a
  program has run with the version of now. A version that a learner saved in any
  course stays until the new one is saved.
- "Start the course again" clears the work in every lesson, after a question.
  Undo brings the work back until the tab is closed.
- The choice of compiler says what each compiler does for the learner. "More
  warnings" could make GCC sound unreliable.

`CONFORMANCE.json` answers the rules that changed with the new shared version.
The agent that made the change wrote the answers.

Two older faults are mended too. With a lesson open in two tabs on a phone, a
restart in one tab could leave the other without its Build and run button. And
the lesson that Back brings after a restart showed the cleared code again.

Not tried: Firefox, Safari, a real phone and a screen reader.

## 2026-12-23 · Chapter 4, Functions

Seven lessons and a task replace the long form of
[pull request 25](https://github.com/snowch-labs/c-foundry/pull/25). The ideas
come from that draft. The programs, the questions, the hints and the texts are
project work under the MIT terms.

- Lesson 4.6 and the task ask for input, as chapter 3 does. The other lessons
  have the form of chapters 1 and 2. The runtime pin does not change.
- Lesson 4.7's example stops itself on purpose, with status 134.
- Every lesson and every hint was read once against the rule that each sentence
  earns its place. The list is in
  [pull request 58](https://github.com/snowch-labs/c-foundry/pull/58).

Not tried: Firefox, Safari, a real phone and a screen reader. No learner has
tried the chapter yet. Its licensing was read a second time in
[pull request 64](https://github.com/snowch-labs/c-foundry/pull/64#issuecomment-8025747384).

## 2026-12-24 · Chapter 5, Arrays and text

Six lessons and a task replace the long form of
[pull request 26](https://github.com/snowch-labs/c-foundry/pull/26). The ideas
come from that draft. The programs, the questions, the hints and the texts are
project work under the MIT terms.

- The lessons have the form of chapters 1 and 2. The task asks for a word, as
  the tasks of chapters 3 and 4 ask for a number. The runtime pin does not change.
- The fault in lesson 5.3 is new, because a line copied from the example repaired
  the old one. In lesson 5.4 the function's parameter has a new name for the same
  reason. The example programs of 5.3 and 5.4 come from the draft.

Not tried: Firefox, Safari, a real phone and a screen reader. No learner has
tried the chapter yet. Its licensing was read a second time in
[pull request 65](https://github.com/snowch-labs/c-foundry/pull/65#issuecomment-8026223927).

## 2026-12-24 · Chapter 6, Lines of text

Six lessons and a task about lines that a person types. The ideas of lessons 6.1,
6.2, 6.4, 6.5 and 6.6 come from the project's own earlier course. The programs, the
questions, the hints and the texts are new project work under the MIT terms.

- Every lesson asks for input, as chapter 3 does. Where the learner types letters,
  a phone shows its letter keyboard. The runtime pin does not change.
- The words `continue` and `do while` stood in the plan for this chapter and are
  not in it, because no program here needs them.

Not tried: Firefox, Safari, a real phone and a screen reader. No learner has
tried the chapter yet. Its licensing was read a second time in
[pull request 66](https://github.com/snowch-labs/c-foundry/pull/66#issuecomment-8026726548).

### Lesson 5.7, A list of texts

Added on 2026-12-24. The lesson shows an array that holds several texts, and what
happens when a text has no room for its zero byte. Its program, picture, question,
hints and texts are new project work under the MIT terms. The runtime pin does not
change.

### Lesson 6.7, When the input is not a number

Added on 2026-12-24. The lesson shows what `scanf` hands back when someone types a
word, and how a program reads that word away and asks again. Its program, question,
hints and texts are new project work under the MIT terms. Lesson 3.6, whose question
can come again for ever, links to it. The runtime pin does not change.

## 2026-12-24 · Chapter 7, Pointers

Seven lessons and a task. The ideas of lessons 7.1, 7.2, 7.4, 7.5 and 7.7 come from
the project's own earlier course. The example of 7.4 keeps the function and the
numbers of that course, and the examples of 7.1 and 7.2 are close to its own. The
other programs, the questions, the hints and the texts are new. All of this is
project work under the MIT terms.

- The lessons have the form of chapters 1 and 2. The task asks for a word. Lesson
  7.7 always builds with GCC, because its fault is one that only GCC refuses. The
  runtime pin does not change.
- Pointers to pointers and fixed pointers (`int *const`) are not in this chapter,
  because no program here needs them.

Not tried: Firefox, Safari, a real phone and a screen reader. No learner has
tried the chapter yet. Its licensing was read a second time in
[pull request 67](https://github.com/snowch-labs/c-foundry/pull/67#issuecomment-8026984431).

**Lesson 7.8, A pointer to a variable that is gone (2026-12-24).** The chapter
showed how to give a function an address, and not what goes wrong when a function
hands back the address of its own variable. The owner asked for the lesson and saw
it before it went live. Its programs, picture and texts are new project work under
the MIT terms.

- The example stops on purpose, with status 139. GCC warns about the line and hands
  back NULL in place of the address, so the program stops each time. The lesson
  always builds with GCC, because with TinyCC the program can print a number.
- Tried in Chrome with the real Linux, at the width of a phone. Not tried: Firefox,
  Safari, a real phone and a screen reader.

## 2026-12-24 · The whole course without a connection

One button in Settings saves every lesson and Linux. The owner chose this design
on 2026-12-24
([shared design](https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/offline-update-design.md#a-course-of-small-pages)).
The pages that a learner has read open again without a connection, also without a save.

- New files: `site/sw.js`, `site/course-files.json` and three shell files, all
  project work under the MIT terms. The runtime pin does not change.
- `tests/offline-browser.cjs` saves on one lesson, ends every connection, opens all
  60 pages, and builds and runs a lesson that was never opened before. It passed
  in Chrome, and once in Firefox and WebKit, Playwright's own builds.

Not tried: a real phone. Export work and Import work follow in
[issue 68](https://github.com/snowch-labs/c-foundry/issues/68).

## 2026-12-24 · Lesson 3.9, A loop inside a loop

The course used a loop inside a loop in a note of chapter 5 and never taught the
idea. The owner saw the lesson before it went live. Its programs, table and texts
are new project work under the MIT terms.

- The inner loop is a `while` loop, because a second `for` line does not fit the
  36 characters of a phone.
- An answer whose inner loop has a counter of its own passes too.
- Tried in Chrome with the real Linux, at the width of a phone. Not tried: Firefox,
  Safari, a real phone and a screen reader.

## 2026-12-25 · Chapter 8, Numbers at their limits

Seven lessons and a task about numbers that are too large for their type. The
topics come from the project's own earlier course. The programs, questions,
pictures, hints and texts are new. All of this is project work under the MIT terms.

- The lessons have the form of the other chapters. Lesson 8.7 always builds with
  GCC, because its warning is one that only GCC gives. The runtime pin does not change.
- C does not say what an overflow of an int does. Lessons 8.1, 8.4 and 8.5 show
  what this system prints, and lesson 8.1 says that another compiler may differ.
  GCC and TinyCC print the same numbers here.
- The checks in lessons 8.2 and 8.3 are for numbers that are 0 or more. Lesson 8.2
  shows the check for two negative numbers.
- Manuals has three new entries: `long long`, `unsigned char` and `%lld`.
- Pictures (CDG-165): 8.1, 8.2, 8.4 and 8.7 have a still picture of the range, because
  the idea is a place on a line. Lesson 8.5 has a picture in two steps, because the order
  of the two actions is the idea. Lessons 8.3 and 8.6 have a table: the learner
  compares numbers there, and a picture would add nothing.
- The page refuses a program that looks at a result after the calculation, also when
  its output is right. No rule finds every such program, so the text for a pass says
  only what the page tried.

Not tried: Firefox, Safari, a real phone and a screen reader. No learner has
tried the chapter yet.

## 2026-12-27 · Move to runtime-linux v0.2.0-rc.4

The pin changes from runtime-linux-v0.2.0-rc.3 to
[runtime-linux-v0.2.0-rc.4](https://github.com/snowch-labs/runtime-linux/releases/tag/runtime-linux-v0.2.0-rc.4).
For a learner:

- GDB and Python have Debian's security update of expat, the library with which
  they read XML. The lessons and their results are the same;
- everyone downloads Linux once more. Settings can remove the older copy.

The base source on the release is a new file, `linux-base-source.tar`. It holds
the old one unchanged and the source of the new expat. `supplement-source.tar`
and `supplement-README.md` have the same SHA-256 as before.
`runtime-linux-source.tar.gz` is new. Every page's block names the new version
and its files.

The shared shell and the lessons do not change. An independent automated review
passed the runtime's capture and a trial release on 2026-12-27. That is technical
evidence and not legal advice.

Not tried: Firefox, Safari, a real phone and a screen reader.

## 2026-12-28 · Move to runtime-linux v0.2.0-rc.5

The pin changes from runtime-linux-v0.2.0-rc.4 to
[runtime-linux-v0.2.0-rc.5](https://github.com/snowch-labs/runtime-linux/releases/tag/runtime-linux-v0.2.0-rc.5).
For a learner:

- Linux can add a simulated GPU, for lessons to come. No lesson uses it yet. Its
  files are downloaded only when a lesson asks. Saving Linux in Settings does not
  fetch them, only their notices and licence texts;
- everyone downloads Linux once more. Settings can remove the older copy.

The release has eleven source files, and every page's block names them. The
simulated GPU's own are among them. The pages that use it must say that the project
is independent of NVIDIA. No page does yet.

v0.2.0-rc.5 serves the MIT licence text twice: as its licence, and among the notices
of the simulated GPU. The course's own licence has the same bytes.
`runtime_pin.py` allows that, as decision 63 of the runtime release contract says.
A match on a `notice` row alone still fails.

The shared shell and the lessons do not change. An independent automated review
passed the runtime's capture and a trial release on 2026-12-27. That is technical
evidence and not legal advice.

The simulated GPU ran on an Android phone in Firefox and on an Android tablet in
Chrome, on a test page outside this course. The course itself was tried in Chromium
only. Not tried: Safari and a screen reader.

## 2026-12-28 · Chapter 41, Your first GPU program

Six lessons, a task and an optional page about programs for a GPU: a kernel, threads,
blocks, a number of threads that does not fit the array, copies in both directions, and
a write past the end. The programs, questions, pictures, hints and texts are new project
work under the MIT terms. Chapters 21 to 40 come later. This chapter needs only
Chapters 7 and 9.

- The programs run on the simulated GPU of runtime-linux v0.2.0-rc.5. The first build
  puts that add-on into Linux and fetches the compiler Clang: about 70 MB more
  (68 MB measured in Chromium). The chapter page and the first lesson say so before
  the build, and that it needs much memory. Each lesson can be read without a build.
- Every page of the chapter says that the GPU is simulated, that a run says nothing
  about the speed of a real GPU, and that the project is independent of NVIDIA. The
  words of CUDA name only what is taught. The source block of every page lists the
  simulated GPU's source files.
- When the browser closes the page during a GPU build, the next visit says so and
  offers to read on.
- The quick tests build these programs with a small stand-in for the GPU
  (`tests/gpu_standin.py`), written for them. On this machine its output was the same as
  that of the real tools for all example and faulty programs. The browser checks use
  the real ones.
- Pictures: the two memories, threads and their places, blocks, threads without a
  place, and the two copies. Lesson 41.6 has none: the message in Output says it all.

The simulated GPU ran on an Android phone in Firefox and on an Android tablet in Chrome, on a
test page with other programs. These lessons were tried in Chromium only. Not tried:
Safari and a screen reader. No learner has tried the chapter yet.

## 2026-12-28 · A line that says what Linux is doing

Every lesson, task and project with Build and run has a line under its introduction,
above the steps. It says what Linux is doing, from the code runner's own state: that
Linux starts on the first Build and run, that it is starting (or that the network is
slow, from the runtime's own event), that it builds and runs the program, or that it
is running and waits. After a stop it gives the runner's own reason. The xv6 course
has the same line.

While Linux is not running, the line offers **Start Linux now**, so a learner can
start it while reading. Opening a page starts nothing and downloads nothing, as the
shared design asks for a slow start ("Proposed prompts for slow-start labs" in
`shared-environment-design.md`). The button does what Start in the Code runner panel
does, so a first start shows the introduction with its warnings. The shell does not
change.

The runtime does not report how much of Linux has arrived while it starts, so the
line has no progress bar.

The line keeps one height in every state, so the steps under it never move: the
button keeps its place while it is not offered, and the text has room for two lines.
Measured at 320, 390, 820 and 1280 px wide, before a start, while starting, ready,
while building, and after a stop.

In Chromium on this machine, with the runtime's files already fetched, Build and run
to the result in Lesson 2.2 took 14.1 s from a stopped Linux, and 10.4 s after Start
Linux now and 20 seconds of reading. Most of the rest is the first GCC build.

Not tried: Firefox, Safari, a real phone and a screen reader.

## 2026-12-28 · Linux starts for a returning learner, and GCC is warm

On 2026-12-28 the owner decided that a course may start Linux without being asked
when that gives the best experience and breaks no licensing requirement.

- **Who.** Only a learner who has closed the code runner's introduction (so has seen
  the warnings and the source links), whose Linux has been ready in this browser
  before, and whose device keeps files of this runtime version (the frame's `usage`
  says so). Not when the browser asks to save data, and only once in a reading
  window: after an idle stop or Free memory, Linux waits for the learner. A first
  visit still starts nothing and downloads nothing, and offers Start Linux now.
- **Licensing.** Such a start downloads nothing new: it reads the files that an
  earlier start kept, as contract decision 46 allows without a question ("No extra
  download, so no consent needed"). Every page keeps its Source and licences block,
  and the introduction with the warnings came before the first start.
- **GCC warm.** The first GCC build after a start took 7.3 s, later ones 2.0 to 2.6 s.
  A start now builds and runs a small program of its own before Linux is called
  ready. It counts as no build and sets no time. A failure only leaves the first
  build slower. Not with TinyCC.

In Chromium on this machine: on a returning visit, Linux was ready 8.8 s after the
page opened, by itself, and the first Build and run took 3.7 s (before: 7.3 s to
11.9 s with Linux already running, 14.1 s from a stopped Linux).

Not tried: Firefox, Safari, a real phone and a screen reader.

## 2026-12-28 · Linux starts when a lesson opens

Later on 2026-12-28 the owner decided that Linux starts when a lesson opens, for
every learner, as the network lab does: learners come to C Foundry to build and run
code, and a learner who only reads is better served by a book. The shared design
says so ("Start while the learner reads", SE-32).

- **When.** A lesson with Build and run starts Linux once the page has drawn. Not
  when the browser asks to save data, and only once in a reading window: after an
  idle stop, Free memory or a failed start, Linux waits for the learner. Contents
  and home pages start nothing.
- **Quiet.** The start uses the shared shell's quiet start: the code runner's
  introduction, with its warnings and source links, opens at the first Build and
  run instead of covering the page on arrival. A quiet start that cannot load Linux
  opens no dialog; the line says why and offers the start again.
- **The line.** No button on arrival. While Linux is stopped, the line ends with a
  small "Start it now" link.
- **Licensing.** The start fetches only what a Build and run would fetch, and keeps
  it as contract decision 46 says. Every page keeps its Source and licences block.
- **Cost.** A lesson holds the guest's memory from the moment it opens, until the
  idle stop (30 minutes by default) frees it.

Not tried: Firefox, Safari, a real phone and a screen reader.

## 2026-12-28 · Linux manual pages to read here

On 2026-12-28 the owner approved shipping the Linux man-pages project's pages, as Debian 12 ships
them, with the course, with their licence notices, shown in the shared manual reader. CUDA, the
GNU C manual, the GCC manual and the GDB manual stay links only.

- **What ships.** `site/manuals/`: 20 pages from `manpages-dev` and `manpages` 6.03-2. Section 3:
  printf, scanf, fgetc (for fgets), strlen, strcmp, strspn (for strcspn), strchr, strcpy, malloc,
  qsort, bsearch, fopen, fread, assert, NULL(3const), void(3type), intN_t(3type) and
  size_t(3type). Section 7: operator and ascii. With them: each licence text, Debian's copyright
  file for `manpages` 6.03-2, the roff of each page as the package installs it, `NOTICE.md` and
  `LICENCES.md`, and `checksums.json`. 52 files, 526,356 bytes (about 514 KiB), all in
  `site/course-files.json`, so a saved copy has them.
- **Licences, read in each page's header.** Debian's copyright file agrees with each page's SPDX
  line; it calls the same licences GPL-2+, BSD-4-clause and BSD-3-clause (LC-4). `Linux-man-pages-copyleft`: 15 pages. `GPL-2.0-or-later`:
  printf(3) and ascii(7). `BSD-4-Clause-UC`: fopen(3) and fread(3); `NOTICE.md` carries
  the acknowledgement its third clause asks for. `BSD-3-Clause`: operator(7). The texts come from
  the `LICENSES/` folder of the `manpages` source package, and GPL-2 from Debian's
  `common-licenses`. `pages.json` records, for each page, the strings that the build must find in
  the page and in the licence file, or it stops.
- **Notices (LC-5).** Each page ends with the original header verbatim, the licence linked to its
  text, the package and version, links to the unmodified source here and on sources.debian.org,
  and "Converted from the original manual page to HTML on 2026-12-28: anchors and links added;
  text unchanged.", naming this course. The man-pages copyleft licence and both BSD licences ask
  for their notice in every copy, so those pages also carry the licence text in the notice.
- **Text unchanged (LC-6).** mandoc converts the text. The build stops if adding ids and links
  changes it. 14 pages have font macros (.BR and the like) inside their ATTRIBUTES table, which mandoc
  would print outside their cells: assert, bsearch, fgetc, fopen, fread, malloc, printf,
  qsort, scanf, strchr, strcmp, strcpy, strlen and strspn. They are written as the same fonts
  inline, and each page's rendering notes list each line.
- **fclose(3) left out (LC-9), the owner's decision on 2026-12-28.** Debian's page has a paragraph
  that upstream does not: `debian/patches/0001-fclose.3.patch`, reviewed and rejected upstream
  (Debian#67239), credited to H. S. Teoh in `debian/changelog` 3.19-1. Its licence is not recorded,
  and the only stanza of `debian/copyright` that covers the patch, `debian/*` under GPL-2+,
  conflicts with the page's BSD-4-Clause-UC. A page whose licence is unclear is left out, so
  `pages.json` lists fclose(3) under `left_out` with the reason, which `LICENCES.md` shows. The
  `fclose` entry has no page to read here and keeps its link to man7.org. fopen(3) and fread(3)
  still need the BSD-4-Clause-UC text and the acknowledgement, so both stay. Follow-up: ship
  upstream man-pages 6.03 `fclose.3`, without the Debian patch, once the shared tool can take a
  page from the upstream source.
- **Checked on every build (LC-10).** `manual_set.py check`, in the inputs job of verify.yml, runs
  shared's `check.py` on the committed set and checks that each entry's page and part is there.
- **Runtime overlap.** `manuals/licences/GPL-2.0.txt` has the same bytes as the runtime's
  `licences/common-licenses/GPL-2`. It ships as a licence text, so `runtime_pin.py` allows that one
  match (RRC-18) and prints it.
- **Shared pin.** The shell and the tool come from shared's main at `5a99f54`, which has pull
  requests 119 (the tool) and 120 (the reader). The branch was built against an integration commit
  of the two, `0484b4f`; between that and `5a99f54` only the reader and the course copy changed (a
  lesson's pages are kept on the first visit), with their tests and documents. The tool is the same.
  The pin's tool is newer than the one at the licensing review, and the set was built again with it:
  it added `checksums.json` and regenerated `search.json`, where only the excerpts changed (they no
  longer end in scraps of markup). Pages, sources, licences, `NOTICE.md`, `LICENCES.md` and
  `index.json` are as reviewed.
- **Independent licensing review.** It approved with nits at `8bb89a4` on 2026-12-28. The two nits,
  R1 and R2, were fixed in `d90c5af` and `018b0a7`. A re-check of the pin change at `6bc15a7`
  approved the licensing and the pin. It found the answers to CDG-196 and CDG-199 in
  `CONFORMANCE.json` too strong and some counts stale; both were corrected after it.
- **Pending:** the owner's decision by the merge. Not tried: Firefox, Safari, a real phone and a
  screen reader.

## 2026-12-29 · Independent licensing audit of the merges since #32

Issue #156 found that most pull requests after #32 had merged and deployed without a recorded
licensing review. On the owner's decision there, an independent licensing audit read main at
`5550e9a` (#150), from #32 on: 87 merged pull requests. The report is the
[#156 audit comment](https://github.com/snowch-labs/c-foundry/issues/156#issuecomment-8186098231).

- **Reviewer.** A read-only reviewer in its own context, with no part in the audited changes.
  Policy: shared at `f7e5bbe`.
- **Method.**
  - Every shipped file under `site/` was listed by type. The shell copies were compared byte for byte.
  - The notices on all 264 pages and in the offline list were checked, and so was the service worker.
  - The 11 runtime source files were downloaded anonymously and their sizes and SHA-256 compared.
  - Chapter 41 was compared with 280,726 words of NVIDIA's CUDA documentation by word n-grams and by
    reading. All chapters were compared mechanically with the shipped man pages, and ten
    distinctive sentences were searched on the web.
- **Result: technical pass, records to fix.** No copied third-party text, code or figures were found,
  and every distributed file has its licence or notice. Nothing needed taking down. Chapter 41
  shares 0.19% of its word 6-grams with NVIDIA's text, and all of them are common idioms (0.06% for
  Chapter 21, which has no CUDA). Its prose, examples, figures and tables are the course's own.
- **The gap.** From #69 to #151, only #133 had a licensing review before the merge. The others
  deployed without one, among them the shared-pin import #104 (`b27538f`), the runtime moves #119
  and #123, Chapters 8 to 26 and 41, and the part projects. The audit passes them after the fact.
  That does not replace the record each pull request should have carried.
- **Earlier licensing looks**, made on the pull request before the merge:
  [#31](https://github.com/snowch-labs/c-foundry/pull/31#issuecomment-7995204355) (Chapter 3),
  [#46](https://github.com/snowch-labs/c-foundry/pull/46#issuecomment-7993633061),
  [#50](https://github.com/snowch-labs/c-foundry/pull/50#issuecomment-7994166550) (the move to rc.3),
  [#51](https://github.com/snowch-labs/c-foundry/pull/51#issuecomment-7995203546),
  [#63](https://github.com/snowch-labs/c-foundry/pull/63#issuecomment-8024804764),
  [#64](https://github.com/snowch-labs/c-foundry/pull/64#issuecomment-8025747384) (Chapter 4),
  [#65](https://github.com/snowch-labs/c-foundry/pull/65#issuecomment-8026223927) (Chapter 5),
  [#66](https://github.com/snowch-labs/c-foundry/pull/66#issuecomment-8026726548) (Chapter 6) and
  [#67](https://github.com/snowch-labs/c-foundry/pull/67#issuecomment-8026984431) (Chapter 7).
  #29 and #30 were looked at only after the merge (above).
- **Records fixed with it.**
  - `CONFORMANCE.json`: LC-3, LC-15, LC-23, LCR-3 and the RRC-1 to RRC-3 answers.
  - The "no NVIDIA files" wording, above.
  - The Chapter 41 row of the provenance inventory, which records where `tests/gpu_standin.py` came from.
- **Not checked.**
  - The owner's earlier private course, which Chapters 6 to 8 take ideas from.
  - Paywalled textbooks, and the GNU manuals, which could not be fetched.
  - NVIDIA's blog and samples, which the network blocked.
  - runtime-linux itself, beyond its downloads and hashes.

## 2026-12-30 · rename(2) and remove(3) to read here

Chapter 30 saves a file safely with `rename()` and `remove()`. On 2026-12-30 the owner chose to ship
Debian 12's pages for both, like the 20 pages before them, and not to link to man7.org.

- **What ships.** rename(2) and remove(3) from `manpages-dev` 6.03-2, the package and version that
  `site/manuals/packages.lock` already pins. Each page has the section Debian gives it: `rename` is a
  system call in section 2, and the package has no rename(3); `remove` is in section 3. The roff of
  each, as the package installs it, is committed in `site/manuals/source/`, and its SHA-256 is that
  of the file in the pinned `.deb`. The set has 22 pages now. With them, the course copy has 56
  files of the set, 585,421 bytes (about 572 KiB), all in `site/course-files.json`.
- **Licence, read in each page's header (LC-4).** Both headers say
  `SPDX-License-Identifier: Linux-man-pages-copyleft`, which 15 pages of the set already had, so 17
  pages have it now. The licence text and Debian's copyright file for `manpages` 6.03-2 are the ones
  already in `site/manuals/licences/`. No new licence and no new package. `pages.json` records the
  strings that the build must find in each page and in the licence text, or it stops.
- **No Debian change to either page.** None of the 14 patches in Debian's `manpages` 6.03-2 touches
  `man2/rename.2` or `man3/remove.3`. So the question that kept fclose(3) out does not arise here.
- **Notices (LC-5).** Each page ends with its original header verbatim, with its copyright lines,
  the licence text, the package and version, links to the unmodified source here and on
  sources.debian.org, and "Converted from the original manual page to HTML on 2026-12-30: anchors
  and links added; text unchanged.", naming this course.
- **Dates.** The two pages give their own `converted_on`, 2026-12-30; the other 20 keep 2026-12-28.
  The tool's default wording in `NOTICE.md` and `LICENCES.md` gives one date for the whole set, so
  `pages.json` now words both to give each date.
- **Text unchanged (LC-6).** mandoc converts the text, and the build stops if ids and links change
  it. remove(3) has a font macro in its ATTRIBUTES table, written as inline fonts as on 14 pages
  before it, and its rendering notes list the line.
- **Built with shared's tool at the pin.** `python3 -B manual_set.py build`, at shared `e50fed6`.
  Before the pages were added, the same tool rebuilt the committed set into another folder, and every
  file of it was the same, byte for byte. mandoc is still not pinned by a `tool` line, as before.
- **No entry names the pages yet.** remove(3) links to rename(2) in SEE ALSO, and nothing else
  changes. `manuals.py` refuses an entry that no lesson uses, so the `rename` and `remove` entries
  come with chapter 30 (#172). Its `READ` rows can name `rename.2` and `remove.3`, and its lessons
  must then link `?manual=rename.2` and `?manual=remove.3`, not man7.org: a test refuses a man7.org
  link to a page that the course ships.
- **Shared.** Nothing in shared changes for these pages: its tool already takes Debian pages of
  sections 2 and 3 under this licence, and C Foundry's set and its inputs are in this repository.
  The tool's default wording gives one date for a set whose pages have their own, and `index.json`
  keeps only the set's date. Until shared changes that (course-and-lab-shared #147), `pages.json`
  names the two dates by hand, and no check compares that text with the pages' `converted_on`.
