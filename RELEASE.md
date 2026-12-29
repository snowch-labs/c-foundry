# Releasing C Foundry

Merging a reviewed pull request is the only human step. No one clicks
Run workflow, copies a digest or approves a deployment.

## The course deploys from main

Merging a pull request deploys main. The site is `site/` and
`runtime.json`, byte for byte. The runtime is not part of it:
runtime-linux publishes and serves that.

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

## Going live and rolling back

The course went live from main on 2026-12-22, at `87df0da`, on
runtime-linux-v0.2.0-rc.1. Every merge since then deploys as above.
[Pull request 28](https://github.com/snowch-labs/c-foundry/pull/28) moves
it to runtime-linux-v0.2.0-rc.2, with the shared shell that has Settings.
Later pull requests move it to runtime-linux-v0.2.0-rc.3 and then to
runtime-linux-v0.2.0-rc.4 and runtime-linux-v0.2.0-rc.5.

The way back from runtime-linux-v0.2.0-rc.5 is to revert the pull request
that moved to it. The course then runs on runtime-linux-v0.2.0-rc.4 again,
without the simulated GPU. Revert the chapter that uses it first. This works
only while runtime-linux still hosts v0.2.0-rc.4. Do not go back further:
runtime-linux hosts at most two versions, and runtime-linux-v0.2.0-rc.3 came
down when v0.2.0-rc.5 was published.

To roll back, revert a commit on main and let the deploy run:

1. Find the pull request whose change is at fault. The tags
   `c-foundry-<date>-<short sha>` show which commits passed the live
   check. A commit whose live check failed was live but has no tag.
2. Open a pull request that reverts it. If later changes build on it,
   revert those too, newest first. If the revert conflicts, keep removed
   files removed and adjust the tests in the same pull request.
3. Merge it once `course` and `runtime` pass and, as for any change to what
   learners see, a licensing pass is recorded on it. The deploy runs and
   replaces the live site. Nothing rolls back by itself.

A revert needs the runtime version that `runtime.json` then names. That
version must still be hosted and its source files published. The `runtime`
check says so before the merge.

A revert does not reach what learners have saved. The saved lessons and the
service worker that serves them stay on their devices. With a connection the
worker still asks the site first, so learners get the reverted pages. Without
a connection they get the lessons as saved.

Do not revert the switch to runtime-linux, pull request 19 (`3716a3d`).
The course before it ran on a shared release that carried its own
runtime, up to shared v0.1.0-rc.12. Nothing here can deploy those
releases any more, so there is no way back to that site.

To withdraw a manual page, for example after a licence concern, take it out of
`site/manuals/pages.json` (or move it to `left_out` with the reason), run
`python3 -B manual_set.py build` and `python3 -B build.py seal`, and merge that
like any change. Take its entry out of `READ` in `manuals.py` too: the check
fails while an entry names a page the set does not have.

To withdraw a runtime version, use runtime-linux's own process. The
course's pages hold no runtime file. For a licence report or missing
source, follow the
[shared incident process](https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md).

## Requirements

Deployment is safe only with these settings. Check them after any change
to the repository settings.

- main here needs a pull request and passing `course` and `runtime`
  checks before a merge. The pull request's branch must be up to date
  with main and its review threads resolved. Only squash merges are
  allowed, so history stays linear. No one may push to main directly,
  force push or delete it.
- The `github-pages` environment allows deployments from main only. Give
  it no required reviewers and no wait timer.
- GitHub pauses schedules after 60 days without repository activity.
  Re-enable the workflows in the Actions tab if that happens.

The owner must set the first two in the repository settings. They are
requirements, not checks. deploy.py checks `GITHUB_REF_PROTECTED`.
GitHub sets it to true when any branch protection rule or ruleset
applies to main. It proves that some rule exists. It does not prove that
the rule needs a pull request or a check, or that no one can bypass it.
deploy.py cannot read the environment rule at all.

No approving review is required. The owner accepts this, because only
the owner and agents the owner starts can write to this repository. The
owner merges pull requests. GitHub does not enforce that. Any token with
write access can open a pull request and merge it once the checks pass.
The workflow then deploys what it merged. Keep write access to that
group.

Strict status checks are on. After another pull request merges, update an
open pull request's branch from main. Its checks must pass on the updated
branch before it can merge.

People still decide content, licensing and whether to release. They do it
by reviewing the pull request. Review a merge as if it were the
deployment, because it is. Device, accessibility, licence and learner
checks stay manual.

## Licensing pass before a merge

The owner decided this on 2026-12-29, in
[issue #156](https://github.com/snowch-labs/c-foundry/issues/156#issuecomment-8186070256):
a pull request that adds or changes what learners see, or what the course
distributes, needs an independent licensing pass before it merges,
recorded on the pull request. Test-only and internal changes, which change
nothing learners see and nothing the course distributes, need none.

What learners see and what the course distributes covers everything under
`site/` and `runtime.json`: lesson and page text, code shown to learners,
manual pages, pictures, notices, file lists and runtime moves. A revert of
such a change is such a change too.

- The reviewer is a fresh, read-only reviewer with separate context and no
  part in building the change. An agent doing it edits, pushes and merges
  nothing.
- It checks the pull request against shared's `docs/licensing-checklist.md`
  and `conformance/rules.json`, at the shared revision pinned in `build.py`.
- It posts its verdict on the pull request, naming the commit and the
  shared revision it checked. That comment is the record.
- The pull request merges only after a verdict of pass. A blocker holds
  the merge until it is fixed and checked again.

Working practice: if commits that change what learners see, or what the
course distributes, are added after the pass, the reviewer checks those
commits and posts again before the merge. A merge from main that changes
none of the pull request's own files needs no new pass.
