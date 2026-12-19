# Private static RC.6 trial

Use a trusted single-user Linux machine with at least 3 GB free on
/dev/shm. The ordinary production build stays on RC.4. No Pages or
release workflow consumes this directory. Never commit the test site,
publish a snapshot or keep the guest after the review period.

## Reproduce

Follow the [benchmark setup](../README.md) for the verified RC.4
fixture, compiler, helper and browser. Use both RC.6 integration
checkouts. Set REVIEW_INPUTS to an absolute directory containing the
musl source archive named musl.tar.gz and its extracted COPYRIGHT at
musl-1.2.3/COPYRIGHT. Supply the signed Debian TinyCC source descriptor
as tcc-signed.dsc and the upstream and Debian tarballs by the names
in build.cjs. The build checks their SHA-256 pins. Run from the course
root with a clean local browser.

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

## Scope

The capture uses a fresh blank browser, the fixed toolchain and a
disposable compile. The builder prepares all files twice from that
one capture and compares every digest. It composes the private entry
point with the pinned lesson at build time. No lesson rewriting or
pack expansion happens in the test server. Every disk block is a file.
The checker fetches and hashes every file before and after testing.

GCC is the default. The optional restore only uses TinyCC for the
starter and plain message edits. Other changes load GCC. Stop Linux
to switch modes. A separate copy tests corrupt state and missing
base source. This local test does not simulate the Pages CDN or
verify tablets. Treat the review directory as partial evidence.
The guest still needs a security review, source completeness and
relinking verification, and independent licensing review before release.
