// A picture that goes through a program line by line. Without this script every
// frame stands on the page, one below the other. With it one frame shows at a
// time, with Back and Next. It changes nothing outside the picture.
export function mountPictures(lesson) {
  for (const picture of lesson.querySelectorAll('[data-frames]')) {
    const frames = [...picture.querySelectorAll('.fig-frames > li')], find = name => picture.querySelector(`[data-frames-${name}]`);
    const back = find('back'), next = find('next');
    let at = 0;
    const show = () => {
      frames.forEach((frame, index) => frame.classList.toggle('is-shown', index === at));
      find('at').textContent = `${at + 1} of ${frames.length}`;
      // aria-disabled keeps the focus on a button that has come to its end.
      back.setAttribute('aria-disabled', String(at === 0));
      next.setAttribute('aria-disabled', String(at === frames.length - 1));
    };
    const go = by => { at = Math.min(frames.length - 1, Math.max(0, at + by)); show(); };
    back.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    picture.querySelector('.fig-frames').setAttribute('aria-live', 'polite');
    find('go').hidden = false;
    picture.classList.add('is-steps');
    show();
  }
}
