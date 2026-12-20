#!/bin/bash
# SPDX-License-Identifier: MIT
set -euo pipefail
umask 077
root=$(realpath "${1:?private site with web and SHA256SUMS}")
pin=${2:?externally verified inventory digest}
dest=$(realpath "${3:?empty output directory on private tmpfs}")
here=$(dirname "$(realpath "$0")")
[[ $pin =~ ^[0-9a-f]{64}$ && $(stat -f -c %T "$dest") == tmpfs && -z $(ls -A "$dest") ]]
test "$(sha256sum "$root/SHA256SUMS" | cut -d' ' -f1)" = "$pin"
(cd "$root/web"; sha256sum --strict --quiet -c ../SHA256SUMS; test -z "$(find . ! -type d ! -type f -print -quit)"; diff -u <(cut -c67- ../SHA256SUMS | LC_ALL=C sort) <(find . -type f -printf '%P\n' | LC_ALL=C sort))
base=course-and-lab-shared/linux/complete-corresponding-source.tar.gz
extra=c-foundry/review/source-supplement.tar
archive=(tar --format=gnu --sort=name --mode='u=rwX,go=rX' --owner=0 --group=0 --mtime=@0)
kit=(assemble.sh OFFLINE.md preview.py BUILD-LICENSE.txt)
sources(){ "${archive[@]}" -cf - -C "$here" "${kit[@]}" -C "$root/web" "$base" "$extra"; }
bundle(){ "${archive[@]}" --exclude="web/$base" --exclude="web/$extra" -cf - -C "$here" "${kit[@]}" -C "$dest" source.tar -C "$root" SHA256SUMS web; }
sources > "$dest/source.tar"
sources | cmp - "$dest/source.tar"
bundle > "$dest/offline.tar"
bundle | cmp - "$dest/offline.tar"
(cd "$dest"; sha256sum source.tar offline.tar; wc -c *.tar; tar -xOf offline.tar source.tar | cmp - source.tar)
chmod 400 "$dest"/*.tar
