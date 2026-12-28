(function () {
  try {
    var p = localStorage.getItem('tb_theme') || 'system';
    var d = p === 'dark' || (p === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = d ? 'dark' : 'light';
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', d ? '#0A0D12' : '#F3F5F9');
  } catch (e) { /* the default light theme stays */ }
})();
