#!/usr/bin/env bash
# Standalone rebuild using the four authenticated inputs and shared session.c.
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
inputs=${1:?source inputs}
out=${2:?new absolute output directory}
helper=${3:?absolute session.c path}
[[ $out == /* && $helper == /* && $inputs == /* ]]
(cd "$inputs"; sha256sum --strict -c "$here/inputs.sha256")
mkdir "$out"
cd "$out"
tar xzf "$inputs/musl.tar.gz"
(cd musl-1.2.3
 ./configure --prefix="$out/musl" --disable-shared
 make -j4
 make install)
export PATH="$out/musl/bin:$PATH"
musl-gcc -static -Wall -Wextra -Werror -Os -s -Wl,--build-id=none "$helper" -o session
# The descriptor and both archives are pinned above. No keyring is assumed.
dpkg-source --no-check -x "$inputs/tcc.dsc" src
cd src
printf '%s\n' '#!/bin/sh' 'exec musl-gcc -static "$@"' >cc-static
chmod 700 cc-static
./configure --prefix=/usr --cpu=x86_64 --triplet=x86_64-linux-gnu --cc=./cc-static
make -j4 tcc
# Check the documented relink operation independently of the make target.
./cc-static -o ../relinked tcc.o libtcc.a -lm -lpthread -ldl -s
cmp tcc ../relinked
cd ..
sha256sum session src/tcc
