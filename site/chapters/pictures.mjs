// A picture that goes through a program line by line. Without this script every
// frame stands on the page, one below the other. With it one frame shows at a
// time, with Back and Next. It changes nothing outside the picture.
export function mountPictures(lesson) {
  for (const picture of lesson.querySelectorAll('[data-frames]')) {
    const frames = [...picture.querySelectorAll('.fig-frames > li')], find = name => picture.querySelector(`[data-frames-${name}]`);
    const back = find('back'), next = find('next');
    // Read out at each change: how far, the marked line of the program and the words.
    const said = document.createElement('p');
    said.className = 'visually-hidden';
    said.setAttribute('role', 'status');
    picture.append(said);
    let at = 0;
    const show = () => {
      frames.forEach((frame, index) => frame.classList.toggle('is-shown', index === at));
      find('at').textContent = `${at + 1} of ${frames.length}`;
      // aria-disabled keeps the focus on a button that has come to its end.
      back.setAttribute('aria-disabled', String(at === 0));
      next.setAttribute('aria-disabled', String(at === frames.length - 1));
    };
    const go = by => {
      const to = Math.min(frames.length - 1, Math.max(0, at + by));
      if (to === at) return;
      at = to;
      show();
      const line = [...frames[at].querySelector('.is-now').childNodes].filter(node => node.nodeName !== 'B').map(node => node.textContent).join('');
      said.textContent = `${at + 1} of ${frames.length}. ${line} ${frames[at].querySelector('p').textContent}`;
    };
    back.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    find('go').hidden = false;
    picture.classList.add('is-steps');
    show();
  }
}
