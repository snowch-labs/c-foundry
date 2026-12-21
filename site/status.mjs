// App status for a course without an offline copy: one native modal dialog
// that says the course runs online and names its runtime. It offers no
// download, because the course has no offline copy to save.
export function mountAppStatus(actions, {runtime, links}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'app-status-open';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'app-status-dialog');
  // Disabled until the header controls have decorated it.
  button.disabled = true;
  button.textContent = 'App status';
  actions.append(button);
  const dialog = document.createElement('dialog');
  dialog.id = 'app-status-dialog';
  dialog.setAttribute('aria-labelledby', 'app-status-title');
  dialog.innerHTML = `<div class="status-heading"><h2 id="app-status-title">App status</h2><button type="button" data-status-close>Close</button></div>
<p id="offline-status">Online. This course has no offline copy, so it needs a connection.</p>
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
