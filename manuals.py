"""Write site/manuals.mjs: the functions and the parts of C that the Manuals button shows.

Each entry says in plain words what a function or a part of C does, with a small example. It opens its
page of the course's manual set, or else links to its place in the official manual. The lessons decide in
which of them an entry shows and where it comes first: this script reads their programs and the code in
their text, but not the hints and the answers.
Run it after a change of an entry or of a lesson's program:

    python3 -B manuals.py          # rewrite site/manuals.mjs
    python3 -B manuals.py --check  # fail if site/manuals.mjs is out of date

Then run build.py seal. `find` finds an entry in a program: `code` without the texts between quotation
marks, or `text` in those texts only. `main` or `top` and `shows` make a whole program around the example. The tests
build and run each one.
"""
from html import unescape
from pathlib import Path
import json
import re
import sys

import contents

OUT = Path('site/manuals.mjs')
MAN = 'https://man7.org/linux/man-pages/man3/'
GNU = 'https://www.gnu.org/software/c-intro-and-ref/manual/html_node/'
SHOW, FORMAT, TEXT = 'Show and read', 'Conversions in the text of printf', 'Work with a text'
KEEP, COUNT = 'Keep a value', 'Work with numbers'
CHOOSE, REPEAT = 'Choose', 'Repeat'
OWN, ADDRESS, TOP, BUILD = 'Functions and checks', 'Pointers', 'Lines at the top', 'Messages of the compiler'
FILES = 'Files'
DEBUG = 'GDB, the debugger'
GPU = 'Programs for the GPU'
CUDA_DOCS = 'https://docs.nvidia.com/cuda/cuda-programming-guide/index.html'
SIMD = 'Several values at once'
PACK = 'Numbers in fewer bytes'
GCC_DOCS = 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/'
INTEL_DOCS = 'https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html'
ARM_DOCS = 'https://developer.arm.com/architectures/instruction-sets/intrinsics/'
GDB_DOCS = 'https://sourceware.org/gdb/current/onlinedocs/gdb.html/'
# The program that the tests run in GDB for each of its entries.
GDB_PROGRAM = '#include <stdio.h>\nint twice(int n) {\n    int m = n * 2;\n    return m;\n}\nint main(void) {\n    int a = twice(4);\n    printf("%d\\n", a);\n    return 0;\n}\n'


def function(name, group, title, what, example, **more):
    return {'id': name, 'group': group, 'name': title, 'what': what, 'example': example,
            'code': rf'\b{name}\b', 'manual': 'Linux', 'docs': f'{MAN}{more.pop("page", name)}.3.html', **more}


def language(key, group, title, what, example, page, **more):
    return {'id': key, 'group': group, 'name': title, 'what': what, 'example': example,
            'manual': 'C', 'docs': GNU + page.replace('-', '_002d').replace('/', '_002f').replace(' ', '-') + '.html', **more}


def sign(key, title, what, example, shows, **more):
    return {'id': key, 'group': FORMAT, 'name': title, 'what': what, 'example': example, 'shows': shows,
            'manual': 'Linux', 'docs': MAN + 'printf.3.html', **more}


def command(key, title, what, example, page, session, shows, **more):
    """A command of GDB. The tests run session, the lines typed into GDB, on GDB_PROGRAM, and look for shows."""
    return {'id': key, 'group': DEBUG, 'name': title, 'what': what, 'example': example, 'manual': 'GDB', 'docs': GDB_DOCS + page + '.html',
            'code': rf'(?m)^gdb> {re.escape(example.split()[0])}' + (r' [\w.\[\]]+$' if ' ' in example else '$'), 'gdb': session, 'shows': shows, **more}


def gpu(key, title, what, example, code, kernel, launch, shows, **more):
    """A word for GPU programs. The tests put the kernel, its launch and the example in a program of their own."""
    lines = ['int main(void) {', '    int a[6] = {0};', '    int *gpu;', '    cudaMalloc(&gpu, sizeof a);', '    cudaMemcpy(gpu, a, sizeof a,', '        cudaMemcpyHostToDevice);',
             '    ' + launch, '    if (cudaGetLastError()', '        != cudaSuccess) {', '        return 1;', '    }', '    cudaMemcpy(a, gpu, sizeof a,', '        cudaMemcpyDeviceToHost);',
             '    cudaFree(gpu);', '    printf("%d\\n", a[0]);', '    return 0;', '}']
    whole = '#include <stdio.h>\n#include "gpu.h"\n' + kernel + '\n' + '\n'.join(filter(str.strip, lines)) + '\n'
    more['note'] = more['note'] + ' Needs #include "gpu.h".'
    return {'id': key, 'group': GPU, 'name': title, 'what': what, 'example': example, 'code': code, 'manual': 'CUDA', 'docs': CUDA_DOCS, 'program': whole, 'shows': shows, **more}


def simd(name, title, what, example, lanes, shows, head='emmintrin.h', **more):
    """An instruction with several lanes. The tests run the example with x = 1 2 3 4 and y = 4 3 2 1, and show the lanes of z.
    lanes: the type of a lane, and the printf sign for it."""
    kind, sign = lanes
    wide = '__m256i' if '256' in name else '__m128i'
    before = more.pop('before', None)
    values = f'int a[8] = {{1, 2, 3, 4, 5, 6, 7, 8}};\nint b[8] = {{4, 3, 2, 1, 0, 0, 0, 0}};\n'
    if wide == '__m128i':
        values += '__m128i x = _mm_loadu_si128((__m128i *)a);\n__m128i y = _mm_loadu_si128((__m128i *)b);'
    else:
        values += '__m256i x = _mm256_loadu_si256((__m256i *)a);\n__m256i y = _mm256_loadu_si256((__m256i *)b);'
    store = more.pop('store', f"{'_mm256_storeu_si256' if wide == '__m256i' else '_mm_storeu_si128'}(({wide} *)b, z);")
    body = '\n'.join(filter(None, [values, before, example, store, f'{kind} *p = ({kind} *)b;', f'printf("{sign} {sign} {sign} {sign}\\n", p[0], p[1], p[2], p[3]);', '(void)x;', '(void)y;']))
    target = more.pop('target', None)
    whole = f'#include <stdio.h>\n#include <{head}>\n' + (f'__attribute__((target("{target}")))\n' if target else '') + 'void work(void) {\n' + body + '\n}\nint main(void) {\n    work();\n    return 0;\n}\n'
    docs = INTEL_DOCS + '#text=' + name
    return {'id': name, 'group': SIMD, 'name': title, 'what': what, 'example': example, 'code': rf'\b{name}\b', 'manual': 'Intel', 'docs': docs, 'head': head, 'program': whole, 'shows': shows, **more}


def bits(name, title, what, example, shows, target, sign='%x', **more):
    """An instruction for the bits of one number. The tests run the example, which puts its result in y."""
    whole = (f'#include <stdio.h>\n#include <x86gprintrin.h>\n__attribute__((target("{target}")))\nvoid work(void) {{\n    {example}\n    printf("{sign}\\n", y);\n}}\n'
             'int main(void) {\n    work();\n    return 0;\n}\n')
    return {'id': name, 'group': PACK, 'name': title, 'what': what, 'example': example, 'code': rf'\b{name}\b', 'manual': 'Intel', 'docs': INTEL_DOCS + '#text=' + name, 'head': 'x86gprintrin.h', 'program': whole, 'shows': shows, **more}


def neon(name, title, what, example):
    """An instruction of ARM. This computer is not an ARM, so the tests build the plain C beside it, as Lesson 37.5 does."""
    whole = ('#include <stdio.h>\n#if defined(__aarch64__)\n#include <arm_neon.h>\nvoid work(int *a, int *b) {\n    int32x4_t x = vld1q_s32(a);\n    int32x4_t y = vld1q_s32(b);\n    x = vaddq_s32(x, y);\n'
             '    vst1q_s32(a, x);\n}\n#else\nvoid work(int *a, int *b) {\n    for (int i = 0; i < 4; i++) {\n        a[i] += b[i];\n    }\n}\n#endif\n'
             'int main(void) {\n    int a[4] = {1, 2, 3, 4};\n    int b[4] = {10, 20, 30, 40};\n    work(a, b);\n    printf("%d %d\\n", a[0], a[3]);\n    return 0;\n}\n')
    return {'id': name, 'group': SIMD, 'name': title, 'what': what, 'example': example, 'code': rf'\b{name}\b', 'manual': 'Arm', 'docs': ARM_DOCS + '#q=' + name, 'program': whole, 'shows': '11 44\n',
            'note': 'Only for ARM processors. Needs #include <arm_neon.h>.', 'words': 'arm neon simd lanes'}


ENTRIES = [
    function('printf', SHOW, 'printf(text, values)', 'Short for print formatted. Shows a text, with values in the places that start with %.',
             'printf("%d apples\\n", 3);', shows='3 apples\n', words='print show output'),
    function('scanf', SHOW, 'scanf(text, &variable)', 'Reads what you type and stores it in a variable.',
             'scanf("%d", &apples);', note='The sign & gives the address of the variable, so scanf knows where to store the number. The call hands back how many values it stored. '
             'If the input ends before it stores anything, it hands back a number below 0.',
             before='int apples = 0;', after='printf("%d\\n", apples);', typed='7\n', shows='7\n', words='read input type'),
    function('fgets', SHOW, 'fgets(array, places, stdin)', 'Reads a whole line, with its spaces, into an array.',
             'fgets(name, 20, stdin);', note='At most 19 characters go in, because the zero byte needs a place. The line break is stored too. '
             'Give a file in place of stdin to read a line of the file. At the end of the file, it hands back NULL.',
             before='char name[20];', after='printf("%s", name);', typed='Ada Lovelace\n', shows='Ada Lovelace\n', words='read input line type stdin'),

    sign('%d', '%d', 'Shows an int, a whole number.', 'printf("%d\\n", 42);', '42\n', text=r'%-?\d*d',
         note='A number in front of d sets the least width: %3d shows at least 3 characters.', words='number integer'),
    sign('%u', '%u', 'Shows an unsigned int.', 'printf("%u\\n", 42u);', '42\n', text=r'%\d*u', words='number'),
    sign('%lld', '%lld', 'Shows a long long, a whole number that may be larger than an int.', 'printf("%lld\\n", people);', '8000000000\n', before='long long people = 8000000000;', text=r'%\d*lld', words='number large'),
    sign('%zu', '%zu', 'Shows a size, a number of bytes or of characters.', 'printf("%zu\\n", sizeof(int));', '4\n', text=r'%\d*zu', words='number bytes size_t'),
    sign('%x', '%x', 'Shows an unsigned int in hexadecimal.', 'printf("%x\\n", 255u);', 'ff\n', text=r'%0?\d*x',
         note='Write %02x to show at least two digits, with a 0 in front.', words='hexadecimal number'),
    sign('%f', '%.2f', 'Shows a double. The 2 asks for two digits after the point.', 'printf("%.2f\\n", 2.5);', '2.50\n',
         text=r'%[\d.]*f', words='number fraction decimal'),
    sign('%c', '%c', 'Shows one character.', 'printf("%c\\n", \'A\');', 'A\n', text=r'%c', words='letter char'),
    sign('%s', '%s', 'Shows a text, up to its zero byte.', 'printf("%s\\n", "Ada");', 'Ada\n', text=r'%\d*s',
         note='In scanf, write the number of letters that fit, as in %19s.', words='string word'),
    sign('%%', '%%', 'Shows one percent sign.', 'printf("50%%\\n");', '50%\n', text=r'%%', words='percent'),
    sign('newline', '\\n', 'Goes to the next line. The two signs stand for one character.', 'printf("one\\ntwo\\n");', 'one\ntwo\n',
         text=r'\\n', words='newline line break'),

    function('strlen', TEXT, 'strlen(text)', 'Short for string length. Counts the characters of a text, without the zero byte.',
             'int length = strlen("Ada");', after='printf("%d\\n", length);', shows='3\n', head='string.h', words='count long'),
    function('strcmp', TEXT, 'strcmp(a, b)', 'Short for string compare. Hands back 0 if the two texts are the same.',
             'if (strcmp(typed, "yes") == 0) {\n    printf("Same\\n");\n}', note='Do not write typed == "yes". That line compares two addresses, and not the letters.',
             before='char typed[] = "yes";', shows='Same\n', head='string.h', words='equal same'),
    function('strcspn', TEXT, 'strcspn(text, signs)', 'Hands back the index of the first place in the text where one of the signs stands.',
             'name[strcspn(name, "\\n")] = \'\\0\';', note='This line cuts off the line break that fgets stores.',
             before='char name[] = "Ada\\n";', after='printf("%s!\\n", name);', shows='Ada!\n', head='string.h', words='find search remove newline line break'),
    function('strchr', TEXT, 'strchr(text, character)', 'Short for string character. Hands back the address of the first place where the character stands.',
             'char *p = strchr(name, \' \');', note='The result is NULL if the character is not in the text.',
             before='char name[] = "Ada Lovelace";', after='printf("%s\\n", p + 1);', shows='Lovelace\n', head='string.h', words='find search'),
    function('strcpy', TEXT, 'strcpy(array, text)', 'Short for string copy. Copies a text into an array.', 'strcpy(name, "Ada");',
             note='The array must have room for all the characters and the zero byte. The function does not check this.', before='char name[4];', after='printf("%s\\n", name);', shows='Ada\n', head='string.h', words='string copy',
             used=r'\bstrcpy\('),
    function('snprintf', TEXT, 'snprintf(array, places, text, values)', 'Works like printf, but writes the text into an array.',
             'snprintf(badge, 6, "%s", "Margaret");', note='It never writes more than 6 characters here, and the last one is the zero byte.',
             before='char badge[6];', after='printf("%s\\n", badge);', shows='Marga\n', loose=True, words='copy write'),
    language('zero-byte', TEXT, "'\\0'", 'The zero byte, the character that ends every text.', "word[3] = '\\0';", 'Strings', note='The text ends at this place now, so only its first 3 characters show.',
             before='char word[] = "carpet";', after='printf("%s\\n", word);', shows='car\n', code=r"'\\0'", words='end zero null terminator'),
    language('list-of-texts', TEXT, 'char names[3][5] = {...}', 'Makes a list of texts. Each text has the same room.',
             'char pets[3][5] = {\n    "cat", "dog", "fish"\n};', 'Multidimensional Arrays', after='printf("%s\\n", pets[2]);', shows='fish\n',
             note='The first number counts the texts. The second number is the room for each text, with its zero byte.', code=r'char \w+\s*\[\w*\]\s*\[', words='array several strings 2d array two-dimensional table rows'),
    language('text', TEXT, 'char name[] = "text"', 'Makes an array that holds a text, with a zero byte at its end.',
             'char name[] = "Ada";', 'Strings', note='This array has 4 places: three letters and the zero byte.',
             after='printf("%d\\n", (int)sizeof name);', shows='4\n', code=r'\bchar \w+\[', words='string array'),

    language('int', KEEP, 'int name = number', 'Makes a variable for a whole number.', 'int count = 7;', 'Integer Types',
             after='printf("%d\\n", count);', shows='7\n', code=r'\bint \w+(?: =|;|,|\[)', words='variable integer'),
    language('unsigned', KEEP, 'unsigned int name = number', 'Makes a variable for a whole number that is never below 0.',
             'unsigned int parts = 7;', 'Signed and Unsigned Types', after='printf("%u\\n", parts);', shows='7\n', code=r'\bunsigned int\b', words='variable'),
    language('long-long', KEEP, 'long long name = number', 'Makes a variable for a whole number that may be too large for an int.',
             'long long people = 8000000000;', 'Integer Types', after='printf("%lld\\n", people);', shows='8000000000\n',
             note='To calculate with large numbers, one of the numbers must be a long long too.', code=r'\blong long\b', words='variable large big overflow'),
    language('unsigned-char', KEEP, 'unsigned char name = number', 'Makes a small variable for a whole number from 0 to 255.',
             'unsigned char light = 200;', 'Integer Types', after='printf("%d\\n", light);', shows='200\n', code=r'\bunsigned char\b', words='variable byte small'),
    {'id': 'fixed-width', 'group': KEEP, 'name': 'uint8_t, uint16_t, uint32_t, uint64_t', 'what': 'Unsigned whole numbers of exactly 8, 16, 32 or 64 bits.',
     'example': 'uint32_t n = 0x12345678;', 'note': 'A uint8_t is one byte, and a uint32_t is four bytes.', 'after': 'printf("%x\\n", n);', 'shows': '12345678\n',
     'head': 'stdint.h', 'code': r'\buint(?:8|16|32|64)_t\b', 'manual': 'Linux', 'words': 'byte bits exact size stdint'},
    {'id': 'size_t', 'group': KEEP, 'name': 'size_t', 'what': 'The type of a size: a whole number that is never below 0. sizeof and strlen hand it back.',
     'example': 'size_t size = sizeof(int);', 'note': 'It comes with stdio.h, and some other headers. In printf, show it with %zu.', 'after': 'printf("%zu\\n", size);', 'shows': '4\n',
     'code': r'\bsize_t\b', 'manual': 'Linux', 'words': 'size length unsigned'},
    language('double', KEEP, 'double name = number', 'Makes a variable for a number with a fraction.', 'double distance = 2.5;',
             'Floating-Point Data Types', after='printf("%.1f\\n", distance);', shows='2.5\n', code=r'\bdouble\b', words='variable decimal point'),
    language('char', KEEP, "char name = 'A'", 'Makes a variable for one character.', "char letter = 'A';", 'Character Constants',
             note='One character stands between single quotation marks.', after='printf("%c\\n", letter);', shows='A\n', code=r'\bchar \w+ =', words='variable letter'),
    language('bool', KEEP, 'bool name = true', 'Makes a variable that is true or false.', 'bool ready = true;', 'Boolean Type',
             note='As a number, true is 1 and false is 0.', after='printf("%d\\n", ready);', shows='1\n', head='stdbool.h', code=r'\bbool\b', words='variable yes no true false'),
    language('array', KEEP, 'int name[] = {values}', 'Makes an array: several values of one type, one after the other.',
             'int prices[] = {3, 5, 8};', 'Arrays', note='The first value is prices[0], and the last one is prices[2].',
             after='printf("%d\\n", prices[2]);', shows='8\n', code=r'\b(?:int|double) \w+\[\w*\]', words='list index'),
    language('struct', KEEP, 'struct name { members };', 'Describes a record: several values that belong together, each with a type and a name.', 'struct walk {\n    int steps;\n    double km;\n};', 'Structures',
             note='The semicolon after the last brace belongs to it.', top=True, after='struct walk a = {4000, 3.2};\nprintf("%d\\n", a.steps);', shows='4000\n', code=r'\bstruct \w+ \{', words='record group members type'),
    language('dot', KEEP, 'name.member', 'Leads to one member of a record.', 'a.steps = 4500;', 'Referencing Fields', note='Two records can be copied with one equals sign, but not compared with two.',
             before='struct walk {\n    int steps;\n    double km;\n};\nstruct walk a = {4000, 3.2};', after='printf("%d\\n", a.steps);', shows='4500\n', code=r'(?<!["<])\b(?!main\.c)[a-z]\w*(?:\[\w+\])?\.(?!h\b)[a-z]\w*', words='struct record member'),
    language('enum', KEEP, 'enum name { names };', 'Gives names to the numbers 0, 1, 2 and so on.', 'enum kind { WALK, RUN, REST };', 'Enumeration Types', after='enum kind k = RUN;\nprintf("%d\\n", k);', shows='1\n', code=r'\benum \w+ \{', words='names kinds constants'),
    language('union', KEEP, 'union { members };', 'Its members share one place in memory, so only one of them can be there at a time.', 'union cell {\n    int number;\n    char text[8];\n};', 'Unions',
             note='The program has to remember which member is there.', top=True, after='union cell c;\nc.number = 7;\nprintf("%d\\n", c.number);', shows='7\n', code=r'\bunion\b', words='share memory either'),
    language('const', KEEP, 'const', 'Short for constant. The program may not change the value by this name.', 'const int limit = 100;', 'const',
             after='printf("%d\\n", limit);', shows='100\n', code=r'\bconst\b', words='fixed read only'),
    language('zero-fill', KEEP, 'int name[6] = {0};', 'Makes an array with 0 in every place.', 'int counts[6] = {0};', 'Arrays',
             after='printf("%d\\n", counts[5]);', shows='0\n', code=r'= \{+0\}', words='initialize start empty array'),
    language('assign', KEEP, 'name = value', 'Stores a new value in a variable. The old value is gone.', 'total = total + 5;', 'Simple Assignment',
             note='The program works out the right side first.', before='int total = 7;', after='printf("%d\\n", total);', shows='12\n',
             code=r'(?m)^\s*\w+(?:\[\w+\])? = ', words='change store'),

    language('plus-minus', COUNT, 'a + b, a - b, a * b', 'Adds, takes away or multiplies two numbers.', 'int total = 7 * 3 + 1;', 'Arithmetic',
             after='printf("%d\\n", total);', shows='22\n', code=r'[\w)\]] [-+*] [\w(]', words='plus minus times add subtract multiply'),
    language('divide', COUNT, 'a / b', 'Divides a by b. For two whole numbers, the fraction is left out.', 'int each = 17 / 5;', 'Division and Remainder',
             after='printf("%d\\n", each);', shows='3\n', code=r'[\w)] / [\w(]', words='division'),
    language('remainder', COUNT, 'a % b', 'Gives what is left after a division, the remainder.', 'int left = 17 % 5;', 'Division and Remainder',
             after='printf("%d\\n", left);', shows='2\n', code=r'[\w)] % [\w(]', words='modulo rest'),
    language('cast', COUNT, '(double) value', 'Hands back the value as a double, so a division keeps its fraction.', 'double each = (double)17 / 5;',
             'Explicit Type Conversion', after='printf("%.1f\\n", each);', shows='3.4\n', code=r'\((?:double|int)\) ?\w', words='cast convert type'),
    language('increment', COUNT, 'name++', 'Adds 1 to the variable.', 'count++;', 'Increment/Decrement', before='int count = 7;',
             after='printf("%d\\n", count);', shows='8\n', code=r'\w\+\+', words='plus one count'),
    language('decrement', COUNT, 'name--', 'Takes 1 away from the variable.', 'count--;', 'Increment/Decrement', before='int count = 7;',
             after='printf("%d\\n", count);', shows='6\n', code=r'\w--', words='minus one count down'),
    language('add-to', COUNT, 'name += value', 'Adds the value to the variable.', 'total += 5;', 'Modifying Assignment', note='It is a short form of total = total + 5.',
             before='int total = 7;', after='printf("%d\\n", total);', shows='12\n', code=r'\+=', words='plus sum'),
    language('hex', COUNT, '0x1f', 'Writes a whole number in hexadecimal, with the digits 0 to 9 and a to f.', 'int light = 0xff;', 'Integer Constants',
             note='Each hex digit stands for four bits. A number without 0x in front is decimal.', after='printf("%d\\n", light);', shows='255\n', code=r'\b0x[0-9a-fA-F]+', words='hexadecimal base 16 digits'),
    language('shift', COUNT, 'a << n, a >> n', 'Moves the bits of a by n places to the left, or to the right.', 'unsigned int bit = 1u << 3;', 'Shift Operations',
             note='Move the bits of unsigned numbers, and by fewer places than the number has bits.', after='printf("%u\\n", bit);', shows='8\n', code=r'<<|>>', words='bits shift left right move'),
    language('bit-and', COUNT, 'a & mask', 'Keeps a bit 1 only where it is 1 in both numbers. It tests a bit.', 'if (days & (1u << 2)) {\n    printf("Open\\n");\n}', 'Bitwise Operations',
             note='The result is 0 if the bit is 0. Do not mix it up with &&.', before='unsigned int days = 0x1f;', shows='Open\n', code=r'[\w)] &=? [\w(~]', words='bits mask test and'),
    language('bit-or', COUNT, 'a | mask', 'Makes a bit 1 where it is 1 in one of the numbers. It sets a bit.', 'days = days | (1u << 5);', 'Bitwise Operations',
             note='A bit that is 1 already stays 1. The short form is days |= mask.', before='unsigned int days = 0x1f;', after='printf("%x\\n", days);', shows='3f\n', code=r'[\w)] \|=? [\w(]', words='bits mask set or'),
    language('bit-not', COUNT, '~mask', 'Flips every bit: each 0 becomes 1, and each 1 becomes 0. With & it clears a bit.', 'days = days & ~(1u << 2);', 'Bitwise Operations',
             before='unsigned int days = 0x1f;', after='printf("%x\\n", days);', shows='1b\n', code=r'(?<![~\w])~[\w(]', words='bits mask clear flip not'),
    language('bit-xor', COUNT, 'a ^ mask', 'Makes a bit 1 where it is 1 in exactly one of the numbers. It flips a bit.', 'days = days ^ (1u << 2);', 'Bitwise Operations',
             before='unsigned int days = 0x1f;', after='printf("%x\\n", days);', shows='1b\n', code=r'[\w)] \^=? [\w(]', words='bits mask flip toggle xor'),
    language('limits', COUNT, 'INT_MAX, INT_MIN, UINT_MAX', 'The largest and smallest numbers that an int can hold, and the largest unsigned int.', 'printf("%d\\n", INT_MAX);',
             'Maximum and Minimum Values', shows='2147483647\n', head='limits.h', code=r'\bU?INT_M(?:AX|IN)\b', words='largest smallest maximum minimum'),

    language('if', CHOOSE, 'if (condition) { … }', 'Runs the lines between the braces only if the condition is true.', 'if (age >= 18) {\n    printf("Adult\\n");\n}',
             'if Statement', before='int age = 20;', shows='Adult\n', code=r'\bif\b', words='condition decide'),
    language('else', CHOOSE, 'else { … }', 'Runs its lines if the condition of the if is false.', 'if (age >= 18) {\n    printf("Adult\\n");\n} else {\n    printf("Child\\n");\n}',
             'if-else Statement', before='int age = 9;', shows='Child\n', code=r'\belse\b', words='otherwise decide'),
    language('else-if', CHOOSE, 'else if (condition) { … }', 'Tests a second condition, but only if the first one is false.', 'if (age < 13) {\n    printf("Child\\n");\n} else if (age < 20) {\n    printf("Teenager\\n");\n} else {\n    printf("Adult\\n");\n}',
             'if-else Statement', before='int age = 15;', shows='Teenager\n', code=r'\belse if\b', words='otherwise decide chain'),
    language('conditional', CHOOSE, 'condition ? a : b', 'Gives a if the condition is true, and b if it is false.', 'int larger = x > y ? x : y;', 'Conditional Expression',
             before='int x = 3;\nint y = 5;', after='printf("%d\\n", larger);', shows='5\n', code=r' \? .* : ', words='question mark choose'),
    language('compare', CHOOSE, 'a == b, a != b', 'Asks if two numbers are the same, or if they differ.', 'if (left == 0) {\n    printf("None left\\n");\n}', 'Numeric Comparisons',
             note='Two equals signs compare. One equals sign stores a value.', before='int left = 0;', shows='None left\n', code=r'[=!]=', words='equal same differ'),
    language('order', CHOOSE, 'a < b, a <= b', 'Asks which number is smaller. The sign <= is also true when the two are the same.', 'if (price <= 20) {\n    printf("Cheap\\n");\n}',
             'Numeric Comparisons', before='int price = 20;', shows='Cheap\n', code=r'\w (?:<|>|<=|>=) [\w-]', words='> >= less greater smaller larger'),
    language('and', CHOOSE, 'a && b', 'True if both conditions are true.', 'if (age >= 13 && age <= 19) {\n    printf("Teenager\\n");\n}', 'Logical Operators',
             before='int age = 15;', shows='Teenager\n', code=r'&&', words='both logical'),
    language('or', CHOOSE, 'a || b', 'True if one of the conditions is true, or both.', 'if (day == 6 || day == 7) {\n    printf("Weekend\\n");\n}', 'Logical Operators',
             before='int day = 7;', shows='Weekend\n', code=r'\|\|', words='either logical'),
    language('switch', CHOOSE, 'switch (value) { … }', 'Jumps to the case with this value, or to default if there is none.', 'switch (day) {\n    case 6:\n        printf("Saturday\\n");\n        break;\n    default:\n        printf("Another day\\n");\n}', 'switch Statement',
             note='The program goes on into the next case unless break ends the switch.', before='int day = 6;', shows='Saturday\n', code=r'\bswitch\b', words='case default choose'),

    language('while', REPEAT, 'while (condition) { … }', 'Repeats its lines as long as the condition is true.', 'while (left > 0) {\n    left = left - 1;\n    printf("%d left\\n", left);\n}', 'while Statement',
             note='The program tests the condition before each pass.', before='int left = 2;', shows='1 left\n0 left\n', code=r'\bwhile\b', words='loop again'),
    language('for', REPEAT, 'for (start; condition; step) { … }', 'Repeats its lines and keeps count in one line.', 'for (int i = 1; i <= 3; i++) {\n    printf("%d\\n", i);\n}', 'for Statement',
             shows='1\n2\n3\n', code=r'\bfor\b', words='loop again count'),
    language('break', REPEAT, 'break', 'Leaves the loop or the switch at once.', 'if (i == 3) {\n    break;\n}', 'break Statement', before='int i = 0;\nwhile (i < 9) {\n    i++;',
             after='}\nprintf("%d\\n", i);', shows='3\n', code=r'\bbreak\s*;', words='loop stop'),

    language('function', OWN, 'int name(int n) { … }', 'Makes a function of your own. It gets values as parameters and can hand back one value.', 'int twice(int n) {\n    return 2 * n;\n}',
             'Function Definitions', top=True, after='printf("%d\\n", twice(4));', shows='8\n', code=r'(?m)^(?:int|void|double|bool) (?!main)\w+\(', words='define parameter call'),
    language('return', OWN, 'return value', 'Ends the function and hands the value back to the call.', 'return 0;', 'return Statement', note='In main, return 0 says that all went well.',
             last=True, shows='', code=r'\breturn\b', words='result end'),
    language('void', OWN, 'void', 'Says that a function hands back nothing, or has no parameters.', 'void greet(void) {\n    printf("Hello\\n");\n}', 'The Void Type',
             top=True, after='greet();', shows='Hello\n', code=r'\bvoid \w+\(', words='nothing empty'),
    language('comment', OWN, '// note', 'A comment: a note for people. The compiler ignores it.', '// Count the apples.', 'Comments',
             note='It runs from the two slashes to the end of the line.', after='printf("Hello\\n");', shows='Hello\n', code=r'//', words='comment slash explain'),
    function('assert', OWN, 'assert(condition)', 'Checks a condition. If the condition is false, the program stops and names the line.', 'assert(2 + 2 == 4);',
             note='If the condition is true, nothing happens.', shows='', head='assert.h', words='test check'),

    language('address', ADDRESS, '&name', 'Gives the address of a variable, its place in memory.', 'int *p = &price;', 'Address of Data',
             before='int price = 20;', after='printf("%d\\n", *p);', shows='20\n', code=r'&\w', words='ampersand place'),
    language('pointer', ADDRESS, 'int *p', 'Makes a pointer, a variable that holds the address of an int.', 'int *p = &price;', 'Pointer Declarations',
             before='int price = 20;', after='printf("%d\\n", *p);', shows='20\n', code=r'\b(?:int|char|double) \*\w', words='variable star'),
    language('follow', ADDRESS, '*p', 'Leads to the variable whose address is in p, to read the variable or to change it.', '*p = 25;', 'Pointer Dereference',
             before='int price = 20;\nint *p = &price;', after='printf("%d\\n", price);', shows='25\n', code=r'(?<!int )(?<!char )(?<!double )\*\w', words='star dereference'),
    language('arrow', ADDRESS, 'p->member', 'Leads to a member of the record whose address is in p.', 'p->steps = 4500;', 'Referencing Fields', note='It is a short form of (*p).member.',
             before='struct walk {\n    int steps;\n    double km;\n};\nstruct walk a = {4000, 3.2};\nstruct walk *p = &a;', after='printf("%d\\n", a.steps);', shows='4500\n', code=r'->', words='struct record member pointer'),
    language('null', ADDRESS, 'NULL', 'The address that leads nowhere.', 'if (p == NULL) {\n    printf("Not found\\n");\n}', 'Null Pointers',
             note='Test for NULL before you write a star in front of the pointer.', before='int *p = NULL;', shows='Not found\n', code=r'\bNULL\b', words='nothing zero'),
    language('sizeof', ADDRESS, 'sizeof a', 'Gives the number of bytes that a variable or a type takes.', 'size_t size = 3 * sizeof(int);', 'Type Size',
             note='For a pointer it gives the size of the address, and not of the memory behind it.', after='printf("%zu\\n", size);', shows='12\n', code=r'\bsizeof\b', words='bytes size_t'),
    function('malloc', ADDRESS, 'malloc(bytes)', 'Short for memory allocation. Asks for memory and hands back its address.', 'int *a = malloc(3 * sizeof(int));',
             note='The result is NULL if there is no room. The memory is not set to 0.', after='if (a != NULL) {\n    a[0] = 7;\n    printf("%d\\n", a[0]);\n    free(a);\n}', shows='7\n', head='stdlib.h', words='memory heap ask'),
    function('realloc', ADDRESS, 'realloc(p, bytes)', 'Short for reallocate. Makes the memory larger or smaller and hands back its new address.', 'int *b = realloc(a, 8 * sizeof(int));',
             page='malloc', note='The values stay. If there is no room, the result is NULL, and the old memory is still there.', before='int *a = malloc(2 * sizeof(int));\nif (a == NULL) {\n    return 1;\n}\na[0] = 7;',
             after='if (b != NULL) {\n    printf("%d\\n", b[0]);\n    free(b);\n}', shows='7\n', head='stdlib.h', words='memory heap grow larger'),
    function('free', ADDRESS, 'free(p)', 'Gives memory from malloc back.', 'free(a);', page='malloc', note='Do this once for each piece of memory, and do not use the memory afterwards.',
             before='int *a = malloc(3 * sizeof(int));', shows='', head='stdlib.h', words='memory heap release'),
    language('function-pointer', ADDRESS, 'type (*name)(parameters)', 'Makes a pointer to a function. Read it from the name outwards: a pointer, to a function with these parameters, that hands back this type.',
             'size_t (*count)(const char *) = strlen;', 'Function Pointers', note='The name of a function without parentheses gives its address. A call through the pointer runs that function.',
             after='printf("%zu\\n", count("pear"));', shows='4\n', head='string.h', code=r'\(\*\w+(?:\[\])?\)\s*\(', words='function pointer table call'),
    language('void-pointer', ADDRESS, 'void *p', 'Makes a pointer that holds an address without a type, like the address that malloc hands back.', 'void *p = &n;', 'Void Pointers',
             note='Store it in a pointer with a type before you read through it.', before='int n = 65;', after='int *q = p;\nprintf("%d\\n", *q);', shows='65\n', code=r'\bvoid \*', words='any type generic'),
    language('pointer-pointer', ADDRESS, 'char **p', 'Makes a pointer to a pointer. A function that gets it can change the pointer of its caller.', '*pp = "pear";', 'Pointer Declarations',
             before='char *fruit = "apple";\nchar **pp = &fruit;', after='printf("%s\\n", fruit);', shows='pear\n', code=r'\*\*\w', words='two stars double pointer'),
    function('qsort', ADDRESS, 'qsort(array, count, size, compare)', 'Sorts an array in the order that your function compare gives. The function gets the addresses of two values.',
             'int order(const void *a,\n          const void *b) {\n    const int *x = a;\n    const int *y = b;\n    return *x - *y;\n}', top=True,
             note='A result below 0 puts the value at a first. A result above 0 puts the value at b first.', after='int n[] = {3, 1, 2};\nqsort(n, 3, sizeof n[0], order);\nprintf("%d\\n", n[0]);', shows='1\n', head='stdlib.h', words='sort order compare'),

    function('bsearch', ADDRESS, 'bsearch(&key, array, count, size, compare)', 'Finds a value that is the same as key in a sorted array. Hands back its address, or NULL.',
             'int *p = bsearch(&key, n, 4,\n        sizeof n[0], order);',
             note='The array must be sorted in the order of compare, as qsort sorts it. compare gets the address of key first.',
             program='#include <stdio.h>\n#include <stdlib.h>\n\nint order(const void *a,\n          const void *b) {\n    const int *x = a;\n    const int *y = b;\n    return *x - *y;\n}\n\nint main(void) {\n    int n[] = {2, 5, 9, 14};\n    int key = 9;\n    int *p = bsearch(&key, n, 4,\n        sizeof n[0], order);\n    if (p != NULL) {\n        printf("%d\\n", *p);\n    }\n    return 0;\n}\n',
             shows='9\n', head='stdlib.h', words='search find binary sorted lookup key'),

    language('include', TOP, '#include <name.h>', 'Tells the compiler about functions that are ready to use.', '#include <stdio.h>', 'include Syntax',
             top=True, after='printf("Hello\\n");', shows='Hello\n', code=r'#include',
             note='stdio.h has printf, scanf, fgets, snprintf and the functions for files. Each other function here names its own file.', words='header library'),
    language('define', TOP, '#define NAME value', 'Makes NAME stand for the value in the lines below it.', '#define N 8', 'Object-like Macros',
             top=True, after='printf("%d\\n", N);', shows='8\n', code=r'#define \w+ \S', words='constant macro name'),
    language('main', TOP, 'int main(void) { … }', 'The program starts at the first line of this function.', 'int main(void) {\n    return 0;\n}', 'The main Function',
             whole=True, shows='', code=r'\bmain\b', words='start begin'),
    function('fopen', FILES, 'fopen(name, way)', 'Opens a file and hands back a FILE pointer that leads to it.',
             'FILE *f = fopen("notes.txt", "w");', note='"r" reads, "w" makes the file new and empty, and "a" adds at its end. '
             'Add b for bytes, as in "rb". The result is NULL if the file cannot be opened.',
             after='if (f == NULL) {\n    return 1;\n}\nfprintf(f, "Hi\\n");\nfclose(f);\nprintf("Saved\\n");', shows='Saved\n', words='file open read write append FILE'),
    function('fprintf', FILES, 'fprintf(file, text, values)', 'Works like printf, but writes into the file that its first value leads to.',
             'fprintf(f, "%d points\\n", 12);', page='printf', before='FILE *f = fopen("pts.txt", "w");\nif (f == NULL) {\n    return 1;\n}',
             after='fclose(f);\nprintf("Written\\n");', shows='Written\n', words='file write print text'),
    function('fclose', FILES, 'fclose(file)', 'Closes a file. It writes what the program kept back, and ends the work with the file.',
             'fclose(f);', before='FILE *f = fopen("pts.txt", "w");\nif (f == NULL) {\n    return 1;\n}\nfprintf(f, "12\\n");',
             after='printf("Closed\\n");', shows='Closed\n', words='file close end'),
    function('fwrite', FILES, 'fwrite(array, size, count, file)', 'Writes bytes into a file as they are: count pieces of size bytes each.',
             'fwrite(b, 1, 4, f);', page='fread', note='Open the file with "wb". The call hands back how many pieces it wrote.',
             needs='The function is in stdio.h. uint8_t in the example needs #include <stdint.h>.', head='stdint.h',
             before='uint8_t b[4] = {1, 2, 3, 4};\nFILE *f = fopen("b.bin", "wb");\nif (f == NULL) {\n    return 1;\n}',
             after='fclose(f);\nprintf("4 bytes\\n");', shows='4 bytes\n', words='file write bytes binary'),
    function('fread', FILES, 'fread(array, size, count, file)', 'Reads bytes from a file into an array, and hands back how many pieces it read.',
             'size_t got = fread(b, 1, 4, f);', note='Open the file with "rb". Fewer pieces than you asked for means that the file ended.',
             needs='The function is in stdio.h. uint8_t in the example needs #include <stdint.h>.', head='stdint.h',
             before='uint8_t b[4];\nFILE *f = fopen("main.c", "rb");\nif (f == NULL) {\n    return 1;\n}',
             after='fclose(f);\nprintf("%zu\\n", got);', shows='4\n', words='file read bytes binary end'),
    function('rename', FILES, 'rename(old, new)', 'Gives a file another name. A file that already has the new name is replaced by it.',
             'int r = rename("a.new", "a.txt");', note='The result is 0 when it worked. When it is -1, both files are as they were.',
             docs='https://man7.org/linux/man-pages/man2/rename.2.html',
             before='FILE *f = fopen("a.new", "w");\nif (f == NULL) {\n    return 1;\n}\nfclose(f);',
             after='printf("%d\\n", r);', shows='0\n', words='file name move replace'),
    function('remove', FILES, 'remove(name)', 'Deletes a file.',
             'int r = remove("a.txt");', note='The result is 0 when it removed the file, and -1 when it could not.',
             before='FILE *f = fopen("a.txt", "w");\nif (f == NULL) {\n    return 1;\n}\nfclose(f);',
             after='printf("%d\\n", r);', shows='0\n', words='file delete'),
    language('declaration', OWN, 'int name(int n);', 'A declaration: the first line of a function, with a semicolon in place of its body.',
             'int twice(int n);', 'Function Declarations', note='It lets a file call a function that another file defines. A header holds the declarations that the files share.',
             top=True, after='printf("%d\\n", twice(21));', last=True, extra='int twice(int n) {\n    return n * 2;\n}', shows='42\n',
             # The parameters have names, so the line int *rule(int, int); of lesson 11.1 does not count.
             code=r'(?m)^(?:\w+ )+\**\w+\((?:void|[^()]*[\w\]] \**\w+(?:\[\w*\])?)\);$', words='prototype header declare'),
    language('static', OWN, 'static', 'In front of a function, or of a variable outside every function: only its own file can use it.',
             'static int part(int price) {\n    return price / 5;\n}', 'Static Functions', note='Another file may then have a function or a variable with the same name. '
             'A variable outside every function lasts for the whole run.', top=True, after='printf("%d\\n", part(100));', last=True, shows='20\n',
             code=r'\bstatic\b', words='file private hide keep'),
    language('extern', OWN, 'extern int name;', 'Says that a variable is defined somewhere else, usually in another file of the program.', 'extern int count;', 'Extern Declarations',
             top=True, after='printf("%d\\n", count);', last=True, extra='int count = 3;', shows='3\n', code=r'\bextern\b', words='share files variable'),
    language('include-file', TOP, '#include "name.h"', 'Puts the lines of a header of your own program in this place, before GCC compiles the file.',
             '#include "twice.h"', 'Header Files', note='Quotation marks name a file in the folder of the program. Angle brackets name a header that comes with C.',
             program='#file main.c\n#include <stdio.h>\n#include "twice.h"\n\nint main(void) {\n    printf("%d\\n", twice(21));\n    return 0;\n}\n'
                     '#file twice.h\nint twice(int n);\n#file twice.c\n#include "twice.h"\n\nint twice(int n) {\n    return n * 2;\n}\n',
             shows='42\n', code=r'#include "', words='header file own several'),
    language('include-guard', TOP, '#ifndef NAME_H … #endif', 'An include guard. The lines of a header count only once, also when the header comes in twice.',
             '#ifndef POINT_H\n#define POINT_H\n\nstruct point {\n    int x;\n    int y;\n};\n\n#endif', 'Header Files',
             note='The define line makes the name known. The ifndef line keeps the lines up to #endif only while the name is not known.',
             top=True, before='struct point p = {3, 4};', after='printf("%d\\n", p.x + p.y);', last=True, shows='7\n', code=r'#ifndef\b', words='header twice once define'),
    {'id': 'linker', 'group': BUILD, 'name': 'undefined reference to `name\'', 'what': 'A message of the linker: a file calls the function name, and no file defines it.',
     'example': "undefined reference to `area'", 'note': 'It names no line. Look for the definition, and its spelling. Two definitions of one name give multiple definition.',
     'code': r'undefined reference|multiple definition',
     'faulty': '#include <stdio.h>\n\nint area(int w, int h);\n\nint main(void) {\n    printf("%d\\n", area(3, 4));\n    return 0;\n}\n',
     'manual': 'GCC', 'docs': 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/Link-Options.html', 'words': 'gcc ld link linker fault mistake build'},
    command('gdb-break', 'break line', 'Sets a breakpoint: GDB stops the program before that line runs.', 'break 5', 'Set-Breaks',
            ['break 3', 'run'], 'Breakpoint 1, twice (n=4)', note='With the name of a function in place of a line, GDB stops at its first line.', words='breakpoint stop line debugger'),
    command('gdb-run', 'run', 'Starts the program in GDB. It runs until a breakpoint, a crash or its end.', 'run', 'Starting',
            ['run'], 'exited normally', words='start debugger'),
    command('gdb-print', 'print name', 'Shows the value of a variable, or of a calculation, at this moment.', 'print points', 'Data',
            ['break 4', 'run', 'print m'], '$1 = 8', note='$1 is the name of the first value that GDB showed.', words='show value variable debugger'),
    command('gdb-next', 'next', 'Runs the line that GDB shows, with every call in it, and stops at the next line.', 'next', 'Continuing-and-Stepping',
            ['break main', 'run', 'next'], 'printf(', note='An empty line repeats the last command.', words='line step over debugger'),
    command('gdb-step', 'step', 'Runs the line that GDB shows, but goes into a function of your program that it calls.', 'step', 'Continuing-and-Stepping',
            ['break main', 'run', 'step'], 'twice (n=4)', words='line step into function debugger'),
    command('gdb-backtrace', 'backtrace', 'Lists the calls that are still open, the newest first, each with its line.', 'backtrace', 'Backtrace',
            ['break 3', 'run', 'backtrace'], 'in main ()', note='#0 is where the program stopped, and #1 is the call that led there.', words='crash calls stack where debugger'),
    command('gdb-up', 'up, down', 'Moves to the function that called this one, or back down, so that print shows its variables.', 'up', 'Selection',
            ['break 3', 'run', 'up', 'print a'], '#1 ', words='caller frame debugger'),
    command('gdb-watch', 'watch name', 'Stops the program each time the value of the variable changes, and shows the old and the new value.', 'watch p.score', 'Set-Watchpoints',
            ['break 7', 'run', 'watch a', 'continue'], 'New value = 8', note='GDB stops right after the change, and shows the line that runs next.', words='change variable watchpoint debugger'),
    command('gdb-continue', 'continue', 'Runs the program on, to the next breakpoint, watch, crash or its end.', 'continue', 'Continuing-and-Stepping',
            ['break 3', 'run', 'continue'], 'exited normally', words='go on resume debugger'),
    command('gdb-quit', 'quit', 'Ends GDB, and the program with it.', 'quit', 'Quitting-GDB',
            ['quit'], '', words='end stop exit debugger'),
    command('gdb-help', 'help name', 'Shows what a command of GDB does.', 'help backtrace', 'Help',
            ['help backtrace'], 'Print backtrace', words='manual explain debugger'),
    {'id': 'messages', 'group': BUILD, 'name': 'file:line:column: error: message', 'what': 'Says where the compiler could not go on, and why. Look at that line first, and then at the line above.',
     'example': "main.c:5:20: error: expected ';' before 'return'", 'note': 'An error stops the build. After a warning the program still runs.', 'code': r'\b(?:error|warning):',
     'faulty': '#include <stdio.h>\n\nint main(void) {\n    int apples = 3;\n    printf("red\\n")\n    return apples;\n}\n',
     'manual': 'GCC', 'docs': 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/Warnings-and-Errors.html', 'words': 'gcc fault mistake warning build'},

    gpu('gpu-kernel', '__global__ void name(...)', 'Makes a kernel: a function that the CPU starts, and that many threads of the GPU run.',
        '__global__ void set(int *p) {\n    *p = 7;\n}', r'__global__', '__global__ void set(int *p) {\n    *p = 7;\n}', 'set<<<1, 1>>>(gpu);', '7\n',
        note='A kernel hands back nothing. It works on GPU memory, and its parameters come from the launch.', words='kernel function device'),
    gpu('gpu-launch', 'name<<<blocks, threads>>>(...)', 'Starts a kernel. The first number counts the blocks, and the second one the threads of each block.',
        'mark<<<2, 3>>>(gpu);', r'<<<', '__global__ void mark(int *a) {\n    a[blockIdx.x * 3 + threadIdx.x] = 6;\n}', 'mark<<<2, 3>>>(gpu);', '6\n',
        note='This launch starts 2 times 3 threads. A block has at most 1,024 threads.', words='start run launch blocks threads grid'),
    gpu('gpu-index', 'threadIdx.x, blockIdx.x, blockDim.x', 'In a kernel: the number of this thread in its block, the number of its block, and the threads of a block.',
        'int i = blockIdx.x * blockDim.x\n    + threadIdx.x;', r'\b(?:threadIdx|blockIdx|blockDim)\b', '__global__ void fill(int *a) {\n    int i = blockIdx.x * blockDim.x\n        + threadIdx.x;\n    a[i] = 5;\n}', 'fill<<<3, 2>>>(gpu);', '5\n',
        note='The numbers of threads and blocks start at 0. The sum gives each thread of the launch its own number.', words='thread number block index'),
    gpu('cudaMalloc', 'cudaMalloc(&pointer, bytes)', 'Asks for GPU memory, and stores its address in the pointer.', 'cudaMalloc(&gpu, sizeof a);', r'\bcudaMalloc\b', '', '', '0\n',
        note='The CPU cannot read or write at this address. Only a kernel and cudaMemcpy can.', words='memory device allocate'),
    gpu('cudaMemcpy', 'cudaMemcpy(to, from, bytes, direction)', 'Copies bytes between CPU memory and GPU memory. It waits until the kernels before it are done.',
        'cudaMemcpy(a, gpu, sizeof a,\n    cudaMemcpyDeviceToHost);', r'\bcudaMemcpy\b', '', '', '0\n',
        note='The direction is cudaMemcpyHostToDevice, to the GPU, or cudaMemcpyDeviceToHost, back to the CPU.', words='copy host device direction'),
    gpu('cudaFree', 'cudaFree(pointer)', 'Gives GPU memory back.', 'cudaFree(gpu);', r'\bcudaFree\b', '', '', '0\n', note='Copy the results back first.', words='release memory device'),
    gpu('cudaGetLastError', 'cudaGetLastError()', 'Says whether the last calls for the GPU went well. If they did, it hands back cudaSuccess.',
        'if (cudaGetLastError()\n    != cudaSuccess) {\n    return 1;\n}', r'\bcudaGetLastError\b', '', '', '0\n', note='A kernel hands back no value itself. On a real GPU, ask after a call that waits for the kernel, such as cudaMemcpy.', words='error check launch failure'),

    simd('_mm_loadu_si128', '_mm_loadu_si128(address)', 'Copies 16 bytes from memory into a value with lanes. Any address will do.', '__m128i z = _mm_loadu_si128(\n    (__m128i *)a);', ('int', '%d'), '1 2 3 4\n',
         note='The 16 bytes must all belong to your array.', words='load simd lanes read'),
    simd('_mm_storeu_si128', '_mm_storeu_si128(address, value)', 'Copies the 16 bytes of a value with lanes into memory.', '_mm_storeu_si128(\n    (__m128i *)b, x);', ('int', '%d'), '1 2 3 4\n', store='',
         words='store simd lanes write'),
    simd('_mm_set1_epi32', '_mm_set1_epi32(number)', 'Puts the same int into all four lanes.', '__m128i z = _mm_set1_epi32(7);', ('int', '%d'), '7 7 7 7\n', words='fill same simd lanes'),
    simd('_mm_set1_epi8', '_mm_set1_epi8(number)', 'Puts the same number into all 16 lanes of 8 bits.', '__m128i z = _mm_set1_epi8(7);', ('unsigned char', '%d'), '7 7 7 7\n', words='fill same simd lanes bytes'),
    simd('_mm_setzero_si128', '_mm_setzero_si128()', 'A value with 0 in all lanes.', '__m128i z = _mm_setzero_si128();', ('int', '%d'), '0 0 0 0\n', words='zero clear start simd lanes'),
    simd('_mm_add_epi32', '_mm_add_epi32(x, y)', 'Adds four pairs of int values, lane by lane.', '__m128i z = _mm_add_epi32(x, y);', ('int', '%d'), '5 5 5 5\n',
         note='A sum that is too large for its lane starts again at the smallest number.', words='plus sum simd lanes'),
    simd('_mm_sub_epi32', '_mm_sub_epi32(x, y)', 'Subtracts four pairs of int values: each lane of x minus the lane of y.', '__m128i z = _mm_sub_epi32(x, y);', ('int', '%d'), '-3 -1 1 3\n', words='minus count mask simd lanes'),
    simd('_mm_add_epi8', '_mm_add_epi8(x, y)', 'Adds 16 pairs of bytes, lane by lane.', '__m128i z = _mm_add_epi8(x, x);', ('unsigned char', '%d'), '2 0 0 0\n',
         note='A lane holds 0 to 255. 200 plus 100 gives 44.', words='plus sum bytes simd lanes'),
    simd('_mm_max_epi32', '_mm_max_epi32(x, y)', 'Keeps the larger number of each pair, lane by lane.', '__m128i z = _mm_max_epi32(x, y);', ('int', '%d'), '4 3 3 4\n', head='smmintrin.h', target='sse4.1',
         note='Only for processors with SSE4.1.', words='largest highest maximum simd lanes'),
    simd('_mm_cmpgt_epi32', '_mm_cmpgt_epi32(x, y)', 'Asks for each lane whether x is greater than y. Yes is -1, and no is 0.', '__m128i z = _mm_cmpgt_epi32(x, y);', ('int', '%d'), '0 0 -1 -1\n', words='compare greater mask simd lanes'),
    simd('_mm_cmplt_epi32', '_mm_cmplt_epi32(x, y)', 'Asks for each lane whether x is less than y. Yes is -1, and no is 0.', '__m128i z = _mm_cmplt_epi32(x, y);', ('int', '%d'), '-1 -1 0 0\n', words='compare less mask simd lanes'),
    simd('_mm_cmpeq_epi32', '_mm_cmpeq_epi32(x, y)', 'Asks for each lane whether the two numbers are equal. Yes is -1, and no is 0.', '__m128i z = _mm_cmpeq_epi32(x,\n    _mm_set1_epi32(3));', ('int', '%d'), '0 0 -1 0\n', words='compare equal mask simd lanes'),
    simd('_mm_and_si128', '_mm_and_si128(x, y)', 'Works like & on all 128 bits. With a mask, it keeps the chosen lanes and makes the others 0.', '__m128i z = _mm_and_si128(x, y);', ('int', '%d'), '0 2 2 0\n', words='mask both bits simd lanes'),
    simd('_mm_or_si128', '_mm_or_si128(x, y)', 'Works like | on all 128 bits. It joins two masks: a lane that is in one of them stays.', '__m128i z = _mm_or_si128(x, y);', ('int', '%d'), '5 3 3 5\n', words='mask either bits simd lanes'),
    simd('_mm_xor_si128', '_mm_xor_si128(x, y)', 'Works like ^ on all 128 bits.', '__m128i z = _mm_xor_si128(x, y);', ('int', '%d'), '5 1 1 5\n', words='mix check bits simd lanes'),
    simd('_mm_movemask_ps', '_mm_movemask_ps(mask)', 'Makes one bit out of each of the four lanes. Lane 0 is worth 1, then 2, 4 and 8.', 'int bits = _mm_movemask_ps(\n    _mm_castsi128_ps(m));', ('int', '%d'), '12 0 0 0\n',
         before='__m128i m = _mm_cmpgt_epi32(x, y);', store='b[0] = bits;\nb[1] = b[2] = b[3] = 0;', note='0 means that no lane was chosen, and 15 means all four.', words='mask bits rows simd lanes'),
    simd('_mm_castsi128_ps', '_mm_castsi128_ps(value)', 'Gives 128 bits the type that _mm_movemask_ps wants. The bits stay the same.', '__m128 f = _mm_castsi128_ps(x);', ('int', '%d'), '1 2 3 4\n',
         store='_mm_storeu_ps((float *)b, f);', words='type mask simd lanes'),
    {'id': '__builtin_cpu_supports', 'group': SIMD, 'name': '__builtin_cpu_supports("name")', 'what': 'Asks the processor whether it has these instructions. 0 is no, and any other number is yes.',
     'example': 'if (__builtin_cpu_supports("sse2")) {\n    printf("yes\\n");\n}', 'code': r'__builtin_cpu_supports\b', 'manual': 'GCC', 'docs': 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/x86-Built-in-Functions.html',
     'note': 'Names are sse2, sse4.1, sse4.2, avx2 and more. It is part of GCC, and not of C.', 'shows': 'yes\n', 'words': 'processor cpu avx sse ask'},
    {'id': 'target', 'group': SIMD, 'name': '__attribute__((target("name")))', 'what': 'Lets one function use newer instructions. Call it only if the processor has them.',
     'example': '__attribute__((target("sse4.1")))\nint work(int n) {\n    return n + 1;\n}', 'code': r'__attribute__\(\(target\b', 'manual': 'GCC', 'docs': 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/x86-Function-Attributes.html',
     'note': 'It stands in the line above the function. It is part of GCC, and not of C.', 'top': True, 'after': 'printf("%d\\n", work(4));', 'last': True, 'shows': '5\n', 'words': 'processor sse avx newer'},
    language('compile-if', TOP, '#if defined(NAME) … #else … #endif', 'Keeps the first lines if NAME is defined, and else the others. The compiler skips the rest.',
             '#if defined(__x86_64__)\nchar *cpu = "Intel or AMD";\n#else\nchar *cpu = "another";\n#endif', 'Conditional Compilation',
             program='#include <stdio.h>\n#define FAST\n#if defined(FAST)\nchar *how = "fast";\n#else\nchar *how = "plain";\n#endif\nint main(void) {\n    printf("%s\\n", how);\n    return 0;\n}\n',
             shows='fast\n', note='#elif defined(NAME) adds one more choice in between.', code=r'(?m)^#(?:if|elif) ', words='processor arm choose build skip'),
    simd('_mm256_loadu_si256', '_mm256_loadu_si256(address)', 'Copies 32 bytes from memory into a value with eight int lanes.', '__m256i z = _mm256_loadu_si256(\n    (__m256i *)a);', ('int', '%d'), '1 2 3 4\n', head='immintrin.h', target='avx2',
         note='Only for processors with AVX.', words='load avx eight'),
    simd('_mm256_storeu_si256', '_mm256_storeu_si256(address, value)', 'Copies the 32 bytes of a value with eight int lanes into memory.', '_mm256_storeu_si256(\n    (__m256i *)b, x);', ('int', '%d'), '1 2 3 4\n', head='immintrin.h', target='avx2', store='',
         note='Only for processors with AVX.', words='store avx eight'),
    simd('_mm256_set1_epi32', '_mm256_set1_epi32(number)', 'Puts the same int into all eight lanes.', '__m256i z = _mm256_set1_epi32(7);', ('int', '%d'), '7 7 7 7\n', head='immintrin.h', target='avx2',
         note='Only for processors with AVX.', words='fill avx eight'),
    simd('_mm256_add_epi32', '_mm256_add_epi32(x, y)', 'Adds eight pairs of int values, lane by lane.', '__m256i z = _mm256_add_epi32(x, y);', ('int', '%d'), '5 5 5 5\n', head='immintrin.h', target='avx2',
         note='Only for processors with AVX2.', words='plus sum avx eight'),
    neon('vld1q_s32', 'vld1q_s32(address)', 'Loads four int values into the lanes of an int32x4_t.', 'int32x4_t x = vld1q_s32(a);'),
    neon('vaddq_s32', 'vaddq_s32(x, y)', 'Adds four pairs of int values, lane by lane.', 'x = vaddq_s32(x, y);'),
    neon('vst1q_s32', 'vst1q_s32(address, value)', 'Stores the four lanes in memory.', 'vst1q_s32(a, x);'),
    bits('_pdep_u32', '_pdep_u32(x, mask)', 'Spreads bits: gives the lowest bits of x, in order, to the places where the mask has a 1.', 'unsigned int y =\n    _pdep_u32(0x79, 0x0f0f);', '709\n', 'bmi2',
         note='Only for processors with BMI2.', words='pdep spread unpack deposit bmi2'),
    bits('_pdep_u64', '_pdep_u64(x, mask)', 'The same as _pdep_u32, for numbers of 64 bits.', 'unsigned long y =\n    _pdep_u64(0x79, 0x0f0f);', '709\n', 'bmi2', sign='%lx',
         note='Only for processors with BMI2.', words='pdep spread unpack deposit bmi2'),
    bits('_pext_u32', '_pext_u32(x, mask)', 'Collects bits: takes those of x where the mask has a 1, and puts them side by side.', 'unsigned int y =\n    _pext_u32(0x0709, 0x0f0f);', '79\n', 'bmi2',
         note='Only for processors with BMI2.', words='pext collect pack extract bmi2'),
    bits('_lzcnt_u32', '_lzcnt_u32(x)', 'Counts the bits 0 in front of the highest 1 of a number of 32 bits. For 0 it gives 32.', 'unsigned int y =\n    _lzcnt_u32(300);', '23\n', 'lzcnt', sign='%u',
         note='On a processor without LZCNT it gives another number, and no message.', words='lzcnt zeros width count'),
    {'id': '__builtin_bswap32', 'group': PACK, 'name': '__builtin_bswap32(x)', 'what': 'Turns the four bytes of a number around.', 'example': 'unsigned int y =\n    __builtin_bswap32(0x12345678);', 'after': 'printf("%x\\n", y);',
     'shows': '78563412\n', 'code': r'\b__builtin_bswap32\b', 'manual': 'GCC', 'docs': GCC_DOCS + 'Other-Builtins.html', 'note': 'It works on every processor. It is part of GCC, and not of C.', 'words': 'byte order endian swap turn'},
    {'id': 'optimize', 'group': SIMD, 'name': 'optimize("O1")', 'what': 'Asks GCC to improve one function, so that it needs fewer instructions.', 'example': '__attribute__((optimize("O1")))\nint work(int n) {\n    return n + 1;\n}', 'code': r'\boptimize\("',
     'manual': 'GCC', 'docs': GCC_DOCS + 'Common-Function-Attributes.html', 'note': 'GCC means it for trying things out. A real project uses an option such as -O2 for all files.', 'top': True, 'after': 'printf("%d\\n", work(4));', 'last': True, 'shows': '5\n', 'words': 'faster o1 o2 attribute'},
    simd('_mm_shuffle_epi8', '_mm_shuffle_epi8(x, places)', 'Builds 16 new bytes from those of x. The list says for each new byte which old one it is.', '__m128i z = _mm_shuffle_epi8(x,\n    _mm_set1_epi8(4));', ('unsigned char', '%d'), '2 2 2 2\n', head='tmmintrin.h', target='ssse3',
         note='Only for processors with SSSE3.', words='bytes order turn move pshufb simd'),
    simd('_mm_set_epi8', '_mm_set_epi8(byte 15, …, byte 0)', 'Puts 16 numbers into the lanes of 8 bits. The number for the last byte comes first.', '__m128i z = _mm_set_epi8(\n    15, 14, 13, 12, 11, 10, 9, 8,\n    7, 6, 5, 4, 3, 2, 1, 0);', ('unsigned char', '%d'), '0 1 2 3\n', words='fill list bytes simd'),
    simd('_mm_loadu_ps', '_mm_loadu_ps(address)', 'Copies four floats from memory into a value of type __m128.', '__m128 z = _mm_loadu_ps(\n    (float *)a);', ('int', '%d'), '1 2 3 4\n', store='_mm_storeu_ps((float *)b, z);', words='load float four simd'),
    simd('_mm_storeu_ps', '_mm_storeu_ps(address, value)', 'Copies the four floats of an __m128 into memory.', '_mm_storeu_ps((float *)b, f);', ('int', '%d'), '1 2 3 4\n', before='__m128 f = _mm_castsi128_ps(x);', store='', words='store float four simd'),
    simd('_mm_loadl_epi64', '_mm_loadl_epi64(address)', 'Copies 8 bytes from memory into the low half of a value with lanes. The high half becomes 0.', '__m128i z = _mm_loadl_epi64(\n    (__m128i *)a);', ('int', '%d'), '1 2 0 0\n', words='load half low eight bytes simd'),
    simd('_mm_storel_epi64', '_mm_storel_epi64(address, value)', 'Copies only the low 8 bytes of a value with lanes into memory.', '_mm_storel_epi64(\n    (__m128i *)b, x);', ('int', '%d'), '1 2 2 1\n', store='', words='store half low eight bytes simd'),
    language('float', KEEP, 'float name = number', 'Makes a variable for a number with a fraction, in 4 bytes. It keeps about 7 digits.', 'float part = 0.75;', 'Floating-Point Data Types', after='printf("%.2f\\n", part);', shows='0.75\n', code=r'\bfloat\b', words='fraction decimal small'),
    {'id': '_Float16', 'group': KEEP, 'name': '_Float16 name = number', 'what': 'Makes a variable for a number with a fraction, in 2 bytes. It keeps about 3 digits, up to 65504.', 'example': '_Float16 h = 2049;\nfloat f = h;', 'after': 'printf("%.0f\\n", f);', 'shows': '2048\n',
     'code': r'\b_Float16\b', 'manual': 'GCC', 'docs': GCC_DOCS + 'Half-Precision.html', 'note': 'It is part of GCC, and not of C17.', 'words': 'half float16 fraction small'},
    {'id': '__builtin_ia32_vcvtph2ps', 'group': SIMD, 'name': '__builtin_ia32_vcvtph2ps(halves)', 'what': 'Turns the four halves in the low 8 bytes into four floats.', 'example': '__m128 f = __builtin_ia32_vcvtph2ps(\n    (__v8hi)_mm_set1_epi32(0x3c00));',
     'code': r'\b__builtin_ia32_vcvtph2ps\b', 'manual': 'Intel', 'docs': INTEL_DOCS + '#text=_mm_cvtph_ps', 'head': 'emmintrin.h', 'shows': '1.0\n', 'note': 'Only for processors with F16C. In immintrin.h it is called _mm_cvtph_ps.', 'words': 'half float16 f16c convert back',
     'program': '#include <stdio.h>\n#include <emmintrin.h>\n__attribute__((target("f16c")))\nvoid work(void) {\n    __m128 f = __builtin_ia32_vcvtph2ps(\n        (__v8hi)_mm_set1_epi32(0x3c00));\n    printf("%.1f\\n", f[0]);\n}\nint main(void) {\n    work();\n    return 0;\n}\n'},
    {'id': '__builtin_ia32_vcvtps2ph', 'group': SIMD, 'name': '__builtin_ia32_vcvtps2ph(floats, 0)', 'what': 'Turns four floats into four halves, in the low 8 bytes of the result. The 0 means: to the nearest.', 'example': '__v8hi h = __builtin_ia32_vcvtps2ph(\n    _mm_set1_ps(1), 0);',
     'code': r'\b__builtin_ia32_vcvtps2ph\b', 'manual': 'Intel', 'docs': INTEL_DOCS + '#text=_mm_cvtps_ph', 'head': 'emmintrin.h', 'shows': '3c00\n', 'note': 'Only for processors with F16C. In immintrin.h it is called _mm_cvtps_ph.', 'words': 'half float16 f16c convert',
     'program': '#include <stdio.h>\n#include <emmintrin.h>\n__attribute__((target("f16c")))\nvoid work(void) {\n    __v8hi h = __builtin_ia32_vcvtps2ph(\n        _mm_set1_ps(1), 0);\n    printf("%x\\n", h[0]);\n}\nint main(void) {\n    work();\n    return 0;\n}\n'},
]
MANUALS = [
    {'name': 'C', 'version': '0.1', 'docs': 'https://www.gnu.org/software/c-intro-and-ref/'},
    {'name': 'Linux', 'version': 'man-pages 6.20 online (the pages to read here are man-pages 6.03, as Debian 12 ships them)', 'docs': 'https://man7.org/linux/man-pages/dir_section_3.html'},
    {'name': 'GCC', 'version': '12.2', 'docs': 'https://gcc.gnu.org/onlinedocs/gcc-12.2.0/gcc/'},
    {'name': 'GDB', 'version': '13.1', 'docs': GDB_DOCS},
    {'name': 'Intel', 'version': 'Intrinsics Guide online, December 2026', 'docs': INTEL_DOCS},
    {'name': 'Arm', 'version': 'Intrinsics online, December 2026', 'docs': ARM_DOCS},
    {'name': 'CUDA', 'version': 'online, December 2026', 'docs': CUDA_DOCS},
]
# The page of the course's manual set (manuals/) that an entry's button "Read ... at ..." opens, and the
# part of it. The set has the Linux man-pages project's pages, as Debian 12 ships them; tests/test_manuals.py checks
# that each page and part is in manuals/index.json. An entry of the Linux manual with a page has no link to
# man7.org: the course's copy is the one that matches its C library, and it opens without a connection. Only
# fclose keeps its link: its page is left out of the set (see manuals/LICENCES.md). The sign \n opens ascii(7),
# whose table names it as one character, LF, number 10.
READ = {
    'printf': ('printf.3', 'description'), 'fprintf': ('printf.3', 'description'), 'snprintf': ('printf.3', 'return-value'),
    '%d': ('printf.3', 'd'), '%u': ('printf.3', 'o'), '%x': ('printf.3', 'o'), '%lld': ('printf.3', 'll'), '%zu': ('printf.3', 'z'),
    '%f': ('printf.3', 'f'), '%c': ('printf.3', 'c'), '%s': ('printf.3', 's'), '%%': ('printf.3', 'conversion-specifiers-section'),
    'scanf': ('scanf.3', 'return-value'), 'fgets': ('fgetc.3', 'description'),
    'strlen': ('strlen.3', 'description'), 'strcmp': ('strcmp.3', 'return-value'), 'strcspn': ('strspn.3', 'description'),
    'strchr': ('strchr.3', 'return-value'), 'strcpy': ('strcpy.3', 'caveats'),
    'malloc': ('malloc.3', 'malloc'), 'realloc': ('malloc.3', 'realloc'), 'free': ('malloc.3', 'free'),
    'qsort': ('qsort.3', 'description'), 'bsearch': ('bsearch.3', 'return-value'),
    'fopen': ('fopen.3', 'description'), 'fwrite': ('fread.3', 'description'), 'fread': ('fread.3', 'return-value'),
    'rename': ('rename.2', 'description'), 'remove': ('remove.3', 'return-value'),
    'assert': ('assert.3', 'description'), 'null': ('NULL.3const', 'description'), 'void-pointer': ('void.3type', 'description'),
    'fixed-width': ('intN_t.3type', 'description'), 'size_t': ('size_t.3type', 'size_t'), 'char': ('ascii.7', 'description'),
    'newline': ('ascii.7', 'description'),
    **{key: ('operator.7', 'description') for key in ('divide', 'remainder', 'cast', 'increment', 'add-to', 'shift', 'bit-and', 'bit-or', 'bit-not',
                                                      'bit-xor', 'compare', 'order', 'and', 'or', 'address', 'follow', 'arrow', 'sizeof')},
}
for entry in ENTRIES:
    if entry['id'] in READ:
        entry['page'], entry['anchor'] = READ[entry['id']]
        if entry['manual'] == 'Linux':
            entry.pop('docs', None)
SHOWN = ('id', 'group', 'name', 'what', 'example', 'note', 'manual', 'docs', 'words', 'page', 'anchor')


def program(entry):
    """The whole program around an example, for the tests."""
    heads = [entry['head']] if entry.get('head') else []
    lines = [f'#include <{name}>' for name in ['stdio.h', *heads]]
    if entry.get('whole'):
        return entry['example'] + '\n'
    top = entry['example'] if entry.get('top') else ''
    body = [entry.get('before', ''), '' if top or entry.get('last') else entry['example'], entry.get('after', '')]
    if entry.get('program'):
        return entry['program']
    return '\n'.join([*lines, top, 'int main(void) {', *filter(None, body), 'return 0;', '}', *filter(None, [entry.get('extra')])]) + '\n'


def shown(page):
    """The programs of a lesson page and the code in its text: (code, texts between quotation marks)."""
    page = re.sub(r'<template\b.*?</template>', '', page, flags=re.S)
    # The commands that a lesson with GDB asks for (data-lines), and lines to type into GDB in
    # blocks of their own, count as gdb> lines.
    asked = re.search(r'<article [^>]*data-debugger[^>]*data-lines="([^"]*)"', page)
    if asked:
        page += '<pre class="code-block" data-gdb-commands><code>' + '\n'.join(re.split(r', then |, | and ', unescape(asked[1]))) + '</code></pre>'
    page = re.sub(r'<pre class="code-block" data-gdb-commands><code>(.*?)</code></pre>',
                  lambda m: '<pre class="code-block">' + re.sub(r'(?m)^', 'gdb> ', m[1]) + '</pre>', page, flags=re.S)
    parts = re.findall(r'<(?:pre class="(?:code-block|[^"]*program)[^"]*"|textarea|code)[^>]*>(.*?)</(?:pre|textarea|code)>', page, re.S)
    text = '\n'.join(unescape(re.sub(r'<[^>]+>', '', part)) for part in parts)
    # The words of a comment do not count. Its two slashes stay, for the entry about comments.
    text = re.sub(r'//.*', '//', text)
    quoted = re.findall(r'"((?:[^"\\\n]|\\.)*)"', text)
    # A sign such as %d also stands alone in a lesson's text.
    alone = [part for part in map(unescape, parts) if re.fullmatch(r'%[\d.]*[a-z%]|\\n', part)]
    return re.sub(r'"(?:[^"\\\n]|\\.)*"', '""', text), '\n'.join(quoted + alone)


def uses(entry, lesson):
    code, texts = lesson
    return bool(re.search(entry['code'], code)) if 'code' in entry else bool(re.search(entry['text'], texts))


def reference(site=contents.SITE):
    """The lists that the panel shows, from the chapters in the order of the plan."""
    lessons, first, seen = {}, {}, set()
    for chapter in contents.chapters(site):
        whole = set()
        for unit in chapter['lessons']:
            page = shown((site/unit['href']/'index.html').read_text())
            own = {entry['id'] for entry in ENTRIES if uses(entry, page)}
            whole |= own
            task = unit['number'] == 'Task'
            seen |= own
            for entry in ENTRIES:
                # An entry with used is first used where a program calls it, and not where a lesson only names it.
                if entry['id'] in own and ('used' not in entry or re.search(entry['used'], page[0])):
                    first.setdefault(entry['id'], f'the task of chapter {chapter["number"]}' if task else 'lesson ' + unit['number'])
            # A task lists what its chapter uses.
            lessons[unit['href']] = [entry['id'] for entry in ENTRIES if entry['id'] in (whole if task else own)]
        # An optional lesson after the task. The chapter does not count it, and it may be the first to show an entry.
        for page in sorted((site/'chapters'/chapter['folder']).glob('lesson-*/index.html')):
            href = page.parent.relative_to(site).as_posix() + '/'
            if href not in lessons:
                own = {entry['id'] for entry in ENTRIES if uses(entry, shown(page.read_text()))}
                for name in own:
                    first.setdefault(name, f'the optional lesson of chapter {chapter["number"]}')
                lessons[href] = [entry['id'] for entry in ENTRIES if entry['id'] in own]
        # An optional page to write a whole program uses what the lessons so far have shown.
        if (site/'chapters'/chapter['folder']/'write/index.html').is_file():
            lessons[f'chapters/{chapter["folder"]}/write/'] = [entry['id'] for entry in ENTRIES if entry['id'] in seen]
        lessons[f'chapters/{chapter["folder"]}/'] = [entry['id'] for entry in ENTRIES if entry['id'] in whole]
    unused = [entry['id'] for entry in ENTRIES if entry['id'] not in first]
    # A project uses what the chapters of its part use.
    for part, project in contents.projects():
        known = {name for chapter in part['chapters'] for name in lessons[f'chapters/{chapter["folder"]}/']}
        lessons[f'projects/{project["folder"]}/'] = [entry['id'] for entry in ENTRIES if entry['id'] in known]
    contents.require(not unused, 'No lesson uses ' + ', '.join(unused))
    for entry in ENTRIES:
        # A function that is not in stdio.h needs a line of its own at the top.
        if entry.get('head'):
            entry.setdefault('needs', f'The program needs #include <{entry["head"]}> at its top.')
    calls = [{**{key: entry[key] for key in SHOWN if key in entry},
              **({'note': ' '.join(filter(None, [entry.get('note'), entry['needs']]))} if 'needs' in entry else {}), 'first': first[entry['id']]} for entry in ENTRIES]
    return {'calls': calls, 'manuals': MANUALS, 'lessons': lessons}


def render():
    return ('// Written by manuals.py. Change an entry there, and not here.\nexport const REFERENCE = '
            + json.dumps(reference(), ensure_ascii=False, indent=1) + ';\n')


if __name__ == '__main__':
    if sys.argv[1:] == ['--check']:
        contents.require(OUT.is_file() and OUT.read_text() == render(), f'{OUT} is not current. Run python3 -B manuals.py')
    else:
        OUT.write_text(render())
