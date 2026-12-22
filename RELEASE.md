# Releasing C Foundry

Merging a reviewed pull request is the only human step. No one clicks
Run workflow, copies a digest or approves a deployment.

## The course deploys from main

While `release.pin` is `off`, merging a pull request deploys main. The
site is `site/` and `runtime.json`, byte for byte. The runtime is not
part of it: runtime-linux publishes and serves that.

[deploy.yml](.github/workflows/deploy.yml) starts when Verify C Foundry
passes for a push to main:

1. `deploy.py plan` compares every live file with main. If they match,
   the run stops. If not, it checks that main is protected, that this is
   main's head and that its `course` check passed.
2. The [runtime pin's checks](.github/workflows/runtime.yml) run, and
   every runtime source file downloads in full.
3. The course is built and must match `pages.sha256`.
4. The Pages job repeats the checks of step 1, then deploys.
5. `deploy.py live` compares every public file, for up to about 15
   minutes, and the lessons run on the live site.
6. The deployed commit gets the tag `c-foundry-<date>-<short sha>`.

Every Thursday the workflow checks the live site again. A difference
fails that run and deploys nothing.

If a step fails before Pages deploys, the live site stays as it was. Use
"Re-run failed jobs", or start a manual run on main. If Pages deployed but
the live check or the tag failed, the new site stays up with no tag. Then
use "Re-run failed jobs". A new manual run does nothing in that case,
because the live files already match main. A re-run deploys only while its
commit is main's head.

To roll back the course, revert the pull request. Merging the revert
deploys it. To go back to the last shared release, which carries its own
runtime, set `release.pin` to `latest` in a pull request. That works
while that release is published. To withdraw a runtime version, use
runtime-linux's own process. The course's pages hold no runtime file.

## Going live and rolling back

Merging the switch itself deploys nothing, because `release.pin` is still
`latest`. Going live is a separate pull request with one changed line:
`release.pin` becomes `off`. Merge it last.

The first run then does this:

1. Verify C Foundry runs on main. If it fails, nothing deploys.
2. deploy.yml finds that the live files differ from main, and checks its
   gates.
3. It checks the runtime release and its files on Pages, and downloads
   every source file in full.
4. It builds the course, checks it against `pages.sha256` and deploys it.
5. It compares every live file with main and runs the lessons on the live
   site. Then it tags the commit.

A failure before the Pages deploy leaves the old site up. A failure after
it leaves the new site up with no tag. Nothing rolls back by itself.

To go back, merge a pull request that sets `release.pin` to `latest`.
release.yml then deploys the newest shared release again, which is
v0.1.0-rc.12. That release needs its base source on shared Pages, so keep
that source while this way back exists.

Do not use the manual RC.6 deploy in Verify C Foundry. It also works
while `release.pin` is `off`, and it would replace the course with the
RC.6 site.

The rest of this file describes shared releases. It applies while
`release.pin` is not `off`.

## Requirements

Deployment is safe only with these settings. Check them before the first
pipeline release and after any change to the repository settings.

- main here needs a pull request and a passing `course` check before a
  merge. The pull request's branch must be up to date with main and its
  review threads resolved. Only squash merges are allowed, so history
  stays linear. No one may push to main directly, force push or delete it.
- The `github-pages` environment allows deployments from main only. Give
  it no required reviewers and no wait timer.
- GitHub pauses schedules after 60 days without repository activity.
  Re-enable release.yml in the Actions tab if that happens.

The owner must set the first two in the repository settings. They are
requirements, not checks. release.py checks `GITHUB_REF_PROTECTED`.
GitHub sets it to true when any branch protection rule or ruleset
applies to main. It proves that some rule exists. It does not prove that
the rule needs a pull request or a check, or that no one can bypass it.
Deployment is Blocked when it is false. release.py cannot read the
environment rule at all.

No approving review is required. The owner accepts this, because only
the owner and agents the owner starts can write to this repository. The
owner merges pull requests. GitHub does not enforce that. Any token with
write access can open a pull request and merge it once `course` passes.
The pipeline then deploys what it merged. Keep write access to that
group.

Strict status checks are on. After another pull request merges, update an
open pull request's branch from main. Its `course` check must pass on the
updated branch before it can merge.

## How a release reaches Pages

1. A content pull request merges to main. CI builds and tests it.
   Pages does not change.
2. The shared project's release workflow publishes a release built from a
   revision of this repository. It runs from shared main. The manifest at
   the tagged commit names that revision. The workflow attests both files.
3. Every 30 minutes, [release.yml](.github/workflows/release.yml) looks
   for such releases with a higher version than the live one. It takes
   the highest valid one, verifies it and deploys it. If there is none,
   the run stops without downloading anything. A push to main or a
   manual run does the same.

Only a run for the head of main deploys. Stage and the Pages job each
ask GitHub for the head of main and stop if it is not the run's commit.
Plan asks only when it is about to deploy. So a re-run of an old run
deploys nothing. If it would deploy, its plan reports Blocked.

Runs do not wait for each other. Only the Pages jobs queue: the one in
release.yml and the manual one in verify.yml share one concurrency
group. So two deployments never run at once, and a run that only plans
never cancels another. Only one Pages job waits at a time. If a
third deployment starts while one waits, GitHub cancels the waiting job
and that run ends as cancelled. Start it again if it is still needed.

Between steps 1 and 2, main is ahead of the live site. That is normal.
Pages keeps serving the last release and the checks stay green.

## What a content pull request must contain

The home page does not name a release. Any shared release built from the
revision can ship it. `site/index.html` must contain, in its own HTML and
not inside `<script>`, `<style>`, `<template>` or any element with a
`hidden` attribute:

- the sentences `Use trusted code only` and `Keep secrets out of the guest`.
  Each sentence must sit in one piece of text, not split by a tag;
- a link with exactly `href="linux/site/index.html"`. Put it beside the
  control that starts Linux. Its text must be true with and without a
  release, because the same page ships in both.

A script may add more links, such as direct links to the versioned
source. It must not be the only place a notice appears.

`site/index.html` must not be over 1 MiB. Shared refuses a larger page
too, because GitHub's contents API does not return its content.

These rules are a floor that a machine checks. The check reads the HTML.
It cannot see CSS such as `display:none`, a closed `<details>`, a
`<dialog>` or text that is too small to read. It would pass a page that
hides the warning in those ways. People review the home page in the pull
request. That review decides whether a reader sees the warning and the
link.

The shared build must ship `site/` byte for byte, with one exception
below. It must not otherwise rewrite the home page or any lesson. It may
add files only under `linux/` and `review/`, and never `release.json`.

The exception: the course build (`experiments/rc6/static/build.cjs`)
fills the hidden `#release-sources` element of every lesson page in the
offline bundle. It becomes `<div id="release-sources">` with static links
to the source the bundle carries:

- the supplement, `review/source-supplement.tar`, with its size and
  SHA-256, known before the pages are sealed;
- the RC.4 base row above it, which every page already shows with size
  and SHA-256;
- a note that both are inside `source.tar`, which OFFLINE.md extracts
  beside the pages, and the release page for when online.

A page cannot carry the offline archive's digest, because that archive
holds the page. `source.tar` is made after the pages are sealed and the
offline preview does not serve it, so the release page gives its digest.
Shared's stage accepts this change and nothing else in a lesson page. It
parses the element: only text, paragraphs, lists, spans, code and links to
the page's supplement, its added licences and the release page, with the
supplement's SHA-256 from the bundle's inventory. `check.cjs` opens every
lesson page of the bundle without scripts and checks these links, sizes
and SHA-256, that the element holds nothing else, that the course licence
links after it are visible, and that no page scrolls sideways at 320 or
390 px.

## What C Foundry requires of a shared release

- The tag is a version, such as `v0.1.0-rc.7`, and names a commit on
  shared main.
- `platform/release/manifest.json` at that commit names the tag, this
  repository, a full course revision, and the source and offline file
  names.
- The release has exactly those two files, uploaded, with the download
  URLs GitHub gives them.
- Both files carry a GitHub artifact attestation with SLSA provenance
  (`https://slsa.dev/provenance/v1`).
  Its certificate identity must be exactly
  `https://github.com/snowch-labs/course-and-lab-shared/.github/workflows/release.yml@refs/heads/main`.
  It must come from a run on `refs/heads/main` at the tagged commit, on a
  GitHub-hosted runner. Attest both files before publishing the release.
- The bundle's `linux/site/index.html` contains the versioned source URL
  `https://github.com/snowch-labs/course-and-lab-shared/releases/download/<tag>/<source file>`.
- The inventory, `SHA256SUMS`, lists these course files, not only the
  bundle: `linux/site/index.html`, `linux/release.mjs`,
  `review/index.html`, `review/GPL-2.txt`, `review/LGPL-2.txt`,
  `review/LGPL-2.1.txt` and `review/source-supplement.tar`. Shared's
  plan requires the same list.
- The files of a published release never change. The source stays
  published while the release is live.

Who published the release, and its target branch, are not checked. The
attestation decides where the files came from.

## What is checked

Plan downloads nothing. It checks that:

- the tag names a commit on shared main;
- the manifest at that commit names this repository and a full commit;
- the release has exactly the two files the manifest names, uploaded,
  with the expected download URLs, sizes and SHA-256 digests;
- shared holds an SLSA provenance attestation for each digest. This only
  shows that one exists, so plan's choice is provisional until stage
  verifies it. A file with only another kind of attestation is skipped
  here;
- the release revision is on main here, its `site/` matches its own
  `course.sha256`, and its home page meets the rules above and is not
  over 1 MiB;
- every lesson page at that revision has one hidden
  `<div id="release-sources" data-release hidden>` element in its
  Source and licences block, for the release source links;
- the run is on protected main of snowch-labs/c-foundry, at its head.

Stage then downloads both files and checks, before it opens either, that:

- each file has the size and SHA-256 from the release API;
- `gh attestation verify` accepts each file with the exact certificate
  identity above, from shared main, at the tagged commit, on a
  GitHub-hosted runner.

Then stage checks that:

- the source inside the bundle equals the standalone source;
- the inventory parses strictly, with no unsafe paths, links or
  special files;
- every course file matches the inventory;
- every file in `site/` at that commit ships byte for byte, apart from
  the filled release source element of a lesson page, and any other file
  lives under `linux/` or `review/`. Stage puts the reviewed page back
  before it deploys, so the offline links never reach the site;
- the inventory lists the files named above;
- the bundle's `linux/site/index.html` contains this release's source URL;
- the shared source mirror matches the paired source, and shared Pages
  serves the same bytes without a redirect;
- the site stays under 1 GiB.

The shared release is trusted for the runtime and guest only. Lessons
must match what was reviewed here.

The deployed site gets one extra file, `release.json`. It names the tag,
the shared commit, the course revision and both file pins. The pipeline
reads it to see what is live.

Stage also writes the release's source links into each lesson page, in
place of the hidden `#release-sources` element. It is the only change to
a lesson file. The new HTML is static and visible, with no script, before
Linux starts and offline. It holds:

- the course source file on the release, with its size in bytes and its
  SHA-256, from the release API and checked against the download;
- the source supplement on this site, `review/source-supplement.tar`,
  with its size and SHA-256 from the verified inventory;
- the release page, and the added licences and rebuild instructions.

A plain build keeps the element hidden, because there is no release to
point at. The live check expects the pages as the deployment wrote them.
For a release deployed before this step, it expects them unchanged. The
offline bundle's own pages carry their own static links, described above.
Bundles from C Foundry revisions before that change (up to RC.12) show the
release links only once the home lesson has run its release check: on that
page and on pages opened from it in the same window, without sizes or
SHA-256.

## Which release is chosen

With `release.pin` set to `latest`, only releases whose tag is a version
count. They are ordered by version, such as `v0.1.0-rc.9` before
`v0.1.0-rc.10` before `v0.1.0`, not by publication time. Only versions
higher than the live one are read. The highest valid one is deployed.

A newer release that cannot be used is skipped with a warning. A
withdrawn bundle, a malformed manifest, a tag off shared main, a missing
attestation, or an earlier refusal are examples. The run then tries the
next highest version above the live one. A skipped release never blocks
an older valid release that is still newer than the live one. It never
causes a move to an older release.

If no newer release is valid, the live release stays. It must still be
exactly what was deployed. If it was deleted, made a draft, withdrawn,
moved to another commit or changed, deployment is Blocked. The pipeline
never moves to an older release on its own. Only a pin can do that.

If a manifest or the GitHub API cannot be read, the run fails, because
it cannot decide safely.

### What a shared writer can still do

The attestation binds each file to a commit on shared main. It does not
bind the files to a release. So anyone who can write shared releases can
offer again bytes the pipeline once built. Examples are a deleted
release published again, or a withdrawn bundle uploaded again. If that
release has a higher version than the live one, it is deployed. They can
never offer other bytes. They cannot make the pipeline move to an older
release.

## Verdicts

Stage saves its verdict in this repository's Actions cache on main,
under the tag, the commit it named, and both file digests. A tag moved
for a short time to another commit gets its own verdict. It cannot spoil
the verdict for the real release. Plan reads the verdicts each run.

- Verified: every check passed. Plan reports a later choice of the same
  files as verified rather than provisional.
- Attestation failed: `gh attestation verify` gave a definite answer
  that the files did not come from the shared pipeline. Until main
  changes, plan skips that release with a warning and does not download
  it again.
- Refused: any other stage check failed. Until main changes, plan skips
  that release with a warning.

If the release is pinned or live, either verdict Blocks deployment.

Only a definite answer is a verdict. gh must exit with status 1 and end
with one of the errors that verification itself gives: no attestation
for the file, a signature or identity that does not match, or a
certificate value that does not match. The gh on GitHub's runners
reports a file with no provenance attestation as `HTTP 404: Not Found`
for the attestations of that file's digest. Only a 404 for exactly that
address counts. Stage then asks the attestations API again, with the
provenance filter that plan uses. Only a second 404 makes a verdict. Any
other answer leaves no verdict. Any other failure of gh is
treated as a network or tooling failure. So is a network error, or a
redirect from shared Pages. These stop the deployment and leave no
verdict. A later run tries again. GitHub drops a cache entry after 7
days without use, so a verdict can be repeated after that. The run that
first finds a failure fails.

Any job that runs on main here can write a cache entry under main,
including CI and the course code that the live check runs. So a forged
entry can block a release. It can never cause a deployment of files
that stage has not verified. Stage verifies every file itself and
ignores the verdicts. A blocked release can only let a lower version
deploy if that version is valid and still newer than the live one. A
verdict cannot make the pipeline move to an older release.

A wrong verdict, for example one left by a GitHub outage, holds until
main changes. Its cache key ends with the commit of main here. GitHub
drops it after about 7 days, as plan only lists it and never restores
it. To clear it sooner, merge any change to main. Or delete the cache
entry: its key starts with `unattested-` or `refused-` and the tag. Use
Actions, Caches, or `gh cache delete <key>`.

## When deployment is Blocked

Some problems need a person: an unprotected main, a pin that names an
unusable release, or a live release that is gone, no longer valid or
changed while no newer valid release exists. The plan job then reports
one error and deploys nothing. Read the plan job's annotation.

These runs fail, so a stuck state cannot last unnoticed:

| Run | Blocked | Newer release skipped |
|---|---|---|
| Every 30 minutes | passes, with the annotation | passes, with a warning |
| Weekly, Tuesday 06:07 UTC | fails | fails |
| Manual run | fails | fails |
| Push to main | fails | passes, with a warning |

A skipped newer release keeps failing the weekly run until a newer valid
release is published, or a person pins a release.

If the live release no longer offers the source file it was deployed
with, every run fails, scheduled or not, until a newer valid release
replaces it or a person acts. Restore the source first.

## Live checks

After each deployment, and every Tuesday, the live check repeats all of
the checks above for the live release, attestations included, and
compares every public file. After a deployment it waits up to about 12
minutes for Pages to serve the new release.

The live check also runs `tests/release-browser.cjs` from the release's
course revision. Known gap: a release built from a revision without that
file gets no browser test. The run passes with a warning in its summary.

## Hold or roll back

`release.pin` decides what goes live. Change it in a pull request and
merge it. The run for the merge acts on it.

- `latest` deploys the valid release with the highest version, if it is
  higher than the live one. This is the default.
- A tag such as `v0.1.0-rc.7` deploys that release and stays there.
  Use it to roll back. It is the only way to go to an older release.
  The old release is verified again first.
- `off` deploys no shared release. deploy.yml then deploys main, as
  described at the top.

Set it back to `latest` once the problem is fixed. A pin cannot take
the site offline. If the files of the live release change, deployment
is Blocked until a person checks it. Pin another release, or wait for a
newer one.

To serve no shared release, merge a pull request that sets `release.pin`
to `off`. main's course then goes live. Follow the
[shared incident process](https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md)
as well.

## What no person checks any more

- Release digests. They come from the release API. No one copies them.
- A separate verification run before a deployment run.
- An environment approval. The environment allows main only instead.

People still decide content, licensing and whether to release. They do it
by reviewing the pull requests in both repositories. Review a merge as if
it were the deployment, because it is. Device, accessibility, licence and
learner checks stay manual.

## Sites without a shared release

Without `release.json`, release.yml recognises three sites: the original
RC.4 site, the RC.6 site, and main's own course. That course has no
`linux/release.mjs`, and its home page is byte for byte `site/index.html`
at a commit on main. Any other site fails every run. None of these sites
has a version. So under `latest` the pipeline deploys the highest valid
release over any of them.

Every Tuesday the legacy job checks the RC.4 or RC.6 site, if one is
live. deploy.yml checks main's course.

Verify C Foundry can still deploy the published RC.6 pair by hand, from
main with rc6 and deploy selected. See [RC6-RELEASE.md](RC6-RELEASE.md).
Its Pages job refuses unless `release.pin` on main is `off`, and refuses
a run that is not for the head of main. The next deployment of main
replaces it.

The shared release path stays until the switch has run for one weekly
cycle with no fault. Then remove release.py's shared-release parts,
rc6_release.py, RC6-RELEASE.md, the rc6 input and experiments/rc6.
