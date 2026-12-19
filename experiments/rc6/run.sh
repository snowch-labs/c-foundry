#!/usr/bin/env bash
# Run from the repository root after assembling and verifying the pinned site.
set -euo pipefail
umask 077
: "${SHARED:?absolute path to the shared RC.6 checkout}"
: "${MUSL:?absolute path to the pinned static musl installation}"
: "${TCC_DEB:?absolute path to the pinned Debian compiler package}"
export CHROMIUM="${CHROMIUM:-/usr/bin/chromium}"
export NODE_PATH="$PWD/.work/shared/templates/minimal-lab/tests/node_modules"
python3 -B build.py verify >&2
sha256sum --check pages.sha256 >&2
work=$(mktemp -d "$PWD/.work/rc6.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export HELPER="$work/session" TCC="$work/compiler"
"$MUSL/bin/musl-gcc" -static -Wall -Wextra -Werror -Os -s -Wl,--build-id=none \
  "$SHARED/platform/experiments/rc5-profile/session.c" -o "$HELPER"
echo "86f491f0deafd195ca7bd822aceb184cf8e44b86f79ea81b7a1874bc4e95867a  $TCC_DEB" | sha256sum -c - >&2
dpkg-deb -x "$TCC_DEB" "$TCC"
if (( $# )); then
  node experiments/rc6/bench.cjs "$@"
else
  modes=(rc4 tinyboot cold warm packed tiny primed eager staged raw)
  args=()
  for n in 0 1 2 3 4; do
    args+=(block)
    if (( n % 2 == 0 )); then args+=(live); fi
    args+=(+cold +warm +tiny +primed +staged)
    args+=("${modes[@]:2*n}" "${modes[@]:0:2*n}")
    for _ in 1 2 3; do
      if (( n % 2 )); then args+=(staged raw); else args+=(raw staged); fi
    done
  done
  node experiments/rc6/bench.cjs "${args[@]}" check broken badkey
fi
