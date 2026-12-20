# RC.6 operator checklist

Legacy. This manual path is for RC.6 only. Later releases follow
[RELEASE.md](RELEASE.md). Remove this file once a pipeline release is live.
The manual deployment refuses to run unless `release.pin` on main is
`off`, whether or not a pipeline release is live. It is `latest` today.
So any deployment below first needs a merged pull request that sets it
to `off`. RELEASE.md says how to roll back and how to set it back.

Keep both release assets and the physical device check pending until
the owner has approved the corresponding actions. No PR or green build
publishes a guest. Keep trial captures out of Git and CI artifacts.

1. Use the [paired build](experiments/rc6/static/README.md) and verify
   the exact inventory and [archive pins](rc6_release.py) against the
   independent review. A recapture changes the guest, bundle and site
   digests. Never substitute a new capture under the previous approval.
2. After approval publish the reviewed pair together on the shared
   v0.1.0-rc.6 release. Use c-foundry-offline.tar for offline.tar and
   c-foundry-source.tar for source.tar. Include the site inventory digest,
   both file sizes and hashes, instructions for opening OFFLINE.md, the
   reporting route and known limitations. Preserve the RC.4 downloads.
3. From main run Verify C Foundry manually with rc6 selected and deploy
   clear. This downloads the release anonymously, checks both archive pins,
   the identical embedded source, same-site base mirror, site size and
   every course file. It stages no Pages artifact in this mode.
4. Only with deployment approval, merge a pull request that sets
   `release.pin` to `off`. Then repeat with rc6 and deploy selected.
   This uses the reviewed course files from the release, without a new
   capture. After publication check the live job. It repeats the source
   and inventory checks and exercises both startup modes and keyboard
   access. A scheduled check identifies the known live revision by digest
   and rejects unknown content. Recheck manually after any move.
5. The owner tests on a physical tablet after launch. Record the OS,
   browser, model, build, cold start, message edit, GCC handoff, draft,
   rotation and suspend results before claiming device support.

If access fails, suspend affected binary service and keep lawful source
available. With rollback authority, first merge a pull request that sets
release.pin to off, as RELEASE.md describes. Every manual deployment
needs that. Then run the same manual workflow on main with deploy
selected and rc6 clear. This deploys main's plain GCC-only course on the
RC.4 runtime. Its lessons are main's lessons, not the original RC.4
lessons, and its build must match pages.sha256. If pages.sha256 does not
match main, the deployment stops. Verify the live readback. Report
discrepancies through the
[shared incident process](https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md).
Do not replace or delete superseded source. Escalate any affected earlier
recipients to the owner before resuming delivery.
