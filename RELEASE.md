# Releasing C Foundry

Merging a reviewed pull request is the only human step. No one clicks
Run workflow, copies a digest or approves a deployment.

## Requirements

Deployment is safe only with these settings. Check them before the first
pipeline release and after any change to the repository settings.

- main here needs a pull request with an approving review before a
  merge. No one may push to main directly.
- The `github-pages` environment allows deployments from main only. Give
  it no required reviewers and no wait timer.
- GitHub pauses schedules after 60 days without repository activity.
  Re-enable release.yml in the Actions tab if that happens.

The owner must set the first two in the repository settings. They are
requirements, not checks. release.py checks `GITHUB_REF_PROTECTED`.
GitHub sets it to true when any branch protection rule or ruleset
applies to main. It proves that some rule exists. It does not prove that
the rule needs a pull request or a review, or that no one can bypass it.
Deployment is Blocked when it is false. release.py cannot read the
environment rule at all.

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

The shared build must ship `site/` byte for byte. It must not rewrite the
home page or any lesson. It may add files only under `linux/` and
`review/`, and never `release.json`.

## What C Foundry requires of a shared release

- The tag is a version, such as `v0.1.0-rc.7`, and names a commit on
  shared main.
- `platform/release/manifest.json` at that commit names the tag, this
  repository, a full course revision, and the source and offline file
  names.
- The release has exactly those two files, uploaded, with the download
  URLs GitHub gives them.
- Both files carry a GitHub artifact attestation with SLSA provenance.
  Its certificate identity must be exactly
  `https://github.com/snowch-labs/course-and-lab-shared/.github/workflows/release.yml@refs/heads/main`.
  It must come from a run on `refs/heads/main` at the tagged commit, on a
  GitHub-hosted runner. Attest both files before publishing the release.
- The bundle's `linux/site/index.html` contains the versioned source URL
  `https://github.com/snowch-labs/course-and-lab-shared/releases/download/<tag>/<source file>`.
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
- shared holds an attestation for each digest. This only shows that one
  exists, so plan's choice is provisional until stage verifies it;
- the release revision is on main here, its `site/` matches its own
  `course.sha256`, and its home page meets the rules above and is not
  over 1 MiB;
- the run is on protected main of snowch-labs/c-foundry.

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
- every file in `site/` at that commit ships byte for byte, and any
  other file lives under `linux/` or `review/`;
- the bundle's `linux/site/index.html` contains this release's source URL;
- the shared source mirror matches the paired source, and shared Pages
  serves the same bytes without a redirect;
- the site stays under 1 GiB.

The shared release is trusted for the runtime and guest only. Lessons
must match what was reviewed here.

The deployed site gets one extra file, `release.json`. It names the tag,
the shared commit, the course revision and both file pins. The pipeline
reads it to see what is live.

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
certificate value that does not match. Any other failure of gh is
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
compares every public file.

Known gap: no release yet has `tests/release-browser.cjs`. The check runs
it from the release commit when it exists. Until then, no browser test
runs against a pipeline release. The run passes with a warning in its
summary. The existing browser tests check RC.4 and RC.6 pages only.

## Hold or roll back

`release.pin` decides what goes live. Change it in a pull request.

- `latest` deploys the valid release with the highest version, if it is
  higher than the live one. This is the default.
- A tag such as `v0.1.0-rc.7` deploys that release and stays there.
  Use it to roll back. It is the only way to go to an older release.
  The old release is verified again first.
- `off` deploys nothing and keeps checking what is live.

Set it back to `latest` once the problem is fixed. A pin cannot take
the site offline. If the files of the live release change, deployment
is Blocked until a person checks it. Pin another release, or wait for a
newer one. If source access fails, follow the
[shared incident process](https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md).

## What no person checks any more

- Release digests. They come from the release API. No one copies them.
- A separate verification run before a deployment run.
- An environment approval. The environment allows main only instead.

People still decide content, licensing and whether to release. They do it
by reviewing the pull requests in both repositories. Review a merge as if
it were the deployment, because it is. Device, accessibility, licence and
learner checks stay manual.

## Legacy path

RC.4 is live today. RC.6 goes out through the manual path in
[RC6-RELEASE.md](RC6-RELEASE.md), because its bundle rewrites the home
page and lesson. This pipeline would refuse it. The same manual workflow
can still deploy RC.4, as the RC.6 rollback.

The weekly check recognises the RC.4 and RC.6 sites and checks them with
the code that deployed them. It keeps doing so until a pipeline release
is live, not just published. Any other site fails.

Do not use the manual deployment once a pipeline release is live, unless
`release.pin` is `off`. The pipeline would put the release back. After a
content merge, the manual RC.4 deployment fails its `pages.sha256` check.
Updating that pin would publish main's lessons, which no check recognises.
Remove the legacy inputs, rc6_release.py,
RC6-RELEASE.md and the legacy job once a pipeline release is live.
