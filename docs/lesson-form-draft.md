# C Foundry lesson drafts in the new lesson form

Approved by the owner on 2026-12-21, with the recommendation for each of the four questions at the end.
This is the approved text, kept as a record. The pages follow it; where their wording differs, the
differences are listed in `MIGRATION-PILOT.md`, "The lesson form".
Source of the current pages: `c-foundry` `origin/main` on 2026-12-21. Rules followed: the
approved lesson form (2026-12-21) as written in shared `docs/course-design-guide.md`,
"The lesson form" (branch `docs/home-page`, 786bc47): CDG-76 to CDG-86, with CDG-3,
CDG-10, CDG-33 and CDG-75. Every program below was compiled and run; see "What I verified".

## Summary

| Lesson | Prediction | Misconception targeted | Fault in the fix step |
|---|---|---|---|
| 1.1 Run your first C program | Yes, 3 choices | The quotation marks or `\n` are printed as typed | A `\n` splits "Hello, C!" over two lines |
| 1.2 Statements in main run in order | Yes, 2 choices | `return 0;` prints the 0 | `return 0;` comes before the second `printf` |
| 1.3 Printing with printf (GCC only) | Yes, 3 choices | `%%` prints two percent signs | `%%d` where `%d` is meant |
| 1.4 Reading compiler errors (GCC only) | Yes, 3 choices | A missing semicolon is optional; the error points at the next line | Missing closing quotation mark (four messages) |
| 1.5 What printf returns | Yes, typed number | `\n` counts as two characters, or the newline is not counted | First call has no `\n`, so the count is 3 and the lines run together |
| Chapter 1 task | No (checked task) | — | — (no change needed) |
| 2.1 Basic types and their printf formats (GCC only) | Yes, 3 choices | A bool prints as `true`; `%d` with a bool is a mismatch | A double given to `%d` |
| 2.2 Variables and assignment | Yes, 2 choices | A variable keeps a formula and updates itself | Score worked out before the bonus changes |
| 2.3 Integer division and remainder | Yes, 3 choices | int division keeps the fraction, or rounds | `/` where `%` is meant |
| 2.4 Keeping the fraction with a cast | Yes, 2 choices | A double on the left keeps the fraction | `total / count` stored in a double |
| 2.5 Unsigned numbers wrap around | Yes, 3 choices | 0 − 1 gives −1, or stops at 0 | `%d` prints the wrapped value as −1 |
| Chapter 2 task | No (checked task) | — | — (no change needed) |

## Applies to every lesson

- **Required path (CDG-10):** program, optional prediction, Build and run, the marked choice
  with its reason, the Walkthrough, then "Fix this code". Every remaining "Try it" step is
  optional and says so; each lesson below lists which steps stay and which go.
- **Do not reveal the answer before the choice (CDG-3).** Today each page shows the
  Walkthrough and an "Expected output of the unchanged example" block before the learner
  runs anything; both give the prediction away. Show the Walkthrough only after the first
  run (it is the "explain" step). Drop the "Expected output" block: the marked choice
  replaces it.
- **End-of-lesson quizzes.** Each lesson also ends with a four-choice quiz, and today a
  correct quiz answer marks the lesson done. Under CDG-75, CDG-76 and CDG-85 the fix step
  marks it done and there is one prediction. I recommend removing the quizzes (owner
  question 1). Where a quiz had a strong wrong answer, it is reused below as a fix hint.
- **Check rule wording.** "Output matches X" below means the current chapter-task check
  (`compareOutput` in `site/chapters/messages.mjs`): the build succeeds, the program exits
  with status 0, and standard output equals X. Spaces at line ends and a missing final
  newline are ignored, and the status line mentions them. Compiler warnings are not
  part of Output, so they are not compared.
- **Variant run:** where a lesson lists one, the page builds a copy of the learner's code
  with one value changed and checks its output too. This is the mechanism the Chapter 2
  task already uses (`data-variant-pattern`, applied with the `g` flag; the variant only
  runs once the main output matches). It stops a learner passing by typing the answer into
  `printf`. If the pattern is not found, the page says it could not find the line it
  changes, as the task does.
- **No-warnings condition:** in the GCC-only lessons 1.3 and 2.1 the check also requires
  that GCC printed no warnings. This is new; the task check does not do it.
- **Hint triggers** say which result shows which hint. Any other failed attempt gets the
  lesson's general hint.
- **If the learner skips the prediction**, the box shows the answer line and the same
  explanation, without "You chose".
- Line numbers count from 1, with the `#include` line as line 1.

---

## 1.1 Run your first C program

### Starter program (unchanged)

```c
#include <stdio.h>

int main(void) {
    printf("Hello, C!\n");
    return 0;
}
```

Output: `Hello, C!`

### Prediction

**Question:** Line 4 calls `printf`. What will Output show?

| Choice | Shown as output | Right? | Beginner mistake named |
|---|---|---|---|
| A | `"Hello, C!\n"` | No | Thinking everything between the parentheses is printed exactly as typed, including the quotation marks |
| B | `Hello, C!\n` | No | Thinking `\n` is printed as the two characters backslash and n |
| C | `Hello, C!` | Yes | — |

Feedback after the first run:

- A: "You chose A. The quotation marks only show where the text starts and ends. They are not printed, and neither is `\n`."
- B: "You chose B. `\n` is not printed as it is written. The two characters together mean newline, so they end the line."
- C: "You chose C. Output matches. The quotation marks mark the text, and `\n` ends the line without being printed."
- No choice: "Answer: C. The quotation marks mark the text, and `\n` ends the line without being printed."

### After the first run

Status: Built and ran the current source. Nothing else to notice.

### Optional steps from the current Try it

- Step 1 (build and compare with your prediction): goes; the marked choice replaces it.
- Step 2 (change the text to `Hello, Ada!`): stays as optional, with step 3's question folded in: "Change the text to `Hello, Ada!` and build again. Which part of main.c decides what Output shows?"
- Step 3: goes (folded into step 2).

### Fix this code

**Instruction:** This program should print `Hello, C!` on one line. It prints two lines. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    printf("Hello,\nC!\n");
    return 0;
}
```

Faulty output:

```
Hello,
C!
```

**Expected output after a correct fix:** `Hello, C!`

**Check:** Output matches `Hello, C!`. No variant run (the output is the content).

**Correct fixes, all accepted by the check:**

- `printf("Hello, C!\n");` (the `\n` after the comma replaced by a space).
- `printf("Hello, C!");` (both newlines removed): accepted; the status line says the missing final newline was ignored.

**Hints:**

- Output `Hello,C!` (the `\n` removed without a space): "Nearly. The space between the words is part of the text too. Put one where the `\n` was."
- Output `Hello,nC!` (only the backslash removed): "`\n` is two characters that together make one newline. Remove both, not only the backslash."
- Output still on two lines (`Hello,` then `C!`, or `Hello, ` then `C!`; the last `\n` removed or a space added before the first `\n`): "The line breaks after `Hello,`. Which `\n` is just after the comma?"
- General: "Output should be `Hello, C!` on one line. Each `\n` inside the quotation marks ends a line."

### Owner decisions for 1.1

None.

---

## 1.2 Statements in main run in order

### Starter program (unchanged)

```c
#include <stdio.h>

int main(void) {
    // Print two messages, in order.
    printf("First\n");
    printf("Second\n");
    return 0;
}
```

Output:

```
First
Second
```

### Prediction (as in the approved mock, with one change)

**Question:** Will line 7, `return 0;`, add a third line to Output?

| Choice | Shown as | Right? | Beginner mistake named |
|---|---|---|---|
| Yes | Output ends with `First` / `Second` / `0` | No | Thinking `return` prints its value, as an interactive prompt (for example Python's) shows the value of what it runs |
| No | Output is only `First` / `Second` | Yes | — |

Feedback after the first run (the mock's wording):

- Yes: "You chose Yes, but there is no third line. `return 0;` hands the number 0 back to whatever started the program. It does not print. The status line under Build and run shows it."
- No: "You chose No. Output matches. `return 0;` hands the number 0 back to whatever started the program. It does not print."
- No choice: "Two lines, no third. `return 0;` hands the number 0 back to whatever started the program. It does not print."

The mock also has a third choice, "The program will not build, because nothing uses the 0." I cannot name a common beginner mistake behind it, so under CDG-78 I have left it out (owner question 2).

### After the first run

Status: Built and ran the current source. If the learner then tries optional step 3, the status line reads "Program exited with status 3" while Output is unchanged.

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (move the Second line above the First line): stays as optional.
- Step 3 (change to `return 3;` and read the status line): stays as optional. It shows where the returned number does appear.

### Fix this code (the mock's fault)

**Instruction:** This program should print `First`, then `Second`. It builds, but it prints only one line. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    printf("First\n");
    return 0;
    printf("Second\n");
}
```

Faulty output: `First`. It builds with no warnings from GCC (`-Wall -Wextra`) or TinyCC (`-Wall`).

**Expected output after a correct fix:**

```
First
Second
```

**Check:** Output matches `First` / `Second` (this includes exit status 0).

**Correct fixes, all accepted by the check (GCC and TinyCC):**

- Move `return 0;` below the Second line.
- Move the Second line above `return 0;`.
- Delete `return 0;`: `main` then returns 0 by rule, so the status is still 0.
- Copy the Second line above `return 0;` and leave the copy below it: accepted, because the output is right. The line below `return` never runs.

**Hints:**

- Output `Second` only (the two `printf` lines swapped): "Still one line. What does `return` do to the statements below it?"
- Status 1 or another number, output `First` (the number after `return` changed): "The number after `return` does not decide this. `return` ends `main` wherever it is."
- Output empty (`return 0;` moved to the top): "Nothing printed: `return` now runs before both messages. It belongs after them."
- General (the mock's): "Output should be First, then Second. Read main from the top: which statement stops the program before the second message?"

On a pass (the mock's): "Fixed. `return` ends the program at once, so nothing below it runs. It belongs last."

### Owner decisions for 1.2

- Two choices instead of the mock's three (owner question 2).
- The mock's starter dropped the blank line and changed the comment. I kept the current starter, to keep the page's existing text and tests valid. Either works.

---

## 1.3 Printing with printf (GCC only)

### Starter program (unchanged)

```c
#include <stdio.h>

int main(void) {
    printf("Count: %d\n", 3);
    printf("Progress: 100%%\n");
    return 0;
}
```

Output:

```
Count: 3
Progress: 100%
```

### Prediction

**Question:** What does line 5 print?

| Choice | Shown as output | Right? | Beginner mistake named |
|---|---|---|---|
| A | `Progress: 100%%` | No | Thinking text in the format string is always printed exactly as typed |
| B | `Progress: 100` | No | Thinking every percent sign starts a conversion, so `%%` with no argument prints nothing |
| C | `Progress: 100%` | Yes | — |

Feedback:

- A: "You chose A. In a format string, `%%` asks for one percent sign, so only one is printed."
- B: "You chose B. `%%` does print something: one percent sign. It takes no argument."
- C: "You chose C. Output matches. `%%` prints one percent sign and takes no argument."
- No choice: "Answer: C. `%%` prints one percent sign and takes no argument."

### After the first run

Nothing special. GCC prints no warnings for the starter.

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (change to 7 and 75%): stays as optional.
- Step 3 (how many arguments does each call use?): goes. The fix step tests the same idea.

### Fix this code

**Instruction:** This program should print `Count: 3`, then `Progress: 100%`. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    printf("Count: %%d\n", 3);
    printf("Progress: 100%%\n");
    return 0;
}
```

Faulty output:

```
Count: %d
Progress: 100%
```

GCC 12 warning, shown at the top of Output:

```
main.c: In function 'main':
main.c:4:12: warning: too many arguments for format [-Wformat-extra-args]
```

The fault is a real confusion that this lesson invites: writing `%%` "because percent is special" where a conversion is meant.

**Expected output after a correct fix:**

```
Count: 3
Progress: 100%
```

**Check:** Output matches the expected output, GCC printed no warnings, and a variant run passes: the argument `3` changed to `7` (pattern `,\s*3\s*\)`, replacement `, 7)`) must print `Count: 7` / `Progress: 100%`.

**Correct fixes:** change `%%d` to `%d` on line 4. Accepted. I found no other reasonable correct fix.

**Wrong attempts, all rejected:**

- `printf("Count: %%d\n");` (argument removed): output `Count: %d`, no warning. Hint: "`%%` always prints a percent sign. To print the number 3, the format needs a conversion that takes the argument."
- `printf("Count: 3\n", 3);` (number typed in): output is right, but GCC warns "too many arguments for format". Hint: "GCC warns that the 3 after the format string is not used. Print it with a conversion."
- `printf("Count: 3\n");` (number typed in, argument removed): output is right and there is no warning, but the variant run cannot find the argument. Hint: "The page could not find the argument 3. Keep it after the format string and print it with a conversion."
- `printf("Progress: 100%\n");` on line 5 as well (both `%%` changed to `%`): on GCC 12.4 Output still shows `Progress: 100%`, but GCC warns "unknown conversion type character '\x0a' in format". The no-warnings condition rejects it. Hint: "GCC warns about line 5. One percent sign there starts a conversion. Line 5 was right with `%%`."
- General: "The first line should show the number 3. Which part of the format string takes the argument?"

### Owner decisions for 1.3

- The no-warnings condition (owner question 3). Without it, the last wrong attempt above passes.

---

## 1.4 Reading compiler errors (GCC only)

### Starter program (changed: it does not build, on purpose)

```c
#include <stdio.h>

int main(void) {
    printf("Hello\n")
    return 0;
}
```

The current starter builds and prints Hello, and the prediction is about an edit the learner has not made yet. Under the form the program comes before the question and the question is about running it, so the starter now has the missing semicolon itself (owner question 4).

First run, GCC 12:

```
main.c: In function 'main':
main.c:4:22: error: expected ';' before 'return'
    4 |     printf("Hello\n")
      |                      ^
      |                      ;
    5 |     return 0;
      |     ~~~~~~
```

Status: Build failed. Fix the first error and build again.

### Prediction

**Question:** Line 4 has no semicolon at its end. What happens when you choose Build and run?

| Choice | Right? | Beginner mistake named |
|---|---|---|
| A: Output shows `Hello` | No | Thinking the semicolon is optional or that the compiler fills it in, as JavaScript does |
| B: The build fails, and the first error points at line 4 | Yes | — |
| C: The build fails, and the first error points at line 5, the return line | No | Expecting the location to be where the compiler noticed the problem; GCC's message does name `return`, which is on line 5 |

Feedback:

- A: "You chose A. C needs the semicolon. Without it GCC cannot tell where the statement ends, so it does not build a program."
- B: "You chose B. Output matches. The location 4:22 means line 4, column 22: just after the closing parenthesis, where the semicolon belongs."
- C: "You chose C. GCC names `return` because that is where it noticed the problem, but the location 4:22 points at line 4, where the semicolon belongs."
- No choice: "Answer: B. The location 4:22 means line 4, column 22, just after the closing parenthesis."

The current intro says "When code breaks a rule of C, such as a missing semicolon, GCC prints messages instead of building a program." That answers choice A before the question. Change it to, for example: "Every program so far built first time. This one has a mistake on line 4." Keep the paragraph on the `main.c:LINE:COLUMN` shape. (TinyCC 0.9.27 reports this error at line 5. The lesson is GCC only, so that does not matter here.)

### Optional steps from the current Try it

- Step 1 (build the working program): goes.
- Step 2 (delete the semicolon, find the line and column): becomes the required first run. Add one optional step: "Add the semicolon after the closing parenthesis and build again. Output shows Hello."
- Steps 3 and 4 (missing quotation mark; fix only the first message): turned into the fix step.

### Fix this code

**Instruction:** This program should print `Goodbye`. It does not build. Fix the problem the first message names, then build again.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    printf("Goodbye\n);
    return 0;
}
```

GCC 12 lists four messages. Their locations are 4:12 (warning), 4:12 (error), 5:5 (error) and 5:14 (error); the first error is at line 4, column 12:

```
main.c:4:12: warning: missing terminating " character
main.c:4:12: error: missing terminating " character
main.c:5:5: error: expected expression before 'return'
main.c:5:14: error: expected ';' before '}' token
```

This matches what the current Walkthrough describes for the same fault in `Hello`. The text is `Goodbye` so that it differs from the starter.

**Expected output after a correct fix:** `Goodbye`

**Check:** Output matches `Goodbye` (the program must build). No variant run is needed.

**Correct fixes:** `printf("Goodbye\n");`, with the quotation mark after `\n`. Accepted. All four messages go with that one change.

**Hints:**

- Quotation mark after the parenthesis, `printf("Goodbye\n)";`: the build fails at 4:24, "expected ')' before ';' token". Hint: "The quotation marks hold only the text to print. The `)` after the text closes the call, so it goes outside them."
- Quotation mark at the end of the line, `printf("Goodbye\n);"`: the build fails at 4:25, "expected ')' before 'return'". Hint: "Now the `);` is inside the text. The text should end just after `\n`."
- Quotation mark before `\n`, `printf("Goodbye"\n);`: the build fails at 4:21, "stray '\' in program". Hint: "`\n` is part of the text, so it belongs inside the quotation marks."
- Any other failed build: "Read the line and column of the first message. Column 12 is where the text starts. Where should it end?"

### Owner decisions for 1.4

- A starter that does not build on purpose (owner question 4).
- Intro sentence change above.

---

## 1.5 What printf returns

### Starter program (unchanged)

```c
#include <stdio.h>

int main(void) {
    int written = printf("Hi!\n");
    printf("count=%d\n", written);
    return 0;
}
```

Output:

```
Hi!
count=4
```

### Prediction (typed number, as the owner named for this lesson)

**Question:** Line 4 prints Hi! and a newline. What number will line 5 show after count=?

Answer box: one number. The lesson checks it.

| Typed answer | Right? | Beginner mistake named |
|---|---|---|
| 4 | Yes | — |
| 5 | No | Counting the characters typed in the source, where `\n` is two characters |
| 3 | No | Not counting the newline as a character |
| 0 or 1 | No | Thinking `printf` returns a success code, as `main` returns 0 |
| any other number | No | — |

Feedback:

- 4: "You typed 4. Output matches. H, i, ! and one newline: four characters written."
- 5: "You typed 5. `\n` is two characters in the source, but `printf` writes it as one newline. Four characters were written."
- 3: "You typed 3. The newline is a character too, so Hi! and a newline make four."
- 0 or 1: "You typed (n). `printf` does not return a success code. It returns how many characters it wrote: four."
- Other: "You typed (n). `printf` returns how many characters it wrote: H, i, ! and a newline make four."
- No answer: "Answer: 4. H, i, ! and a newline make four characters."

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (change line 4 to `printf("C%%\n")`; prints `C%` then `count=3`): stays as optional, with step 3's question folded in: "Did the format string or the printed text decide the number?"
- Step 3: goes (folded into step 2).

### Fix this code

**Instruction:** This program should print `Hi!` on its own line, then `count=4`. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    int written = printf("Hi!");
    printf("count=%d\n", written);
    return 0;
}
```

Faulty output: `Hi!count=3`

**Expected output after a correct fix:**

```
Hi!
count=4
```

**Check:** Output matches the expected output, and a variant run passes: `Hi!` changed to `Hey!` (pattern `Hi!`, replacement `Hey!`) must print `Hey!` / `count=5`.

**Correct fixes:** `int written = printf("Hi!\n");`. Accepted.

**Hints:**

- Output `Hi!` / `count=3` (the `\n` put at the start of line 5's format string): "The lines are apart now, but the count is still 3. It counts what line 4 writes. Which call should end the Hi! line?"
- Output right but the variant fails, for example `printf("count=4\n");` typed in: "The page changed Hi! to Hey! and count= did not change. Print the number that `written` holds."
- General: "Hi! should end with a newline. Watch what that does to the count."

### Owner decisions for 1.5

None. (A typed answer is allowed here: one number that the lesson checks.)

---

## Chapter 1 task: write a program

No prediction: it is a checked exercise, and CDG-75 marks it done when its check passes. **No change needed.** The current check already works the way the fix steps above do.

Optional tidy-up: mark step 4 ("change 45 to 80, predict both lines") as optional. It is already harmless: the task is done before that step.

---

## 2.1 Basic types and their printf formats (GCC only)

### Starter program (changed: one printf per value)

The current `printf` line is 62 characters wide, too wide for a phone (CDG-81). Each value now gets its own line:

```c
#include <stdio.h>
#include <stdbool.h>

int main(void) {
    int count = 7;
    double distance = 2.5;
    char letter = 'A';
    bool ready = true;
    printf("%d\n", count);
    printf("%.1f\n", distance);
    printf("%c\n", letter);
    printf("%d\n", ready);
    return 0;
}
```

Output, with no GCC warnings:

```
7
2.5
A
1
```

The program is 14 lines, two more than the aim of about 12. All lines are 31 characters or fewer. See owner decisions.

### Prediction

**Question:** Line 12 prints `ready`, which holds true, with `%d`. What does line 12 do?

| Choice | Shown as | Right? | Beginner mistake named |
|---|---|---|---|
| A | Output line `true` | No | Expecting `printf` to print the word, as Python or JavaScript print a boolean |
| B | Output line `1` | Yes | — |
| C | GCC warns that `%d` does not match a bool | No | Thinking a bool is not passed as an int. This lesson's own rule ("match the conversion to the type") invites it |

Feedback:

- A: "You chose A. A bool reaches `printf` as an int, so true prints as 1 and false as 0."
- B: "You chose B. Output matches. A bool reaches `printf` as an int: true is 1, false is 0."
- C: "You chose C. No warning: a bool reaches `printf` as an int, so `%d` matches. True prints as 1."
- No choice: "Answer: 1. A bool reaches `printf` as an int, so true prints as 1."

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (change `%c` to `%d` on line 11; prints 65): stays as optional.
- Step 3 (give `distance` to `%d` and read GCC's warning): turned into the fix step.

### Fix this code

**Instruction:** This program should print `2.5`, with one digit after the decimal point. GCC warns about line 5. Fix it.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    double distance = 2.5;
    printf("%d\n", distance);
    return 0;
}
```

GCC 12 warning (location and message):

```
main.c:5:14: warning: format '%d' expects argument of type 'int', but argument 2 has type 'double' [-Wformat=]
```

GCC also suggests `%f` under the line. The output is not defined, and it changed from run to run here (for example `-920740936`, `211298264`, and `0` when built for 32-bit x86).

**Expected output after a correct fix:** `2.5`

**Check:** Output matches `2.5`, GCC printed no warnings, and a variant run passes: `distance = 2.5` changed to `distance = 4.5` (pattern `distance\s*=\s*2\.5`) must print `4.5`.

**Correct fixes, all accepted:** `%.1f` (as in the starter), `%.1lf`, `%g`.

**Hints:**

- Output `2.500000` (`%f` or `%lf`, as GCC suggests): "Right conversion. `%f` prints six digits after the point. Use `%.1f` for one, as the starter did."
- Output `2` (`(int)distance`, or `int distance`): "That prints the whole-number part only. Keep the double and use a conversion for doubles."
- Number typed into the format, `printf("2.5\n");`: GCC warns that `distance` is unused. Hint: "Print `distance` itself, with a conversion that matches a double."
- General: "Use the conversion that matches a double. Check that GCC prints no warning."

### Owner decisions for 2.1

- 14 lines. To reach 12, either drop the blank line and the `int count` line (int was printed in Chapter 1), or accept 14. I recommend accepting 14: it fits a 390 px phone screen, and the four types belong together.
- The intro says "the first four lines in `main`" and the Try it step mentions "the last `%d`". Update both for the new layout (lines 9 to 12).

---

## 2.2 Variables and assignment

### Starter program (unchanged)

```c
#include <stdio.h>

int main(void) {
    int unit_price = 7;
    int quantity = 3;
    int total = unit_price * quantity;
    quantity = 4;
    printf("%d %d\n", total, quantity);
    return 0;
}
```

Output: `21 4`. Widest line: 39 characters (line 8).

### Prediction

**Question:** Line 7 changes `quantity` to 4. What does line 8 print?

| Choice | Shown as output | Right? | Beginner mistake named |
|---|---|---|---|
| A | `28 4` | No | Treating `total` as a formula that updates when `quantity` changes, as a spreadsheet cell does |
| B | `21 4` | Yes | — |

Feedback:

- A: "You chose A. Line 6 stored the number 21, not the calculation. Changing `quantity` later does not change `total`."
- B: "You chose B. Output matches. Line 6 stored 21 once. Line 7 changes `quantity` and nothing else."
- No choice: "Answer: `21 4`. Line 6 stored 21 once, and line 7 changes only `quantity`."

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (add `total = unit_price * quantity;` after line 7): turned into the fix step, on a new program. Kept as a step, it would give the fix away.
- Step 3 (which line calculated the total?): goes; the Walkthrough table answers it.

This lesson then has no optional steps. The "Watch for" note on uninitialised variables stays as text.

### Fix this code

**Instruction:** The bonus changes to 4, so this program should print `score=9`. It prints `score=7`. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    int points = 5;
    int bonus = 2;
    int score = points + bonus;
    bonus = 4;
    printf("score=%d\n", score);
    return 0;
}
```

Faulty output: `score=7`

**Expected output after a correct fix:** `score=9`

**Check:** Output matches `score=9`, and a variant run passes: `points = 5` changed to `points = 10` (pattern `points\s*=\s*5\b`) must print `score=14`.

**Correct fixes, all accepted (GCC and TinyCC):**

- Add `score = points + bonus;` after line 7.
- Move `bonus = 4;` above line 6.
- Print `points + bonus` on line 8. GCC then warns that `score` is unused; the check does not look at warnings in this lesson.
- Create `bonus` with 4 and delete line 7.

**Hints:**

- Build fails with "redefinition of 'score'" at 8:9 (line 6 copied with `int`): "`score` already exists. To store a new value in it, assign without `int`, as line 7 does for `bonus`."
- Output `score=11` (`score = score + bonus;`): "`score` already holds 7, which includes the old bonus of 2. Work it out again from `points` and `bonus`."
- Output right but the variant fails (`score = 9;` typed in): "The page changed points to 10 and score did not follow. Work the score out from `points` and `bonus`."
- General: "Line 6 stores a number once. Which value does it use for `bonus`?"

### Owner decisions for 2.2

None.

---

## 2.3 Integer division and remainder

### Starter program (unchanged)

```c
#include <stdio.h>

int main(void) {
    printf("%d %d\n", 7 / 2, 7 % 2);
    return 0;
}
```

Output: `3 1`

### Prediction

**Question:** What does line 4 print?

| Choice | Shown as output | Right? | Beginner mistake named |
|---|---|---|---|
| A | `3.5 1` | No | Expecting division to keep the fraction, as on a calculator |
| B | `4 1` | No | Expecting int division to round 3.5 up |
| C | `3 1` | Yes | — |

Feedback:

- A: "You chose A. Both numbers are ints, so the division gives an int and the fraction is dropped. 7 / 2 is 3."
- B: "You chose B. int division does not round. It drops the fraction, so 7 / 2 is 3."
- C: "You chose C. Output matches. The fraction is dropped, and the remainder is 1, because 3 × 2 + 1 is 7."
- No choice: "Answer: `3 1`. int division drops the fraction, and 3 × 2 + 1 is 7."

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (9 / 4 and 9 % 4, then check 2 × 4 + 1): stays as optional.
- Step 3 (−9): stays as optional; the "Watch for" text explains it.

### Fix this code

**Instruction:** 135 minutes is 2 hours and 15 minutes. This program should print `2 hours`, then `15 minutes`. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    int total = 135;
    printf("%d hours\n", total / 60);
    printf("%d minutes\n", total / 60);
    return 0;
}
```

Faulty output: `2 hours` / `2 minutes`. Widest line: 39 characters (line 6).

**Expected output after a correct fix:**

```
2 hours
15 minutes
```

**Check:** Output matches the expected output, and a variant run passes: `total = 135` changed to `total = 200` (pattern `total\s*=\s*135\b`) must print `3 hours` / `20 minutes`.

**Correct fixes, all accepted:**

- `total % 60` on line 6.
- `total - total / 60 * 60` on line 6.

**Hints:**

- Output `75 minutes` (`total - 60`): "That takes away one hour, but there are two. What is left over after taking all the whole hours?"
- Output right but the variant fails (`total - 120`, or `15` typed in): "The page tried 200 minutes and got the wrong minutes. Work the minutes out from `total` alone, as the hours are."
- Output `15 hours` (the operator changed on line 5 as well): "The hours line was right. Only the minutes line needs what is left over."
- General: "`/` gives the whole hours. Which operator gives what is left over?"

### Owner decisions for 2.3

None. (The fix uses a variable, which 2.2 taught.)

---

## 2.4 Keeping the fraction with a cast

### Starter program (changed: two printf lines)

The current `printf` line is 49 characters wide. Each value now gets its own line:

```c
#include <stdio.h>

int main(void) {
    double fractional = (double)7 / 2;
    double truncated = 7 / 2;
    printf("%.1f\n", fractional);
    printf("%.1f\n", truncated);
    return 0;
}
```

Output:

```
3.5
3.0
```

### Prediction

**Question:** Line 5 stores `7 / 2` in a double. What does line 7 print?

| Choice | Shown as output | Right? | Beginner mistake named |
|---|---|---|---|
| A | `3.5` | No | Thinking that a double on the left of `=` makes the division keep its fraction (the current page's own "Watch for") |
| B | `3.0` | Yes | — |

Feedback:

- A: "You chose A. `7 / 2` divides two ints, so it gives 3 before anything is stored. The double then holds 3.0."
- B: "You chose B. Output matches. The int division gives 3 first. Storing it in a double makes 3.0, but the fraction is already gone."
- No choice: "Answer: `3.0`. The int division gives 3 before the double stores it."

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (`(double)(7 / 2)`; prints 3.0 and 3.0): stays as optional.
- Step 3 (`7.0 / 2`; prints 3.5 and 3.0): stays as optional.
- Step 4 (the types at the moment of division): goes; the Walkthrough table covers it.

### Fix this code

**Instruction:** This program should print the exact mean, `3.5`. It prints `3.0`. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    int total = 7;
    int count = 2;
    double mean = total / count;
    printf("%.1f\n", mean);
    return 0;
}
```

Faulty output: `3.0`

**Expected output after a correct fix:** `3.5`

**Check:** Output matches `3.5`, and a variant run passes: `total = 7` changed to `total = 9` (pattern `\btotal\s*=\s*7\b`) must print `4.5`.

**Correct fixes, all accepted (GCC and TinyCC):**

- `(double)total / count`
- `total / (double)count`
- `1.0 * total / count`
- `(float)total / count`
- `double total = 7;` on line 4

**Hints:**

- Output `3.0` from `(double)(total / count)`: "The parentheses make the int division happen first, so the cast gets 3. Convert a number before dividing."
- Output `3.0` from `total / count * 1.0`: "The division runs first and gives 3. Multiplying by 1.0 afterwards is too late."
- Output right but the variant fails (`3.5` typed in): "The page changed total to 9 and the mean did not change. Work it out from `total` and `count`."
- General: "A double on the left does not help. Make one of the two numbers a double before dividing."

### Owner decisions for 2.4

- Starter reshaped; update `tests/try-it-edits.json` (the outputs become `3.0\n3.0` and `3.5\n3.0`).

---

## 2.5 Unsigned numbers wrap around

### Starter program (unchanged)

```c
#include <stdio.h>
#include <limits.h>

int main(void) {
    unsigned int value = 0;
    value = value - 1;
    printf("%u\n", value);
    printf("%u\n", UINT_MAX);
    return 0;
}
```

Output:

```
4294967295
4294967295
```

### Prediction

**Question:** `value` starts at 0, and line 6 subtracts 1. What does line 7 print?

| Choice | Shown as output | Right? | Beginner mistake named |
|---|---|---|---|
| A | `-1` | No | Expecting ordinary arithmetic and forgetting that an unsigned int holds no negative numbers |
| B | `0` | No | Thinking the value stops at the bottom of the range |
| C | `4294967295` | Yes | — |

Feedback:

- A: "You chose A. An unsigned int holds no negative numbers. Below 0 it wraps around to the largest value."
- B: "You chose B. It does not stop at 0. It continues from the top of the range: the largest value, shown on the next line."
- C: "You chose C. Output matches. 0 − 1 wraps to the largest unsigned int, the same number as `UINT_MAX` on the next line."
- No choice: "Answer: `4294967295`. Below 0, an unsigned int wraps to its largest value."

The title says "wrap around", which hints at C. Beginners who do not yet know what wrapping means still choose A or B, so the prediction stays.

### Optional steps from the current Try it

- Step 1: goes.
- Step 2 (subtract 2; prints 4294967294): stays as optional, with step 4's question folded in ("In the 4-bit table, what would 0 minus 2 give?").
- Step 3 (`printf("%d\n", 0 - 1);` with plain ints; prints −1): stays as optional.
- Step 4: goes (folded into step 2).

### Fix this code

**Instruction:** This program should print the wrapped value, `4294967295`. It prints `-1`. It has one fault.

**Faulty program:**

```c
#include <stdio.h>

int main(void) {
    unsigned int value = 0;
    value = value - 1;
    printf("%d\n", value);
    return 0;
}
```

Faulty output: `-1`, with no warning from GCC (`-Wall -Wextra`) or TinyCC. This is the mistake the current "Watch for" describes.

**Expected output after a correct fix:** `4294967295`

**Check:** Output matches `4294967295`, and a variant run passes: `value - 1` changed to `value - 2` (pattern `value\s*-\s*1\b`) must print `4294967294`.

**Correct fixes:** `%u` on line 6. Accepted.

**Hints:**

- Output still `-1` (`unsigned` removed from line 4): "With a plain int nothing wraps, and −1 is the true answer. Keep the unsigned int and fix how line 6 prints it."
- Output `ffffffff` (`%x`): "That is the same value written in hexadecimal. Use the conversion for an unsigned int in decimal."
- Output right but the variant fails (`4294967295` typed in, or `UINT_MAX` printed): "The page subtracted 2 instead of 1 and the output did not change. Print `value` itself."
- General: "The value has wrapped already. `%d` misreads an unsigned int. Which conversion reads it as unsigned?"

**Size letters in the conversion (closed at the owner's request on 2026-12-21):** `%lu`, `%ld`, `%llu` and `%zu` print `4294967295` on 64-bit x86, but only by luck: they read a larger type than the unsigned int passed, which is not defined in C, and the course has not taught them. A source rule refuses any conversion with a size letter (`h`, `hh`, `l`, `ll`, `j`, `z`, `t` or `L`) before the output is checked, on GCC and TinyCC alike, with this hint: "The letters between % and the conversion letter give a size, such as l for long or h for short. They make printf read a different type. The variable `value` is an unsigned int, and those other types come later in the course. Even when the number looks right, it is right only by luck. Use the conversion for an unsigned int, with no size letter." Lessons 1.3, 1.5, 2.2 and 2.3 use the same rule for their int conversions.

### Owner decisions for 2.5

None.

---

## Chapter 2 task: share the biscuits

No prediction: it is a checked exercise with its 14-biscuit re-run. **No change needed.** Step 3 ("change 10 to 14 and predict") is already after the task is done; it can be marked optional.

---

## Questions for the owner

1. **Remove the end-of-lesson quizzes?** Each lesson has a four-choice quiz after the Walkthrough, and today it is what marks the lesson done. With one optional prediction and a fix step that marks the lesson done (CDG-10, CDG-76, CDG-85), the quiz is a second question the learner must get past. **Recommendation: remove all ten.** Their best wrong answers are reused as fix hints above (1.4, 2.4).
2. **1.2: two choices instead of the mock's three?** The third choice, "will not build, because nothing uses the 0", has no beginner mistake I can name, which CDG-78 requires. **Recommendation: two choices.** If you have seen beginners make that mistake, keep it and I will name it.
3. **Re-runs with a changed value, and a no-warnings condition.** Most fix steps here can be passed by typing the answer into `printf`. **Recommendation:** reuse the Chapter 2 task's variant re-run in 1.3, 1.5 and 2.1 to 2.5 (one pattern per lesson, given above). In the GCC-only lessons 1.3 and 2.1, also require that GCC printed no warnings. Both are small additions to the existing check code.
4. **1.4: a starter that does not build, on purpose?** This is the only way to ask about the first run of a broken program before it runs. **Recommendation: yes,** with the intro sentence changed so that it does not answer the question.

## Notes for whoever implements this

- Pages to change beyond the new lesson form: 1.4 starter and intro; 2.1 starter, intro and Try it wording (lines 9 to 12); 2.4 starter. `tests/try-it-edits.json` and `tests/pilot-real-browser.cjs` hold outputs for the old 2.1 and 2.4 starters and for the 1.4 edits; `tests/compiler-compare.cjs` lists edits for 1.3, 1.4, 2.1 and 2.2 that the fix steps replace.
- The chapter pages' progress text says "A lesson is done when you answer its check correctly". Change it to say the fix step marks a lesson done (CDG-75).
- Architecture: an earlier description of the guest said it was 32-bit x86. The repository says otherwise. `MIGRATION-PILOT.md` lists "the old ... 32-bit guest" under "Not included", the pages name the "v64 c-dev guest", and the TinyCC command on `migrate/runtime-switch` links from `/usr/lib/x86_64-linux-gnu`. Every program here was run both as 64-bit and with `-m32`. The only differences are in undefined output (2.1 fault) and the untaught `%ld` attempt in 2.5.

## What I verified

Tools (local, not the course guest): GCC 12.4.0 (`gcc-12`, Ubuntu 24.04), GCC 13.3.0, GCC 12.4.0 with `-m32` (32-bit x86, gcc-12-multilib), and TinyCC 0.9.27 (x86-64, host glibc). GCC used the course's flags from `site/machine.mjs`: `-std=c17 -Wall -Wextra`. TinyCC used `-Wall`, as in the runtime's TinyCC command.

Verified:

- Every program in this draft compiled and ran with all four compilers: every starter, Try it edit, faulty program, listed correct fix and listed wrong attempt (95 programs). Outputs and exit statuses quoted here are the real ones. Outputs were identical on all four, except the 2.1 faulty program (undefined, different every time) and the 2.5 `%ld` attempt (−1 on `-m32`).
- Each prediction's right answer is the real output.
- Each faulty program shows only the stated fault. 1.2 and 2.5 build with no warnings on GCC and TinyCC. 1.3 has the one stated warning at 4:12. 2.1 has the one stated warning at 5:14. The 1.4 starter's first error is at 4:22. The 1.4 faulty program gives four messages at 4:12, 4:12, 5:5 and 5:14. Both match the current 1.4 Walkthrough, which was captured on GCC 12.2 in the guest.
- Each check rule was applied by a script that copies the page's `compareOutput` rules, the variant regex replacement and the no-warnings condition. With GCC 12, GCC 12 `-m32` and TinyCC, every listed correct fix passed and every listed wrong attempt failed with the reason its hint expects. The exceptions are as stated: the 1.3 single-`%` attempt passes on TinyCC (1.3 is GCC only), and the 2.5 `%lu` and `%ld` attempts, which the source rule above now refuses.
- The 2.1 starter's `bool` with `%d` gives no GCC warning, so choice C there is wrong.
- Program sizes: every starter and faulty program fits in 14 lines; all but 2.1 (14) fit in 11. Widest lines: 39 characters (2.2 starter line 8, 2.3 fault line 6); all others 38 or fewer.

Not verified:

- Nothing was run in the course's own guest (GCC 12.2 in Browser Linux), and the repository's browser tests were not run. GCC 12.4 was used as the closest local version. Its 1.4 messages match the GCC 12.2 text on the current page, but other message wording could differ slightly in 12.2.
- The guest's TinyCC build (with its own `-nostdlib` flags) was not used; the local TinyCC 0.9.27 links against the host's glibc.
- No page was built, so how the prediction box, hints and variant re-run look and behave is not checked.
