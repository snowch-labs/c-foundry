// The chapters in course order, each with its number of lessons, from the fix
// steps' list (tests/test_pilot.py checks that list against the pages). Every
// chapter ends with a task.
const chapters = {};
for (const {lesson} of require('./fix-steps.json').lessons) {
  const chapter = lesson.replace(/-\d+$/, '');
  chapters[chapter] = (chapters[chapter] ?? 0) + 1;
}
const numbers = chapter => Array.from({length: chapters[chapter]}, (_, index) => index + 1);
module.exports = {
  CHAPTERS: Object.keys(chapters),
  // ['first-program', 1], ['first-program', 2] and so on, without the tasks.
  LESSONS: Object.keys(chapters).flatMap(chapter => numbers(chapter).map(number => [chapter, number])),
  // Every part's id in course order: first-program-1 and so on, then first-program-task.
  PARTS: Object.keys(chapters).flatMap(chapter => [...numbers(chapter), 'task'].map(part => chapter + '-' + part)),
};
