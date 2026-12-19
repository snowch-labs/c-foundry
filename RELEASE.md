# Releasing C Foundry

Merging a reviewed pull request is the only human step. No one clicks
Run workflow, copies a digest or approves a deployment.

## How a release reaches Pages

1. A content pull request merges to main. CI builds and tests it.
   Pages does not change.
2. The shared project's release workflow publishes a release built from a
   revision of this repository. It runs from shared main. The manifest at
   the tagged commit names that revision.
3. Every 30 minutes, [release.yml](.github/workflows/release.yml) looks
   for the newest such release. If Pages already serves it, the run stops
   without downloading anything. Otherwise it verifies the release and
   deploys it. A push to main or a manual run does the same.

Between steps 1 and 2, main is ahead of the live site. That is normal.
Pages keeps serving the last release and the checks stay green.

## What a content pull request must contain

The home page names the release that will ship it. Before you open the
pull request, agree the next shared tag and the source file name with
the shared project. Then `site/index.html` must contain:

- a link to that release's source file, exactly
  `href="https://github.com/snowch-labs/course-and-lab-shared/releases/download/<tag>/<source file>"`,
  or to its release page, exactly
  `href="https://github.com/snowch-labs/course-and-lab-shared/releases/tag/<tag>"`;
- the sentences `Use trusted code only` and `Keep secrets out of the guest`.

The shared manifest must then use the same tag and this commit. If the
tag changes, change the home page in a new pull request.

The shared build must ship `site/` byte for byte. It must not rewrite the
home page or any lesson. It may add files only under `linux/` and
`review/`.

## What is checked

Before every deployment, [release.py](release.py) checks that:

- the release is published by `github-actions[bot]`, and its target is
  the commit that its tag names;
- that commit is on shared main;
- a successful run of the shared `release.yml` on main, for that commit,
  published the release and uploaded both files. Shared runs pass only
  after they download both public files and compare every byte;
- the manifest at that commit names this repository and a full commit;
- that commit is on main here, and its `site/` matches its own
  `course.sha256`;
- its `site/index.html` links to this release's source and carries the
  warning above;
- both files download anonymously over HTTPS with the size and SHA-256
  from the release API;
- the source inside the bundle equals the standalone source;
- the inventory parses strictly, with no unsafe paths, links or
  special files;
- every course file matches the inventory;
- every file in `site/` at that commit ships byte for byte, and any
  other file lives under `linux/` or `review/`;
- the shared source mirror matches the paired source, and shared Pages
  serves the same bytes without a redirect;
- the site stays under 1 GiB;
- the run is on protected main of snowch-labs/c-foundry.

The shared release is trusted for the runtime and guest only. Lessons
must match what was reviewed here.

A newer release that fails one of the release checks is skipped with a
warning. A withdrawn bundle, a malformed manifest, or a release that
shared is still checking are examples. The run then uses the next valid
release, or keeps what is live. If a manifest cannot be read at all, the
run fails, because it cannot decide safely.

The deployed site gets one extra file, `release.json`. It names the tag,
the commit and both file pins. The pipeline reads it to see what is live.

## When deployment is blocked

Some problems need a person: an unprotected main, a release that failed
verification, a pin that names an unusable release, or a live release
whose files changed. The plan job then reports one error and deploys
nothing. Scheduled runs still pass, so the run list does not fill with
failures. A push or a manual run fails. Read the plan job's annotation.

A release that fails verification is not downloaded again until main
changes. A redirect from shared Pages is not a verdict. It stops the
deployment, and a later run tries again.

## Live checks

After each deployment, and every Tuesday, the live check repeats all of
the checks above for the live release and compares every public file.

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
the site offline. Shared never changes the files of a published release.
If the files of the live release change, deployment stops until a person
checks it. Pin another release, or wait for a newer one. If source access
fails, follow the
[shared incident process](https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md).

## What no person checks any more

- Release digests. They come from the release API. No one copies them.
- A separate verification run before a deployment run.
- An environment approval, once removed (see below).

People still decide content, licensing and whether to release. They do it
by reviewing the pull requests in both repositories. Review a merge as if
it were the deployment, because it is. Device, accessibility, licence and
learner checks stay manual.

## One-time settings

- Protect main here and require a pull request. Deployment refuses to run
  on an unprotected main.
- Remove any required reviewers or wait timer from the `github-pages`
  environment. A branch rule that allows main is fine.
- GitHub pauses schedules after 60 days without repository activity.
  Re-enable release.yml in the Actions tab if that happens.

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
