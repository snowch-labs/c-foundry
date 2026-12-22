# Release guest and course build

**History.** This folder built shared's v0.1 releases, RC.6 to RC.12, which
carried Linux with the course. The course now loads Linux from
runtime-linux and ships none of this. The home lesson no longer has the
restore option or the added source links described below. A new v0.1
release built from the current course fails its own checks. The licence
statements still apply to the published v0.1 archives.

Use a trusted single-user Linux machine with at least 4 GB free on
/dev/shm. Never commit guest state. Keep each new capture private until
its exact inventory has passed review and the owner authorises release.
The usual production build was pinned to RC.4 at that time.

BUILD-LICENSE.txt lists the MIT build and relinking scripts. Original
course work is under the MIT licence in the course `LICENSE`; third-party
terms are unchanged. Shared and third-party notices apply to their
respective files. Keep all notices with the paired source.

## Reproduce

Follow the course README to prepare the original RC.4 fixture, locked
Playwright harness and Chromium. Use Debian 13 amd64, GCC 14.2.0-19,
make, patch, binutils, GNU tar, gzip, bzip2, xz, Python 3 and Node 24.
Use an executable build volume. Set SHARED to the absolute path of a
shared checkout at the release tag. Its platform/release/manifest.json
names the release and its source file. The builder does not check which
course commit it runs from. Shared's build job checks that the course
checkout is the course revision. Shared's publish step checks the shipped
lesson files against course.sha256 at that revision. C Foundry checks the
whole inventory again before deployment. The build accepts only tags
v0.1.0-rc.N with N of 7 or more and labels them RC.N. That keeps each
label unique and apart from RC.4, the base, and RC.6, the legacy
release. Another tag fails the build until a new label rule is agreed.
RC.6 itself was built from course revision 886723c with shared revision
2b0e963 by the earlier builder. The RC.4 fixture continues to use its
original separate pin.

Set REVIEW_INPUTS to an absolute directory with musl 1.2.3 from
musl.libc.org named musl.tar.gz and Debian's tcc source package
0.9.27+git20200814.62c30a4a-1 from the Debian pool under main/t/tcc.
Save its original signed descriptor as tcc.dsc. Keep the two tarballs
under their original names in inputs.sha256. Verify provenance before
use. The build pins all four files and checks tarballs against the
descriptor. It does not authenticate the Debian signature.

~~~sh
set -eu
umask 077
bash experiments/rc6/run.sh +staged static > .work/private-build.jsonl
export NODE_PATH="$PWD/.work/shared/templates/minimal-lab/tests/node_modules"
node experiments/rc6/static/check.cjs \
  "$(tail -1 .work/private-build.jsonl | python3 -c 'import json,sys;print(json.load(sys.stdin)["dir"])')" \
  "$(tail -1 .work/private-build.jsonl | python3 -c 'import json,sys;print(json.load(sys.stdin)["sha256"])')"
~~~

Keep the output directory private. Its web directory has two sibling
routes. The course lives at /c-foundry/ and the RC.4 source mirror
lives under /course-and-lab-shared/linux/. The site inventory covers
both. Count and bytes in the build log describe the course alone.
The server only accepts local requests for listed files. The checker
shuts it down and removes its disposable fault copy. Remove the original
temporary directory when private review ends. A workspace restart
can discard it.

After a pipeline release is deployed, run `node tests/release-browser.cjs`
with the same NODE_PATH and CHROMIUM. It reads the tag from the live
linux/release.mjs. It checks the notices page, the warning, the links and
both compilers. Set ROOT to test another copy of the site. It parses
linux/release.mjs in the exact form the build writes. It never runs it.
The release workflow, release.yml, runs it from the release revision after
each deployment and in its weekly check.

## Scope

The capture uses a fresh blank browser, the fixed toolchain and a
disposable compile. The builder prepares all files twice from that
one capture and compares every digest. Lesson files ship exactly as
pinned in course.sha256. The build adds linux/release.mjs, which names
the release and pins the source supplement. The lesson shows the restore
option and the added source links only once that module loads. If the
file answers 404 the page is the GCC-only lesson on the RC.4 runtime. The
first Build after a 404 checks once more, in case the page loaded during a
deployment. Any other failure shows an error and the next Build tries
again. A browser may keep an older copy of the home page without the
release controls. With a release, the lesson then asks the learner to
reload the page. The warning and the link
to linux/site/index.html are in the page's own HTML in both modes. The
build writes the versioned source link into that notices page and checks
the page hooks on the bytes it ships. No pack expansion happens in
the test server. Every disk block is a file.
The checker fetches and hashes every file before and after testing.

GCC is the default. The optional restore only uses TinyCC for the
starter and plain message edits. Other changes load GCC. The choice is
under "Compiler choice" below the home page lesson. Free Linux with
"Free memory" in the Code runner panel to switch modes. A separate copy tests damaged state, missing base source, and missing
or damaged supplemental source. The checker also runs two simultaneous
restores to compare isolation without logging identifiers. This local test does not simulate the Pages CDN or
verify tablets. Treat the review directory as partial evidence.
Capture requires a fresh loopback browser. The staged profile also binds
restoration to the exact HTTPS runtime directory below the C Foundry Pages
path. The guest has no configured network device. Treat captured memory as
public and never use it for secrets. Obtain security, source, relinking
and independent licensing review for each new candidate.

Run bash experiments/rc6/static/assemble.sh with the verified directory,
inventory SHA-256 and a new empty private tmpfs directory. The script
compares repeat builds and the embedded and standalone source. The shared
manifest names source.tar and offline.tar on each release. On the shared
v0.1.0-rc.6 release they are c-foundry-source.tar and c-foundry-offline.tar. OFFLINE.md
describes verification and local use.


## Repack and notices

The original signed descriptor is provenance for the original Debian
inputs. It does not authenticate the repack. The original upstream tar
never enters the supplement. repack.py omits the unused DECUS test
tests/tests2/46_grep.c and its expected output. The original licence
record is preserved. The tests licence referenced by Debian as
tests/test2/LICENSE is at tests/tests2/LICENSE. repacked.sha256 pins the
filtered tar and the unchanged inputs. The native compiler target does
not build these tests. Do not run the upstream full test suite from
this subset. Keep the upstream terms when redistributing or modifying
covered sources. Users may replace or relink the LGPL components and
reverse engineer for debugging modifications as permitted by those terms.

## Source supplement and replacement

The RC.4 base offer remains separate. Download source-supplement.tar from
the course source links. Check its SHA-256 against the external site inventory.
Extract in a new empty directory. The following rebuilds both added tools
without using installed musl, TinyCC binaries or an external checkout.

~~~sh
tar xf source-supplement.tar
cd supplement
sha256sum --strict -c SHA256SUMS
bash course/experiments/rc6/static/rebuild.sh "$PWD/inputs" "$PWD/output" \
  "$PWD/shared/platform/experiments/rc5-profile/session.c"
~~~

The build applies Debian's three patches in series with zero fuzz, compiles the native
TinyCC driver with its libtcc.a and links both tools statically with
musl. The build produces a second compiler by relinking tcc.o and
libtcc.a and compares both files. To exercise replacement, edit a source
in output/src, put output/musl/bin first in PATH, then run make tcc
inside output/src. For a changed musl or session helper, rebuild into a
fresh directory from reviewed inputs. Recompute pins for a private fork
only after reviewing all differences. The exact compiler digest lives
in compiler.cjs and the helper digest and sizes live in shared fixture.cjs
and runtime.mjs. Recapture and regenerate the inventory and source offer
after replacement. Never patch a sealed snapshot.

The compiler in /tmp/tiny/tcc and session helper in /tmp/session are
rebuilt from these sources. The installer copies only the compiler and a
local one-line puts declaration. The lesson selects that declaration only
for a fixed program with a plain message. The verbose capture compile
checks the include and link trace. It uses the guest's existing glibc
startup objects, libc, loader and libc_nonshared.a. It excludes the TinyCC
runtime archive and bundled headers. The libtcc.a linked into the compiler
is distinct from the excluded libtcc1.a. No compiled learner output enters
the snapshot. See compiler.cjs, eligibility.mjs, install.mjs and bench.cjs.

To rebuild the site, use the extracted course and shared directories as
the two checkouts. Prepare the RC.4 baseline in course/.work using the
pinned assembler described in course/README.md and the original RC.4
release inputs. Use the build and browser commands above with SHARED
pointing to extracted shared and REVIEW_INPUTS pointing to inputs.
Retain the base source offer, course notices, licence texts and this
supplement together. Third-party licence terms continue to apply.
