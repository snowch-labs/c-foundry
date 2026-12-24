// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: the end of a chapter. One line that leads to the
// course's feedback form on GitHub, and, once the chapter is done, a box that asks
// for a star. The page sends nothing by itself and collects nothing.

export const defaultChapterEndText = {
  question: 'Was something in this chapter unclear?',
  feedback: 'Tell us on GitHub',
  star: 'Does this course help you?',
  why: 'A star on GitHub helps other people to find it.',
  open: 'Open GitHub',
  no: 'No, thanks',
  newTab: ' (opens in a new tab)',
};

// A learner who does not answer sees the box at the end of two chapters, and then no more.
const CHAPTERS = 2;

// The form that the learner gets. Each course's repository has it at
// .github/ISSUE_TEMPLATE/unclear.yml, with a field whose id is "chapter".
export const feedbackAddress = (repository, chapter) =>
  `${repository}/issues/new?${new URLSearchParams({template: 'unclear.yml', title: `Unclear: ${chapter}`, chapter})}`;

// Call it on the last page of a chapter.
//   repository: the course's own repository, https://github.com/OWNER/NAME.
//   chapter: the chapter as the learner knows it, "Chapter 1: Your first C program".
//   after: the element that both parts stand after.
//   finished(): whether every part of this chapter is done.
// Returns {show()}, to call when a part of the chapter becomes done.
// The key in storage, APPID:star, is no work of the learner: "Start the course again"
// and Export leave it alone, so a "no" stays a "no".
export function mountChapterEnd({appId, repository, chapter, after, finished, text: custom = {},
  storage = browserStorage(), online = () => globalThis.navigator?.onLine !== false,
  document: doc = globalThis.document} = {}) {
  if (!appId || !chapter || !after || typeof finished !== 'function' || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repository))
    throw new Error('mountChapterEnd needs appId, repository, chapter, after and finished.');
  const text = {...defaultChapterEndText, ...custom}, KEY = `${appId}:star`;

  const make = (tag, className, ...content) => {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    element.append(...content);
    return element;
  };
  const link = (className, label, address) => {
    const element = make('a', className, label, make('span', 'visually-hidden', text.newTab));
    Object.assign(element, {href: address, target: '_blank', rel: 'noopener'});
    return element;
  };

  const feedback = link('', text.feedback, feedbackAddress(repository, chapter));
  const open = link('button', text.open, repository);
  const no = make('button', 'lesson-quiet', text.no);
  no.type = 'button';
  const title = make('strong', '', text.star);
  title.id = 'chapter-star-title';
  const box = make('section', 'chapter-star', make('p', '', title, ' ', text.why), make('div', 'controls', open, no));
  box.setAttribute('aria-labelledby', title.id);
  box.hidden = true;
  after.after(make('div', 'chapter-end', box, make('p', '', text.question, ' ', feedback)));

  // {answered, chapters}: what the learner answered, and where the box has been.
  function read() {
    try {
      const kept = JSON.parse(storage.getItem(KEY));
      return {answered: kept?.answered === true, chapters: Array.isArray(kept?.chapters) ? kept.chapters.filter(name => typeof name === 'string') : []};
    } catch { return {answered: false, chapters: []}; }
  }
  // False when this browser keeps nothing. It could not keep a "no" either, so the box stays away.
  function write(value) {
    try {
      storage.setItem(KEY, JSON.stringify(value));
      return storage.getItem(KEY) !== null;
    } catch { return false; }
  }

  function show() {
    const kept = read(), here = kept.chapters.includes(chapter);
    let ask = finished() && online() && !kept.answered && (here || kept.chapters.length < CHAPTERS);
    if (ask && !here) ask = write({...kept, chapters: [...kept.chapters, chapter]});
    box.hidden = !ask;
  }
  function leave() {
    // The focus must not fall back to the top of the page.
    if (box.contains(doc.activeElement)) feedback.focus({preventScroll: true});
    box.hidden = true;
  }
  function answer() {
    write({...read(), answered: true});
    leave();
  }
  no.addEventListener('click', answer);
  // The link opens first. The box goes after it.
  open.addEventListener('click', () => setTimeout(answer));
  // The learner may have answered in another tab.
  doc.defaultView?.addEventListener('storage', event => { if (event.key === KEY && read().answered) leave(); });
  show();
  return {show};
}

function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}
