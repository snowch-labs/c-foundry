// The Settings panel's part for a course without an offline copy: one native
// modal dialog that says the course runs online and names its runtime. It
// offers no download of the course, which has no offline copy to save. The
// shell adds the theme and the course's own choices above this part
// (shell/header-controls.mjs), and keeps the older "app-status" ids.
export function mountAppStatus(actions, {runtime, links}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'app-status-open';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'app-status-dialog');
  // Disabled until the header controls have decorated it.
  button.disabled = true;
  button.textContent = 'Settings';
  actions.append(button);
  const dialog = document.createElement('dialog');
  dialog.id = 'app-status-dialog';
  dialog.setAttribute('aria-labelledby', 'app-status-title');
  dialog.innerHTML = `<div class="status-heading"><h2 id="app-status-title">Settings</h2><button type="button" data-status-close>Close</button></div>
<h3 id="offline-copy-title">Offline copy</h3>
<p id="offline-status">Online. This course has no offline copy, so it needs a connection.</p>
<p data-status-missing role="status" hidden>The Linux part could not be loaded. Check your connection, then open Settings again.</p>
<details id="app-status-details"><summary>Version and licence details</summary>
<p data-status-runtime></p>
<p class="status-links"></p>
</details>`;
  dialog.querySelector('[data-status-runtime]').textContent = runtime;
  const list = dialog.querySelector('.status-links');
  for (const [text, href] of links) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = text;
    list.append(link, ' ');
  }
  document.body.append(dialog);
  const close = dialog.querySelector('[data-status-close]');
  button.addEventListener('click', () => {
    dialog.showModal();
    close.focus();
  });
  close.addEventListener('click', () => dialog.close());
  // The browser returns focus to the button when the dialog closes. The close
  // event comes later, in its own task, so it only puts focus back if nothing
  // has it yet. Otherwise a slow page would take focus from the next control.
  dialog.addEventListener('close', () => {
    if (!document.activeElement || document.activeElement === document.body) button.focus({preventScroll: true});
  });
  return dialog;
}
