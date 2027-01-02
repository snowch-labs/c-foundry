# Chapters 1–2 migration pilot

## Status

Draft for owner review. Under [RELEASE.md](RELEASE.md), merging this pull request is the approval, and deploys these pages. On 2026-12-20 the owner decided to remove the “not approved for deployment” sentence from the pilot pages and to reword the home page link for learners. `course.sha256` and `pages.sha256` record this pilot's `site/` and its plain build, as `main` requires of every content change.

## Source and authorization

- Source: the owner's earlier private C Foundry repository at `91694df43ddf08da9c0ed27a93d9068ee6a72a2a`. Its name is not recorded here because it is private.
- Target: `snowch-labs/c-foundry`. The pilot was first written against `183eee68bf7164696f8a4a17d40416e6ce3e8602` and has since been merged with `main`, including the release pipeline.
- Runtime: the runtime-linux release pinned in `runtime.json`. The pilot was written on `snowch-labs/course-and-lab-shared`'s Browser Linux `v0.1.0-rc.4`, v64 c-dev.
- App shell and test harness: `snowch-labs/course-and-lab-shared` at `f5872ec01cd70eba0784598d1ecb4143b902467d`.
- The old repository's `LICENSE` at the source revision says “All rights reserved” for original material. The repository owner, who administers both repositories, requested this limited migration pilot, then asked to adopt shared's MIT licence and checks. The target `LICENSE` and shipped `site/LICENSE.txt` record that request for original course work; third-party material retains its terms. The owner's statement of 2026-12-20 on authorship and scope is recorded in `REVIEW.md`.
- On 2026-12-20 the owner stated that they wrote the original lessons with AI tools and that no other person contributed. Which tools were used is not recorded. The owner was not sure whether any material derives from a textbook, another course or a website. A search-based originality check that day found no copied or closely paraphrased text. It cannot prove originality. `REVIEW.md` records its limits.
- No third-party manual texts, CUDA material, old emulator binaries or old generated course archives are included.

## Included

- All five core topics from Chapter 1, `first-program`.
- All five core topics from Chapter 2, `values`.
- Explanations, complete C examples, expected outputs, walkthroughs, pitfalls, understanding checks and example tables for every core topic. On 2026-12-20 the pages were revised against two reviews and the shared course design guide. Every lesson now has a specific prediction, a numbered Try it list, an answer check with feedback for each option and an explanation, and a takeaway. On 2026-12-21 the lesson form replaced the typed prediction and the answer check (see below). Each chapter ends with a task whose output the page compares with a target.
- Lesson 1.4 teaches the location shape of a GCC message and quotes the message that GCC 12.2 prints on this page. Lesson 2.5 teaches one idea, unsigned wrap; it says in one sentence that int overflow has no defined result and is not covered.
- Static chapter navigation, prediction fields, editable source, local draft persistence, reset confirmation, quiz feedback and shared-v64 GCC build/run controls.
- Previous successful output remains visible and labelled when a later build fails.
- Each lesson's choice, example and fix drafts, last output and done mark are kept in this browser under the lesson's draft key. Output from an earlier visit is marked as such, and a failure to start Linux does not replace the last output. The chapter page and the chapter task say how many parts are done. The home page reads the same records: it lists every chapter and lesson with these done marks, and its Start or Continue link leads to the first lesson not done.
- Linux's state and its controls are in the shared header's Code runner panel. Each page has one "Source and licences" block in its footer. It is one line, closed by default, and opens without scripts. It holds the runtime name and version, the notices and every source file with its size and SHA-256. A "Source and licences" link beside Build and run opens it at every width without changing the page. The first-start introduction and Settings hold the same links in one closed line, and the Code runner panel links to the block. The two warnings, "Use trusted code only" and "Keep secrets out of the guest", are the block's first line and are in plain sight in the introduction. A lesson has no line about the runtime.
- The lessons share one module, `site/machine.mjs`. It opens the runtime that `runtime.json` pins in a frame, and every lesson builds through that frame. A lesson page uses GCC unless the learner chooses TinyCC, which only the runtime's prepared snapshot has. The choice is in Settings. After three slow builds with GCC in a row, one notice offers TinyCC. Lessons 1.3, 1.4 and 2.1 always use GCC, and Settings says so there, because their text relies on GCC's warnings or messages. `tests/compiler-compare.cjs` builds every lesson's code and edits with both compilers to find such lessons.
- The prototype home lesson was removed on 2026-12-21. The home page is now the course's contents.

## Adaptations

- “Console” and “Run code” now refer to the pilot's “Output” and “Build and run” controls.
- Old lesson links within chapters 1 and 2 point to the new lesson pages.
- The first build starts shared Linux lazily. One guest serves both chapters, and it runs one build at a time.

## The lesson form

- The owner approved a lesson redesign on 2026-12-21. The approved draft is in `docs/lesson-form-draft.md`. It follows the shared course design guide, "The lesson form".
- Each lesson shows its program first, then one question answered by tapping a choice, with two to four choices. Lesson 1.5 takes one typed number instead. A guess is optional: Build and run works without one.
- The first run of the unchanged program marks the choice, with a short reason, and shows the walkthrough. Before that run the question box cannot be closed, and output saved from an earlier visit stays hidden. After it the learner can close and reopen the box.
- Then "Fix this code" loads a version with one fault into the editor, with a one-line instruction. The page builds the learner's program and checks the output. A wrong attempt gets a hint for that mistake, or a general hint.
- Lessons 1.3, 1.5 and 2.1 to 2.5 also re-run the program with one value changed, as the Chapter 2 task does, so typing the expected output into printf does not pass. Lessons 1.3 and 2.1 also need a program GCC builds without warnings.
- Passing the fix step marks the lesson done. The end-of-lesson quizzes, the typed predictions and the "Expected output" blocks are gone.
- Lesson 1.4 starts with a program that does not build, on purpose: the lesson is about reading compiler errors.
- Without scripts every part is shown as text: the program, the question and its choices, the walkthrough, and the faulty program with its instruction.
- Work saved before the lesson form is kept: a done lesson stays done, and a saved draft stays in the editor. An untouched copy of an old starter (lessons 1.4, 2.1, 2.2 and 2.4 changed theirs) gives way to the new one. A saved typed prediction or quiz answer is dropped without a message, and the record is rewritten without it on the first visit.
- A fix step can also hold a source rule: a hint with the phase `source` and a `data-when-source` pattern. When the learner's program matches it, the step does not pass, whatever the output, that hint is shown, and the status line says why. It is checked after the program builds and runs, before the output. The rule reads only the text of the program's string literals, with comments dropped and each `%%` removed, so the `%` operator or a comment such as "100% loaded" never matches it. A `data-when-code` pattern reads the rest of the program, without strings and comments. Lesson 3.4 refuses a single `&` or `|` with it. One sign alone gives the right answer here, but it is another operator, which the course has not taught. In a program that asks for input the rule comes after the output, so the hint says first that the output is right.
- A fix step may have other words for a program that passes in another way than its answer: a `data-fix-pass` template with a `data-when-code` pattern, read as a source rule's. The first that matches is shown in place of the usual words (`praise` in `fixVerdict`), so the words stay true for that program. Lesson 14.6 uses this for a static variable inside the function.
- A changed-value re-run can change a second line as well (`data-fix-variant-also-*`). Lesson 2.2 uses this. If the re-run cannot find a line it changes, the step does not pass, the status line names the line it could not find, and a hint says to keep it. It is never a silent refusal.
- Each lesson's content is data in its page: the choices with their feedback, the faulty program, the expected output, the changed-value re-run and the hints. `site/chapters/pilot.mjs` holds the one implementation.
- The task pages mark their last step, which comes after the task is done, as optional.

Repeating a lesson, from 2026-12-22. A learner can repeat any question, any fix step and any lesson without clearing browser data:

- An answered question has a "Try again" button. It clears that answer and its feedback, puts the example back as given, hides its output and closes the walkthrough, because both show the answer. It asks first only if the learner changed the example. The next run of the example marks the new guess. The walkthrough stays closed until then, also on a later visit. The fix and the done mark stay. A tap on a choice in the first half second is ignored, because it is the second half of a double tap.
- A passed fix has a "Try again" button that loads the faulty program afresh. "Load the faulty program again" does the same after a failed attempt, or from the example. Each asks before clearing the learner's changes. A lesson that is done stays done, whatever the next result is.
- "Start this lesson again" is at the end of every lesson, and "Start this task again" at the end of a chapter task. After one confirmation the page is as on a first visit, and its saved work is removed, with its done mark. It asks whenever this browser holds work for the lesson, also work saved from another tab. The other lessons, the compiler choice, the saved copy of Linux and a running Linux are not touched.
- `site/chapters/pilot.mjs` makes these buttons, so every lesson page has them and a page without scripts shows none. The saved record has a new field, `opened`: the walkthrough and the fix step stay in reach while a question is answered again. A record without it is read as before.
- `tests/repeat-browser.cjs` repeats every page and compares all other saved data byte for byte. `tests/pilot-real-browser.cjs` repeats a question, a fix and a task on real Linux.
- A restart leaves a short record with only a made-up id, `started`, and every later record of that lesson carries the id. A tab that finds an id it does not know shows what is saved now: the start, or the later work. It checks when another tab changes the record, when the browser shows a kept page again, and before each write, so an older copy is never saved over a restart. The result of a build still running there is dropped.
- A record that is only gone is not a restart: the learner cleared browser data. The program stays on screen, and the next key saves it again.
- Before a run, the sentence in Output wraps. The note "This block is wider than the screen" is only for real output or code that is wider.

Differences from the approved draft, accepted by the owner on 2026-12-21:

- Some questions, feedback and hints are reworded so that inline code follows the course's rules: no code with spaces inline, no sentence that starts with code, and no punctuation straight after code. For example "the return line" stands for `return 0;`.
- Lesson 1.2, choice Yes: the last sentence says the status line shows the number when it is not 0. The status line does not show status 0.
- Lessons other than 1.2 say "Fixed. Your program prints the expected output." on a pass. The draft gave a pass message for 1.2 only. Where the page re-runs with a changed value, the status line says that run passed too.
- The walkthrough, the optional steps, Watch for and the takeaway sit in one box that opens after the first run and closes when the faulty program loads, so the code, Output and the fix stay close together on a phone. It reopens with a tap.
- The choice is marked only by a run of the unchanged program. A run of edited code says to reset the example to see the answer.
- In the fix step a "Back to the example" button returns to the example, and the learner's fix is kept.
- While the faulty program is in the editor, the closed question box is labelled "Earlier: your guess", so it does not read as a guess about the code shown. It keeps the question and the result.
- Lesson 2.5's gap is closed at the owner's request on 2026-12-21. A conversion with a size letter, such as `%lu`, `%ld`, `%llu` or `%zu`, can print the right value here by luck, but it reads a different type and the course has not taught it. The fix step refuses it, with its own hint, on GCC and TinyCC alike. Lessons 1.3, 1.5, 2.2 and 2.3 refuse size letters on their int conversions in the same way.
- `tests/fix-steps.json` adds one wrong attempt to lesson 2.1: the number typed in while the variable is still used, which builds without warnings and fails the re-run.

Changes after an independent review of the lesson form on 2026-12-21:

- Lesson 2.2's re-run sets points to 10 and also changes the new bonus from 4 to 6, and expects `score=16`. A bonus typed in by hand (`score = score + 2;`, `score = points + 4;`, printing `score + 2`) no longer passes. The draft's accepted fix "bonus created with 4", with the assignment removed, is now refused with a hint to keep that line: the task says the bonus changes to 4.
- Lesson 2.4's re-run sets total to 8 and expects `4.0`, so adding 0.5 to the int division fails.
- Lesson 2.5's re-run starts value at 5 in place of 0 and expects 4, so `value--`, `value -= 1` and `value - 1u` are found. Its size-letter hint says the course has not yet taught the types that need a size letter, which is also true for a cast with a matching conversion such as `(long long)value` with `%lld`. That fix is refused.
- The size-letter hints in all five lessons are plainer and true for every size letter.
- On a phone no line of an example, faulty program or task starter wraps from 360 px wide. The code font follows the width of the editor, up to 16 px. Every program line keeps to 36 characters, which `tests/test_pilot.py` checks, and `pilot-browser.cjs` measures each line at 360, 390 and 480 px. At 320 px the lines fit as well, and wrapping stays as a fallback for lines the learner makes longer; the editor grows with its text, so nothing is hidden. A textarea cannot indent a wrapped line, so it continues at the left edge.
- To keep lines short: lesson 2.2's example uses `price` and `count` in place of `unit_price` and `quantity`; lesson 2.4's example uses `first` and `second` (before: `exact` and `truncated`, which gave the answer away); lesson 2.3's faulty program prints `2 h` and `15 min` in place of `2 hours` and `15 minutes`; the Chapter 2 task's starter comment is on two lines. An untouched saved copy of the earlier 2.2 or 2.4 starter gives way to the new one.
- A code font under 16 px can make iOS Safari zoom in when the editor gets focus. This is not tested on a real phone.
- The program comes before the question in the page as well as on screen. On wide screens the program and Output are on the left, and the question, the walkthrough and the fix step on the right.
- Questions that name a line also say which line it is, such as "the last printf line, line 7". The editor shows line numbers from 2026-12-24.
- In fix mode the editor's card says "Fix this program" and shows the fix instruction above the code.
- Reviewed and accepted on recheck: 2.2 refuses "bonus created with 4", because it removes the change the task names; 2.5 refuses the `(long long)` cast with `%lld`, as not yet taught, with a hint that says so; and the 1.5 extra-newline route stays open.
- Reviewed and accepted, not refused: `%u` on a non-negative int (lessons 1.3, 1.5, 2.2 and 2.3), which prints the right value on both compilers with no warning and which the standard allows when the value fits both types; and `%.1lf` on a double (lessons 2.1 and 2.4), which since C99 is exactly `%.1f`.
- Left open, and accepted on recheck: in lesson 1.5 a learner can print the newline with a second `printf` and then print `written + 1`. It meets the goal by both runs, and adding 1 for the newline still shows the lesson's idea.

## A lesson in steps

From 2026-12-22 a lesson page can show the lesson form as four steps. Lesson 1.2 was the first one. All ten lessons of chapters 1 and 2 are in steps now. The two chapter tasks have no steps, and work as before. Where a list above describes the long form, such as the box that opens and closes, or the "Back to the example" button, the steps replace that part.

- The steps are: Read the program and guess, Run the program, What happened, Fix a program and check it. One step is open. The others are rows with a title and, when finished, a tick and a result.
- A page opts in with `<ol class="steps">` inside its lesson form. `site/chapters/steps.mjs` does the rest, so the record, the checks and the hints stay in `site/chapters/pilot.mjs`, once. The page holds four `<li class="step">`, each with a heading and its parts. Without scripts they are all open, in order. Printing opens them all too.
- A step is a heading with a button, not a `<details>`, so that a list of headings has the steps. A closed step uses `hidden="until-found"`, so a browser that supports it finds text there.
- Nothing is locked, and no step opens or closes by itself. A Next button waits instead.
- A learner may be early, late or out of order in any step. One rule holds for all of them: the text names only what is on the page at that moment, and the one main button does what is needed next. "Early and out of order", below, lists the states.
- Below 768 px the program, and the part with Build and run, move into the open step. From 768 px they stay on the left, and the steps are on the right.
- Each step has an address, `#step-1` to `#step-4`. Back goes to the step before. A visit without one opens the step where the learner was.
- The page moves only as far as a first look at the step needs. It glides, or moves at once when the device asks for less motion.
- The record has five more fields: `step`, `ran`, `told`, `fixed` and, in a lesson whose fix program changed, `fixVersion`. `fixed` says that the kept fix has passed, so a finished lesson never says again that its program has a fault. Everything else is as in the long form. So work from the long form opens at its step, and the long form reads a record from the steps as its own.
- Each program keeps its output and its hint while the learner looks at another step.
- Less is said. No Run last build, no "Not built yet", and no second copy of a check's result in the status line. The line and column show only while the editor has the focus. "Edits are saved in this browser." shows once in a browser (`c-foundry:edits-said`). A problem with saving always shows. The reset button shows when there is something to reset.

The program to fix is not the example. The learner can open the example in step 4, so a fix that is the example word for word can be passed by copying it. Six fix programs of the approved draft changed for that reason:

| Lesson | Was | Now |
| --- | --- | --- |
| 1.1 | Hello, C! on two lines | Good morning! on two lines |
| 1.2 | First, Second, with `return` between | Ready, Set, Go, with `return` before Go |
| 1.3 | `Count: %%d` with 3 | `Loaded: %%d%%` with 65, so one of the two `%%` is right |
| 1.5 | Hi! and count=4 | Welcome and count=8 |
| 2.1 | distance 2.5 to one digit | price 4.75 to two digits |
| 2.5 | 0 minus 1 | 3 minus 5 |

- `test_copying_the_example_does_not_pass_<lesson>`, one test for each lesson, tries the whole example, and each of its lines in place of each line of the faulty program.
- `data-fix-version` goes up when a fix program changes. A record with work on another version gets the new program, and the step says "This step has a new program since your last visit." The record keeps that news (`newFix`) until the learner has opened step 4. A learner who had changed the old program also reads that this work is not in the editor. It is kept (`oldFix`), and stands under "Your old program" at the end of the step, with a button to copy it, until the new program is fixed. `<template data-old-faulty>` holds each earlier program as given, so an untouched one is not taken for work. A finished lesson stays finished.
- `data-question-version` does the same for a question whose program changed. A guess about the old one is cleared, the question is asked again, and step 1 says "This program and its question are new since your last visit, so your guess is cleared." (`newQuestion`) The done mark, the fix and a changed example stay.
- When a build fails in step 4 and no hint knows the mistake, the box above the code gives the compiler's first error and its line. Output is below the code, out of sight on a phone.
- Step 4 shows the wanted output as a block, `[data-fix-wanted]`, under the goal and in the look of Output. The goal says what the program should do and what is wrong, and does not spell the output out in a sentence: a learner had typed the "and" of such a sentence into the program.
- A hint says where in the program the change goes, not only what is missing. With the general hint, "Compare with the expected output" stands open. It shows what the program printed, because Output may be a screen away.
- A hint must be true for every program that gets it, and it does not give the answer. `tests/fix-tries.json` holds programs that a tester typed, each with the reply it should get.
- When a program crashes or hands back a number other than 0, and no hint knows the mistake, the box says so in plain words instead of giving the general hint about the output.
- A closed step gives the whole choice, "Your guess: B, 3.0" and "The answer was B, 3.0", so that nobody has to open step 1 again to see what B was. A long choice is cut at 40 characters.
- After three wrong tries, the page offers "Show the answer", a closed line under the hint. Open, it shows the line or lines that change and one sentence on why, from `<template data-answer>` in the page. It never changes the learner's program, and the step passes only when the learner runs a right one. The two chapter tasks have it too, under Output. A build that fails is a try; a stopped build, and a compiler that ran out of time, are not. Three builds of the same program count too: a learner with no idea what to try also needs the answer. The count, `tries`, is in the lesson's record. It starts again when a program passes, with "Try again" on a fixed program, with "Start this lesson again" and with a new program to fix. `test_every_answer_is_right` puts each answer in place of the lines it names (`data-answer-lines`) and gives it to the page's own check.
- The home card says "Continue: Lesson 1.3 …", or "Continue: Chapter 1 task: write a program". It leads to the first lesson that is not done, which need not be where the learner was. A chapter page starts with its lessons; what is not included yet and which versions were used stand under the list. Settings says that no lesson needs the add-on tools.
- `site/icon.svg` is the tab icon of every page: the C of the header mark, drawn as one stroke.

Changed for every lesson at the same time:

- One lesson open in two tabs: each tab takes in what the other saved, when it is saved, when the learner comes back to the tab, and before each write. A tab writes only the parts that it changed itself. So no tab takes away a done mark, and none writes an older fix, example or guess over a newer one. When the program in the editor changes that way, the line above it says "You changed this program in another tab. This tab now shows the newer version." Only "Start this lesson again" takes a done mark away. A reset example is followed too: Reset example leaves a record, not nothing. A guess alone clears no Output in the other tab.
- A tab that still shows the course from before the steps takes nothing in, and writes its own copy. The new page keeps the fix and the done mark that it knows, and writes them back at once. It cannot do that when no new tab is open.
- "Start this lesson again" during a build says "Wait for the build to finish, then start again. To stop the build, use Code runner at the top of the page.", beside the button. The status line keeps saying what Linux is doing.

### Programs that ask for input

Chapter 3 is made of them, with lesson 3.1 as the pattern. In Chapter 4 they are lesson 4.6 and the task. They need runtime-linux v0.2.0-rc.3 or later. With an older version a build says that this version of Linux cannot do that, and that trying again will not help.

- The page says so with `data-typed` on its article: the phone keyboard. Every question of chapter 3 wants a number, so it is `number`, with the switch to letters (`auto` would read the question). `[data-stop]` is Stop program. `[data-fix-inputs]` takes the place of the expected output.
- The typing area is the shared shell's `program-input.mjs` and `.css`, copied by `shell_import.py`. `machine.mjs` drives the program with the shell's `guest.console`.
- In step 2 the program stands above Build and run, not folded below it, so the learner sees the line that waits.
- The learner's own run comes first. When it ends, the page types the lines of `[data-fix-inputs]` into the same build, one run for each set, and compares every turn. What the learner typed never decides the result.
- Where the learner types several lines, `data-lines` and `data-fix-lines` name them for step 2 and step 4. They stand above the field too, because on a phone the step's text is then out of sight.
- A hint says only what is sure. Its pattern must fit that cause alone, and each cause has a wrong attempt in the tests. When the page cannot be sure, the hint asks a question about the goal, and the page says what it typed, what the program printed and what it should print. `data-when-turn` tells a program that never asked (`^0$`) from one that ended later.
- Step 4 shows the wanted output under the goal, `[data-fix-wanted]`, as Output shows it: the question, the typed number in bold, and the rest. It is the first set of `[data-fix-inputs]`, and a test compares the two. The goal does not spell the output out in a sentence.
- After three wrong tries a page offers "Show the answer", a closed line under the hint: the line or lines that change, and one sentence on why, from `<template data-answer>`. It never changes the learner's program. The chapter task has it too. A stopped program is no try. The count, `tries`, is in the lesson's record.
- When a program crashes and no hint knows the mistake, the box says so in plain words, not the general hint about the output.
- `tests/typed-steps.json` lists the fixes and the wrong attempts. `tests/test_typed_input.py` checks them with the host GCC, and `tests/typed-input-real.cjs` runs the lesson on real Linux. The group `asks` of `tests/steps-browser.cjs` checks each answer and its text, five widths and 200% text without Linux.

### The lesson moves forward

Each step has what the learner needs there. From 768 px the program, Build and run, and Output stand beside the steps. On a phone, steps 2 and 4 hold all three. Step 1 holds the program, because nothing is to be run yet. Step 3 holds the program, and Build and run and Output come into it when the learner opens "Try it". No step sends the learner back to an earlier one. When step 3 speaks of what the program printed, it shows that output, as a block (`data-step-output`) or in its table or sentences: `test_step_3_shows_the_output_it_speaks_of`. The block as the page came is the output of the example as given. After the learner has run that example, the block holds the output of their run. After a run of a changed example it holds the given output again, and the line above it says "You changed the example. The given program prints:", or the lesson's own words in `data-changed`. The lesson's record keeps which, so a reload shows the same (`pilot.mjs`, `showYours`; `tests/your-run-real.cjs`). In `tests/steps-browser.cjs`, `forward` checks this for every lesson on a phone and a tablet, and `steady` measures that Build and run stays where it is while a program runs. When a check in step 4 ends, the page may still scroll to bring the hint into view.

An example may stop itself on purpose, as in lesson 4.7. Its entry in `tests/fix-steps.json` then has `starterStatus`, the exit status that the page shows, and `starterError`, a part of the message.

The chapter's lessons, in the order that the owner agreed on 2026-12-23. Each guess says which value the learner types, and its answer is about that value, so it stays true when the learner types another one:

| Lesson | Program | Guess | Fault to fix |
| --- | --- | --- | --- |
| 3.1 A program that asks | The cost of tickets | What Output shows before you type | `scanf` gets the value, not the place |
| 3.2 if and else | A ticket by age, under 12 | Exactly 12: one part, and not the first | A lift for 8 or fewer that refuses 8 |
| 3.3 else if | Mild, Hot or Cold | 30, which two conditions let through: the first one wins | Medals by marks, with two separate `if` lines |
| 3.4 Combining conditions | Half price by age, with “or”, and a club, with “and” | 70, which one side of each lets through | Opening hours joined with “or” |
| 3.5 while | Biscuits, one taken in each pass | 3: the last pass still prints 0 | Saving coins, with no line that adds them |
| 3.6 Asking again | Stars from 1 to 5 | 9, 0 and 5: how often it asks | A day from 1 to 31, with no second `scanf` |
| 3.7 for | Rows, counted from 0 | 3: the count ends before 3 | The 3 times table, which leaves out its last line |
| 3.8 A running total | Prices until 0 | 5, 8 and 0: the 0 ends the loop and keeps the total | Kilometres of three days, where each replaces the last |

The chapter ends with a task, the coffee card. It asks how many coffees, asks again below 1, prints a line for each one, every third one free, and then the total.

### A chapter task that asks

The task has no steps. The learner writes the program and runs it. When it ends by itself, the page types its own lines into it, as in a fix step:

- `[data-task-inputs]` holds the lines and turns, in the form of `[data-fix-inputs]`.
- `template[data-task-hint]` holds a hint, with the phases and patterns of a fix hint. `data-hint-general` and `data-task-pass` hold the other two texts.
- The result stands in `[data-task-feedback]`, below Output. A pass marks the task done.

The programs that must pass or fail are under `tasks` in `tests/typed-steps.json`. The other two tasks keep their target output.

For each limit that a goal names, `[data-fix-inputs]` has the last value on each side of it, so a moved limit does not pass.

### Early and out of order

The first owner test on a phone found a dead end: What happened, opened before any run, said to run the program, had no button for it, and had "Next: fix a program" as its main button. Each state below has its own text and at most one main button, and a test in the group `early` of `tests/steps-browser.cjs`. All of it is in `steps.mjs`, so a converted lesson has it too.

| Step | State | Text | Main button |
| --- | --- | --- | --- |
| 1 | No guess yet | The question | None. "Go to step 2 without a guess" is a plain button. |
| 1 | A guess, before a run | The question | Next: run the program |
| 1 | The program ran, with or without a guess: from step 1 on a wide screen, or step 1 opened again | The answer | Next: what happened |
| 1 | The fix is being checked | The example comes back when this build ends. (No question, and no code on a phone.) | Next: what happened, or Next: run the program before the first run |
| 2 | Before a run | The step's own line | Build and run. There is no Next yet. |
| 2 | A build runs | The status line says what Linux is doing | Build and run, dimmed |
| 2 | The run ended | Output | Next: what happened |
| 2 | Changed code, before a run | You have changed the program. The question is about the program as given. | Build and run, with Reset example as a second button |
| 2 | Changed code ran | Output is from the changed program. The question is about the program as given. | Reset example |
| 2 | The program as given did not build, as planned (lesson 1.4) | The build failed, as this lesson planned. Step 2 says why. | Next: what happened |
| 2 | Changed code did not build | The status line, and main.c opens with its own Reset example | Build and run |
| 2 | Stopped, or Linux failed | The status line says why | Build and run |
| 2 | The fix is being checked | The example comes back when this build ends. | Next: what happened, or Build and run, dimmed, before the first run |
| 3 | Before a run, after Try again, or after Start this lesson again | Run the program first. The answer comes here when the program ends. | Go to step 2: Run the program |
| 3 | A build runs | The program has not finished. The answer comes here when the program ends. | Go to step 2: See the program run |
| 3 | Stopped, or Linux failed | The program did not finish. Step 2 says why. | Go to step 2: Run the program again |
| 3 | Changed code, not answered | The question is about the program as given. You have changed the program. | Go to step 2: Reset and run (See the program run, while it runs) |
| 3 | Answered | The answer and why | Next: fix a program |
| 4 | At any time, also first | The goal and the wanted output. Change main.c and then choose Build and run. | Build and run |
| 4 | A build of the example runs | The program to fix comes when this build ends. (No goal, and no code on a phone.) | Build and run, dimmed |
| 4 | That build stopped, or Linux failed | The goal, and the status line says why | Build and run |
| 4 | Not fixed yet | The hint, or the first error when the build failed and no hint fits, or that the program crashed or did not end | Build and run |
| 4 | The program to fix changed since the last visit | That there is a new program, where the work on the old one is, and that a finished lesson stays done. Then the goal. | Build and run |
| 4 | Fixed | The goal, Fixed, and that the lesson is done | Next: the next lesson |
| 4 | Fixed, on a later visit | That the lesson is done, and Try again. No goal, because this program has no fault now. | Next: the next lesson |
| 4 | The fix is changed again, or the faulty program is back | The goal | Build and run |

A program that asks for input adds these. While it runs, Stop program stands in the place of Build and run:

| Step | State | Text | Main button |
| --- | --- | --- | --- |
| 2 and 4 | The program waits | The program is waiting for you. | Enter, beside the field |
| 2 and 4 | The program works on a line, or never ends | The program is running. What you enter now waits until it asks. | Enter, with Stop program as a second button |
| 2 and 4 | Changed code, while the program from before runs | You have edited main.c, but the program from before your edit is still running. To run your new program, stop the running program first. | Enter, with Stop program as a second button |
| 2 | Stopped with Stop program | You stopped the program. | Build and run |
| 4 | Stopped with Stop program | You stopped the program. To check your fix, let the program end. | Build and run |
| 2 or 4 | The learner opened the step of the other program | The program in step 2 (or 4) was still waiting for you, so the page stopped it. | As without that program |
| 3 | The example waits | The program is waiting for you to type. The answer comes here when the program ends. | Go to step 2: Type your answer (Enter, on a wide screen: the field is beside it) |
| 3 | A picture to step through (7.1, 7.4, 7.8), before its last frame | Only the words of the current frame. The rest of the step comes with the last frame, and stays on later visits. | Next, in the picture. From three frames on, "Skip to the last line" is a plain button. |
| 4 | The program ended, and the page types its own lines | Checking your program with other input… | Build and run, dimmed |
| 4 | Not fixed yet | The hint, what the page typed, and how the program went wrong. One tap away: its output beside the expected output. | Build and run |

- "As given" is the program that Reset example brings back.
- Before the answer, step 3 leaves out the code, the explanation and Try it. "Next: fix a program" stays, as a second button.
- A reload, and work that the long form saved, come back to one of these states. There are no others.
- The editor never changes during a build. So a step whose program is not there yet says when it comes.
- A closed row shows "Still running" or "The program did not finish" too.
- The result stands in step 2, and a screen reader hears it there when the run ends. In another step it hears "Your guess was right. Step 2 says why."
- On paper the question has the example beside it, also when it is printed from step 4, and Try it is open.

Every lesson is in steps, so the script that turned the long form into steps is gone. `pilot.mjs` still has code for the long form's layout. It can go in a change of its own; reading work that the long form saved has to stay.

`tests/steps-browser.cjs` tests the steps. Its groups `ten`, `fits` and `kept` go through every lesson: each choice, five widths and 200% text, and work saved by the long form in each state.

Wording changed in the nine lessons, because the parts of a lesson are now apart:

- Each lesson's Run the program step says what to look for in Output.
- Lesson 1.4: the mistake is on line 5, after a line that is right, and the question is what Output will show. It tests a common belief: that the lines before a mistake still run. The owner approved this in place of the draft's question. The first build fails on purpose, and the status line says so. Its fix step says to build first to see the message.
- Lesson 2.5: the program is not beside the explanation, so it says which lines and numbers it means. It no longer gives away the answer to the second optional step.

### The shared course style

From 2026-12-24 every page uses the shared sheet `site/shell/course-parts.css`, and `site/c-foundry.css` holds the few parts that only this course has. `course.css` and `pages.css` are gone. `build.py`'s checks compare the shared sheet with shared, and shared's `scripts/course-style.mjs --own c-foundry.css` checks the rest: no colour, no plain element and no shared part in the course's own sheet, and no class that no sheet knows.

What a learner sees:

- The editor has line numbers and is as tall as its program. 36 characters fit from 360 px, without wrapping.
- Every choice has a letter. The saved answers of lesson 1.2 stay Yes and No.
- The row of chapter links at the top is gone. The line above the title leads to the chapter, and the chapter page to the contents.
- "Takeaway" is "Remember", as in the other courses.

### The warnings line, the TinyCC box and the GCC line are gone

They left every page on 2026-12-22, with Run last build. The compiler is chosen in Settings. The warnings are the first line of the Source and licences block and are in the first-start introduction. Lessons 1.3, 1.4 and 2.1 keep `data-compiler="gcc"` on the article, and Settings gives the reason there. A lesson page from before that date needs the same change:

```sh
sed -i -E \
  -e '/^<p class="safety-note">Use trusted code only\. Keep secrets out of the guest\.<\/p>$/d' \
  -e 's|<label class="compiler-choice">.*</label>||' \
  -e 's|<button type="button" data-run disabled>.*</button>||' \
  -e '/^<p class="pilot-runtime">.*<\/p>$/d' \
  -e 's|^(<section [^>]*id="source-and-licences"[^>]*>)$|\1\n<p>Use trusted code only. Keep secrets out of the guest.</p>|' \
  PAGE...
```

`python3 -B runtime_pin.py html .work/runtime` refuses a page whose block lacks the line, or that has it twice.

## One lesson per page

- The owner decided on 2026-12-21 that a course shows one lesson per page. A whole chapter on one page was overwhelming.
- Each lesson and each chapter task has its own page: `chapters/<chapter>/lesson-N/` and `chapters/<chapter>/task/`.
- The owner decided on 2026-12-21 to number Chapter 1's lessons without a gap. Lesson 1.6 became Lesson 1.5, in `lesson-5/`. Its old folder `lesson-6/` holds a short page that leads to `lesson-5/`, with or without scripts. The old `#lesson-6` link leads there too. Work saved in this browser under the old key moves to the new key once. If the new key already holds other work, nothing tells which is newer, so that work stays in use and keeps a done mark from either; the old record is kept under a backup key. Older notes below use the old number.
- The chapter page lists its lessons, each with a one-line objective and a done mark, and the chapter's progress. The objectives replace the separate outcomes list.
- Each lesson page shows its chapter and its place, such as "Lesson 2 of 5", with previous and next links. The last lesson leads to the chapter task, and the Chapter 1 task to Chapter 2.
- An old link such as `chapters/first-program/#lesson-3` reaches the chapter page's entry for that lesson. With scripts it opens the lesson's page and replaces the old address in history.
- On a lesson change, focus moves to the lesson heading, and the new page title is announced.
- The Chapter 1 task leads on to Lesson 2.1, with a link to Chapter 2's list beside it.
- On a phone a lesson page starts with the lesson. The header controls flow beside the name, the subtitle is hidden, and the course links stay on the chapter lists, which the place line links to. The Source and licences block is set more compactly, in two columns on wide screens; it keeps every link, size and SHA-256 in visible static HTML.

## One document and the shared header

- Links between the home page, the chapter pages and the lesson pages swap the page in place (`site/router.mjs`), so Linux keeps running across a lesson or chapter change. Each page is still a whole HTML page at its old address. It loads directly, works without scripts as before, and keeps its deep links. Back and forward swap pages the same way. A reload or a new tab is an ordinary page load. A page that does not load costs the learner nothing (issue 33, first step): the open page, its address, the history and Linux stay, and a message says so. Back and Forward go to the other page only when that page is here, so the address stays that of the open page (`site/entries.mjs`). After one second a line says that the page is loading. A page that sends nothing for 8 seconds counts as one that did not load. When the site answers with no such page, or with a page that is not the course's, the message has a link that loads the address as a new page. `tests/stay-browser.cjs` checks each case, and `tests/document-browser.cjs` checks a running Linux without a connection.
- The header is the shared app shell from `course-and-lab-shared` `platform/shell/src`, copied unchanged into `site/shell/` and pinned in `shell.sha256`. It holds the home link, Code runner, Manuals and Settings. Settings holds the theme, the compiler and the pinned runtime's saved and kept files. Only a learner with an older version of Linux on the device is offered the new one in a lesson, after a program that runs to its end. Lesson pages still need a connection. Manuals is shown because the pages cite the GCC manual and the printf manual page.
- `site/machine.mjs` runs Linux in the pinned runtime's own frame, through the shell's `runtime-frame.mjs`. Saved work stays in the course's own storage keys.
- Leaving a page, a lesson or the home page, while Linux is still starting for its build drops only that build: the start goes on, and a build on the next page waits for it rather than starting Linux again. If that start is stopped or fails, the waiting build ends with the reason, and Linux does not start again.
- Known limit: leaving a page during a build proper (compiling or running) stops that build and Linux, so the next build starts Linux again. This lasts at most one compile and one 30 second run. It needs a per-build cancel in the shared shell's code runner. While a build runs, its lesson's Build and run is busy; the runner refuses a second build with a message.
- `tests/document-browser.cjs` covers the journey across pages, and `tests/header-check.cjs` runs the shared header check.
- Lesson 1.5 (then 1.6) was narrowed to “What printf returns”. It links the Linux manual page for printf, but it does not teach a manual-reading workflow. A fuller documentation lesson is deferred.
- The 2026-12-20 revision removed migration and review wording from the pages. A short line on each chapter page says which parts of the course are not included yet. Lesson pages do not repeat it.
- The shared guest interface limits every file a command writes to 48 KB. The chapter runner writes main.c (up to 48 KB) and runs programs under that limit, but lets the compiler step alone write up to 1 MB, because GCC's assembly and object files are often twice the size of main.c. Without this, dense programs over about 21 KB failed with a GCC internal compiler error. If GCC still reaches the 1 MB limit, the page says so in plain words.
- The Chapter 2 task re-runs a matching program with 14 biscuits, so a program that types the answers into `printf` does not pass. The task checkers ignore spaces at the ends of lines and a missing final newline, and say when they did.

## Not included

- Optional lesson extensions and curated reference sections.
- Bundled manual readers, manual texts, POSIX demonstrations and native checker commands.
- Chapter practices and their old exercise scaffolds.
- The old inline Wasm compiler, 32-bit guest, old service worker and generated native mirrors.
- GPU/CUDA material and all later chapters.

These omissions are review items, not claims that the two chapters are complete migrations.

## Local verification

- `python3 -B tests/test_pilot.py` — passed. Nine C examples compiled with `-std=c17 -Wall -Wextra -Werror` and matched their outputs, and Lesson 1.4's starter failed with its quoted error; chapter structure, the lesson form, local links, anchors, JavaScript syntax and both-theme CSS text-contrast ratios also passed.
- `test_fix_steps` in `tests/test_pilot.py` builds every fix and wrong attempt in `tests/fix-steps.json` with the host GCC, re-runs it with the page's changed value, and checks the page's own verdict and hint. `tests/lesson-form-real.cjs` builds the same programs through the pages in the guest, and checks that a passed fix marks the lesson done on the home page.
- `python3 -B build.py preflight && python3 -B -m unittest discover -s tests` — passed against the pinned shared revision, including the incoming RC.6 tests, licence-drift rejection and chapter-link checks.
- Before the 2026-12-20 revision, a local comparison against the old lesson data confirmed that all ten migrated C sources and expected outputs matched exactly after HTML decoding. The revision changed several examples, including Lessons 1.4, 1.6 and 2.5, so that comparison no longer describes the pages. Their outputs are now captured from GCC 12.2 on the shared guest.
- In the guest, through the chapter pages, `tests/pilot-real-browser.cjs` checks: every starter's output; every Try it edit listed in `tests/try-it-edits.json` (output and exit status); the 1.4 message for the missing semicolon; lesson 1.1's fix step; both chapter tasks, the checker's difference messages and the Chapter 2 re-run with 14 biscuits; a dense 47 KB program; the compiler-limit message; and the missing-`main` hint.
- With the host GCC (version of the machine running the tests, with `-Werror`), `tests/test_pilot.py` checks every starter, the same Try it edits from `tests/try-it-edits.json`, and the task reference solutions, including that a typed-in Chapter 2 answer fails the 14-biscuit re-run.
- `node --check site/chapters/pilot.mjs`, both pilot browser scripts, `bash -n tests/check-browser.sh` and `git diff --check` passed.
- `course.sha256` was regenerated from the reviewed `site/` inputs. `pages.sha256` records the plain build of this revision, as `main` does for each content change.
- `tests/check-browser.sh` runs the browser checks on the pinned runtime: `tests/serve-runtime.cjs` serves the built course and the runtime's version folder on one origin, and the course job downloads the runtime's offline archive and checks its SHA-256. Results for each head are in the PR body. The v0.1 release-mode checks (`tests/release-stub.cjs`, `tests/release-candidate.sh` and its job) are removed: they drove the release loader that the switch retired. `tests/browser.cjs` checks the home page's contents and marks in the same run.

## Verification and review still required

- Fresh full CI and real runtime-linux browser journeys for every new head. Current-head results are recorded in the PR body rather than tracked files, so documentation edits do not invalidate their own evidence.
- The deploy workflow runs `tests/pilot-browser.cjs` and `tests/pilot-real-browser.cjs` on the live site after each deployment and weekly. They first passed there on 2026-12-22.
- Fresh independent licensing subagent review of the exact candidate, including the owner's rights to relicense migrated material, runtime notices, anonymous source access, reporting and retention.
- Independent technical and learning review, independent humanisation review, screen-reader and physical-device checks.
- Beginner observation, independent transfer and delayed recall before any readiness claim.
- The owner's review of the scope line that replaced the review-draft banner, before merging, because the merge is the release approval. The shared acceptance gates and course-specific worksheet are recorded in `REVIEW.md`.

## Editorial review record

The original lesson prose was written by the owner with AI tools, as stated on 2026-12-20. The pilot pages, tests and documents were written by AI coding agents at the owner's direction.

An earlier manual self-check covered the first migration notes, labels and adapted instructions. It removed stale Console/Run-code/export directions.

On 2026-12-20 an AI coding agent revised both chapter pages and then reviewed their wording by hand. The Humanizer skill was not available in that session.

- **What was checked:** all learner-facing text on both chapter pages (intros, predictions, Try it steps, walkthroughs, tables, Watch for notes, quiz options, per-option feedback, explanations, takeaways and tasks), the status, hint and error messages in `site/chapters/pilot.mjs` and `site/chapters/messages.mjs`, and the home page instructions.
- **Method:** the visible text was extracted and each sentence was read against the shared guide's three questions: would you say this to the reader, can the reader tell what happened and what to do next, and does the wording match the lesson, controls and observed behaviour. Quoted compiler messages and outputs were compared with GCC 12.2 on the guest by `tests/pilot-real-browser.cjs`.
- **What changed:** migration and developer wording was removed (the review banner, per-lesson pending notes, “Prototype”, “Build diagnostic”). Repeated prediction questions in Lesson 1.2 were cut. A Watch for note that repeated the lesson was replaced with the pitfall. A claim about other compilers that could not be checked was removed. The Chapter 1 task now says that the status line will report a difference after the planned change. Sentences that the inline-code rules had left without commas were split.
- **Not covered:** the footer, runtime and source links and their labels, runtime notices, and the repository documents.

This was an AI agent's self-review. No human reviewer has checked the wording, and no learner, screen-reader or physical-device testing has been done. Owner review is requested in the draft PR.

### Second pass, 2026-12-20

An independent AI re-review of the pages (a different agent session) found sentences that still failed the guide's questions, including seven stilted "The function `printf`…" openings, quiz feedback that repeated the explanation, run-on quiz options, the same 1.6 rule stated three times, mixed number styles and two answer hints above prediction boxes. A further AI coding agent then revised the pages and repeated the review by hand, as a second pass. The Humanizer skill was not used.

- **What was checked:** every sentence added or changed in this pass on both chapter pages (Lessons 1.1–1.6, 2.1–2.5, both tasks, quiz options, feedback and explanations), and the runner messages added to `site/chapters/messages.mjs` and `site/chapters/pilot.mjs` (task checker results, the 14-biscuit re-run, the compiler-limit message, the missing-`main` hint and the scroll note).
- **Method:** the changed text was extracted from the diff and read against the guide's three questions, and every claim about C or GCC was checked against output captured in the guest. The two reference links were opened: the GCC 12.2 manual (it says it corresponds to GCC 12.2.0) and the Linux manual page for printf (its RETURN VALUE section gives the number of bytes printed and a negative value on error).
- **What changed:** "The function `printf`…" openings were reworded; "Correct." feedback no longer repeats the explanation; 1.6 states its rule once in the walkthrough and once in the takeaway; 1.6 now says the manual counts bytes; the 2.5 quiz with run-on options was replaced; the 2.2 and 2.3 hints were removed; "Ten biscuits … four children"; 1.4 and 2.1 were shortened, and 2.5 was cut to one idea.
- **Not covered:** the same exclusions as the first pass, and text that this pass did not change. The runtime status "Checking that the Linux source download is available…" is part of the source check and was left as it is.

This second pass was also done by AI agents. No human has reviewed the wording.

## Questions for the reviewer

1. Is the core lesson wording and sequence suitable for the new prototype, or should any lesson be simplified further?
2. Are the narrowed Lesson 1.5 and the omitted practices/extensions acceptable for this review pilot?
3. Does the shared-v64 build/run and draft behaviour match the intended learner experience?
4. Should the next pilot be Chapter 3 (`control-flow`) or a small native multi-file chapter to test a different migration risk?
