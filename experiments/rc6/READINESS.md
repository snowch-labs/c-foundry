# RC.6 release preparation

**History.** This records the state before RC.6 was released. The current
course loads Linux from runtime-linux.

**Hold public distribution.** The shared runtime still restores only
on loopback. The public lesson retains its original RC.4 inventory
and GCC contract. No experimental guest, compiler or session state
belongs in the production build at this stage.

## Compatibility check

The earlier prototype treated an initial stdio include as enough
to select TinyCC. Replacing the string in puts with __FILE__ printed
a dash because the compiler read standard input. The course expects
main.c. The new selector only accelerates the exact starter and simple
message edits. It delegates other edits to GCC with the original file
name, C17 mode and warning flags. The first handoff can be expensive.

From the course root, after [setting up the harness](README.md), run

~~~sh
node experiments/rc6/eligibility.test.mjs
COMPAT=1 RC4_GZIP=1 NETWORK=limited bash experiments/rc6/run.sh \
  block +staged batch rc4 block +staged rc4 batch > .work/compat.jsonl
~~~

The checks use fresh browsers, two clean captures and opposite run
orders. They exercise North, South and West, then verify the source
filename, an unused variable warning, a failed compilation, rerunning
the previous executable and a corrected East build. All timings include
execution. The earlier [transfer results](TRANSFER.md) predate the
selector correction. Keep these small compatibility trials separate.

## What must happen before a public candidate

1. **Shared runtime.** Build a private static test site with every
   required disk part available. Verify the actual served inventory,
   machine pins, cancellation and conventional fallback with no hidden
   test server reconstruction. Keep restoration opt-in. Recheck cloned
   state, entropy, time correction, parallel sessions and suspend/resume.
2. **Course.** Replace the benchmark's in-memory script substitution
   with an explicit adapter to a reviewed shared revision. Show which
   compiler runs and when GCC is loading. Retain a GCC-only option.
   Test real edits, storage, stop, reset and unsupported browsers.
3. **Evidence.** Prepare component provenance, exact build inputs,
   replacement and relinking instructions, notices and matching source
   for the guest and compiler. The RC.4 source offer alone cannot cover
   the new inputs. Review the real hosting route and clone isolation.
4. **Verification.** Freeze the pair, run full CI and repeat cold builds
   and edits on desktop and physical tablets. Report misses, handoff
   time and changes against the same compressed RC.4 baseline. Commission
   a fresh independent licensing review against that exact candidate,
   inventory and CI evidence. Recheck after changes.
5. **Owner decision.** Keep the current public course as rollback.
   Obtain explicit approval before merging, tagging, publishing or
   deploying. The RC.5 hold and RC.4 release remain unchanged.

## Local evidence

Shared revision cf0566deae63ef82aa207c210163d7b7413e300c supplied the private runtime.
The [paired results](results/limited-compat.jsonl) cover two browsers
per configuration at 100 Mbps and 40 ms latency. The corrected prototype
took 4.856 and 5.119 seconds from Build to output. Neither navigation
finished under five seconds. South took 661 and 747 ms. Changing the
message expression to __FILE__ triggered GCC and took 7.670 and 7.986
seconds. Test preparing GCC after the first result and measure its
bandwidth cost before adopting that approach.

The verified local fixture contains 934 disk blocks. The published
layout omits 140 individual files totalling 36,487,168 bytes because
the packs contain them. Both restored trials separately requested
base/9.bin, base/11.bin and c-dev/822.bin. Conventional RC.4 needed
none of the missing paths. The private harness supplied these bytes
from verified packs. A release must provide the full read surface.

Shared preflight, 18 experiment tests, ten course unit tests, two
selector tests, the real GCC browser test and inventory checks passed.
The two historical private readbacks for ASSETS and PREVIEW were
skipped. Humanizer was unavailable, so I manually checked the new
prose for clarity and scope. These results do not clear distribution.
