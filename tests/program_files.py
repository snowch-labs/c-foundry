"""A program of several files, for the host checks, as the guest builds it.

A lesson keeps a program as one text. A program of several files has a line
`#file NAME` before each file (site/shell/program-files.mjs). The guest writes each
file under its name, never the `#file` lines, and builds every .c file
(site/machine.mjs). The host checks do the same, with these two functions.
"""
import re
import shutil
from pathlib import Path

import gpu_standin

HEAD = re.compile(r'^#file +(.*?) *\r?$')
NAME = re.compile(r'^[A-Za-z_][\w-]{0,40}\.[ch]$')


def compiler():
    """The host's GCC, or None. A GPU lesson's main.cu goes to a stand-in for the GPU (gpu_standin.py)."""
    return str(Path(gpu_standin.__file__).resolve()) if shutil.which('gcc') and shutil.which('g++') else shutil.which('gcc')


def split(source):
    """The files of a text as [(name, text)], or None for one plain program."""
    rows = source.split('\n')
    if not HEAD.match(rows[0]):
        return None
    found = []
    for row in rows:
        head = HEAD.match(row)
        if head:
            found.append((head.group(1), []))
        else:
            found[-1][1].append(row)
    return [(name, '\n'.join(lines)) for name, lines in found]


def write_program(root, source):
    """Writes the program into the folder root, and returns the .c files to build."""
    root = Path(root)
    files = split(source)
    if files is None and gpu_standin.uses_gpu(source):
        (root/'main.cu').write_text(source)
        return ['main.cu']
    if files is None:
        (root/'main.c').write_text(source)
        return ['main.c']
    for old in [*root.glob('*.c'), *root.glob('*.h')]:
        old.unlink()
    for name, text in files:
        assert NAME.match(name), name
        (root/name).write_text(text if not text or text.endswith('\n') else text + '\n')
    return sorted(name for name, _ in files if name.endswith('.c'))
