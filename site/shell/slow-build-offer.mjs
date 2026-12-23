// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: after several slow builds in a row, one offer to
// switch to a faster compiler. The course times the builds, because only it
// can tell a build from the start of Linux, and it owns the choice.

const defaultText = {
  offer: 'Builds are slow on this device. Switch to the faster compiler? It points out fewer mistakes in your code.',
  switch: 'Switch',
  later: 'Not now',
  switched: 'Your next build uses the faster compiler. You can change this in Settings.',
  declined: 'Nothing changed. You can choose the compiler in Settings.',
  notKept: 'Your browser did not keep this choice, so nothing changed.',
};

//   after(): the element the notice goes after, such as the lesson's Output.
//   available(): whether the switch would help here and now. False while the
//     faster compiler is in use or missing, and in a lesson that needs the other.
//   onSwitch(): make the choice. Return false if it was not kept.
//   slowMs, inARow: three builds of 8 seconds or more, unless the course says.
// Returns built(ms): report each build with the slower compiler, and only the
// time of the build itself. It returns whether the offer was shown. check()
// takes an open offer away when available() is false; a choice made in Settings
// (mountSettingsChoice) does that by itself.
export function mountSlowBuildOffer({appId, after, available, onSwitch, slowMs = 8000, inARow = 3, text: custom = {}} = {}) {
  if (!appId || [after, available, onSwitch].some(part => typeof part !== 'function')) throw new Error('mountSlowBuildOffer needs appId, after, available and onSwitch.');
  if (!(slowMs > 0) || !(Number.isInteger(inARow) && inARow > 0)) throw new Error('mountSlowBuildOffer: slowMs and inARow must be more than 0.');
  const text = {...defaultText, ...custom}, key = `${appId}:slow-build-offer`;
  let declined = false, slow = 0, notice = null, switching = false;
  // Another tab may have answered since this one loaded.
  const answered = () => {
    try { return declined || localStorage.getItem(key) === 'no'; } catch { return declined; }
  };
  // One notice at a time: an unanswered offer to save for offline use goes first.
  const waiting = () => [...document.querySelectorAll('.runtime-offer')].some(box => box.dataset.state !== 'done');
  function show() {
    const place = after();
    // An answered notice makes way, unless the learner is still reading it.
    if (!place || notice?.contains(document.activeElement)) return false;
    notice?.remove();
    notice = document.createElement('div');
    notice.className = 'runtime-offer slow-build-offer';
    notice.dataset.state = 'open';
    const line = document.createElement('p');
    line.setAttribute('role', 'status');
    line.tabIndex = -1;
    const actions = document.createElement('div');
    actions.className = 'runtime-offer-actions';
    const finish = words => {
      notice.dataset.state = 'done';
      actions.remove();
      line.textContent = words;
      // The pressed button is gone. The learner is reading this notice.
      line.focus({preventScroll: true});
    };
    const button = (words, primary, press) => {
      const node = document.createElement('button');
      node.type = 'button';
      if (primary) node.className = 'primary';
      node.textContent = words;
      node.addEventListener('click', press);
      actions.append(node);
    };
    button(text.switch, true, () => {
      switching = true;
      let kept = false;
      try { kept = onSwitch() !== false; } finally { switching = false; }
      slow = 0;
      finish(kept ? text.switched : text.notKept);
    });
    button(text.later, false, () => {
      declined = true;
      try { localStorage.setItem(key, 'no'); } catch { /* For this visit. */ }
      finish(text.declined);
    });
    notice.append(line, actions);
    place.after(notice);
    // Set once the region is in the page, so that it is announced. The focus
    // stays where the learner has it.
    line.textContent = text.offer;
    return true;
  }
  // An open offer goes once it no longer helps: the learner chose the faster
  // compiler in Settings, or in another tab, or went to a lesson without it.
  function check() {
    if (switching || notice?.dataset.state !== 'open' || available()) return;
    notice.remove();
    notice = null;
  }
  document.addEventListener('lab-settings-choice', check);
  return {
    check,
    built(ms) {
      if (!(ms >= 0)) return false;
      slow = ms >= slowMs ? slow + 1 : 0;
      if (slow < inARow || answered() || !available() || waiting()) return false;
      return show();
    },
  };
}
