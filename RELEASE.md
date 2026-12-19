# Releasing C Foundry

Merging a reviewed pull request is the only human step. No one clicks
Run workflow, copies a digest or approves a deployment.

## Requirements

Deployment is safe only with these settings. Check them before the first
pipeline release and after any change to the repository settings.

- main here is protected and needs a reviewed pull request. Deployment is
  Blocked on an unprotected main.
- The `github-pages` environment allows deployments from main only. Give
  it no required reviewers and no wait timer.
- GitHub pauses schedules after 60 days without repository activity.
  Re-enable release.yml in the Actions tab if that happens.

release.py checks that main is protected. It cannot read the environment
rule, so a person must keep it set.

## How a release reaches Pages

1. A content pull request merges to main. CI builds and tests it.
   Pages does not change.
2. The shared project's release workflow publishes a release built from a
   revision of this repository. It runs from shared main. The manifest at
   the tagged commit names that revision. The workflow attests both files.
3. Every 30 minutes, [release.yml](.github/workflows/release.yml) looks
   for the newest such release. If Pages already serves it, the run stops
   without downloading anything. Otherwise it verifies the release and
   deploys it. A push to main or a manual run does the same.

Between steps 1 and 2, main is ahead of the live site. That is normal.
Pages keeps serving the last release and the checks stay green.

## What a content pull request must contain

The home page does not name a release. Any shared release built from the
revision can ship it. `site/index.html` must contain, in its own HTML and
not inside an element marked `hidden`, `<script>`, `<style>` or
`<template>`:

- the sentences `Use trusted code only` and `Keep secrets out of the guest`.
  Each sentence must sit in one piece of text, not split by a tag;
- a link with exactly `href="linux/site/index.html"`. Put it beside the
  control that starts Linux. Its text must be true with and without a
  release, because the same page ships in both.

A script may add more links, such as direct links to the versioned
source. It must not be the only place a notice appears.

The shared build must ship `site/` byte for byte. It must not rewrite the
home page or any lesson. It may add files only under `linux/` and
`review/`, and never `release.json`.

## What C Foundry requires of a shared release

- The tag names a commit on shared main.
- `platform/release/manifest.json` at that commit names the tag, this
  repository, a full course revision, and the source and offline file
  names.
- The release has exactly those two files, uploaded, with the download
  URLs GitHub gives them.
- Both files carry a GitHub artifact attestation with SLSA provenance.
  It must come from `.github/workflows/release.yml` of
  snowch-labs/course-and-lab-shared, run from `refs/heads/main` at the
  tagged commit on a GitHub-hosted runner. Attest both files before
  publishing the release.
- The bundle's `linux/site/index.html` links to the versioned source,
  exactly
  `href="https://github.com/snowch-labs/course-and-lab-shared/releases/download/<tag>/<source file>"`,
  in its own HTML.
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
  `course.sha256`, and its home page meets the rules above;
- the run is on protected main of snowch-labs/c-foundry.

Stage then downloads both files and checks, before it opens either, that:

- each file has the size and SHA-256 from the release API;
- `gh attestation verify` accepts each file for the shared release
  workflow on shared main, at the tagged commit, on a GitHub-hosted
  runner.

Then stage checks that:

- the source inside the bundle equals the standalone source;
- the inventory parses strictly, with no unsafe paths, links or
  special files;
- every course file matches the inventory;
- every file in `site/` at that commit ships byte for byte, and any
  other file lives under `linux/` or `review/`;
- the bundle's `linux/site/index.html` links to this release's source;
- the shared source mirror matches the paired source, and shared Pages
  serves the same bytes without a redirect;
- the site stays under 1 GiB.

The shared release is trusted for the runtime and guest only. Lessons
must match what was reviewed here.

A newer release that fails a plan check is skipped with a warning. A
withdrawn bundle, a malformed manifest, a tag off shared main, or a
missing attestation are examples. The run then uses the next valid
release, or keeps what is live. If a manifest or the GitHub API cannot
be read, the run fails, because it cannot decide safely.

The deployed site gets one extra file, `release.json`. It names the tag,
the shared commit, the course revision and both file pins. The pipeline
reads it to see what is live.

## Verdicts

Stage saves its verdict in this repository's Actions cache on main,
under the tag and both file digests. Plan reads the verdicts each run.

- Verified: every check passed. Plan reports a later choice of the same
  files as verified rather than provisional.
- Attestation failed: the files did not verify as coming from the shared
  pipeline. Until main changes, plan skips that release with a warning
  and does not download it again. If the release is pinned or live,
  deployment is Blocked.
- Refused: any other stage check failed. Until main changes, deployment
  is Blocked.

A network error, or a redirect from shared Pages, is not a verdict. It
stops the deployment, and a later run tries again. GitHub drops a cache
entry after 7 days without use, so a verdict can be repeated after that.
The run that first finds a failure fails. Later runs report it.

## When deployment is Blocked

Some problems need a person: an unprotected main, a release that was
refused, a pin that names an unusable release, or a live release that is
no longer valid or whose files changed. The plan job then reports one
error and deploys nothing. Scheduled runs still pass, so the run list
does not fill with failures. A push or a manual run fails. Read the plan
job's annotation.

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

- `latest` follows the newest valid release. This is the default.
- A tag such as `v0.1.0-rc.7` deploys that release and stays there.
  Use it to roll back. The old release is verified again first.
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
