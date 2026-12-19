# RC.6 transfer tests · 19 December 2026

The [public lesson](https://snowch-labs.github.io/c-foundry/) uses
RC.4. This follow-up uses the [same measurements](RESULTS.md) and
a fresh RC.4 control in each round. All runs use the 100 Mbps download,
20 Mbps upload and 40 ms latency setting on loopback. There is no
reading delay. The [commands](README.md#download-and-readiness-trials)
recreate the trials. Each round captures a new guest and reuses it
within that round. All timings are in seconds unless marked otherwise.

## What Pages already provides

Anonymous GET requests with gzip enabled to the public lesson returned
HTTP 200 and gzip encoding for both emulator assets. The JavaScript used
373,947 bytes and WebAssembly used 832,948. The lab server compressed
these same inputs to 372,589 and 823,361 bytes. This means the local
3.44 MB saving from compression alone would double count an existing
Pages feature. The matched control below enables gzip on those two
files for RC.4 as well. Other responses and CDN conditions can differ.

## Matched compression

[Raw measurements](results/limited-gzip.jsonl)

The fastest configuration combined prepared Linux, direct TinyCC
input, deferred GCC, overlapping verified downloads, a nonce ping
and concurrent module requests. Build to correct output took 5.010,
5.082 and 5.152 seconds. All three missed the five-second goal.
The median beat compressed RC.4 by 63.2%. The median edit took
687 ms. The prior direct-input approach with the same HTTP encoding
took 5.58 seconds to first output. The incremental gain is about half
a second. The full improvement over RC.4 includes the earlier work.

Overlap by itself lost two of these three rounds, reversing the first
campaign. Keep it experimental. The batch configuration merits a longer
run on desktops and physical tablets. Focus next on the first compile
and execution. Readiness alone overstates how much time learners save.

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rc4 | 3/3 | 13.83 | 13.42–14.58 | +0.0% | 0/3 | 14.25 | 0/3 | 2.158 | 0/3 | 37.34 |
| compact | 3/3 | 5.58 | 5.55–5.64 | +59.6% | 0/3 | 5.83 | 0/3 | 0.632 | 0/3 | 15.32 |
| combined | 3/3 | 5.65 | 5.35–5.80 | +59.2% | 0/3 | 5.93 | 0/3 | 0.684 | 0/3 | 15.32 |
| batch | 3/3 | 5.08 | 5.01–5.15 | +63.2% | 0/3 | 5.34 | 0/3 | 0.687 | 0/3 | 15.32 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| compact | combined | -0.098 | 1/3 |
| combined | batch | +0.564 | 3/3 |
| compact | batch | +0.490 | 3/3 |
| rc4 | batch | +8.818 | 3/3 |

staged preparation · 3 captures, 10.64 s median, 14.16 MB raw, 13.17 MB gzip.

## Separating the transfer changes

[Transfer trials](results/limited-transfer.jsonl)

The original local control serves uncompressed emulator files.
Parallel requests alone lost two of three rounds against direct input.
With gzip already active, parallel downloads won all three by a median
0.58 seconds. Resource timings confirm overlapping transfers. A
damaged state triggered conventional GCC boot and correct output in
18.23 seconds. The fallback trial is excluded from the speed table.
The subsequent tests add the small ping module to the import graph.

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rc4 | 3/3 | 14.70 | 13.78–17.10 | +0.0% | 0/3 | 15.01 | 0/3 | 2.376 | 0/3 | 40.78 |
| stdin | 3/3 | 6.21 | 5.95–6.29 | +57.7% | 0/3 | 6.47 | 0/3 | 0.695 | 0/3 | 18.75 |
| parallel | 3/3 | 6.30 | 6.17–6.48 | +57.1% | 0/3 | 6.54 | 0/3 | 0.730 | 0/3 | 18.75 |
| compact | 3/3 | 6.04 | 5.99–6.75 | +58.9% | 0/3 | 6.29 | 0/3 | 0.684 | 0/3 | 15.30 |
| combined | 3/3 | 5.58 | 5.46–5.88 | +62.0% | 0/3 | 5.90 | 0/3 | 0.651 | 0/3 | 15.30 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| rc4 | stdin | +8.403 | 3/3 |
| stdin | parallel | -0.264 | 1/3 |
| stdin | compact | -0.092 | 1/3 |
| compact | combined | +0.581 | 3/3 |
| parallel | combined | +0.595 | 3/3 |
| stdin | combined | +0.489 | 3/3 |

staged preparation · 3 captures, 10.92 s median, 14.13 MB raw, 13.16 MB gzip.

## Agent readiness and module imports

[Readiness trials](results/limited-probe.jsonl)

A random ping reduced median readiness from 3.69 to 2.81 seconds.
Median time after readiness rose from 1.85 to 2.63 seconds. A shell
still had to start to compile. Measure correct output when deciding
whether to keep the change. Requesting modules together saved 0.25
seconds in the median matched pair but lost one round. The recovery
trial verified diagnostics, GCC fallback, the previous executable and
a nonzero exit status.

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rc4 | 3/3 | 14.30 | 13.80–14.54 | +0.0% | 0/3 | 14.52 | 0/3 | 2.166 | 0/3 | 40.78 |
| combined | 3/3 | 5.54 | 5.45–5.59 | +61.3% | 0/3 | 5.78 | 0/3 | 0.676 | 0/3 | 15.31 |
| ping | 3/3 | 5.39 | 5.37–6.41 | +62.3% | 0/3 | 5.63 | 0/3 | 0.750 | 0/3 | 15.31 |
| batch | 3/3 | 5.46 | 5.12–5.57 | +61.9% | 0/3 | 5.70 | 0/3 | 0.736 | 0/3 | 15.31 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| combined | ping | +0.150 | 2/3 |
| ping | batch | +0.254 | 2/3 |
| rc4 | batch | +8.849 | 3/3 |

staged preparation · 3 captures, 11.11 s median, 14.15 MB raw, 13.16 MB gzip.

## Verification

Shared experiment fdc525e and the C Foundry harness on the local
RC.6 branches produced 39 timed runs, nine captures and two recovery
trials. Every timed run checked both North and the edited South.
All recorded cohorts passed verify.py. The shared checks passed,
including 17 experimental tests. Two historical private archive and
preview tests remain skipped without their inputs. The production
inventory, ten course tests and real Linux and GCC browser checks
passed. I manually checked the new prose because Humanizer was
unavailable. No publishing or distribution clearance follows from
these measurements. The earlier licensing, isolation, compiler
compatibility and device validation requirements still apply.
