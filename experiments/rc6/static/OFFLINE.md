# C Foundry offline verification

These steps are for the offline archives of shared's v0.1 releases, RC.6
to RC.12. The current course loads Linux from runtime-linux and has no
restore option.

Use a trusted single-user Linux machine, Python 3.11 or newer, Bash, GNU
tar and coreutils. Keep all guest files in private temporary memory.
The optional snapshot contains cloned Linux state.
Do not use it for sensitive work. Use a fresh browser profile and only
trusted code.

Check the SHA-256 digests in the release notes before extracting anything.
Start in an empty directory on private tmpfs.
Allow at least 4 GB free. Set PIN to the reviewed web inventory SHA-256.
Run the following with the verified offline archive in the parent directory.

    umask 077
    tar -xf ../c-foundry-offline.tar
    sha256sum source.tar
    tar -xf source.tar -C web course-and-lab-shared/linux/complete-corresponding-source.tar.gz c-foundry/review/source-supplement.tar
    python3 preview.py "$PIN"

Open the printed local address in Chromium. The server checks every listed
file first. Each lesson has its own folder address, such as
/c-foundry/chapters/first-program/lesson-2/. GCC is the default. To test restoration, open "Compiler choice"
below the home page lesson and select its checkbox. Before switching, free
Linux with "Free memory" in the Code runner panel. Stop the local server with Ctrl+C and discard
temporary files after testing. Keep the source and notices accessible
throughout the test. See the course review link before starting Linux.

## Standalone source

Extract the standalone c-foundry-source.tar in its own empty directory. The same file is inside
c-foundry-offline.tar as source.tar. It includes these instructions, the assembly and preview tools,
the original base source at course-and-lab-shared/linux/complete-corresponding-source.tar.gz
and the additional source at c-foundry/review/source-supplement.tar.
Extract the supplement separately. Read supplement/course/experiments/rc6/static/README.md
for compiler replacement, licence locations and capture instructions.
Both source components are required. Preserve the terms in each archive.
BUILD-LICENSE.txt lists the MIT build scripts. Original course work is under the MIT
licence. Its text is web/c-foundry/LICENSE.txt in the offline archive, and
supplement/course/site/LICENSE.txt inside the supplement in the standalone source.
Third-party terms are unchanged.

To repeat packaging from a verified private checkout of the generated site,
give assemble.sh the directory containing web and SHA256SUMS, its reviewed
inventory digest and an empty private tmpfs output directory. Run it with
Bash. A new capture changes the inventory and needs another review.
