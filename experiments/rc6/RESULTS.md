# RC.6 first program trials · 19 December 2026

See the [network follow-up](TRANSFER.md) for the matched gzip comparison.

The [public lesson](https://snowch-labs.github.io/c-foundry/) still uses
RC.4 and GCC. Its live median from Build to North was 15.34 seconds in
three fresh browsers. The same lesson served locally took 14.03 seconds.
The gzip prototype with a prepared session helper reached 4.37 seconds
locally. All 20 builds finished under five seconds. Starting the clock
at navigation gives 18 out of 20. These figures apply to one desktop host.

## What helped

- Restoring a clean Linux guest with GCC saved 3.42 seconds in the median
  matched round. Running a disposable GCC compile before capture saved
  another 2.07 seconds. Even the fastest GCC configuration took 8.29
  seconds at the median.
- Using TinyCC and deferring GCC on conventional boot brought the
  median to 9.24 seconds. These two changes travel together in tinyboot.
  Restoring with TinyCC installed reduced that to 4.81 seconds.
- With the same primed TinyCC image, deferring the GCC packs avoided
  25.12 MB and saved 0.61 seconds in the median round. Prepare GCC
  on demand for this test. Keep the existing GCC course available.
- Staging the helper saved 0.10 seconds in the median round. The
  small difference needs replication. Each restore still supplied
  fresh random input, a challenge and the current wall clock.
- Removing gzip increased initial resource bodies by about 1 MB.
  It won three of five rounds and missed five seconds once. Keep
  gzip for the next test. The median edit took 722 ms with gzip.

## Method

The [harness](README.md) checks the original lesson script and the
assembled RC.4 inventory. The live control uses GitHub Pages. Every
other trial serves the lesson on loopback. Each timed trial starts
a new headless Chromium process and clicks Build as soon as it can.
First measures Build to completion with verified North output. Nav
includes page load and the automation delay. Edit measures the next
build after replacing North with South. MB sums encoded resource
bodies through the first build, excluding the navigation response,
HTTP headers and later edits. Server compression differs on Pages.

The tables show medians of successful trials. Hit rates count every
trial and use unrounded milliseconds. Savings use the RC.4 median
within each campaign. The matched comparisons first take each
mode's median within a round, then the median difference across rounds.
A round uses one independently prepared image per capture type. Four
browsers share each staged image per encoding in the desktop run.
The samples measure variation across five images and one host.
Individual savings overlap and should not be added together.

Desktop host with a four CPU quota, Debian 13 x86-64, Chromium
156.0.8078.79, Playwright 1.66.0 and Node 24.22.3. C Foundry base
183eee68bf7164696f8a4a17d40416e6ce3e8602. The published shared
pin is 216e43d5f68d7645f1b9d15c6faae065f0214144.
The local runtime experiment uses shared commit 12bb9db8bbdd8a85de41b144e7c568ab676cc3a8.
The main run preceded the extra stdin option in the adapter.
The later campaigns include that unused branch in their staged mode.

## Desktop and live controls

[Raw measurements](results/desktop.jsonl)

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| live | 3/3 | 15.34 | 14.04–27.01 | — | 0/3 | 15.87 | 0/3 | 2.609 | 0/3 | 36.23 |
| rc4 | 5/5 | 14.03 | 12.67–15.14 | +0.0% | 0/5 | 14.21 | 0/5 | 2.525 | 0/5 | 40.78 |
| tinyboot | 5/5 | 9.24 | 8.14–9.82 | +34.2% | 0/5 | 9.40 | 0/5 | 0.671 | 0/5 | 18.72 |
| cold | 5/5 | 10.62 | 10.41–11.67 | +24.3% | 0/5 | 10.78 | 0/5 | 2.362 | 0/5 | 44.55 |
| warm | 5/5 | 9.29 | 7.86–9.49 | +33.8% | 0/5 | 9.47 | 0/5 | 2.415 | 0/5 | 55.73 |
| packed | 5/5 | 8.29 | 7.73–9.29 | +40.9% | 0/5 | 8.45 | 0/5 | 2.348 | 0/5 | 30.61 |
| tiny | 5/5 | 4.81 | 4.62–5.56 | +65.7% | 4/5 | 4.95 | 3/5 | 0.702 | 0/5 | 22.27 |
| primed | 5/5 | 4.69 | 3.96–5.04 | +66.6% | 4/5 | 4.86 | 4/5 | 0.715 | 0/5 | 19.03 |
| eager | 5/5 | 5.11 | 4.62–5.79 | +63.6% | 2/5 | 5.28 | 2/5 | 0.764 | 0/5 | 44.15 |
| staged | 20/20 | 4.37 | 3.94–4.88 | +68.9% | 20/20 | 4.50 | 18/20 | 0.722 | 0/20 | 19.02 |
| raw | 20/20 | 4.32 | 3.78–5.12 | +69.2% | 19/20 | 4.52 | 17/20 | 0.789 | 0/20 | 20.01 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| rc4 | tinyboot | +4.530 | 5/5 |
| rc4 | cold | +3.416 | 5/5 |
| cold | warm | +2.066 | 5/5 |
| warm | packed | +0.445 | 5/5 |
| tinyboot | tiny | +4.436 | 5/5 |
| tiny | primed | +0.436 | 4/5 |
| eager | primed | +0.608 | 5/5 |
| primed | staged | +0.102 | 4/5 |
| staged | raw | +0.099 | 3/5 |
| rc4 | staged | +9.667 | 5/5 |
| rc4 | raw | +9.753 | 5/5 |

cold preparation · 5 captures, 8.70 s median, 12.69 MB raw, 11.80 MB gzip.

warm preparation · 5 captures, 17.10 s median, 25.35 MB raw, 24.35 MB gzip.

tiny preparation · 5 captures, 9.48 s median, 13.24 MB raw, 12.28 MB gzip.

primed preparation · 5 captures, 11.55 s median, 14.13 MB raw, 13.16 MB gzip.

staged preparation · 5 captures, 11.69 s median, 14.16 MB raw, 13.18 MB gzip.

## Simulated network

[Raw measurements](results/limited.jsonl)

With Chromium set to 100 Mbps down, 20 Mbps up and 40 ms latency,
neither image reached the goal. Gzip took 6.385 seconds at the median.
The emulator loaded at 2.62 seconds in this comparison, before session
initialisation and the first compile. Prioritise reducing the initial
transfer and overlapping verified requests. Keep the timer running
from navigation to expose any cost moved before the click. These
three rounds cannot predict mobile performance or real CDN behaviour.

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rc4 | 3/3 | 14.71 | 13.74–14.93 | +0.0% | 0/3 | 14.99 | 0/3 | 2.237 | 0/3 | 40.78 |
| staged | 3/3 | 6.38 | 5.82–6.67 | +56.6% | 0/3 | 6.67 | 0/3 | 0.785 | 0/3 | 19.02 |
| raw | 3/3 | 6.59 | 6.02–6.69 | +55.2% | 0/3 | 6.83 | 0/3 | 0.754 | 0/3 | 20.01 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| staged | raw | -0.020 | 1/3 |
| rc4 | staged | +8.036 | 3/3 |
| rc4 | raw | +8.016 | 3/3 |

staged preparation · 3 captures, 12.31 s median, 14.16 MB raw, 13.17 MB gzip.

## Direct compiler input

[Raw measurements](results/stdin.jsonl)

This separate test removes the cat process and file write by sending
the original source directly to TinyCC. The staged comparison uses
the same snapshot for each pair. Direct input won in all three rounds
and saved 0.41 seconds in the median pair. The log omits an unrelated
environment label. All timing and byte measurements are retained.

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rc4 | 3/3 | 13.40 | 13.03–13.51 | +0.0% | 0/3 | 13.58 | 0/3 | 2.592 | 0/3 | 40.78 |
| staged | 3/3 | 4.19 | 4.09–4.78 | +68.7% | 3/3 | 4.39 | 3/3 | 0.747 | 0/3 | 19.03 |
| stdin | 3/3 | 3.82 | 3.77–4.37 | +71.5% | 3/3 | 3.98 | 3/3 | 0.673 | 0/3 | 18.77 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| rc4 | staged | +9.308 | 3/3 |
| staged | stdin | +0.409 | 3/3 |
| rc4 | stdin | +9.580 | 3/3 |

staged preparation · 3 captures, 11.27 s median, 14.17 MB raw, 13.18 MB gzip.

## Direct input on the simulated network

[Raw measurements](results/limited-stdin.jsonl)

Direct input won two rounds and lost one. All three missed five
seconds. Its median time to emulator load was 2.58 seconds. Even
after load, session setup, compilation and execution took another
3.61 seconds at the median.

| Mode | Valid | First (s) | Range (s) | Saved vs RC.4 | Under 5 s | Nav (s) | Nav under 5 s | Edit (s) | Under 500 ms | MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| rc4 | 3/3 | 14.34 | 14.24–15.39 | +0.0% | 0/3 | 14.60 | 0/3 | 2.512 | 0/3 | 40.78 |
| staged | 3/3 | 6.36 | 6.07–6.67 | +55.6% | 0/3 | 6.62 | 0/3 | 0.729 | 0/3 | 19.03 |
| stdin | 3/3 | 6.19 | 6.05–6.49 | +56.8% | 0/3 | 6.46 | 0/3 | 0.705 | 0/3 | 18.76 |

Matched blocks compare the median in each block. Positive values mean less waiting.

| From | To | Median saved (s) | Faster blocks |
|---|---|---:|---:|
| rc4 | staged | +8.268 | 3/3 |
| staged | stdin | +0.187 | 2/3 |
| rc4 | stdin | +8.186 | 3/3 |

staged preparation · 3 captures, 11.77 s median, 14.17 MB raw, 13.18 MB gzip.

## Verification and limits

All 110 timed trials produced North, then South on the edited build.
The 34 capture records and five recovery trials are separate. A corrupt
gzip and an incompatible machine both recovered through conventional
GCC boot. The compiler checks exercised GCC fallback, a syntax error,
running the earlier executable and status 7. No trial measured the
cost of switching compilers after an unsupported edit.

Shared preflight and the experimental profile tests passed. Two private
archive and preview checks require separate historical inputs and were
skipped. C Foundry passed its ten unit tests, real Linux and GCC browser
checks and reviewed inventory check. The published course still has
1,062 files totalling 254,434,107 bytes in the local verified build.
The Humanizer skill was unavailable. I manually reviewed the experiment
notes for clarity, scope and unsupported claims.

Next, test smaller transfers and parallel verified loading against the
same network controls. Repeat the winning combination on physical
tablets. Resolve file delivery for demand reads, compiler compatibility,
source coverage and cloned guest identity before any public trial.
No snapshot or toolchain is included in these measurements.
