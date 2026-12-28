#!/usr/bin/env python3
"""Builds a GPU lesson's program with the host's C++ compiler, for the quick tests.

The page builds these programs in Linux with the simulated GPU of runtime-linux, which this
machine does not have. The tests in a browser (tests/browser_parts.py) do that with every
example, fix and answer that they build. Here a small stand-in takes the place of gpu.h: a
launch runs the kernel once for each thread, one after another, and GPU memory is memory of
its own, with a page behind each array that nobody may touch. It has only what the lessons use,
and says the simulated GPU's own words where a lesson shows them. It notices more wrong
addresses than the simulated GPU does, which sees a write only when it is just past the end.
"""
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

HEADER = r'''
#include <csetjmp>
#include <csignal>
#include <cstdio>
#include <cstring>
#include <map>
#include <string>
#include <sys/mman.h>
#define __global__
#define __device__
struct gpu_index { unsigned int x; };
static gpu_index threadIdx, blockIdx, blockDim;
enum cudaError_t { cudaSuccess = 0, cudaErrorInvalidValue = 1, cudaErrorLaunchFailure = 719 };
enum cudaMemcpyKind { cudaMemcpyHostToDevice = 1, cudaMemcpyDeviceToHost = 2 };
static cudaError_t gpu_error = cudaSuccess;
struct gpu_array { char *start, *room; size_t bytes, size; };
static std::map<char *, gpu_array> gpu_arrays;
static sigjmp_buf gpu_out;
static char *volatile gpu_at;
static const size_t gpu_page = 4096;
static void gpu_open(int rights) { for (auto &a : gpu_arrays) mprotect(a.second.room, a.second.size, rights); }
static cudaError_t gpu_say(cudaError_t e) { if (e && !gpu_error) gpu_error = e; return e; }
static cudaError_t cudaGetLastError() { cudaError_t e = gpu_error; gpu_error = cudaSuccess; return e; }
static const char *cudaGetErrorString(cudaError_t e) {
  return e == cudaSuccess ? "nothing went wrong" : e == cudaErrorInvalidValue ? "invalid value" : "the kernel failed";
}
template <class T> cudaError_t cudaMalloc(T **place, size_t bytes) {
  size_t size = (bytes + gpu_page - 1) / gpu_page * gpu_page;
  char *room = (char *)mmap(0, size + gpu_page, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0), *start = room + size - bytes;
  gpu_arrays[start] = {start, room, bytes, size};
  *place = (T *)start;
  return cudaSuccess;
}
static cudaError_t cudaFree(void *place) {
  auto a = gpu_arrays.find((char *)place);
  if (a == gpu_arrays.end()) { fprintf(stderr, "cudaFree: this pointer is not the start of GPU memory from cudaMalloc.\n"); return gpu_say(cudaErrorInvalidValue); }
  munmap(a->second.room, a->second.size + gpu_page);
  gpu_arrays.erase(a);
  return cudaSuccess;
}
static bool gpu_inside(const void *p, size_t bytes) {
  for (auto &a : gpu_arrays) if ((char *)p >= a.second.start && (char *)p + bytes <= a.second.start + a.second.bytes) return true;
  return false;
}
static cudaError_t cudaMemcpy(void *to, const void *from, size_t bytes, cudaMemcpyKind kind) {
  if (!gpu_inside(kind == cudaMemcpyHostToDevice ? to : from, bytes)) {
    fprintf(stderr, "cudaMemcpy: %zu bytes at this address are not inside one array from cudaMalloc.\n", bytes);
    return gpu_say(cudaErrorInvalidValue);
  }
  gpu_open(PROT_READ | PROT_WRITE); memcpy(to, from, bytes); gpu_open(PROT_NONE);
  return cudaSuccess;
}
static cudaError_t cudaMemset(void *place, int value, size_t bytes) {
  if (!gpu_inside(place, bytes)) return gpu_say(cudaErrorInvalidValue);
  gpu_open(PROT_READ | PROT_WRITE); memset(place, value, bytes); gpu_open(PROT_NONE);
  return cudaSuccess;
}
static void gpu_fault(int, siginfo_t *info, void *) { gpu_at = (char *)info->si_addr; siglongjmp(gpu_out, 1); }
template <class T> bool gpu_tell(const char *kernel, int number, T *array) {
  auto a = gpu_arrays.find((char *)array);
  if (a == gpu_arrays.end() || gpu_at < a->second.start || gpu_at >= a->second.start + a->second.bytes + gpu_page) return false;
  size_t n = a->second.bytes / sizeof(T);
  fprintf(stderr, "The kernel %s wrote past the end of the array that is argument %d. The array has %zu values of type int, so the last index is %zu. "
    "The kernel wrote at index %zu. A real GPU usually gives no message here: the write can damage other data. "
    "Check the index before you write, for example with: if (i < n)\n", kernel, number, n, n - 1, (size_t)(gpu_at - a->second.start) / sizeof(T));
  return true;
}
template <class T> bool gpu_tell(const char *, int, T) { return false; }
template <class F, class... A> void gpu_launch(const char *kernel, int blocks, int threads, F run, A... values) {
  if (blocks < 1 || threads < 1 || threads > 1024) { gpu_say(cudaErrorInvalidValue); return; }
  struct sigaction now = {}, before; now.sa_sigaction = gpu_fault; now.sa_flags = SA_SIGINFO | SA_NODEFER;
  sigaction(SIGSEGV, &now, &before);
  gpu_open(PROT_READ | PROT_WRITE);
  if (sigsetjmp(gpu_out, 1)) {
    int number = 0; bool told = false;
    (void)std::initializer_list<int>{(++number, told = told || gpu_tell(kernel, number, values), 0)...};
    if (!told) fprintf(stderr, "The kernel %s used an address that is not in an array.\n", kernel);
    gpu_say(cudaErrorLaunchFailure);
  } else {
    blockDim.x = threads;
    for (blockIdx.x = 0; blockIdx.x < (unsigned)blocks; blockIdx.x++)
      for (threadIdx.x = 0; threadIdx.x < (unsigned)threads; threadIdx.x++) run();
  }
  gpu_open(PROT_NONE);
  sigaction(SIGSEGV, &before, 0);
}
'''
LAUNCH = re.compile(r'\b(\w+)\s*<<<(.*?)>>>\s*\(([^;]*)\)\s*;', re.S)
USES = re.compile(r'^\s*#include "gpu\.h"', re.M)


def uses_gpu(source):
    return bool(USES.search(source))


def convert(source):
    """The program with each launch as a call that C++ knows. The lines keep their numbers."""
    def launch(found):
        name, sizes, values = found.groups()
        lines = '\n' * found[0].count('\n')
        flat = lambda text: ' '.join(text.split())
        return f'gpu_launch("{name}", {flat(sizes)}, [&] {{ {name}({flat(values)}); }}{", " + flat(values) if values.strip() else ""});{lines}'
    return USES.sub('#include "gpu.h"', LAUNCH.sub(launch, source))


def main(args):
    """As gcc: args are GCC's. main.cu is built with the stand-in, anything else with GCC itself."""
    files = [name for name in args if name.endswith('.cu')]
    if not files:
        os.execvp('gcc', ['gcc', *args])
    folder = Path('.gpu-standin')
    folder.mkdir(exist_ok=True)
    (folder/'gpu.h').write_text(HEADER)
    out = []
    for name in args:
        if name in files:
            (folder/'main.cu').write_text(convert(Path(name).read_text()))
            out += ['-x', 'c++', str(folder/'main.cu')]
        elif name != '-std=c17':
            out.append(name)
    built = subprocess.run(['g++', '-std=c++17', '-Wno-unused-function', '-I' + str(folder), *out], capture_output=True, text=True)
    sys.stderr.write(built.stderr.replace(str(folder/'main.cu'), 'main.cu'))
    shutil.rmtree(folder)
    return built.returncode


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
