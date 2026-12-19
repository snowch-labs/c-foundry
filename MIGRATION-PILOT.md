# Chapters 1–2 migration pilot

## Status

Draft for owner review. This pilot is not an approved course release and grants no deployment or distribution approval. `pages.sha256` is intentionally unchanged.

## Source and authorization

- Source: `snowch/c-foundry-old` at `91694df43ddf08da9c0ed27a93d9068ee6a72a2a`.
- Target base: `snowch-labs/c-foundry` at `183eee68bf7164696f8a4a17d40416e6ce3e8602`.
- Shared runtime: `snowch-labs/course-and-lab-shared` at `216e43d5f68d7645f1b9d15c6faae065f0214144`, Browser Linux `v0.1.0-rc.4`, v64 c-dev.
- The old repository's `LICENSE` at the source revision says “All rights reserved” for original material. The authenticated `snowch` account has admin access to both repositories and requested this limited migration pilot, then asked to adopt shared's MIT licence and checks. The target `LICENSE` and shipped `site/LICENSE.txt` record that request for original course work; third-party material retains its terms. Independent rights review and separate publication approval remain pending in `REVIEW.md`.
- No third-party manual texts, CUDA material, old emulator binaries or old generated course archives are included.

## Included

- All five core topics from Chapter 1, `first-program`.
- All five core topics from Chapter 2, `values`.
- The original explanations, complete C examples, expected outputs, walkthroughs, pitfalls, understanding checks, answer explanations, core try-it edits and example tables.
- Static chapter navigation, prediction fields, editable source, local draft persistence, reset confirmation, quiz feedback and shared-v64 GCC build/run controls.
- Previous successful output remains visible and labelled when a later build fails.
- The existing prototype page and its runtime remain separate and unchanged in behaviour.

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

- `python3 -B tests/test_pilot.py` — 5 tests passed. All ten C examples compiled with `-std=c17 -Wall -Wextra -Werror` and matched their expected outputs; chapter structure, local links, anchors, quizzes, JavaScript syntax and both-theme CSS text-contrast ratios also passed.
- `python3 -B build.py preflight && python3 -B -m unittest discover -s tests` — all 18 tests passed against the pinned shared revision, including the incoming RC.6 tests and licence-drift rejection.
- A local comparison against the old lesson data confirmed that all ten migrated C sources and expected outputs match exactly after HTML decoding; this one-time check is not a test-suite dependency on the private repository.
- `node --check site/chapters/pilot.mjs`, both pilot browser scripts, `bash -n tests/check-browser.sh` and `git diff --check` passed.
- `course.sha256` was regenerated from the reviewed `site/` inputs. `pages.sha256` was not changed.

## Verification and review still required

- Fresh full CI and real shared-v64 browser journeys for every new head. Recorded candidate `248d29c` passed run `50504132522`; this evidence-record edit and every later head require a new run, with current status recorded in the PR body. Browser tests were not run locally because this sandbox has no Chrome or cached runtime.
- Fresh independent licensing subagent review of the exact candidate, including the owner's rights to relicense migrated material, runtime notices, anonymous source access, reporting and retention.
- Independent technical and learning review, independent humanisation review, screen-reader and physical-device checks.
- Beginner observation, independent transfer and delayed recall before any readiness claim.
- Separate owner publication/deployment approval and a reviewed `pages.sha256` update before any deployment. The shared acceptance gates and course-specific worksheet are recorded in `REVIEW.md`.

## Editorial review record

The Humanizer skill was unavailable in this session, so a manual editorial self-check covered the new migration notes, labels and adapted instructions. It removed stale Console/Run-code/export directions, checked that instructions match the actual controls, and marked omitted workflows and pending evidence explicitly. Original lesson prose is largely preserved. This is not independent human review; owner review is requested in the draft PR.

## Questions for the reviewer

1. Is the core lesson wording and sequence suitable for the new prototype, or should any lesson be simplified further?
2. Are the partial Lesson 1.6 and the omitted practices/extensions acceptable for this review pilot?
3. Does the shared-v64 build/run and draft behaviour match the intended learner experience?
4. Should the next pilot be Chapter 3 (`control-flow`) or a small native multi-file chapter to test a different migration risk?
