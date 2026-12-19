# Releasing C Foundry

Merging a reviewed pull request is the only human step. No one clicks
Run workflow, copies a digest or approves a deployment.

## How a release reaches Pages

1. A content pull request merges to main. CI builds and tests it.
   Pages does not change.
2. The shared project publishes a release built from a revision of this
   repository. Its manifest at the tag names that revision.
3. Every 30 minutes, [release.yml](.github/workflows/release.yml) looks
   for the newest such release. If Pages already serves it, the run stops
   without downloading anything. Otherwise it verifies the release and
   deploys it. A push to main or a manual run does the same.

Between steps 1 and 2, main is ahead of the live site. That is normal.
Pages keeps serving the last release and the checks stay green.

## What is checked

Before every deployment, [release.py](release.py) checks that:

- the release is published, and its manifest names this repository
  and a full commit;
- that commit is on main, and its `site/` matches its own `course.sha256`;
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

The deployed site gets one extra file, `release.json`. It names the tag,
the commit and both file pins. The pipeline reads it to see what is live.

After each deployment, and every Tuesday, the live check repeats all of
the above and compares every public file. If the release commit has
`tests/release-browser.cjs`, it runs that against the live site. Without
it, no browser check runs, and the run shows a warning.

A release that fails verification is not downloaded again until main
changes. Each run fails until then.

## Hold or roll back

`release.pin` decides what goes live. Change it in a pull request.

- `latest` follows the newest release. This is the default.
- A tag such as `v0.1.0-rc.7` deploys that release and stays there.
  Use it to roll back. The old release is verified again first.
- `off` deploys nothing and keeps checking what is live.

Set it back to `latest` once the problem is fixed. A pin cannot take
the site offline. If source access fails, follow the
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
page and lesson. This pipeline would refuse it. Until a pipeline release
is live, the weekly check recognises the RC.4 and RC.6 sites and checks
them with the code that deployed them. Any other site fails.

Do not use the manual deployment once a pipeline release is live, unless
`release.pin` is `off`. The pipeline would put the release back. After a
content merge, the manual RC.4 deployment would publish main's lessons,
which no check recognises. Remove the legacy inputs, rc6_release.py,
RC6-RELEASE.md and the legacy job once a pipeline release is live.
