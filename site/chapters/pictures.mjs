// A picture that goes through a program line by line. Without this script every
// frame stands on the page, one below the other. With it one frame shows at a
// time, with Back and Next. While the learner steps, the only text below is that of
// the frame: steps.mjs keeps the rest of the step away until the last frame.
//
// wait(on) starts such a walk, or ends it. ended() is called when the learner comes
// to the last frame or skips to it. A lesson without frames has no walk: null.
export function mountPictures(lesson) {
  let walk = null;
  for (const picture of lesson.querySelectorAll('[data-frames]')) {
    const frames = [...picture.querySelectorAll('.fig-frames > li')], find = name => picture.querySelector(`[data-frames-${name}]`);
    const back = find('back'), next = find('next');
    // Read out at each change: how far, the marked line of the program and the words.
    const said = document.createElement('p');
    said.className = 'visually-hidden';
    said.setAttribute('role', 'status');
    picture.append(said);
    // The words below come one tap at a time, so a learner may also have all of them at once.
    const line = document.createElement('p'), skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'lesson-quiet';
    skip.dataset.framesSkip = '';
    skip.textContent = 'Skip to the last line';
    line.className = 'fig-skip';
    line.append(skip);
    find('go').after(line);
    let at = 0, waits = false;
    const show = () => {
      frames.forEach((frame, index) => frame.classList.toggle('is-shown', index === at));
      find('at').textContent = `${at + 1} of ${frames.length}`;
      // aria-disabled keeps the focus on a button that has come to its end.
      back.setAttribute('aria-disabled', String(at === 0));
      next.setAttribute('aria-disabled', String(at === frames.length - 1));
      // The one main button while the rest of the step waits.
      next.classList.toggle('primary', waits);
      line.hidden = !waits || frames.length < 3;
    };
    const go = by => {
      const to = Math.min(frames.length - 1, Math.max(0, at + by));
      if (to === at) return;
      at = to;
      const ends = waits && at === frames.length - 1;
      if (ends) waits = false;
      show();
      const words = [...frames[at].querySelector('.is-now').childNodes].filter(node => node.nodeName !== 'B').map(node => node.textContent).join('');
      said.textContent = `${at + 1} of ${frames.length}. ${words} ${frames[at].querySelector('p').textContent}${ends ? ' More text is below the picture.' : ''}`;
      if (ends) walk.ended();
    };
    back.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    skip.addEventListener('click', () => {
      go(frames.length);
      next.focus({preventScroll: true});
    });
    find('go').hidden = false;
    picture.classList.add('is-steps');
    show();
    walk = {ended() {}, wait(on) {
      if (on && !waits) at = 0;
      waits = on;
      show();
    }};
  }
  return walk;
}
