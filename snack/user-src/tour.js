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
  var l = Math.max(0, r.left - pad), t = Math.max(0, r.top - pad), rr = Math.min(vw(), r.right + pad), b = Math.min(vh(), r.bottom + pad);
  return { l: l, t: t, w: Math.max(8, rr - l), h: Math.max(8, b - t) };
}
function box(n, l, t, w, h) { n.style.left = l + 'px'; n.style.top = t + 'px'; n.style.width = Math.max(0, w) + 'px'; n.style.height = Math.max(0, h) + 'px'; }
function navShown() { var n = document.querySelector('.bottom-nav'); if (!n || document.body.classList.contains('sheet-open')) return false; var cs = getComputedStyle(n); return cs.display !== 'none' && cs.visibility !== 'hidden' && n.getBoundingClientRect().height > 20; }
function navH() { var n = document.querySelector('.bottom-nav'); return n ? n.getBoundingClientRect().height : 0; }
// fixed on its own (the bar's tabs, the floating chest): a page that scrolls does not move it. A thing inside a fixed sheet that scrolls is NOT fixed.
function isFixed(e, sc) { for (var n = e; n && n.nodeType === 1 && n !== sc; n = n.parentNode) { try { if (getComputedStyle(n).position === 'fixed') return true; } catch (_) {} } return false; }
function scroller(e) { for (var n = e.parentNode; n && n.nodeType === 1; n = n.parentNode) { var o = getComputedStyle(n).overflowY; if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n; } return document.scrollingElement || document.documentElement; }

// A tour that scrolls down to a product card puts the page back where it was when it ends.
function grabScroll() {
  var out = [], ids = ['sheetBg', 'pageHost', 'app', 'authScroll'];
  var se = document.scrollingElement || document.documentElement; out.push([se, se.scrollTop]);
  for (var i = 0; i < ids.length; i++) { var n = document.getElementById(ids[i]); if (n) out.push([n, n.scrollTop]); }
  return out;
}
function putScroll(list, smooth) {
  if (!list) return;
  for (var i = 0; i < list.length; i++) { var n = list[i][0], y = list[i][1]; if (Math.abs(n.scrollTop - y) < 2) continue; try { if (smooth && n.scrollTo) n.scrollTo({ top: y, behavior: 'smooth' }); else n.scrollTop = y; } catch (_) { n.scrollTop = y; } }
}
function stop(now) {
  if (!T) return; var t = T; T = null; putScroll(t.scr, !now);
  try { document.body.classList.remove('sn-touring'); } catch (_) {}
  clearTimeout(t.t1); clearTimeout(t.t2); clearInterval(t.follow); window.removeEventListener('resize', t.onResize);
  // opts.onEnd: the tour finished or was skipped (its own end). A tour stopped from outside (stop(true): the page was left, Back) does not call it.
  if (!now && t.onEnd) { var fe = t.onEnd; setTimeout(function () { try { fe(); } catch (_) {} }, 0); }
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
  T = { layer: layer, t1: 0, t2: 0, i: -1, onResize: null, scr: grabScroll(), onEnd: typeof opts.onEnd === 'function' ? opts.onEnd : null };
  try { document.body.classList.add('sn-touring'); } catch (_) {}   // the floating EN / LU button steps aside: it must never sit over (or take the place of) the lit thing
  var me = T; mark(key);
  var pending = steps.slice(), cur = null, busy = false, first = true;

  function next() {   // the next step whose element is really on screen (scrolled into view when it is below the fold)
    while (pending.length) {
      var s = pending.shift(), e = el(s.sel);
      if (!e) continue;
      var sc0 = scroller(e);
      if (!isFixed(e, sc0) && shown(e)) {
        // the page is moved so the lit thing sits in the free area above the buttons (the bar at the bottom and the buttons are never on top of it)
        var r = e.getBoundingClientRect(), top = 10, bottom = vh() - (navShown() ? navH() : 0) - 18 - 34 - 14, room = bottom - top;
        if (r.top < top || r.bottom > bottom) {
          var want = r.height <= room ? top + (room - r.height) / 2 : top;
          try { sc0.scrollTop += r.top - want; } catch (_) {}
        }
      }
      if (shown(e)) return { s: s, e: e };
    }
    return null;
  }
  function words(c) {
    ti.textContent = c.s.title || ''; tx.textContent = c.s.text || '';
    var isLast = !pending.length;
    nx.textContent = isLast ? (opts.last || (steps.length === 1 ? 'OK' : 'Next')) : 'Next';
    sk.style.display = (steps.length === 1 || isLast && opts.last) ? 'none' : '';
    bt.style.top = 'auto'; bt.style.bottom = (navShown() ? (navH() + 14) : 18) + 'px';
    if (opts.onPaint) { try { opts.onPaint(layer); } catch (_) {} }
  }
  // The buttons sit at the bottom (above the bar when it shows). When the lit thing reaches down into them they move to the top instead, so nothing is ever covered.
  // The words go between the lit thing and the buttons when there is room, else above the lit thing.
  function placeWords(rc) {
    var H = vh(), btH = bt.offsetHeight || 34, th = tb.offsetHeight || 90, bar = navShown() ? navH() : 0;
    var btTop = H - (bar ? bar + 14 : 18) - btH, btBot = btTop + btH, hb = rc.t + rc.h, top;
    var below = rc.t >= btBot - 2;                                    // the lit thing is under the buttons (the bar's own tabs)
    var clash = !below && hb > btTop - 10 && rc.t < btBot + 10;       // the lit thing reaches into the buttons
    if (clash) {
      bt.style.bottom = 'auto'; bt.style.top = '12px'; var topBot = 12 + btH;
      if (hb + 16 + th <= H - bar - 12) top = hb + 16;                // below the lit thing
      else top = Math.max(topBot + 12, rc.t - 30 - th);               // else above it, under the buttons
    } else {
      bt.style.top = 'auto'; bt.style.bottom = (bar ? bar + 14 : 18) + 'px';
      if (!below && btTop - 26 - th >= hb + 16) top = btTop - 26 - th;   // below the lit thing, just above the buttons (the recording's place)
      else top = Math.max(56, Math.min(rc.t - 30, below ? btTop - 26 : 1e9) - th);   // above the lit thing (and above the buttons when the lit thing is the bar's)
    }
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
    cur = c; var rc = rectOf(c.e, c.s.pad); layer.setAttribute('data-step', String(steps.indexOf(c.s)));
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
  me.onResize = function () { if (T !== me || !cur || busy) return; if (!shown(cur.e)) return; var rc = rectOf(cur.e, cur.s.pad); hole.classList.add('nt'); setHole(rc, cur.s.radius); blockers(rc, !!cur.s.tap); placeWords(rc); };
  window.addEventListener('resize', me.onResize);
  // The lit box FOLLOWS its element: a page that fills in after the tour began (the orders arriving, a countdown re-drawing) or that is re-drawn
  // (the element replaced by a new one) never leaves the box hanging over the wrong place.
  me.follow = setInterval(function () {
    if (T !== me || !cur || busy) return;
    var e = cur.e; if (!e || !e.isConnected || !shown(e)) { var n = el(cur.s.sel); if (n && shown(n)) { cur.e = e = n; } else return; }
    var rc = rectOf(e, cur.s.pad), l = hole.getBoundingClientRect(), moved = Math.abs(rc.l - l.left) > 1.5 || Math.abs(rc.t - l.top) > 1.5 || Math.abs(rc.w - l.width) > 1.5 || Math.abs(rc.h - l.height) > 1.5;
    if (!moved) return;
    me.last = rc; setHole(rc, cur.s.radius); blockers(rc, !!cur.s.tap); placeWords(rc);
  }, 160);
  if (opts.onClose) layer._onClose = opts.onClose;
  advance();
  return true;
}

/* ---- the pages' own tours: each opens ONCE, after the page has settled (the loader gone, no welcome dialog or sheet in the way) ---- */
function nth(sel, i) { return function () { return document.querySelectorAll(sel)[i] || null; }; }
function first(sel) { return function () { return document.querySelector(sel); }; }
var PAGES = {
  home: [
    { sel: '.sn-mail', title: 'Messages', text: 'Our messages to you arrive here. A dot means there is one you have not read yet.', radius: 15, pad: 4 },
    { sel: '.sn-en', title: 'Language', text: 'Tap here to change the language of the app.', radius: 12, pad: 5 },
    { sel: '.sn-ban', title: 'News and offers', text: 'Our latest news and offers slide across here.', radius: 14 },
    { sel: nth('.sn-quick .sn-q', 0), title: 'Recharge', text: 'Add money to your wallet.', radius: 16 },
    { sel: nth('.sn-quick .sn-q', 1), title: 'Withdraw', text: 'Send your money to your own account.', radius: 16 },
    { sel: nth('.sn-quick .sn-q', 2), title: 'Our channel', text: 'Join our channel for news and treasure keys.', radius: 16 },
    { sel: nth('.sn-quick .sn-q', 3), title: 'Customer service', text: 'Talk to our team if you need help.', radius: 16 },
    { sel: first('.sn-vip .sn-grid'), title: 'Our products', text: 'Each product shows its price, the profit you earn each day, the lock period and your total profit.', radius: 14 },
    { sel: first('.sn-buy:not(.soon):not(.off)'), title: 'Buy now', text: 'Tap Buy now to start earning with this product.', radius: 24, pad: 4 },
    { sel: '#ptFloats .sn-chest', title: 'Treasure chest', text: 'Tap the chest and enter a treasure key to unlock a reward.', radius: 18, pad: 4 },
    { sel: '.navitem[data-nav="assets"]', title: 'Income', text: 'Your running products and your earnings.', radius: 14 },
    { sel: '.navitem[data-nav="promo"]', title: 'Share', text: 'Share your invite link with friends and earn when they join and buy.', radius: 14 },
    { sel: '.navitem[data-nav="network"]', title: 'Team', text: 'The people you invited, level by level.', radius: 14 },
    { sel: '.navitem[data-nav="account"]', title: 'My', text: 'Your balance, your messages, your wallet and your records.', radius: 14 }
  ],
  assets: [
    { sel: '.sn-st', title: 'Next settlement', text: 'Your running products add their daily earnings at midnight. This tells you when.', radius: 12, pad: 8 },
    { sel: '.sn-tiles', title: 'Countdown', text: 'The hours, minutes and seconds left until midnight.', radius: 10, pad: 6 },
    { sel: '.sn-pbar', title: 'Progress', text: 'How far your running products are towards being credited to your balance.', radius: 12, pad: 14 },
    { sel: '.sn-tot:not(.sn-tot2)', title: 'Total locked earnings', text: 'Earnings of your running products wait here and are credited to your balance when each product matures.', radius: 12 },
    { sel: '.sn-tot2', title: 'Other earnings', text: 'Everything else you earned: invite rewards, check-ins, commissions and bonuses.', radius: 12 },
    { sel: first('.sn-ord .sn-oh'), title: 'Your product', text: 'Each product you bought has its own card. The tag shows if it is still earning.', radius: 14 },
    { sel: first('.sn-ord .sn-og'), title: 'Its figures', text: 'The price, the lock period, the daily earning and the total it brings.', radius: 14 },
    { sel: first('.sn-ord .sn-od'), title: 'Its dates', text: 'When you bought it, and when it ends.', radius: 12, pad: 8 }
  ],
  promo: [
    { sel: nth('.sn-sc .sn-cp', 0), title: 'Your invite link', text: 'Tap Copy and send this link to your friends. Everyone who joins with it becomes your team.', radius: 14 },
    { sel: '.sn-stx', title: 'How it works', text: 'Friends join with your link, and you earn when they buy.', radius: 14 },
    { sel: '.sn-lv', title: 'What you earn', text: 'You earn a percentage on three levels: your friends, their friends and the next ones.', radius: 14 },
    { sel: nth('.sn-sc .sn-cp', 1), title: 'Your invite code', text: 'Friends can also type this code when they sign up.', radius: 14 }
  ],
  network: [
    { sel: nth('.sn-t3 > div', 0), title: 'Invest', text: 'How much your team has invested.', radius: 14 },
    { sel: nth('.sn-t3 > div', 1), title: 'Recharge', text: 'How much your team has recharged.', radius: 14 },
    { sel: nth('.sn-t3 > div', 2), title: 'Team size', text: 'How many people are in your team.', radius: 14 },
    { sel: '.sn-seg', title: 'Three levels', text: 'Tap LV:1, LV:2 or LV:3 to see the people on that level and the percentage you earn from them.', radius: 14 },
    { sel: '.sn-sub', title: 'This level', text: 'The number of people on this level and what you earned from them.', radius: 14 }
  ],
  account: [
    { sel: '.sn-id', title: 'Your ID', text: 'This is your account ID.', radius: 10, pad: 8 },
    { sel: '.sn-two:not(.sn-btns)', title: 'Your balance', text: 'Your wallet balance, and the total you have recharged.', radius: 16 },
    { sel: '.sn-btns', title: 'Recharge and Withdraw', text: 'Add money to your wallet, or send your money out.', radius: 16 },
    { sel: nth('.sn-menu .sn-mrow', 0), title: 'Messages', text: 'Read our messages to you.', radius: 14 },
    { sel: nth('.sn-menu .sn-mrow', 1), title: 'Wallet', text: 'Add or change the account your withdrawals are sent to.', radius: 14 },
    { sel: nth('.sn-menu .sn-mrow', 2), title: 'Balance Record', text: 'Every payment in and out of your wallet.', radius: 14 },
    { sel: nth('.sn-menu .sn-mrow', 3), title: 'Download APP', text: 'Put the app on your phone.', radius: 14 },
    { sel: nth('.sn-menu .sn-mrow', 4), title: 'Change Login Password', text: 'Change the password you sign in with.', radius: 14 },
    { sel: '.sn-out', title: 'Sign out', text: 'Sign out of this phone.', radius: 14 }
  ]
};
function ready(inSheet) {   // nothing in the way: no loader, no cover, no welcome dialog, no open sheet (a sheet's own tour is the one thing that wants its sheet open)
  var ls = document.getElementById('loadingScreen'); if (ls && ls.offsetParent !== null && getComputedStyle(ls).display !== 'none' && getComputedStyle(ls).opacity > 0.05) return false;
  var cv = document.getElementById('snCover'); if (cv && cv.classList.contains('show')) return false;
  var an = document.getElementById('annBg'); if (an && an.classList.contains('show')) return false;
  try { if (window.snAnnBusy && window.snAnnBusy()) return false; } catch (_) {}   // the welcome dialog is still on its way, or has only just been closed
  var ld = document.getElementById('snLoad'); if (ld && ld.classList.contains('show')) return false;   // OUR loader (the skeleton and the Loading... box) is still up
  if ((!inSheet && document.querySelector('.sheet-bg.show')) || document.getElementById('msgDetailBg') && document.getElementById('msgDetailBg').classList.contains('show')) return false;
  if (document.getElementById('gpRoot') && document.querySelector('#gpRoot .gp-ov.show')) return false;
  return true;
}
/* ---- the sheet pages' tours (Recharge, Withdraw, Records, Wallet, Messages, Treasure Chest, Download, Password): keyed by the sheet's own name, shown ONCE each ---- */
var SHEETS = {
  'Recharge': [
    { sel: '.sn-pills', title: 'Quick amounts', text: 'Tap an amount to fill it in, or type your own below.', radius: 14 },
    { sel: '.sn-av2', title: 'Available', text: 'The money you have in your wallet right now.', radius: 10, pad: 8 },
    { sel: '.sn-ab', title: 'Recharge amount', text: 'Type how much you want to add to your wallet.', radius: 14 },
    { sel: '.sn-chs', title: 'Payment method', text: 'Your recharge is paid with this method.', radius: 14 },
    { sel: '#depSubmitBtn', title: 'Pay', text: 'Tap Pay to go on to the payment page.', radius: 28, pad: 4 },
    { sel: '.sn-rch .sn-notes', title: 'Good to know', text: 'The smallest recharge and when you can recharge are listed here.', radius: 14 }
  ],
  'Withdraw': [
    { sel: '.sn-wa', title: 'Amount', text: 'Type how much you want to withdraw.', radius: 14 },
    { sel: '.sn-wbal', title: 'Your balance', text: 'The money you have in your wallet right now.', radius: 10, pad: 8 },
    { sel: '.sn-wsum', title: 'What you receive', text: 'The fee is taken off, and you receive what is left.', radius: 14 },
    { sel: '#witWalletBlock', title: 'Your account', text: 'The money is sent to this account. Tap Bind Bank Card to add or change it.', radius: 14 },
    { sel: '#witSubmitBtn', title: 'Withdraw', text: 'Tap here to send your withdrawal request.', radius: 28, pad: 4 },
    { sel: '.sn-wd .sn-notes', title: 'Good to know', text: 'The smallest amount, the fee, the withdrawal hours and the usual waiting time are listed here.', radius: 14 }
  ],
  'All': [
    { sel: '.sn-rtabs', title: 'Your records', text: 'Switch between everything, your recharges and your withdrawals.', radius: 14 },
    { sel: '.sn-rl2 .sn-rc', title: 'One record', text: 'Its name, the amount (+ added to your wallet, - taken out), the date and the status.', radius: 14 }
  ],
  'Bind Bank Address': [
    { sel: '.sn-bc', title: 'Your withdrawal account', text: 'Withdrawals are sent to this account.', radius: 16 },
    { sel: '.sn-add', title: 'Add or change it', text: 'Tap here to add your account, or to change it.', radius: 28, pad: 4 }
  ],
  'Messages': [
    { sel: '.sn-msgs article', title: 'Your messages', text: 'Tap a message to read it. A dot means you have not read it yet.', radius: 14 }
  ],
  'Treasure Chest': [
    { sel: '.sn-glow', title: 'Mystery Treasure', text: 'Enter a treasure key to unlock a reward.', radius: 20, pad: 4 },
    { sel: '#chestKey', title: 'Treasure key', text: 'Type the treasure key here.', radius: 14 },
    { sel: '#chestOpenBtn', title: 'Open Chest', text: 'Tap Open Chest to unlock your reward.', radius: 28, pad: 4 }
  ],
  'Change Login Password': [
    { sel: '#lpOld', title: 'Old password', text: 'Type the password you use now.', radius: 12 },
    { sel: '#lpNew', title: 'New password', text: 'Type the new password you want. It needs at least 6 characters.', radius: 12 },
    { sel: '#lpNew2', title: 'Confirm it', text: 'Type the new password again, so we know it is right.', radius: 12 },
    { sel: '#lpSaveBtn', title: 'Save', text: 'Tap here to change your password.', radius: 28, pad: 4 }
  ],
  'Download APP': [
    { sel: '.sn-dlb', title: 'Download Now', text: 'Tap here to put the app on your phone, so you can open it like any other app.', radius: 28, pad: 4 }
  ]
};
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

function sheetOpen(title) {
  var bg = document.getElementById('sheetBg');
  if (!bg || !bg.classList.contains('show')) return false;
  try { if (typeof _openSheetTitle !== 'undefined' && _openSheetTitle !== title) return false; } catch (_) {}
  return true;
}
function sheet(title) {
  clearTimeout(_pt); if (T) stop(true);
  var steps = SHEETS[title]; if (!steps || seen('sheet_' + title) || !on()) return;
  var tries = 0, still = 0;
  (function wait() {
    _pt = setTimeout(function () {
      if (!sheetOpen(title)) return;                              // the member closed it or went to another page
      if (!ready(true)) { if (++tries < 600) wait(); return; }
      var first = null; for (var i = 0; i < steps.length; i++) { var e = el(steps[i].sel); if (shown(e)) { first = e; break; } }
      if (!first) { if (++tries < 14) wait(); return; }          // the page is still filling in (nothing to light up yet); give up after a few seconds (an empty list, for instance)
      if (++still < 2) { wait(); return; }                       // the page must stand still for one more beat before the lights go down
      run('sheet_' + title, steps);
    }, tries || still ? 600 : 900);
  })();
}

/* ---- the Create Account page: ONE tour on the OTP box (shown once per device, only while the Create Account tab is the one on screen) ---- */
var AUTH = [
  { sel: '#registerPane .pa-otp', title: 'Your OTP code', text: 'Tap OTP. Your code shows here as a small picture. Read it and type it in this box yourself.', radius: 16, pad: 6 }
];
function auth() {
  clearTimeout(_pt); if (T) stop(true);
  if (seen('auth_otp') || !on()) return;
  var tries = 0;
  (function wait() {
    _pt = setTimeout(function () {
      var pane = document.getElementById('registerPane'), scr = document.getElementById('authScreen');
      if (!pane || pane.style.display === 'none' || !scr || scr.style.display === 'none') return;   // the member went to Login, or into the app
      if (!ready()) { if (++tries < 600) wait(); return; }
      if (!shown(el(AUTH[0].sel))) { if (++tries < 14) wait(); return; }   // the sign-up code is switched off, or the page is still opening
      run('auth_otp', AUTH);
    }, tries ? 700 : 1400);
  })();
}

window.addEventListener('popstate', function () { if (T) stop(true); });   // the phone's Back button: a RUNNING tour gives way at once (a tour still waiting for its page keeps waiting)
window.snTour = { run: run, page: page, sheet: sheet, auth: auth, defs: { pages: PAGES, sheets: SHEETS }, stop: function () { clearTimeout(_pt); stop(true); }, seen: seen, enabled: function () { return on(); }, active: function () { return !!T; } };
})();
