/* Choco prototype behaviours (vanilla JS, no deps). Mirrors what the real app needs:
   page-nav progress + skeleton, tabs, filters, eye toggle, countdown, wheel, carousel, sheets, toasts. */
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var body = document.body;
  var qs = new URLSearchParams(location.search);
  var LANG = document.documentElement.lang === 'fr' ? 'fr' : 'en';
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var dir = sessionStorage.getItem('choco-dir') || 'fwd'; sessionStorage.removeItem('choco-dir');
  document.documentElement.classList.add(dir);

  /* ---------- live counter: split-flap digits (built first so skeleton sees the final DOM) ---------- */
  var cd = $('[data-since]'), flipCells = [];
  if (cd) {
    $$('[data-u]', cd).forEach(function (b, gi) {
      var len = b.textContent.trim().length; b.textContent = ''; flipCells[gi] = [];
      for (var i = 0; i < len; i++) {
        var c = document.createElement('span'); c.className = 'fd';
        c.innerHTML = '<span class="t"><em>0</em></span><span class="b"><em>0</em></span><span class="ft"><em>0</em></span><span class="fb"><em>0</em></span>';
        c._v = '0'; b.appendChild(c); flipCells[gi].push(c);
      }
    });
  }
  function setDigit(c, v, animate) {
    if (c._v === v) return;
    var old = c._v; c._v = v;
    var q = function (s) { return c.querySelector(s + ' em'); };
    if (!animate || REDUCED) { ['.t', '.b', '.ft', '.fb'].forEach(function (s) { q(s).textContent = v; }); return; }
    q('.ft').textContent = old; q('.b').textContent = old; q('.t').textContent = v; q('.fb').textContent = v;
    c.classList.remove('flip'); void c.offsetWidth; c.classList.add('flip');
    clearTimeout(c._t); c._t = setTimeout(function () { q('.b').textContent = v; q('.ft').textContent = v; c.classList.remove('flip'); }, 520);
  }

  /* ---------- skeleton mode (same DOM, shimmer instead of content) ---------- */
  function skeletonize() {
    var root = $('.app');
    $$('*', root).forEach(function (el) {
      if (el.closest('svg') || el.closest('.bnav-wrap') || el.closest('.fab-wrap') || el.closest('.bg-top')) return;
      var hasText = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); });
      if (hasText) el.classList.add('sk-t');
    });
    $$('svg.ic', root).forEach(function (s) { if (!s.closest('.bnav-wrap') && !s.closest('.fab-wrap')) s.classList.add('sk-i'); });
    $$('.btn,.chip,.pill,.tile-ic,.circ,.icon-btn,.avatar,.si,.input,.cd .u b,.seg .on,.lvl-tabs .on,.cal .d,.radio-card .logo', root).forEach(function (e) { e.classList.add('sk-b'); });
    $$('.card-dark,.head-dark,.promo,.live-card,.my-orders', root).forEach(function (e) { e.classList.add('on-dark'); });
    body.classList.add('skel');
  }
  function unskeleton() { body.classList.remove('skel'); $$('.sk-t,.sk-b,.sk-i').forEach(function (e) { e.classList.remove('sk-t', 'sk-b', 'sk-i'); }); }

  var bar = $('.nav-progress'), loader = $('.page-loader');
  function progressStart() { if (!bar) return; bar.classList.remove('done'); bar.style.width = '0'; void bar.offsetWidth; bar.classList.add('run'); }
  function progressDone() { if (!bar) return; bar.classList.remove('run'); bar.classList.add('done'); }

  if (qs.has('skel')) { skeletonize(); }
  else if (sessionStorage.getItem('choco-nav')) {
    sessionStorage.removeItem('choco-nav');
    skeletonize(); progressStart();
    setTimeout(function () { unskeleton(); progressDone(); countAll(); }, 650);
  }
  /* every internal link: progress bar + loader, then navigate (skeleton shows on the next page) */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href');
    if (!h || h.charAt(0) === '#' || /^(https?:|mailto:|tel:|javascript:)/.test(h) || a.target === '_blank' || a.hasAttribute('data-back')) return;
    if (e.metaKey || e.ctrlKey) return;
    e.preventDefault(); progressStart(); body.classList.add('leaving'); if (loader) setTimeout(function () { loader.classList.add('show'); }, 160);
    sessionStorage.setItem('choco-nav', '1'); sessionStorage.setItem('choco-dir', 'fwd');
    setTimeout(function () { location.href = h; }, REDUCED ? 0 : 300);
  });
  $$('[data-back]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); body.classList.add('leaving', 'back'); sessionStorage.setItem('choco-dir', 'back'); setTimeout(function () { if (history.length > 1) history.back(); else location.href = 'home.html'; }, REDUCED ? 0 : 240); }); });
  window.addEventListener('pageshow', function () { if (loader) loader.classList.remove('show'); body.classList.remove('leaving', 'back'); });

  /* ---------- tabs: [data-tabs] buttons + [data-panel] ---------- */
  $$('[data-tabs]').forEach(function (g) {
    var scope = g.closest('[data-scope]') || document;
    $$('[data-tab]', g).forEach(function (b) {
      b.addEventListener('click', function () {
        $$('[data-tab]', g).forEach(function (x) { x.classList.toggle('on', x === b); });
        var id = b.getAttribute('data-tab');
        $$('[data-panel]', scope).forEach(function (p) { p.classList.toggle('hide', p.getAttribute('data-panel') !== id); });
      });
    });
  });

  /* ---------- shop filters ---------- */
  $$('[data-filter-group]').forEach(function (g) {
    $$('[data-filter]', g).forEach(function (c) {
      c.addEventListener('click', function () {
        $$('[data-filter]', g).forEach(function (x) { x.classList.toggle('on', x === c); });
        var f = c.getAttribute('data-filter'), shown = 0;
        $$('[data-item]').forEach(function (it) {
          var t = (it.getAttribute('data-item') || '').split(' ');
          var ok = f === 'all' || t.indexOf(f) > -1; it.classList.toggle('hide', !ok); if (ok) shown++;
        });
        var em = $('[data-empty]'); if (em) em.classList.toggle('hide', shown > 0);
      });
    });
  });

  /* ---------- balance eye ---------- */
  $$('[data-eye]').forEach(function (b) {
    var on = true;
    b.addEventListener('click', function () {
      on = !on; body.classList.toggle('money-hidden', !on);
      $$('[data-money]').forEach(function (m) { if (!m.hasAttribute('data-real')) m.setAttribute('data-real', m.textContent); m.textContent = on ? m.getAttribute('data-real') : '\u2022\u2022\u2022\u2022\u2022'; });
      var u = b.querySelector('use'); if (u) u.setAttribute('href', on ? '#i-eye' : '#i-eye-off');
    });
  });
  $$('[data-pw]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = b.parentElement.querySelector('input'); var show = i.type === 'password'; i.type = show ? 'text' : 'password';
      var u = b.querySelector('use'); if (u) u.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
    });
  });

  /* ---------- platform live counter (days / hours / minutes / seconds since launch) ---------- */
  if (cd) {
    var since = new Date(cd.getAttribute('data-since')).getTime(), first = true;
    var pad = function (n, l) { n = String(n); while (n.length < l) n = '0' + n; return n; };
    var tick = function () {
      var s = Math.max(0, Math.floor((Date.now() - since) / 1000));
      var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
      var v = [pad(d, flipCells[0].length), pad(h, 2), pad(m, 2), pad(x, 2)];
      flipCells.forEach(function (cells, gi) { cells.forEach(function (c, i) { setDigit(c, v[gi].charAt(i), !first); }); });
      cd.setAttribute('role', 'timer'); cd.setAttribute('aria-label', v[0] + ' ' + (LANG === 'fr' ? 'jours' : 'days') + ' ' + v[1] + ':' + v[2] + ':' + v[3]);
      first = false;
    };
    tick(); setInterval(tick, 1000);
  }
  /* generic countdown to next HH:MM (draw time / claim windows) */
  $$('[data-countdown]').forEach(function (el) {
    var t = el.getAttribute('data-countdown');
    var tick = function () {
      var now = new Date(), x = new Date(now); var p = t.split(':'); x.setHours(+p[0], +p[1], 0, 0); if (x < now) x.setDate(x.getDate() + 1);
      var s = Math.floor((x - now) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), q = s % 60;
      el.textContent = [h, m, q].map(function (n) { return (n < 10 ? '0' : '') + n; }).join(':');
    }; tick(); setInterval(tick, 1000);
  });

  /* ---------- hero carousel ---------- */
  var hero = $('.hero');
  if (hero) {
    var track = $('.hero-track', hero), dots = $$('.hero-dots i', hero), n = dots.length, k = 0, timer;
    var go = function (i) { k = (i + n) % n; track.style.transform = 'translateX(' + (-100 * k) + '%)'; dots.forEach(function (d, j) { d.classList.toggle('on', j === k); }); };
    var auto = function () { clearInterval(timer); timer = setInterval(function () { go(k + 1); }, 4200); };
    var sx = null; hero.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; });
    hero.addEventListener('touchend', function (e) { if (sx === null) return; var dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 30) { go(k + (dx < 0 ? 1 : -1)); auto(); } sx = null; });
    dots.forEach(function (d, j) { d.addEventListener('click', function () { go(j); auto(); }); });
    auto();
  }

  /* ---------- sheets / dialogs / backdrop ---------- */
  var bd = $('.backdrop');
  if (!bd) { bd = document.createElement('div'); bd.className = 'backdrop'; document.body.appendChild(bd); }
  function openEl(id) { var el = document.getElementById(id); if (!el) return; el.classList.add('show'); bd.classList.add('show'); }
  function closeAll() { $$('.sheet.show,.dialog.show').forEach(function (e) { e.classList.remove('show'); }); bd.classList.remove('show'); }
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); openEl(o.getAttribute('data-open')); return; }
    var c = e.target.closest('[data-close]'); if (c) { e.preventDefault(); closeAll(); }
  });
  bd.addEventListener('click', closeAll);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAll(); });

  /* ---------- toast ---------- */
  var toastEl;
  function toast(msg, kind, icon) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.className = 'toast ' + (kind || 'info');
    toastEl.innerHTML = '<svg class="ic"><use href="#i-' + (icon || (kind === 'ok' ? 'check-circle' : kind === 'err' ? 'x-circle' : 'info')) + '"/></svg><span></span>';
    toastEl.querySelector('span').textContent = msg;
    void toastEl.offsetWidth; toastEl.classList.add('show'); clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }
  window.chocoToast = toast;
  $$('[data-toast]').forEach(function (b) { b.addEventListener('click', function (e) { if (b.tagName === 'A' && b.getAttribute('href') && b.getAttribute('href') !== '#') return; e.preventDefault(); toast(b.getAttribute('data-toast'), b.getAttribute('data-kind') || 'ok'); }); });
  $$('[data-copy]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); try { navigator.clipboard.writeText(b.getAttribute('data-copy')); } catch (x) { } toast(b.getAttribute('data-msg') || 'Copied', 'ok'); }); });

  /* ---------- FAB ---------- */
  var fw = $('.fab-wrap');
  if (fw) $('.fab', fw).addEventListener('click', function (e) { e.preventDefault(); fw.classList.toggle('open'); });

  /* ---------- amounts / chips ---------- */
  $$('[data-amt]').forEach(function (b) {
    b.addEventListener('click', function () {
      var grp = b.parentElement; $$('[data-amt]', grp).forEach(function (x) { x.classList.toggle('on', x === b); });
      var i = $('[data-amt-input]'); if (i) { i.value = b.getAttribute('data-amt'); i.dispatchEvent(new Event('input')); }
    });
  });
  $$('[data-radio]').forEach(function (g) { $$('.radio-card', g).forEach(function (c) { c.addEventListener('click', function () { $$('.radio-card', g).forEach(function (x) { x.classList.toggle('on', x === c); }); }); }); });
  $$('[data-switch]').forEach(function (s) { s.addEventListener('click', function () { s.classList.toggle('on'); }); });
  $$('[data-pickcountry]').forEach(function (it) {
    it.addEventListener('click', function () {
      var f = it.getAttribute('data-flag'), d = it.getAttribute('data-dial');
      $$('[data-cc-flag]').forEach(function (x) { x.src = f; }); $$('[data-cc-dial]').forEach(function (x) { x.textContent = d; });
      $$('.sheet-list .it').forEach(function (x) { x.classList.toggle('on', x === it); }); closeAll();
    });
  });

  /* ---------- PIN keypad ---------- */
  var pin = $('[data-pin]');
  if (pin) {
    var cells = $$('i', pin), val = '';
    var paint = function () { cells.forEach(function (c, i) { c.classList.toggle('f', i < val.length); c.classList.toggle('cur', i === val.length); }); if (val.length === cells.length) { toast(document.documentElement.lang === 'fr' ? 'Code vérifié' : 'PIN verified', 'ok'); } };
    $$('[data-key]').forEach(function (k) { k.addEventListener('click', function () { var v = k.getAttribute('data-key'); if (v === 'del') val = val.slice(0, -1); else if (val.length < cells.length) val += v; paint(); }); });
  }

  /* ---------- confetti + result sheet ---------- */
  function confetti() {
    if (REDUCED) return;
    var L = document.createElement('div'); L.className = 'confetti'; L.setAttribute('aria-hidden', 'true');
    var cols = ['#f6d675', '#e5424f', '#c0121f', '#fff3c2', '#eebb4a', '#8b0a16', '#ffffff'];
    for (var i = 0; i < 56; i++) {
      var q = document.createElement('i'), side = Math.random() * 2 - 1;
      q.style.setProperty('--c', cols[i % cols.length]);
      q.style.setProperty('--x', Math.round(side * 190) + 'px');
      q.style.setProperty('--up', -Math.round(120 + Math.random() * 160) + 'px');
      q.style.setProperty('--fall', Math.round(260 + Math.random() * 360) + 'px');
      q.style.setProperty('--r', Math.round((Math.random() - .5) * 900) + 'deg');
      q.style.setProperty('--dl', (Math.random() * .18).toFixed(2) + 's');
      L.appendChild(q);
    }
    document.body.appendChild(L); setTimeout(function () { L.remove(); }, 3000);
  }
  function resultSheet(label) {
    var lose = /^(UGX\s0|0)(\s|$)/.test(label), fr = LANG === 'fr';
    var sh = document.getElementById('win-sheet');
    if (!sh) { sh = document.createElement('section'); sh.id = 'win-sheet'; sh.className = 'sheet win-sheet'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); document.body.appendChild(sh); }
    sh.innerHTML = '<div class="grab"></div><div class="win-ic' + (lose ? ' lose' : '') + '"><svg class="ic"><use href="#i-' + (lose ? 'sparkle' : 'gift') + '"/></svg></div>' +
      '<h3>' + (lose ? (fr ? 'Pas cette fois' : 'Not this time') : (fr ? 'Félicitations !' : 'Congratulations!')) + '</h3>' +
      (lose ? '' : '<div class="win-amt">' + label + '</div>') +
      '<p class="sub">' + (lose ? (fr ? 'Pas de gain sur ce tour. Revenez demain avec un nouveau jeton.' : 'No prize on this spin. Come back tomorrow with a new token.') : (fr ? 'Le gain est crédité instantanément sur votre compte.' : 'Your reward was credited instantly to your account.')) + '</p>' +
      '<div class="btns"><button class="btn btn-red btn-lg btn-block" data-close>' + (lose ? (fr ? 'Fermer' : 'Close') : (fr ? 'Super !' : 'Collect reward')) + '</button></div>';
    void sh.offsetWidth; sh.classList.add('show'); bd.classList.add('show');
    if (!lose) confetti();
  }

  /* ---------- lucky wheel: eased spin, pointer ticks, result sheet ---------- */
  var wheel = $('[data-wheel]');
  if (wheel) {
    var box = wheel.closest('.wheel-box'), ptr = $('.ptr', box);
    var rot = 0, spinning = false, labels = JSON.parse(wheel.getAttribute('data-labels')), sector = 360 / labels.length;
    var angle = function () { var st = getComputedStyle(wheel).transform, v = st && st.match(/matrix\(([^)]+)\)/); if (!v) return 0; var p = v[1].split(',').map(parseFloat); return (Math.atan2(p[1], p[0]) * 180 / Math.PI + 360) % 360; };
    var lastIdx = -1, raf;
    var watch = function () {
      var idx = Math.floor(((360 - angle()) % 360) / sector);
      if (lastIdx !== -1 && idx !== lastIdx && ptr) { ptr.classList.remove('kick'); void ptr.getBoundingClientRect(); ptr.classList.add('kick'); }
      lastIdx = idx; if (spinning) raf = requestAnimationFrame(watch);
    };
    var finish = function (idx) {
      if (!spinning) return; spinning = false; cancelAnimationFrame(raf); box.classList.remove('spinning');
      setTimeout(function () { resultSheet(labels[idx]); }, 280);
    };
    var spin = function () {
      if (spinning) return; spinning = true; box.classList.add('spinning'); lastIdx = -1;
      var idx = Math.floor(Math.random() * labels.length), jitter = (Math.random() - .5) * sector * .6;
      var target = ((360 - (idx * sector + sector / 2 + jitter)) % 360 + 360) % 360, cur = ((rot % 360) + 360) % 360;
      rot += 360 * 6 + ((target - cur) + 360) % 360;
      wheel.style.transform = 'rotate(' + rot + 'deg)';
      raf = requestAnimationFrame(watch);
      var done = function (ev) { if (ev && ev.propertyName !== 'transform') return; wheel.removeEventListener('transitionend', done); finish(idx); };
      wheel.addEventListener('transitionend', done); setTimeout(function () { finish(idx); }, REDUCED ? 60 : 5600);
    };
    $$('[data-spin]').forEach(function (b) { b.addEventListener('click', spin); });
  }

  /* ---------- balances: count-up on load ---------- */
  function countAll() {
    if (REDUCED || body.classList.contains('skel')) return;
    $$('[data-money]').forEach(function (el, k) {
      var txt = el.textContent, m = txt.match(/\d[\d,\u00A0\u202F]*/); if (!m) return;
      var raw = m[0].replace(/[^\d]+$/, ''), end = parseInt(raw.replace(/[^\d]/g, ''), 10); if (!end) return;
      var sep = raw.indexOf(',') > -1 ? ',' : raw.indexOf('\u00A0') > -1 ? '\u00A0' : raw.indexOf('\u202F') > -1 ? '\u202F' : '';
      var pre = txt.slice(0, m.index), suf = txt.slice(m.index + raw.length);
      var fmt = function (n) { var t = String(n); return sep ? t.replace(/\B(?=(\d{3})+(?!\d))/g, sep) : t; };
      el.setAttribute('data-real', txt);
      var t0 = null, dly = 120 + k * 70, dur = 1000;
      var step = function (t) {
        if (t0 === null) t0 = t; var p = Math.min(1, Math.max(0, (t - t0 - dly) / dur)), e = 1 - Math.pow(1 - p, 4);
        if (!body.classList.contains('money-hidden')) el.textContent = pre + fmt(Math.round(end * e)) + suf;
        if (p < 1) requestAnimationFrame(step); else if (!body.classList.contains('money-hidden')) el.textContent = txt;
      };
      el.textContent = pre + fmt(0) + suf; requestAnimationFrame(step);
    });
  }
  if (!qs.has('skel') && !sessionStorage.getItem('choco-nav')) countAll();

  /* ---------- auto-open for state screenshots: ?open=id ---------- */
  if (qs.get('open')) openEl(qs.get('open'));
  $$('[data-autoopen]').forEach(function (e) { openEl(e.getAttribute('data-autoopen')); });
})();
