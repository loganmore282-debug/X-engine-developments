/* Snack: the guided tutorial (coach marks), built from the owner's screen recording of a phone app's first-time tour.
   The screen goes dark, ONE thing stays lit, a bold title and a line under it say what it is, SKIP and NEXT sit at the bottom. NEXT shrinks the lit box to a dot,
   the next thing opens out from its own middle, the words change as it opens; after the last one the dark lifts away.
   Every tour is shown ONCE on a device (the key is remembered), never again, unless the admin switches the tutorial off for everyone.
   This file is the source; build-core.js puts it between the TOUR markers of the member bundle, so edit it here.
   Public:  snTour.run(key, steps, opts)  snTour.page(name)  snTour.stop()  snTour.seen(key)
   A step:  { sel: 'css selector' | function | element, title: '...', text: '...', tap: true (the lit thing stays tappable), pad: 6, radius: 14 }
   opts:    { root: element to put the dark layer in (default the page), onPaint: function(layer) called after the words are set (translation), last: 'OK' }
   Steps whose element is not on screen are skipped, so a tour never points at nothing. */
(function () {
var KEY = 'snTour_', T = null, mem = {}, EASE = 'cubic-bezier(.2,.8,.2,1)';
function seen(k) { try { return localStorage.getItem(KEY + k) === '1'; } catch (_) { return !!mem[k]; } }
function mark(k) { mem[k] = 1; try { localStorage.setItem(KEY + k, '1'); } catch (_) {} }
// Off for the admin's switch, and off in an automated browser (the test suites tap through the app; a test that wants the tour sets localStorage.snTourForce = '1').
function on() {
  try { if (navigator.webdriver && localStorage.getItem('snTourForce') !== '1') return false; } catch (_) {}
  try { return !(window.STATE && STATE.settings && STATE.settings.tutorialOn === false); } catch (_) { return true; }
}
function el(sel) { try { return typeof sel === 'function' ? sel() : (typeof sel === 'string' ? document.querySelector(sel) : sel); } catch (_) { return null; } }
function shown(e) {
  if (!e || !e.getBoundingClientRect) return false;
  var r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return false;
  var cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden';
}
function vh() { return window.innerHeight || document.documentElement.clientHeight; }
function vw() { return window.innerWidth || document.documentElement.clientWidth; }
function rectOf(e, pad) {
  var r = e.getBoundingClientRect(); pad = pad == null ? 6 : pad;
  var l = Math.max(2, r.left - pad), t = Math.max(2, r.top - pad), rr = Math.min(vw() - 2, r.right + pad), b = Math.min(vh() - 2, r.bottom + pad);
  return { l: l, t: t, w: Math.max(8, rr - l), h: Math.max(8, b - t) };
}
function box(n, l, t, w, h) { n.style.left = l + 'px'; n.style.top = t + 'px'; n.style.width = Math.max(0, w) + 'px'; n.style.height = Math.max(0, h) + 'px'; }
function navShown() { var n = document.querySelector('.bottom-nav'); return !!(n && n.offsetParent !== null && n.getBoundingClientRect().height > 20 && !document.body.classList.contains('sheet-open')); }

function stop(now) {
  if (!T) return; var t = T; T = null;
  clearTimeout(t.t1); clearTimeout(t.t2); window.removeEventListener('resize', t.onResize);
  if (now || !t.layer) { if (t.layer && t.layer.parentNode) t.layer.parentNode.removeChild(t.layer); return; }
  t.layer.classList.add('out');   // the dark lifts away slowly, like the recording
  setTimeout(function () { if (t.layer.parentNode) t.layer.parentNode.removeChild(t.layer); }, 620);
}

// The dark layer: four tap-blockers around the lit box (or one over the whole screen), the lit box (its huge shadow IS the dark), the words and the two buttons.
function build(opts) {
  var d = document.createElement('div'); d.id = 'snTour';
  d.innerHTML = '<i class="tr-bk"></i><i class="tr-pn"></i><i class="tr-pn"></i><i class="tr-pn"></i><i class="tr-pn"></i><i class="tr-h nt"></i>'
    + '<div class="tr-t"><b class="tr-ti"></b><p class="tr-tx"></p></div>'
    + '<div class="tr-bt"><button type="button" class="tr-sk">Skip</button><button type="button" class="tr-nx">Next</button></div>';
  (opts.root || document.body).appendChild(d);
  return d;
}

function run(key, steps, opts) {
  opts = opts || {};
  if (T || !on() || (!opts.force && seen(key)) || !steps || !steps.length) return false;
  var layer = build(opts), hole = layer.querySelector('.tr-h'), bk = layer.querySelector('.tr-bk'), pn = layer.querySelectorAll('.tr-pn'),
      tb = layer.querySelector('.tr-t'), ti = layer.querySelector('.tr-ti'), tx = layer.querySelector('.tr-tx'), bt = layer.querySelector('.tr-bt'),
      sk = layer.querySelector('.tr-sk'), nx = layer.querySelector('.tr-nx');
  T = { layer: layer, t1: 0, t2: 0, i: -1, onResize: null };
  var me = T; mark(key);
  var pending = steps.slice(), cur = null, busy = false, first = true;

  function next() {   // the next step whose element is really on screen (scrolled into view when it is below the fold)
    while (pending.length) {
      var s = pending.shift(), e = el(s.sel);
      if (!e) continue;
      var r = e.getBoundingClientRect();
      if (r.top < 0 || r.bottom > vh() - 4) { try { e.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (_) { try { e.scrollIntoView(); } catch (_2) {} } }
      if (shown(e)) return { s: s, e: e };
    }
    return null;
  }
  function words(c) {
    ti.textContent = c.s.title || ''; tx.textContent = c.s.text || '';
    var isLast = !pending.length;
    nx.textContent = isLast ? (opts.last || (steps.length === 1 ? 'OK' : 'Next')) : 'Next';
    sk.style.display = (steps.length === 1 || isLast && opts.last) ? 'none' : '';
    bt.style.bottom = (navShown() ? (document.querySelector('.bottom-nav').getBoundingClientRect().height + 14) : 18) + 'px';
    if (opts.onPaint) { try { opts.onPaint(layer); } catch (_) {} }
  }
  function placeWords(rc) {
    var btTop = bt.getBoundingClientRect().top, th = tb.offsetHeight || 90, H = vh(), top;
    if (btTop - 26 - th >= rc.t + rc.h + 16) top = btTop - 26 - th;            // below the lit thing, just above the buttons (the recording's place)
    else if (rc.t - 30 - th >= 56) top = rc.t - 30 - th;                      // else above it
    else top = Math.max(56, Math.min(H - th - 90, rc.t + rc.h + 16));
    tb.style.top = Math.round(top) + 'px';
  }
  function blockers(rc, tap) {
    if (!tap) { bk.style.display = 'block'; for (var i = 0; i < 4; i++) pn[i].style.display = 'none'; return; }
    bk.style.display = 'none'; for (var j = 0; j < 4; j++) pn[j].style.display = 'block';
    var W = vw(), H = vh();
    box(pn[0], 0, 0, W, rc.t); box(pn[1], 0, rc.t + rc.h, W, H - (rc.t + rc.h)); box(pn[2], 0, rc.t, rc.l, rc.h); box(pn[3], rc.l + rc.w, rc.t, W - (rc.l + rc.w), rc.h);
  }
  function setHole(rc, radius) { box(hole, rc.l, rc.t, rc.w, rc.h); hole.style.borderRadius = (radius == null ? 14 : radius) + 'px'; }
  function dot(rc) { var cx = rc.l + rc.w / 2, cy = rc.t + rc.h / 2; box(hole, cx - 5, cy - 5, 10, 10); hole.style.borderRadius = '50%'; }

  function show(c) {   // open the next lit thing out of its own middle, the words fade in with it
    cur = c; var rc = rectOf(c.e, c.s.pad);
    words(c); blockers(rc, !!c.s.tap);
    hole.classList.add('nt'); dot(rc); void hole.offsetWidth;
    placeWords(rc); tb.classList.remove('in'); void tb.offsetWidth;
    hole.classList.remove('nt'); setHole(rc, c.s.radius); tb.classList.add('in');
    busy = false;
  }
  function advance() {
    if (busy || T !== me) return; busy = true;
    var c = next();
    tb.classList.remove('in');
    if (cur) { var old = rectOf(cur.e, cur.s.pad); hole.classList.remove('nt'); dot(old); }   // the lit box shrinks to a dot
    if (!c) { bk.style.display = 'block'; for (var i = 0; i < 4; i++) pn[i].style.display = 'none'; me.t1 = setTimeout(function () { stop(); }, 140); return; }
    me.t1 = setTimeout(function () { if (T === me) show(c); }, cur ? 330 : 0);
  }
  nx.onclick = function (ev) { ev.stopPropagation(); advance(); };
  sk.onclick = function (ev) { ev.stopPropagation(); pending.length = 0; tb.classList.remove('in'); if (cur) { hole.classList.remove('nt'); dot(rectOf(cur.e, cur.s.pad)); } me.t1 = setTimeout(function () { stop(); }, 200); };
  me.onResize = function () { if (T !== me || !cur || busy) return; if (!shown(cur.e)) return; var rc = rectOf(cur.e, cur.s.pad); hole.classList.add('nt'); setHole(rc, cur.s.radius); blockers(rc, !!cur.s.tap); bt.style.bottom = (navShown() ? 79 : 18) + 'px'; placeWords(rc); };
  window.addEventListener('resize', me.onResize);
  if (opts.onClose) layer._onClose = opts.onClose;
  advance();
  return true;
}

/* ---- the pages' own tours: each opens ONCE, after the page has settled (the loader gone, no welcome dialog or sheet in the way) ---- */
var PAGES = {
  home: [
    { sel: '.sn-quick', title: 'Quick actions', text: 'Recharge your wallet, withdraw, join our channel or talk to customer service from here.', radius: 16 },
    { sel: '.sn-vip', title: 'Our products', text: 'Each product shows its price, daily profit, lock period and total profit. Tap Buy now to start earning.', radius: 16 },
    { sel: '.navitem[data-nav="promo"]', title: 'Share', text: 'Share your invite link with friends and earn when they join and buy.', radius: 14 }
  ],
  assets: [
    { sel: '.sn-set', title: 'Your earnings', text: 'This shows when your next earnings are added, and the progress of your running products.', radius: 16 },
    { sel: '.sn-tot', title: 'Locked earnings', text: 'Earnings of your running products wait here and are credited to your balance when the product matures.', radius: 12 }
  ],
  promo: [
    { sel: '.sn-cp', title: 'Your invite link', text: 'Tap Copy and send this link to your friends. Everyone who joins with it becomes your team.', radius: 14 },
    { sel: '.sn-lv', title: 'What you earn', text: 'You earn a share of what your team buys, on three levels.', radius: 14 }
  ],
  network: [
    { sel: '.sn-t3', title: 'Your team', text: 'See how much your team has invested and recharged, and how many people are in it.', radius: 14 },
    { sel: '.sn-seg', title: 'Three levels', text: 'Tap a level to see the people on it and what you earned from them.', radius: 14 }
  ],
  account: [
    { sel: '.sn-two', title: 'Your balance', text: 'Your wallet balance, with a button to recharge it.', radius: 16 },
    { sel: '.sn-menu', title: 'Everything else', text: 'Messages, your wallet, your balance record, the app download and your password are all here.', radius: 16 }
  ]
};
function ready() {   // nothing in the way: no loader, no cover, no welcome dialog, no open sheet
  var ls = document.getElementById('loadingScreen'); if (ls && ls.offsetParent !== null && getComputedStyle(ls).display !== 'none' && getComputedStyle(ls).opacity > 0.05) return false;
  var cv = document.getElementById('snCover'); if (cv && cv.classList.contains('show')) return false;
  var an = document.getElementById('annBg'); if (an && an.classList.contains('show')) return false;
  try { if (window.snAnnBusy && window.snAnnBusy()) return false; } catch (_) {}   // the welcome dialog is still on its way, or has only just been closed
  if (document.querySelector('.sheet-bg.show') || document.getElementById('msgDetailBg') && document.getElementById('msgDetailBg').classList.contains('show')) return false;
  if (document.getElementById('gpRoot') && document.querySelector('#gpRoot .gp-ov.show')) return false;
  return true;
}
var _pt = 0;
function page(name) {
  clearTimeout(_pt); if (T) stop(true);
  var steps = PAGES[name]; if (!steps || seen('page_' + name) || !on()) return;
  var tries = 0;
  (function wait() {
    _pt = setTimeout(function () {
      if (window.STATE && STATE.page !== name) return;          // the member moved on
      if (!ready()) { if (++tries < 600) wait(); return; }       // something is in the way (the welcome dialog, a loader, a sheet): keep waiting while the member stays on this page
      run('page_' + name, steps);
    }, tries ? 700 : 1100);
  })();
}

window.addEventListener('popstate', function () { if (T) stop(true); });   // the phone's Back button: a RUNNING tour gives way at once (a tour still waiting for its page keeps waiting)
window.snTour = { run: run, page: page, stop: function () { clearTimeout(_pt); stop(true); }, seen: seen, active: function () { return !!T; } };
})();
