// Copyright © 2026 Christopher Snow.
// NEW in @lab-platform/shell: not extracted from a course. The optional
// Manuals header control and its panel, which lists the references for the
// tools in the current lesson. It follows the runner panel's popover pattern
// (code-runner-host.mjs) and the header icon/label contract (header-controls.mjs).
import {icon} from './header-controls.mjs';

const fields = new Set(['tool', 'command', 'docs', 'version', 'lab']);

// One reference: the tool, how to open its manual or help in the lab terminal,
// the official documentation, the version the lesson was checked against and,
// for a lab-built implementation, the options it does not implement.
//   {tool, version, command?, docs?, lab?: {unimplemented: [option, ...]}}
// At least one of command and docs is required. lab.unimplemented must be an
// explicit list; an empty list states that every option is implemented.
export function referenceEntry(raw) {
  const fail = message => { throw new Error(`Reference ${JSON.stringify(raw?.tool ?? null)}: ${message}`); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('must be an object.');
  for (const key of Object.keys(raw)) if (!fields.has(key)) fail(`unknown field "${key}".`);
  const text = value => typeof value === 'string' && value.trim() !== '';
  if (!text(raw.tool)) fail('needs a tool name.');
  if (!text(raw.version)) fail('needs the version the lesson was checked against.');
  if (raw.command !== undefined && (!text(raw.command) || /[\r\n]/.test(raw.command))) fail('command must be one non-empty line.');
  let docs;
  if (raw.docs !== undefined) {
    try { docs = new URL(raw.docs); } catch { fail('docs must be an absolute URL.'); }
    if (!['https:', 'http:'].includes(docs.protocol)) fail('docs must be an http or https URL.');
  }
  if (raw.command === undefined && raw.docs === undefined) fail('needs a command or a documentation link.');
  let lab = null;
  if (raw.lab !== undefined) {
    if (!raw.lab || typeof raw.lab !== 'object' || !Array.isArray(raw.lab.unimplemented) ||
        Object.keys(raw.lab).some(key => key !== 'unimplemented'))
      fail('lab must be {unimplemented: [...]}, listing every option the lab version does not implement (an empty list if none).');
    if (!raw.lab.unimplemented.every(text)) fail('lab.unimplemented must list option names.');
    lab = Object.freeze({unimplemented: Object.freeze([...raw.lab.unimplemented])});
  }
  return Object.freeze({tool: raw.tool, version: raw.version, command: raw.command ?? null, docs: docs ? docs.href : null, lab});
}

// references: a function (route) -> entries, or a map {route: entries}.
export function referencesFor(references, route) {
  const list = typeof references === 'function' ? references(route) : Object.hasOwn(references ?? {}, route) ? references[route] : [];
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error(`References for route ${JSON.stringify(route)} must be a list.`);
  return list.map(referenceEntry);
}

export const defaultText = {
  label: 'Manuals',
  title: 'Manuals',
  close: 'Close',
  intro: 'References for the tools in this lesson.',
  empty: 'This lesson has no tool references.',
  checked: version => `Checked against ${version}`,
  terminal: 'In the terminal:',
  run: 'Open in terminal',
  copy: 'Copy',
  copied: 'Copied.',
  copyFailed: 'Select the command and copy it.',
  docs: 'Official documentation',
  newTab: ' (opens in a new tab)',
  lab: 'Lab implementation.',
  unimplemented: 'Options not implemented:',
  allImplemented: 'Every option is implemented.',
};
const escape = value => String(value).replace(/[&<>"]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[char]));

// Mounts the control when references are configured; returns null otherwise.
// getRoute() names the current lesson (default: the hash without "#"). The
// panel follows hash changes and `${appId}:lesson-changed`. With runInTerminal,
// each command gets a button that calls runInTerminal(command); without it the
// command is copyable text.
export function mountManuals({appId, references, runInTerminal, getRoute = () => location.hash.slice(1),
  headerTargets = ['.site-nav', 'main>header'], text: custom = {}} = {}) {
  if (!references) return null;
  if (typeof appId !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(appId)) throw new Error('mountManuals needs an appId.');
  if (runInTerminal !== undefined && typeof runInTerminal !== 'function') throw new Error('runInTerminal must be a function.');
  const text = {...defaultText, ...custom};
  const actions = headerTargets.map(selector => document.querySelector(selector)).find(Boolean);
  if (!actions) return null;
  const button = document.createElement('button');
  button.type = 'button'; button.id = 'manuals-open'; button.className = 'lab-header-control';
  button.dataset.headerAction = 'manuals';
  for (const [name, value] of Object.entries({'aria-haspopup': 'dialog', 'aria-controls': 'manuals-dialog', popovertarget: 'manuals-dialog', 'aria-expanded': 'false', 'aria-label': text.label, title: text.label}))
    button.setAttribute(name, value);
  button.innerHTML = `<span class="lab-header-visual" aria-hidden="true">${icon('menu_book')}</span><span class="lab-header-label" data-header-label aria-hidden="true">${escape(text.label)}</span>`;
  // Order: Code runner, Manuals, Settings. A theme control of the course's own
  // may still be in the header here; mountHeaderControls takes it out.
  const next = actions.querySelector(':scope > #app-status-open, :scope > #status-open, :scope > #theme');
  if (next) next.before(button); else actions.append(button);

  const panel = document.createElement('section');
  panel.id = 'manuals-dialog'; panel.className = 'code-runner-panel manuals-panel';
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'manuals-title'); panel.setAttribute('popover', 'auto');
  const native = 'showPopover' in panel; if (!native) panel.hidden = true;
  panel.innerHTML = `<div class="runner-heading"><h2 id="manuals-title">${escape(text.title)}</h2><button type="button" class="button" data-manuals-close>${escape(text.close)}</button></div>
<p class="runner-setting-note" data-manuals-intro>${escape(text.intro)}</p><div data-manuals-list></div><p class="runner-setting-note" data-manuals-status role="status"></p>`;
  document.body.append(panel);
  const list = panel.querySelector('[data-manuals-list]'), status = panel.querySelector('[data-manuals-status]');
  let returnFocus = button, shownRoute;

  function render() {
    const route = getRoute();
    let entries, problem = '';
    try { entries = referencesFor(references, route); } catch (error) { entries = []; problem = error.message; }
    shownRoute = route; status.textContent = problem;
    panel.querySelector('[data-manuals-intro]').hidden = !entries.length;
    if (!entries.length) { list.innerHTML = `<p data-manuals-empty>${escape(text.empty)}</p>`; return; }
    list.innerHTML = `<ul class="manuals-list">${entries.map((entry, index) => `<li data-tool="${escape(entry.tool)}">
<h3>${escape(entry.tool)}</h3>
<p class="runner-setting-note">${escape(text.checked(entry.version))}</p>
${entry.lab ? `<p class="manuals-lab"><strong>${escape(text.lab)}</strong> ${entry.lab.unimplemented.length ? `${escape(text.unimplemented)} ${entry.lab.unimplemented.map(option => `<code>${escape(option)}</code>`).join(', ')}` : escape(text.allImplemented)}</p>` : ''}
${entry.command ? (runInTerminal
    ? `<p class="manuals-command"><button type="button" class="button" data-run-command="${index}">${escape(text.run)}: <code>${escape(entry.command)}</code></button></p>`
    : `<p class="manuals-command">${escape(text.terminal)} <code tabindex="0" data-command="${index}">${escape(entry.command)}</code> <button type="button" class="button" data-copy-command="${index}" aria-label="${escape(text.copy)}: ${escape(entry.command)}">${escape(text.copy)}</button></p>`) : ''}
${entry.docs ? `<p><a href="${escape(entry.docs)}" target="_blank" rel="noopener">${escape(text.docs)}<span class="manuals-hidden">${escape(text.newTab)}</span></a></p>` : ''}
</li>`).join('')}</ul>`;
    list.querySelectorAll('[data-run-command]').forEach(control => control.addEventListener('click', () => runInTerminal(entries[Number(control.dataset.runCommand)].command)));
    list.querySelectorAll('[data-copy-command]').forEach(control => control.addEventListener('click', async () => {
      const command = entries[Number(control.dataset.copyCommand)].command;
      try { await navigator.clipboard.writeText(command); status.textContent = text.copied; }
      catch {
        const code = list.querySelector(`[data-command="${control.dataset.copyCommand}"]`);
        getSelection()?.selectAllChildren(code); status.textContent = text.copyFailed;
      }
    }));
  }

  // The same popover behaviour as the runner settings panel.
  const opened = () => native ? panel.matches(':popover-open') : !panel.hidden;
  const fit = () => {
    if (!opened()) return;
    const anchor = button.getBoundingClientRect(), height = window.visualViewport?.height ?? innerHeight;
    panel.style.top = Math.min(anchor.bottom + 8, Math.max(8, height - panel.offsetHeight - 8)) + 'px';
    panel.style.left = Math.max(8, Math.min(anchor.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8)) + 'px';
  };
  const close = (restore = false) => {
    if (opened()) { if (native) panel.hidePopover(); else panel.hidden = true; }
    button.setAttribute('aria-expanded', 'false');
    if (restore) (returnFocus?.isConnected && !returnFocus.closest('[hidden]') ? returnFocus : button).focus({preventScroll: true});
  };
  const open = () => {
    if (opened()) return;
    if (shownRoute !== getRoute()) render();
    returnFocus = document.activeElement;
    if (returnFocus?.tagName === 'IFRAME') try { returnFocus = returnFocus.contentDocument.activeElement; } catch {}
    if (native) panel.showPopover(); else panel.hidden = false;
    button.setAttribute('aria-expanded', 'true'); fit(); panel.querySelector('[data-manuals-close]').focus({preventScroll: true});
  };
  button.addEventListener('click', event => { event.preventDefault(); opened() ? close(true) : open(); });
  panel.querySelector('[data-manuals-close]').addEventListener('click', () => close(true));
  panel.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(opened())));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && opened()) { event.preventDefault(); close(panel.contains(document.activeElement)); } });
  document.addEventListener('pointerdown', event => { if (!native && opened() && !panel.contains(event.target) && !button.contains(event.target)) close(); });
  addEventListener('blur', () => setTimeout(() => { if (opened() && document.activeElement?.tagName === 'IFRAME') close(); }, 0));
  addEventListener('resize', fit); addEventListener('scroll', fit, {passive: true});
  const changed = () => { close(); render(); };
  addEventListener(`${appId}:lesson-changed`, changed);
  addEventListener('hashchange', changed);
  render();
  return {open, close: () => close(true), refresh: render};
}
