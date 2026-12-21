// Runs before the page paints so the start-up loader already has the member's theme (no white flash in dark mode).
(function () {
  var t = null;
  try { t = localStorage.getItem('kt_theme'); } catch (_) {}
  if (t !== 'dark' && t !== 'light') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.classList.add(t);
  var m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', t === 'dark' ? '#0b0e10' : '#fdfdfd');
})();
