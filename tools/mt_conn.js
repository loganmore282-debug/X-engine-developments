/* ====================== MATATU: the phone line and the Quit button ======================
   1. CONNECTION LOST. While a game is on the table the phone talks to the server about 3 times a second (WebSocket, or plain HTTP as the back-up). Every good answer is "contact".
      When there has been NO contact for 2.5 seconds, a full-screen "Connection lost" screen covers the table (a no-Wi-Fi sign, a draining ring). It goes away by itself as soon as
      the line is back. The server decides who loses (the view carries graceMs, the limit, normally 10000 ms); the ring only shows how much of it is left by THIS phone's clock,
      counted from the last good contact. When the ring reaches zero the phone does not claim a result: it says it is still trying, and waits for the server's word.
   2. THE OTHER PLAYER'S LINE: the server sets oppWeak when the other phone has been silent for more than 4 s; a small banner says so.
   3. QUIT: a Quit button on the table and the phone's Back button ask "Leave the game?"; Leave sends POST /duel/quit, which ends the game as a loss for this player. */
var _cn = { ok: Date.now(), okRun: 0, resumeAt: 0, shownAt: 0, grace: 0, hasGrace: false, el: null, t: 0, lastTick: 0, hideT: 0, offline: false, quitting: false };
var CN_SHOW_MS = 2500;   // no contact for this long = the screen comes up (shorter glitches are never shown)
TD_ICON.nowifi = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 11.3a10 10 0 0 1 13.6 0M8.4 14.6a5.4 5.4 0 0 1 7.2 0"/><circle cx="12" cy="18" r=".8" fill="currentColor"/><path d="M3.5 3.5l17 17"/></svg>';

/* one good answer from the server (a sync, a move, a WebSocket message) */
function connOk() {
  var now = Date.now();
  if (now - _cn.ok > 1500) _cn.okRun = 0;                // a gap: the run of good answers starts again
  if (now - _cn.ok > 150 || !_cn.okRun) _cn.okRun++;     // one answer that arrives twice (push + reply) counts once
  _cn.ok = now;
}
function connOn() { return !!_td.open && !!_td.polling && (_td.phase === 'playing' || _td.phase === 'settling'); }
function connStart() {
  if (!_cn.t) { _cn.lastTick = Date.now(); _cn.t = setInterval(connTick, 250); }
}
function connStop() {
  if (_cn.t) { clearInterval(_cn.t); _cn.t = 0; }
  connHide(true);
}
function connTick() {
  var now = Date.now();
  if (_cn.lastTick && now - _cn.lastTick > 1500) _cn.resumeAt = now;   // the page was frozen (screen locked, other app): a gap in OUR timers is not a gap in the line
  _cn.lastTick = now;
  if (!connOn()) { connStop(); return; }
  if (document.hidden) return;
  if (!_cn.el) {
    if (now - Math.max(_cn.ok, _cn.resumeAt) >= CN_SHOW_MS) connShow();
  } else if (_cn.okRun >= 2 && now - _cn.ok < 1200 && now - _cn.shownAt > 800) connHide(false);   // two good answers in a row (and the screen was up for a moment): the line is back
  else connUpdate(now);
}
/* the sign from the owner's picture: a white disc, a red prohibition ring with a diagonal bar over a black Wi-Fi symbol (three arcs and a dot) */
function connSign() {
  return '<svg class="mt-cn-sign" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="halo" cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="54" fill="#fff"/>'
    + '<g fill="none" stroke="#0d0d0d" stroke-width="7" stroke-linecap="round"><path class="a3" d="M28.9 52.9A44 44 0 0 1 91.1 52.9"/><path class="a2" d="M38.8 62.8A30 30 0 0 1 81.2 62.8"/><path class="a1" d="M48.7 72.7A16 16 0 0 1 71.3 72.7"/></g><circle cx="60" cy="84" r="5" fill="#0d0d0d"/>'
    + '<path d="M24.6 24.6L95.4 95.4" stroke="#fff" stroke-width="17" stroke-linecap="butt"/>'
    + '<circle cx="60" cy="60" r="50" fill="none" stroke="#e3202b" stroke-width="9"/><path d="M24.6 24.6L95.4 95.4" stroke="#e3202b" stroke-width="9" stroke-linecap="butt"/></svg>';
}
function connShow() {
  var root = tdEl('tdRoot'); if (!root || _cn.el) return;
  clearTimeout(_cn.hideT);
  var secs = Math.max(1, Math.round(_cn.grace / 1000)), el = document.createElement('div');
  el.id = 'mtConn'; el.className = 'mt-conn'; el.setAttribute('role', 'alert'); el.setAttribute('aria-live', 'assertive'); el.setAttribute('aria-atomic', 'true');
  el.innerHTML = '<div class="mt-cn-in">' + connSign() + '<h3>Connection lost</h3>'
    + (_cn.hasGrace ? '<p>Reconnecting... you lose the game if it takes longer than ' + secs + ' seconds</p>' : '<p>Reconnecting...</p>')
    + (_cn.hasGrace ? '<div class="mt-cn-ring" aria-hidden="true"><svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="44"/><circle class="fg" cx="50" cy="50" r="44" pathLength="100"/></svg><b id="mtCnSecs">' + secs + '</b></div>' : '')
    + '<small id="mtCnHint"></small></div>';
  root.appendChild(el); root.dataset.conn = 'lost'; _cn.el = el; _cn.shownAt = Date.now(); _cn.okRun = 0;
  connUpdate(Date.now());
  requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('on'); }); });
}
function connUpdate(now) {
  var el = _cn.el; if (!el) return;
  var left = _cn.grace - (now - _cn.ok), p = _cn.hasGrace ? Math.max(0, Math.min(1, left / _cn.grace)) : 1;
  el.style.setProperty('--p', p.toFixed(3));
  var fg = el.querySelector('.fg'); if (fg) fg.style.strokeDashoffset = String(100 * (1 - p));
  el.classList.toggle('low', _cn.hasGrace && left < 3000);
  var b = el.querySelector('#mtCnSecs'); if (b) b.textContent = left > 0 ? String(Math.ceil(left / 1000)) : '...';
  var h = el.querySelector('#mtCnHint'), t = _cn.hasGrace && left <= 0 ? 'Still trying to reach the server...' : (navigator.onLine === false ? 'This phone has no internet.' : '');
  if (h && h.textContent !== t) h.textContent = t;
}
function connHide(now) {
  var el = _cn.el; _cn.el = null;
  var root = tdEl('tdRoot'); if (root) delete root.dataset.conn;
  if (!el) return;
  if (now === true) { if (el.parentNode) el.parentNode.removeChild(el); return; }
  el.classList.remove('on');
  _cn.hideT = setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
}
/* every picture of the game: the limit the server uses, and the other player's line */
function connView(v) {
  if (!v) return;
  if (typeof v.graceMs === 'number' && v.graceMs > 0) { _cn.grace = v.graceMs; _cn.hasGrace = true; }
  var el = tdEl('mtWeak'), t = tdEl('mtWeakT'); if (!el || !t) return;
  var on = v.phase === 'playing' && v.oppWeak === true, txt = on ? 'Waiting for ' + String((v.opp || {}).tag || 'the other player') + '\'s connection...' : '';
  if (t.textContent !== txt) t.textContent = txt;
  el.classList.toggle('on', on);
}
document.addEventListener('visibilitychange', function () { if (!document.hidden) { _cn.resumeAt = Date.now(); try { if (connOn()) tdKick(); } catch (_) {} } });
window.addEventListener('pageshow', function () { _cn.resumeAt = Date.now(); });
window.addEventListener('offline', function () { _cn.offline = true; try { if (_cn.el) connUpdate(Date.now()); } catch (_) {} });
window.addEventListener('online', function () { _cn.offline = false; _td.wsRetryAt = 0; try { if (connOn()) tdKick(); if (_cn.el) connUpdate(Date.now()); } catch (_) {} });   // the line is back: ask the server right now, do not wait for the next beat

/* ---------- QUIT ---------- */
function mtQuitAsk() {
  var root = tdEl('tdRoot'), v = _td.view; if (!root || !v || v.phase !== 'playing' || _td.phase !== 'playing' || tdEl('mtQuitSheet')) return;
  if (_td.sheet) mtSheetClose();
  var el = document.createElement('div'); el.id = 'mtQuitSheet'; el.className = 'mt-sheet mt-qs'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'mtQh');
  el.innerHTML = '<div class="mt-sheet-c"><h3 id="mtQh">Leave the game?</h3><p>You lose your entry fee and the other player takes the pot.</p><p class="mt-qerr" id="mtQerr" role="alert"></p>'
    + '<div class="mt-qrow"><button type="button" class="td-btn mt-q-stay" id="mtQstay" onclick="mtQuitClose()">Stay</button><button type="button" class="td-btn mt-q-leave" id="mtQleave" onclick="mtQuitGo()">Leave</button></div></div>';
  root.appendChild(el); _td.qsheet = true; _cn.quitting = false;
  requestAnimationFrame(function () { el.classList.add('on'); var b = tdEl('mtQstay'); if (b) try { b.focus({ preventScroll: true }); } catch (_) {} });
}
function mtQuitClose(instant) {
  var el = tdEl('mtQuitSheet'); _td.qsheet = false;
  if (!el) return;
  if (instant === true) { if (el.parentNode) el.parentNode.removeChild(el); return; }
  el.classList.remove('on'); setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
}
async function mtQuitGo() {
  if (_cn.quitting || !_td.seat) return;               // a second tap while the first is on its way does nothing
  _cn.quitting = true;
  var lb = tdEl('mtQleave'), sb = tdEl('mtQstay'), er = tdEl('mtQerr'); if (lb) { lb.disabled = true; lb.textContent = 'Leaving...'; } if (sb) sb.disabled = true; if (er) er.textContent = '';
  var r = await post('/duel/quit', { seat: _td.seat }, { timeout: 8000 });
  if (r.stale) { _cn.quitting = false; return; }
  if (r.status === 'success' && r.phase === 'done') { _cn.quitting = false; mtQuitClose(true); tdApply(r, Date.now()); return; }
  if (r.code === 'GONE') { _cn.quitting = false; mtQuitClose(true); tdGone(); return; }
  if (r.code === 'OVER' || (r.status === 'success' && r.phase !== 'done')) { _cn.quitting = false; mtQuitClose(true); tdKick(); return; }   // it ended some other way a moment ago: the next sync brings the result
  _cn.quitting = false;
  var m = !r._s ? 'No connection. Try again when you are back online.' : (r.message || 'Could not leave the game. Try again.');
  var er2 = tdEl('mtQerr'), lb2 = tdEl('mtQleave'), sb2 = tdEl('mtQstay'); if (er2) er2.textContent = m; if (lb2) { lb2.disabled = false; lb2.textContent = 'Leave'; } if (sb2) sb2.disabled = false;
}
window.mtQuitAsk = mtQuitAsk; window.mtQuitClose = mtQuitClose; window.mtQuitGo = mtQuitGo;
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && _td.qsheet && !_cn.quitting) mtQuitClose(); });
