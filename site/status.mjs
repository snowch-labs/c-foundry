// The Settings panel: one native modal
// dialog. The shell adds the theme and the course's own choices
// (shell/header-controls.mjs), the part that saves the lessons and Linux
// (shell/runtime-offline.mjs), and the way to start the
// course again. Versions, licences and sources are in the block at the foot of
// every page. It keeps the older "app-status" ids.
export function mountAppStatus(actions) {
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
<p data-status-missing role="status" hidden>The Linux part could not be loaded. Check your connection, then open Settings again.</p>
<p data-gpu-note>A saved Linux holds a simulated GPU too, for lessons that use one. This project is independent of NVIDIA.</p>`;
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
