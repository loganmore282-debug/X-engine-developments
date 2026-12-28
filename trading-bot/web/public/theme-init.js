(function () {
  try {
    var p = localStorage.getItem('tb_theme') || 'system';
    var d = p === 'dark' || (p === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = d ? 'dark' : 'light';
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', d ? '#000000' : '#FFFFFF');
  } catch (e) { /* the default light theme stays */ }
})();
