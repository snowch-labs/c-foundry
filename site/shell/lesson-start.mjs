// SPDX-License-Identifier: MIT
// The text above the steps of a lesson. It is about the program of the first steps. The step
// with a program of its own folds that text into one line, so that it is not read as being
// about the wrong program. The learner can open it, because it often explains a word that the
// program needs.
//
//   const start = mountLessonStart(document.querySelector('.intro'));
//   start.fold(step === 'fix');      after each change of the step
//
// Without this script the text stays open. On paper it always shows (course-parts.css).
export function mountLessonStart(text, words = 'From the start of this lesson') {
  if (!text) return {fold() {}};
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lesson-start';
  button.hidden = true;
  button.textContent = words;
  text.id ||= 'lesson-start-text';
  button.setAttribute('aria-controls', text.id);
  const show = open => {
    text.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => show(text.hidden));
  show(true);
  text.before(button);
  let folded = false;
  return {
    // The same step again leaves the text as the learner has it.
    fold(now) {
      if (now === folded) return;
      folded = now;
      button.hidden = !now;
      show(!now);
    },
  };
}
