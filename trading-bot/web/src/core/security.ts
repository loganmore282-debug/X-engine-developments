// Deterrents against casual copying of the interface. HONEST NOTE: anything that runs in the visitor's own browser can be switched off by a
// determined person (they can read the page source, take screenshots, or turn scripts off). This only stops the easy, accidental and
// "right-click, save, print" kinds of copying. The real protection is on the server: every number and every action needs a signed-in session.
//  - text in the interface is not selectable (see styles/guard.css); inputs, chat messages, transaction ids, addresses and amounts stay selectable
//  - no right-click menu and no dragging of images outside inputs
//  - Ctrl/Cmd+S, Ctrl/Cmd+U, Ctrl/Cmd+P and F12 do nothing outside inputs
//  - printing shows an empty page (print rule in guard.css)
//  - the page refuses to run inside someone else's frame
const FIELD = 'input, textarea, select, [contenteditable="true"], [contenteditable=""], .sel, [data-sel]';
const inField = (t: EventTarget | null) => t instanceof Element && !!t.closest(FIELD);

function bustFrame() {
  try {
    if (window.top && window.top !== window.self) {
      document.documentElement.style.display = 'none';
      try { window.top.location.href = window.self.location.href; } catch { /* a sandboxed frame cannot navigate its parent: the page stays hidden */ }
    }
  } catch { document.documentElement.style.display = 'none'; }
}

let on = false;
export function installGuard() {
  if (on || typeof document === 'undefined') return; on = true;
  bustFrame();
  document.documentElement.classList.add('guard');
  document.addEventListener('contextmenu', (e) => { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('keydown', (e) => {
    if (inField(e.target)) return;
    const k = e.key.toLowerCase(); const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'F12' || (mod && !e.shiftKey && !e.altKey && (k === 's' || k === 'u' || k === 'p'))) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}
