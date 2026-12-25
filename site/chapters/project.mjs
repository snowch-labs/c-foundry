// A project at the end of a part: one program that the learner builds in steps.
// Its page lists the steps in <ol class="steps project-steps">. Each step says what the
// program must do now, and holds its hints, its check and its answer as data. The
// editor, Build and run and Output stand in the step that the learner is at, and move
// with the learner. The same program goes on from step to step. pilot.mjs builds, runs
// and checks it as it does for a chapter task.

export function projectOf(article, hintRules) {
  const items = [...article.querySelectorAll('.project-steps > .step')];
  if (!items.length) return null;
  const bench = article.querySelector('.lesson-form');
  const steps = items.map((item, i) => {
    const hints = [...item.querySelectorAll('template[data-task-hint]'), ...article.querySelectorAll('template[data-project-hint]')];
    const title = item.querySelector('.step-title'), body = item.querySelector('.step-body');
    const button = document.createElement('button');
    button.type = 'button';
    button.append(...title.childNodes);
    const result = document.createElement('span');
    result.className = 'step-result';
    button.append(' ', result);
    title.append(button);
    body.id ||= 'project-step-' + (i + 1);
    button.setAttribute('aria-controls', body.id);
    const step = {item, button, body, result, hints, general: item.querySelector('template[data-hint-general]'), pass: item.querySelector('template[data-task-pass]'),
      check: {inputs: JSON.parse(item.querySelector('[data-project-inputs]').textContent), hints: hintRules(hints)}};
    button.addEventListener('click', () => unfold(step, body.hidden));
    return step;
  });
  function unfold(step, open) {
    step.body.hidden = !open;
    step.button.setAttribute('aria-expanded', String(open));
  }
  const project = {
    feedback: article.querySelector('[data-task-feedback]'),
    steps, stage: 0, passed: false, done: false,
    // The learner's program as it was when this step began. Undo this step brings it back.
    base: undefined,
    get step() { return steps[project.stage]; },
    get last() { return project.stage === steps.length - 1; },
    get hints() { return project.step.hints; },
    get general() { return project.step.general; },
    get pass() { return project.step.pass; },
    get check() { return {...project.step.check, faulty: project.base ?? article.querySelector('[data-code]').defaultValue}; },
    // The step that a record names, or the first one.
    enter(draft) {
      const stage = Number.isSafeInteger(draft?.stage) ? Math.min(Math.max(draft.stage, 0), steps.length - 1) : 0;
      Object.assign(project, {stage, passed: false, done: draft?.done === true, base: typeof draft?.base === 'string' ? draft.base : undefined});
      project.step.body.append(bench);
      project.render();
      for (const step of steps) unfold(step, step === project.step);
    },
    render() {
      for (const [i, step] of steps.entries()) {
        const done = i < project.stage || i === project.stage && project.passed || project.done;
        step.item.classList.toggle('is-done', done);
        step.result.textContent = done ? 'Done' : '';
        if (i === project.stage) step.button.setAttribute('aria-current', 'step');
        else step.button.removeAttribute('aria-current');
      }
    },
    // A step that passed is kept at once, so a learner who leaves now comes back to the next one.
    record(code) {
      const next = project.passed && !project.last;
      return {stage: project.stage + (next ? 1 : 0), base: next ? code : project.base, ...next && {output: undefined, tries: undefined}};
    },
  };
  return project;
}
