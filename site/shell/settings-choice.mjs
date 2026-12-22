// SPDX-License-Identifier: MIT
// NEW in @lab-platform/shell: one choice in the Settings panel, as a labelled
// group of radio buttons. The theme is one; a course can add its own.

// options: [{value, label, description, disabled}]. pick(value) is called for
// each choice the learner makes. show(value) marks one without calling it.
export function choiceGroup({id, label, options, pick}) {
  const element = document.createElement('fieldset');
  element.id = id;
  element.className = 'settings-choice';
  const legend = document.createElement('legend');
  legend.textContent = label;
  const list = document.createElement('div');
  list.className = 'settings-choices';
  const described = options.some(option => option.description);
  if (described) list.dataset.described = '';
  const inputs = options.map((option, index) => {
    const row = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = id;
    input.value = option.value;
    input.addEventListener('change', () => pick(option.value));
    const words = document.createElement('span');
    words.id = `${id}-${index}`;
    words.textContent = option.label;
    input.setAttribute('aria-labelledby', words.id);
    row.append(input, words);
    if (option.description) {
      const more = document.createElement('small');
      more.id = `${id}-${index}-about`;
      more.textContent = option.description;
      input.setAttribute('aria-describedby', more.id);
      row.append(more);
    }
    list.append(row);
    return input;
  });
  element.append(legend, list);
  return {element, show(value) {
    for (const input of inputs) if (input.checked !== (input.value === value)) input.checked = input.value === value;
  }};
}

// A course's own choice, between the theme and the offline copy. Call it after
// mountHeaderControls, which makes the place. The course keeps the choice:
//   value: what is chosen now.
//   onChange(value): store it and use it. Return false if it was not kept; the
//     group then goes back to the last choice and says so.
//   note: a line under the group, for example which versions the choices are.
// Returns {set(value), note(text)} for a change made elsewhere, such as in
// another tab, and for a note that depends on the lesson.
export function mountSettingsChoice({id, label, options, value, onChange, note = '', text = {}} = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(id ?? '') || id === 'theme') throw new Error('mountSettingsChoice needs an id of its own (lowercase letters, digits and hyphens).');
  if (!label || !(options?.length > 1) || typeof onChange !== 'function') throw new Error('mountSettingsChoice needs a label, two or more options and onChange.');
  const known = wanted => options.some(option => option.value === wanted);
  if (!known(value)) throw new Error(`mountSettingsChoice: "${value}" is not one of the options.`);
  const rows = document.getElementById('settings-course-rows');
  if (!rows) throw new Error('mountSettingsChoice needs the Settings panel: call mountHeaderControls first.');
  if (document.getElementById(`settings-${id}`)) throw new Error(`mountSettingsChoice: there is already a "${id}" row.`);
  const notKept = text.notKept ?? 'Your browser did not keep this choice, so nothing changed.';
  let current = value;
  // Other parts of the shell may depend on it, such as an offer in the lesson.
  const changed = () => document.dispatchEvent(new CustomEvent('lab-settings-choice', {detail: {id, value: current}}));
  const group = choiceGroup({id: `settings-${id}`, label, options, pick(wanted) {
    const kept = onChange(wanted) !== false;
    if (kept) current = wanted;
    group.show(current);
    said.textContent = kept ? '' : notKept;
    if (kept) changed();
  }});
  const line = document.createElement('p');
  line.className = 'settings-note';
  const said = document.createElement('p');
  said.className = 'settings-note';
  said.setAttribute('role', 'status');
  group.element.append(line, said);
  const setNote = words => { line.textContent = words ?? ''; };
  setNote(note);
  group.show(current);
  rows.append(group.element);
  return {
    set(wanted) {
      if (!known(wanted)) throw new Error(`mountSettingsChoice: "${wanted}" is not one of the options.`);
      const other = wanted !== current;
      current = wanted;
      group.show(current);
      said.textContent = '';
      if (other) changed();
    },
    note: setNote,
  };
}
