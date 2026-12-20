# Chapters 1–2 migration pilot

## Status

Draft for owner review. Under [RELEASE.md](RELEASE.md), merging this pull request is the approval: the next shared release built from a main that contains it ships these pages. On 2026-12-20 the owner decided to remove the “not approved for deployment” sentence from the pilot pages and to reword the home page link for learners. `course.sha256` and `pages.sha256` record this pilot's `site/` and its plain build, as `main` requires of every content change.

## Source and authorization

- Source: the owner's earlier private C Foundry repository at `91694df43ddf08da9c0ed27a93d9068ee6a72a2a`. Its name is not recorded here because it is private.
- Target: `snowch-labs/c-foundry`. The pilot was first written against `183eee68bf7164696f8a4a17d40416e6ce3e8602` and has since been merged with `main`, including the release pipeline.
- Shared runtime: `snowch-labs/course-and-lab-shared` at `216e43d5f68d7645f1b9d15c6faae065f0214144`, Browser Linux `v0.1.0-rc.4`, v64 c-dev.
- The old repository's `LICENSE` at the source revision says “All rights reserved” for original material. The repository owner, who administers both repositories, requested this limited migration pilot, then asked to adopt shared's MIT licence and checks. The target `LICENSE` and shipped `site/LICENSE.txt` record that request for original course work; third-party material retains its terms. The owner's statement of 2026-12-20 on authorship and scope is recorded in `REVIEW.md`.
- On 2026-12-20 the owner stated that they wrote the original lessons with AI tools and that no other person contributed. Which tools were used is not recorded. The owner was not sure whether any material derives from a textbook, another course or a website. A search-based originality check that day found no copied or closely paraphrased text. It cannot prove originality. `REVIEW.md` records its limits.
- No third-party manual texts, CUDA material, old emulator binaries or old generated course archives are included.

## Included

- All five core topics from Chapter 1, `first-program`.
- All five core topics from Chapter 2, `values`.
- The original explanations, complete C examples, expected outputs, walkthroughs, pitfalls, understanding checks, answer explanations, core try-it edits and example tables.
- Static chapter navigation, prediction fields, editable source, local draft persistence, reset confirmation, quiz feedback and shared-v64 GCC build/run controls.
- Previous successful output remains visible and labelled when a later build fails.
- The existing prototype page and its runtime remain separate. The prototype lesson and the pilot share one module, `site/chapters/base-runtime.mjs`, that checks the RC.4 base source and boots GCC. The pilot always uses GCC on the RC.4 base guest; it does not offer a release's snapshot or TinyCC, so it needs no release supplement.

## Adaptations

- “Console” and “Run code” now refer to the pilot's “Output” and “Build and run” controls.
- Old lesson links within these two chapters point to the new static lesson anchors.
- The first build starts shared Linux lazily. Each chapter page shares one guest across its lessons and serializes build/run requests.
- Lesson 1.6 is explicitly partial: its C example and core return-value explanation are present, but its old manual-reading workflow is not.

## Not included

- Optional lesson extensions and curated reference sections.
- Bundled manual readers, manual texts, POSIX demonstrations and native checker commands.
- Chapter practices and their old exercise scaffolds.
- The old inline Wasm compiler, 32-bit guest, offline service worker and generated native mirrors.
- GPU/CUDA material and all later chapters.

These omissions are review items, not claims that the two chapters are complete migrations.

## Local verification

- `python3 -B tests/test_pilot.py` — passed. All ten C examples compiled with `-std=c17 -Wall -Wextra -Werror` and matched their expected outputs; chapter structure, local links, anchors, quizzes, JavaScript syntax and both-theme CSS text-contrast ratios also passed.
- `python3 -B build.py preflight && python3 -B -m unittest discover -s tests` — passed against the pinned shared revision, including the incoming RC.6 tests, licence-drift rejection and chapter-link checks.
- A local comparison against the old lesson data confirmed that all ten migrated C sources and expected outputs match exactly after HTML decoding; this one-time check is not a test-suite dependency on the private repository.
- `node --check site/chapters/pilot.mjs`, both pilot browser scripts, `bash -n tests/check-browser.sh` and `git diff --check` passed.
- `course.sha256` was regenerated from the reviewed `site/` inputs. `pages.sha256` records the plain build of this revision, as `main` does for each content change.
- After the merge with `main`, the real-guest browser checks in `tests/check-browser.sh` and the release-mode stub check `tests/release-stub.cjs` ran locally with Chromium. Results for each head are in the PR body.

## Verification and review still required

- Fresh full CI and real shared-v64 browser journeys for every new head. Current-head results are recorded in the PR body rather than tracked files, so documentation edits do not invalidate their own evidence.
- No hosted check has run the pilot pages on a pipeline release site. Locally, `tests/pilot-real-browser.cjs` and `tests/release-browser.cjs` passed with this `site/` copied over the published RC.8 offline bundle and served from 127.0.0.1. The release workflow's live check runs `tests/release-browser.cjs`, which covers the home page lesson only.
- Fresh independent licensing subagent review of the exact candidate, including the owner's rights to relicense migrated material, runtime notices, anonymous source access, reporting and retention.
- Independent technical and learning review, independent humanisation review, screen-reader and physical-device checks.
- Beginner observation, independent transfer and delayed recall before any readiness claim.
- The owner's decision on the review-draft banner before merging, because the merge is the release approval. The shared acceptance gates and course-specific worksheet are recorded in `REVIEW.md`.

## Editorial review record

The Humanizer skill was unavailable in this session, so a manual editorial self-check covered the new migration notes, labels and adapted instructions. It removed stale Console/Run-code/export directions, checked that instructions match the actual controls, and marked omitted workflows and pending evidence explicitly. Original lesson prose is largely preserved. The owner wrote it with AI tools, as stated on 2026-12-20. The pilot pages, tests and documents were written by AI coding agents at the owner's direction. The self-check was not repeated after later commits changed the chapter pages. This is not independent human review; owner review is requested in the draft PR.

## Questions for the reviewer

1. Is the core lesson wording and sequence suitable for the new prototype, or should any lesson be simplified further?
2. Are the partial Lesson 1.6 and the omitted practices/extensions acceptable for this review pilot?
3. Does the shared-v64 build/run and draft behaviour match the intended learner experience?
4. Should the next pilot be Chapter 3 (`control-flow`) or a small native multi-file chapter to test a different migration risk?
