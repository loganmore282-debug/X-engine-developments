/* ====================== TAP DUEL ======================
   Two members, the same stake, the same round length. The server pairs them, counts 3-2-1, and for the length of the round each one taps the big circle.
   The most taps takes both stakes (less the owner's fee on the loser's). The server counts the taps it is told about (never more than a person can tap), so
   everything on screen about the OTHER player comes from /duel/sync, about 4 times a second. The phone's own count is shown at once so a tap always feels instant. */
var _td = { open: false, cfg: null, tier: 0, secs: 0, seat: null, phase: 'lobby', poll: null, polling: false, taps: 0, shown: [0, 0], view: null, goAt: 0, endAt: 0, ref: 0, bestRtt: 1e9, raf: 0, hist: [], off: 0, offOk: false, samples: [], stamps: [], ack: 0, inflight: false, lastSend: 0, over: false, useStamps: false, stream: null, noStream: false,
  maxTps: 12, busy: false, toastT: null, lastCount: -1, cfgAt: 0, ignorePop: false, rulesOpen: false, balAt: 0 };
var _tdFabState = { shown: false };
var TD_ICON = {
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.4 2 5 13.2h5.4L9.3 22 19 9.6h-5.6L13.4 2Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a1 1 0 0 1 1 1v2"/><path d="M3 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3"/><path d="M21 9.5h-5a2.2 2.2 0 0 0 0 4.4h5a.5.5 0 0 0 .5-.5v-3.4a.5.5 0 0 0-.5-.5Z"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.6 1.6M9.5 2.8h5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 20c.4-3.6 3-5.6 6.2-5.6s5.8 2 6.2 5.6"/><path d="M16.2 5.4a3.2 3.2 0 0 1 0 6.2M18 14.8c1.8.7 3 2.4 3.2 5.2"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.6"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  trophy: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="tdTg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".55" stop-color="#ffb000"/><stop offset="1" stop-color="#e07b00"/></linearGradient></defs><path d="M18 8h28v14c0 9-6 15-14 15S18 31 18 22V8Z" fill="url(#tdTg)"/><path d="M18 12H8c0 9 4 15 11 16M46 12h10c0 9-4 15-11 16" fill="none" stroke="url(#tdTg)" stroke-width="4" stroke-linecap="round"/><path d="M28 37h8v8h-8z" fill="#e07b00"/><path d="M20 52h24l-2-7H22l-2 7Z" fill="url(#tdTg)"/><rect x="17" y="52" width="30" height="5" rx="2.5" fill="#c46800"/><path d="M24 11v11c0 4 2 7 5 8" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.6" stroke-linecap="round"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 5h11l-2 4 2 4H5"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.1"/><path d="M4 21c.5-4.5 4-7 8-7s7.5 2.5 8 7Z"/></svg>'
};
function tdFabSvg(){
  return '<span class="td-fab-ring"></span><span class="td-fab-core"><svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="tdFb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#ffc21f"/><stop offset="1" stop-color="#ff8a00"/></linearGradient></defs>'
    + '<circle cx="9" cy="20" r="4.2" fill="#2de2ff"/><circle cx="31" cy="20" r="4.2" fill="#ff4d8d"/><circle class="td-fab-p1" cx="9" cy="20" r="4.2" fill="none" stroke="#2de2ff" stroke-width="1.6"/><circle class="td-fab-p2" cx="31" cy="20" r="4.2" fill="none" stroke="#ff4d8d" stroke-width="1.6"/>'
    + '<path d="M22.6 5 12.5 21.2h6.4L17 35l11-17.4h-6.6L22.6 5Z" fill="url(#tdFb)" stroke="#7a3d00" stroke-width=".9" stroke-linejoin="round"/></svg></span><i class="td-fab-tag">DUEL</i><b class="td-fab-live" style="display:none"></b>';
}
function ensureDuelFab(){
  var f = document.getElementById('duelFab'); if (f) return f;
  var app = $('app'); if (!app) return null;
  f = document.createElement('button'); f.id = 'duelFab'; f.type = 'button'; f.className = 'td-fab'; f.style.display = 'none'; f.setAttribute('aria-label', 'Tap Duel');
  f.onclick = function(){ tdOpen(); }; f.innerHTML = tdFabSvg(); app.appendChild(f); return f;
}
// On Home only, while the owner has Tap Duel on. Sits just above the Lucky Wheel icon (and drops into its place when the wheel is off).
function duelFabSync(){
  var f = ensureDuelFab(); if (!f) return;
  var c = _td.cfg, show = !!(c && c.enabled && STATE.page === 'home' && STATE.user);
  f.style.display = show ? '' : 'none';
  if (!show) return;
  var w = STATE.wheel; f.classList.toggle('low', !(w && w.enabled));
  var live = f.querySelector('.td-fab-live'), n = Number(c.online) || 0;
  live.style.display = n > 0 ? '' : 'none'; live.textContent = n > 99 ? '99+' : String(n);
}
async function loadDuelConfig(force){
  if (!STATE.user) return null;
  if (!force && _td.cfg && Date.now() - _td.cfgAt < 20000) { duelFabSync(); return _td.cfg; }
  var r = await api('/duel/config', { quiet: true });
  if (r.stale) return null;
  if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); }
  else if (!_td.cfg) _td.cfg = { enabled: false };
  duelFabSync();
  return _td.cfg;
}
window.loadDuelConfig = loadDuelConfig;

/* ---------- the page ---------- */
function tdEnsure(){
  var el = $('tdRoot'); if (el) return el;
  el = document.createElement('div'); el.id = 'tdRoot'; el.className = 'td-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Tap Duel');
  el.innerHTML = '<div class="td-bg"><i class="td-glow a"></i><i class="td-glow b"></i></div>'
    + '<header class="td-top"><button type="button" class="td-ib" id="tdBack" aria-label="Back" onclick="tdBack()">' + TD_ICON.back + '</button>'
    + '<h2 class="td-title"><span class="td-title-ic">' + TD_ICON.bolt + '</span>Tap Duel</h2>'
    + '<div class="td-wal" id="tdWal">' + TD_ICON.wallet + '<b id="tdBal">0</b></div><button type="button" class="td-ib" id="tdHelp" aria-label="Rules" onclick="tdRules(true)">' + TD_ICON.help + '</button></header>'
    + '<main class="td-main" id="tdMain"></main><div class="td-toast" id="tdToast" role="status"></div><div class="td-rules" id="tdRules"></div>';
  document.body.appendChild(el); return el;
}
function tdMoney(n){ return numGroup(Number(n) || 0, false); }
function tdToast(msg){
  var t = $('tdToast'); if (!t) return; t.textContent = msg; t.classList.add('show');
  clearTimeout(_td.toastT); _td.toastT = setTimeout(function(){ t.classList.remove('show'); }, 2600);
}
function tdSetBal(v){
  if (typeof v === 'number' && STATE.account) { STATE.account.walletBalance = v; try { patchHomeBalances(); } catch (_) {} }
  var b = $('tdBal'); if (b) b.textContent = tdMoney((STATE.account || {}).walletBalance);
}
function tdAvatar(tag, cls){
  var h = 0, s = String(tag || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return '<span class="td-av ' + (cls || '') + '" style="--h:' + h + '">' + TD_ICON.person + '</span>';
}
window.tdOpen = async function(){
  var c = await loadDuelConfig(true);
  if (!c || !c.enabled) { tdFlash('Tap Duel is not available right now.'); return; }
  var el = tdEnsure(); _td.open = true; _td.seat = null; _td.phase = 'lobby'; tdSetBal();
  if (!_td.secs || (c.lengths || []).indexOf(_td.secs) < 0) _td.secs = (c.lengths || [])[Math.min(1, (c.lengths || []).length - 1)] || 20;
  if (_td.tier >= (c.tiers || []).length) _td.tier = 0;
  el.classList.add('show'); document.body.classList.add('td-open');
  try { if (history.state && history.state.td) history.replaceState({ td: 1 }, ''); else history.pushState({ td: 1 }, ''); } catch (e) {}
  if (c.active && c.active.seat) { _td.seat = c.active.seat; _td.tier = Math.max(0, (c.tiers || []).findIndex(function(t){ return t.stake === c.active.stake; })); _td.secs = c.active.seconds || _td.secs; tdStartPoll(); tdRender(); return; }
  tdRender();
};
function tdFlash(msg){ try { notify(msg); } catch (_) {} }
// Back closes the page and stays on Home; while waiting it backs out (the stake returns); once a round is on, it stays.
function tdLeave(fromPop){
  _td.open = false; tdStopPoll(); cancelAnimationFrame(_td.raf); _td.raf = 0;
  var el = $('tdRoot'); if (el) { el.classList.remove('show'); }
  document.body.classList.remove('td-open');
  if (!fromPop) { try { if (history.state && history.state.td) { _td.ignorePop = true; setTimeout(function(){ _td.ignorePop = false; }, 700); history.back(); } } catch (e) {} }
  loadDuelConfig(true).catch(function(){}); try { if (STATE.user) refreshAfterWithdraw(); } catch (_) {}
}
window.tdBack = function(){ if (!tdGuard()) return; tdLeave(false); };
// false = the member must stay (a round is running)
function tdGuard(){
  if (_td.rulesOpen) { tdRules(false); return false; }
  var p = _td.phase;
  if (p === 'searching') { tdCancel(true); return false; }
  if (p === 'countdown' || p === 'live' || p === 'settling') { tdToast('Finish the duel first'); return false; }
  return true;
}
function tdPop(){
  if (_td.ignorePop) { _td.ignorePop = false; return true; }
  if (!_td.open) return false;
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  tdLeave(true); return true;
}
function tdRules(open){
  var box = $('tdRules'); if (!box) return;
  if (!open) { box.classList.remove('show'); _td.rulesOpen = false; return; }
  var c = _td.cfg || {}, fee = Number(c.feePct) || 0;
  box.innerHTML = '<div class="td-rules-card"><h3>How Tap Duel works</h3><ol>'
    + '<li>Pick a stake and how long the round lasts. The stake leaves your wallet as soon as you press Find opponent.</li>'
    + '<li>We pair you with a real player who picked the same stake and the same length.</li>'
    + '<li>After the 3-2-1 countdown, tap the big circle as fast as you can until the clock stops.</li>'
    + '<li>The most taps wins both stakes' + (fee > 0 ? ', less ' + fee + '% of the loser\'s stake.' : '.') + '</li>'
    + '<li>Same number of taps is a draw: both stakes go back, with no fee.</li>'
    + '<li>No opponent within 30 seconds: your stake goes back to your wallet.</li>'
    + '<li>Taps faster than a person can tap are not counted, so auto-tappers do not help.</li></ol>'
    + '<button type="button" class="td-btn alt" onclick="tdRules(false)">Got it</button></div>';
  box.classList.add('show'); _td.rulesOpen = true;
}
window.tdRules = tdRules;
function tdRender(){
  var main = $('tdMain'); if (!main) return;
  var ph = _td.phase;
  document.getElementById('tdRoot').dataset.phase = ph;
  if (ph !== 'countdown' && ph !== 'live' && ph !== 'settling') { try { musStop(true); } catch (e) {} }   // the music belongs to a duel in progress only
  var wal = $('tdWal'); if (wal) wal.style.visibility = (ph === 'live' || ph === 'countdown') ? 'hidden' : '';
  if (ph === 'lobby') tdRenderLobby(main);
  else if (ph === 'searching') tdRenderSearching(main);
  else if (ph === 'countdown') tdRenderCountdown(main);
  else if (ph === 'live' || ph === 'settling') tdRenderBattle(main);
  else if (ph === 'done') tdRenderResult(main);
}

/* ---- lobby ---- */
function tdRenderLobby(main){
  var c = _td.cfg || {}, tiers = c.tiers || [], bal = Number((STATE.account || {}).walletBalance) || 0, t = tiers[_td.tier] || tiers[0] || { stake: 0, win: 0 };
  var online = Number(c.online) || 0, fee = Number(c.feePct) || 0;
  var stakes = tiers.map(function(x, i){
    var can = bal + 0.5 >= x.stake;
    return '<button type="button" class="td-stake' + (i === _td.tier ? ' on' : '') + (can ? '' : ' no') + '" onclick="tdPickTier(' + i + ')"><b>' + tdMoney(x.stake) + '</b><small>Win ' + tdMoney(x.win) + '</small>' + (can ? '' : '<i class="td-lk">' + TD_ICON.lock + '</i>') + '</button>';
  }).join('');
  var lens = (c.lengths || []).map(function(s){ return '<button type="button" class="td-len' + (s === _td.secs ? ' on' : '') + '" onclick="tdPickLen(' + s + ')">' + TD_ICON.clock + '<b>' + s + '</b><small>sec</small></button>'; }).join('');
  var hist = (c.history || []).slice(0, 6).map(function(h){
    var cls = h.result === 'win' ? 'w' : h.result === 'lose' ? 'l' : 'd', word = h.result === 'win' ? 'WIN' : h.result === 'lose' ? 'LOSS' : 'DRAW';
    var amt = h.result === 'draw' ? '0' : (h.net > 0 ? '+' : '-') + tdMoney(Math.abs(h.net));
    return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You ' + h.myTaps + ' : ' + h.oppTaps + ' ' + esc(h.tag || 'Player') + '</b><small>' + h.seconds + ' sec</small></div><em>' + amt + '</em></div>';
  }).join('');
  var can = bal + 0.5 >= t.stake;
  main.innerHTML = '<div class="td-scroll"><section class="td-hero"><div class="td-orbs"><i class="o1"></i><i class="o2"></i><span class="td-clash">' + TD_ICON.bolt + '</span></div>'
    + '<h3>Tap faster. Take the pot.</h3><p>Face a real player. Most taps wins the money.</p>'
    + '<div class="td-online"><i></i>' + (online > 0 ? '<b>' + online + '</b> ' + (online === 1 ? 'player in the arena' : 'players in the arena') : 'Be the first in the arena') + '</div></section>'
    + '<h4 class="td-h4">Choose your stake</h4><div class="td-stakes">' + stakes + '</div>'
    + '<h4 class="td-h4">Round length</h4><div class="td-lens">' + lens + '</div>'
    + '<div class="td-sum"><div><small>Your stake</small><b>' + cur() + ' ' + tdMoney(t.stake) + '</b></div><div><small>You win</small><b class="g">' + cur() + ' ' + tdMoney(t.win) + '</b></div><div><small>Fee</small><b>' + fee + '%</b></div></div>'
    + '<button type="button" class="td-cta" id="tdGo" onclick="tdJoin()">' + (can ? TD_ICON.bolt + '<span>Find opponent</span>' : '<span>Not enough balance - Add funds</span>') + '</button>'
    + '<h4 class="td-h4">Your recent duels</h4><div class="td-hist">' + (hist || '<div class="td-empty">No duels yet. Your first one is waiting.</div>') + '</div></div>';
}
window.tdPickTier = function(i){ var ch = _td.tier !== i; _td.tier = i; tdRenderLobby($('tdMain')); if (ch) { try { sndPlay('sel'); } catch (e) {} tdPopEl('.td-stake', i); } };
window.tdPickLen = function(s){ var ch = _td.secs !== s; _td.secs = s; tdRenderLobby($('tdMain')); if (ch) { try { sndPlay('dur'); } catch (e) {} tdPopEl('.td-len', ((_td.cfg || {}).lengths || []).indexOf(s)); } };
/* the card you just picked pops and sends out a ring once (the lobby is repainted on every pick, so it is added after the paint) */
function tdPopEl(sel, i){ var el = document.querySelectorAll(sel)[i]; if (!el) return; el.classList.add('pop'); setTimeout(function(){ try { el.classList.remove('pop'); } catch (e) {} }, 700); }

/* ---- join / cancel ---- */
window.tdJoin = async function(){
  try { sndPlay('trade'); musWarm(_td.secs); } catch (e) {}   // the 'order placed' blip, right on the tap; the song for this round length starts downloading now so it is ready at the match
  var c = _td.cfg; if (!c || _td.busy) return;
  var t = (c.tiers || [])[_td.tier]; if (!t) return;
  var bal = Number((STATE.account || {}).walletBalance) || 0;
  if (bal + 0.5 < t.stake) { tdLeave(false); setTimeout(function(){ try { openDepositSheet(); } catch (_) {} }, 400); return; }
  _td.busy = true; var go = $('tdGo'); if (go) go.disabled = true;
  var r = await post('/duel/join', { tier: t.tier, seconds: _td.secs, v: c.v });
  _td.busy = false; if (go) go.disabled = false;
  if (r.stale) return;
  if (r.status !== 'success') {
    if (r.code === 'STALE') { await loadDuelConfig(true); tdToast(r.message || 'Stakes were updated'); tdRender(); return; }
    if (r.code === 'ACTIVE' && r.seat) { _td.seat = r.seat; tdStartPoll(); return; }
    if (r.code === 'FUNDS') { tdToast(r.message || 'Not enough balance'); try { await refreshAccountQuiet(); } catch (_) {} tdRender(); return; }
    tdToast(r.message || 'Could not start the duel'); return;
  }
  _td.seat = r.seat; tdSetBal(r.walletBalance); tdApply(r, Date.now());
  tdStartPoll();
};
async function refreshAccountQuiet(){ var a = await api('/account', { quiet: true }); if (a && a.status === 'success' && a.account) { STATE.account = a.account; tdSetBal(); } }
window.tdCancel = async function(fromBack){
  if (!_td.seat || _td.phase !== 'searching') return;
  var b = $('tdCancelBtn'); if (b) b.disabled = true;
  var r = await post('/duel/cancel', { seat: _td.seat });
  if (r.status === 'success' || r.code === 'GONE') { tdStopPoll(); tdSetBal(r.walletBalance); _td.seat = null; _td.phase = 'lobby'; await loadDuelConfig(true); tdRender(); tdToast('Search cancelled. Your stake is back.'); if (fromBack === true && false) tdLeave(false); }
  else if (r.code === 'STARTED') { if (b) b.disabled = false; }
  else { if (b) b.disabled = false; tdToast(r.message || 'Could not cancel'); }
};

/* ---- the polling loop ---- */
function tdStopPoll(){ clearTimeout(_td.poll); _td.poll = null; _td.polling = false; tdCloseStream(); }
function tdStartPoll(){ tdStopPoll(); _td.polling = true; tdSyncOnce(); }
function tdEvery(){ var p = _td.phase; return p === 'live' ? (_td.useStamps && _td.stamps.length > _td.ack ? 1 : 200) : p === 'settling' ? 150 : p === 'countdown' ? 300 : p === 'searching' ? 700 : 450; }
/* ONE CLOCK: the server's time is read from every answer (Cristian's method: the server's clock was read about half a trip before the answer arrived) and the reading from the
   shortest trip of the last 15 seconds is kept. The round's start and end are absolute server times, so this phone and the opponent's show the same 3-2-1, GO and Time!
   to within a few tens of milliseconds, whatever either phone's own clock says. */
function tdClock(){ return _td.useStamps ? Date.now() + _td.off : Date.now(); }
function tdLearnClock(r, sent, got){
  if (!r || typeof r.serverNow !== 'number') return;
  var rtt = got - sent, s = _td.samples; s.push({ rtt: rtt, off: r.serverNow + rtt / 2 - got, at: got });
  while (s.length && got - s[0].at > 15000) s.shift();
  if (s.length > 20) s.shift();
  var best = s[0]; for (var i = 1; i < s.length; i++) if (s[i].rtt < best.rtt) best = s[i];
  _td.off = best.off; _td.offOk = true;
}
// Taps go to the server as soon as they are made (not on a timer): one request at a time, the next straight after the answer.
function tdKick(){ if (!_td.polling || !_td.seat || _td.inflight) return; if (Date.now() - _td.lastSend < 1) return; clearTimeout(_td.poll); tdSyncOnce(); }
// The other player's count and the end of the round arrive the moment they happen (one JSON line per change). A phone or a server without it just polls.
function tdOpenStream(){
  if (_td.stream || !_td.seat || _td.noStream || typeof AbortController === 'undefined') return;
  var ac = new AbortController(), seat = _td.seat; _td.stream = ac;
  (async function(){
    try {
      var tok = ''; try { if (window.fbAuth && window.fbAuth.currentUser) tok = await window.fbAuth.currentUser.getIdToken(); } catch (_) {}
      var resp = await fetch(API_BASE + '/duel/stream?seat=' + encodeURIComponent(seat), { headers: tok ? { Authorization: 'Bearer ' + tok } : {}, signal: ac.signal, cache: 'no-store' });
      if (!resp.ok || !resp.body || !resp.body.getReader || typeof TextDecoder === 'undefined') { if (resp.status === 404 || !resp.body) _td.noStream = true; return; }
      var rd = resp.body.getReader(), dec = new TextDecoder(), buf = '';
      for (;;) {
        var x = await rd.read(); if (x.done) break;
        buf += dec.decode(x.value, { stream: true }); var i;
        while ((i = buf.indexOf('\n')) >= 0) { var line = buf.slice(0, i); buf = buf.slice(i + 1); if (line) { try { tdPush(JSON.parse(line)); } catch (_) {} } }
      }
    } catch (_) {} finally { if (_td.stream === ac) _td.stream = null; }
  })();
}
function tdCloseStream(){ if (_td.stream) { try { _td.stream.abort(); } catch (_) {} _td.stream = null; } }
function tdPush(m){
  if (m.t === 'opp' && _td.view) { var n = Number(m.oppTaps) || 0; if (n >= (Number(_td.view.oppTaps) || 0)) _td.view.oppTaps = n; }
  else if (m.t === 'done') tdKick();
  if (m.t === 'opp' && typeof m.asOf === 'number' && typeof m.aMe === 'number') tdSnap(m.asOf, m.aMe, Number(m.aOpp) || 0);   // counted by the time of each tap: a slow network cannot make the lead look different from the final count
  else if (m.t === 'opp' && typeof m.serverNow === 'number' && typeof m.myTaps === 'number') tdSnap(m.serverNow, m.myTaps, Number(m.oppTaps) || 0);
}
/* SAME NUMBERS ON BOTH PHONES AT THE SAME TIME: every count that arrives (a push line or a sync answer) carries the server's time. The numbers on screen are the server's counts of BOTH
   players as of a moment TD_SHOW_MS before the phone's reading of the server's clock now, so two phones show the same two numbers at the same instant (a count that arrives later than
   that is shown as soon as it arrives, as close as the network allows). The tap itself is felt at once (ripple, buzz, bump); the number follows with the server. */
var TD_SHOW_MS = 120;
function tdSnap(at, me, opp){
  var h = _td.hist, last = h.length ? h[h.length - 1] : null;
  if (last && at <= last.at) { if (at === last.at) { last.me = Math.max(last.me, me); last.opp = Math.max(last.opp, opp); } return; }
  h.push({ at: at, me: Math.max(me, last ? last.me : 0), opp: Math.max(opp, last ? last.opp : 0) }); if (h.length > 400) h.splice(0, h.length - 300);
}
function tdPickSnap(showAt){
  var h = _td.hist, r = { me: 0, opp: 0 };
  for (var i = h.length - 1; i >= 0; i--) if (h[i].at <= showAt) { r = h[i]; break; }
  return { me: r.me, opp: r.opp };
}
async function tdSyncOnce(){
  if (!_td.polling || !_td.seat || _td.inflight) return;
  _td.inflight = true;
  var sent = Date.now(), r, n = _td.stamps.length, body = { seat: _td.seat, taps: _td.taps };
  _td.lastSend = sent;
  if (_td.useStamps) { body.stamps = _td.stamps.slice(_td.ack, _td.ack + 240); body.from = _td.ack; body.total = n; body.fin = !!_td.over; }
  try { r = await post('/duel/sync', body); } catch (_) { r = null; }
  _td.inflight = false;
  if (!_td.polling) return;
  var got = Date.now();
  if (r && r.stale) return;
  if (!r || (r.status !== 'success' && r.code !== 'GONE')) { _td.poll = setTimeout(tdSyncOnce, 900); return; }
  if (r.code === 'GONE') { tdGone(); return; }
  if (typeof r.ack === 'number' && r.ack > _td.ack) _td.ack = Math.min(r.ack, n);
  var rtt = got - sent;
  if (rtt <= _td.bestRtt * 1.6 + 30) _td.bestRtt = Math.min(_td.bestRtt, rtt);
  tdLearnClock(r, sent, got);
  if (r.phase === 'countdown' || r.phase === 'live' || r.phase === 'settling') { if (typeof r.asOf === 'number' && typeof r.aMe === 'number') tdSnap(r.asOf, r.aMe, Number(r.aOpp) || 0); else if (typeof r.serverNow === 'number' && typeof r.myTaps === 'number') tdSnap(r.serverNow, r.myTaps, Number(r.oppTaps) || 0); }
  // (a server without the shared clock: the time the answer was made is worked out from this answer's own trip, as before)
  _td.ref = got - Math.min(rtt, _td.bestRtt * 1.6 + 30) / 2;
  tdApply(r, got);
  if (_td.polling) { clearTimeout(_td.poll); _td.poll = setTimeout(tdSyncOnce, tdEvery()); }
}
// The server restarted, or the round is long gone: whatever was staked came back (or the result is in the history).
async function tdGone(){
  tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; await refreshAccountQuiet(); await loadDuelConfig(true); tdRender(); tdToast('That duel ended. Your balance is up to date.');
}
function tdApply(v, got){
  var prev = _td.phase;
  // a count that arrived on the live stream is never replaced by an older one from a slower answer
  var po = _td.view && _td.view.duelId && _td.view.duelId === v.duelId ? Number(_td.view.oppTaps) || 0 : 0; if (po > (Number(v.oppTaps) || 0)) v.oppTaps = po;
  _td.view = v;
  if (v.maxTps) _td.maxTps = v.maxTps;
  var ph = v.phase;
  if (ph === 'searching') { _td.phase = 'searching'; if (prev !== 'searching') tdRender(); tdPaintSearch(v); return; }
  if (ph === 'cancelled') {
    tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; tdSetBal(v.walletBalance); tdRender();
    refreshAccountQuiet().then(function(){ return loadDuelConfig(true); }).then(function(){ if (_td.phase === 'lobby') tdRender(); });
    tdToast(v.reason === 'nobody' ? 'No opponent found. Your stake is back in your wallet.' : 'Search cancelled. Your stake is back.'); return;
  }
  if (ph === 'gone') { tdGone(); return; }
  if (ph === 'countdown' || ph === 'live' || ph === 'settling') {
    var ref = _td.ref || got, cur0 = _td.phase;
    if (typeof v.startAt === 'number' && typeof v.endAt === 'number' && _td.offOk) { _td.useStamps = true; _td.goAt = v.startAt; _td.endAt = v.endAt; }   // ONE clock: absolute server times
    else {
      _td.useStamps = false;
      if (ph === 'countdown') { _td.goAt = ref + v.startIn; _td.endAt = ref + v.left; }
      else if (ph === 'live') { _td.endAt = ref + v.left; _td.goAt = _td.endAt - v.seconds * 1000; }
    }
    tdOpenStream();
    if (ph === 'countdown') {
      if (cur0 !== 'countdown' && cur0 !== 'live' && cur0 !== 'settling') { try { musStart(v.seconds || _td.secs, _td.goAt, _td.endAt, tdClock); } catch (e) {} _td.taps = 0; _td.stamps = []; _td.ack = 0; _td.over = false; _td.hist = []; _td.shown = [0, 0]; _td.phase = 'countdown'; tdRender(); }
    } else if (ph === 'live') {
      if (cur0 !== 'live' && cur0 !== 'settling') {
        if (cur0 !== 'countdown') { try { musStart(v.seconds || _td.secs, _td.goAt, _td.endAt, tdClock); } catch (e) {} _td.taps = Math.max(_td.taps, v.myTaps || 0); _td.shown = [_td.taps, 0]; _td.over = false; _td.hist = []; _td.stamps = []; _td.ack = Number(v.ack) || 0; for (var q = 0; q < _td.ack; q++) _td.stamps.push(0); }   // opened mid-round (the app was closed): carry on from the server's count
        _td.phase = 'live'; tdRender();
      }
    } else if (cur0 !== 'live' && cur0 !== 'settling') { _td.phase = 'settling'; tdRender(); }
    else _td.phase = 'settling';
    if (_td.phase === 'countdown') tdPaintCount(); else tdPaintBattle(v);
    if (!_td.raf) _td.raf = requestAnimationFrame(tdFrame);
    return;
  }
  if (ph === 'done') {
    _td.phase = 'done'; tdStopPoll(); cancelAnimationFrame(_td.raf); _td.raf = 0; _td.result = v; tdSetBal(v.walletBalance); tdRender(); return;
  }
}

/* ---- searching ---- */
function tdRenderSearching(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-find"><div class="td-radar"><i></i><i></i><i></i><span class="td-me">' + TD_ICON.person + '</span></div>'
    + '<h3>Finding an opponent</h3><p id="tdFindSub">Waiting for a player with the same stake.</p>'
    + '<div class="td-chips"><span><small>Stake</small><b>' + cur() + ' ' + tdMoney(v.stake) + '</b></span><span><small>Round</small><b>' + (v.seconds || _td.secs) + ' sec</b></span></div>'
    + '<div class="td-bar"><i id="tdFindBar"></i></div><div class="td-find-t"><span id="tdFindT">30</span> s left to find a match</div>'
    + '<div class="td-online"><i></i><b id="tdFindOn">0</b> <span id="tdFindOnW">players in the arena</span></div>'
    + '<button type="button" class="td-btn alt" id="tdCancelBtn" onclick="tdCancel()">Cancel and take my stake back</button></div>';
}
function tdPaintSearch(v){
  var t = $('tdFindT'); if (!t) return;
  t.textContent = Math.ceil((v.searchLeft || 0) / 1000);
  var b = $('tdFindBar'); if (b) b.style.width = Math.max(0, Math.min(100, 100 * (v.searchLeft || 0) / (v.searchTotal || 30000))) + '%';
  var sub = $('tdFindSub'); if (sub) sub.textContent = (v.others > 0 && !(v.same > 0)) ? 'Players are waiting, but for a different stake or round length. Pick the same stake and the same seconds as them to be matched.' : 'Waiting for a player with the same stake.';
  var o = $('tdFindOn'); if (o) o.textContent = String(v.online || 1); var ow = $('tdFindOnW'); if (ow) ow.textContent = (v.online || 1) === 1 ? 'player in the arena' : 'players in the arena';
}

/* ---- match found + 3-2-1 ---- */
function tdRenderCountdown(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-cd"><div class="td-vsrow"><div class="td-who me">' + tdAvatar('you', 'me') + '<b>You</b></div><div class="td-vs">VS</div><div class="td-who opp">' + tdAvatar((v.opp || {}).tag, 'opp') + '<b>' + esc((v.opp || {}).tag || 'Player') + '</b></div></div>'
    + '<div class="td-pot2"><small>Winner takes</small><b>' + cur() + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-bigcount" id="tdBigCount"><span id="tdBigN">Match found</span></div><p class="td-cdhint">Get ready to tap the circle as fast as you can.</p></div>';
  _td.lastCount = -1;
}
function tdPaintCount(){
  var n = $('tdBigN'); if (!n) return;
  var left = _td.goAt - tdClock(), k = left > 3000 ? 4 : Math.max(0, Math.ceil(left / 1000));
  if (k === _td.lastCount) return; _td.lastCount = k;
  n.textContent = k >= 4 ? 'Match found' : k > 0 ? String(k) : 'GO!';
  n.className = k >= 4 ? 'small' : k > 0 ? 'n' : 'go'; var bc = $('tdBigCount'); if (bc) { bc.classList.remove('pop'); void bc.offsetWidth; bc.classList.add('pop'); }
  try { if (navigator.vibrate) navigator.vibrate(k === 0 ? 40 : 12); } catch (e) {}
}

/* ---- the battle ---- */
function tdRenderBattle(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-arena"><div class="td-vsbar"><div class="td-side me">' + tdAvatar('you', 'me') + '<div><small>You</small><b id="tdMyN">0</b></div></div>'
    + '<div class="td-clock"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/><circle class="fg" id="tdClockArc" cx="32" cy="32" r="28" pathLength="100"/></svg><b id="tdSecs">' + (v.seconds || _td.secs) + '</b></div>'
    + '<div class="td-side opp"><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b id="tdOpN">0</b></div>' + tdAvatar((v.opp || {}).tag, 'opp') + '</div></div>'
    + '<div class="td-tug"><i class="me" id="tdTugMe"></i><i class="opp" id="tdTugOpp"></i><u id="tdKnob">' + TD_ICON.bolt + '</u></div>'
    + '<div class="td-pot3"><small>Winner takes</small><b>' + cur() + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-padwrap" id="tdPadWrap"><svg class="td-padring" viewBox="0 0 200 200" aria-hidden="true"><circle class="bg" cx="100" cy="100" r="94"/><circle class="fg" id="tdPadArc" cx="100" cy="100" r="94" pathLength="100"/></svg>'
    + '<button type="button" class="td-pad" id="tdPad" aria-label="Tap"><span class="td-gloss"></span><span class="td-padbolt">' + TD_ICON.bolt + '</span><b>TAP!</b></button></div>'
    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'
    + '<div class="td-time" id="tdTimeUp"><span>Time!</span><small>Counting the taps...</small></div></div>';
  var pad = $('tdPad');
  if (_td.phase === 'settling') { var tu0 = $('tdTimeUp'); if (tu0) tu0.classList.add('show'); if (pad) pad.disabled = true; }
  if (pad) { pad.addEventListener('pointerdown', tdTap, { passive: false }); pad.addEventListener('contextmenu', function(e){ e.preventDefault(); }); pad.addEventListener('dragstart', function(e){ e.preventDefault(); }); }
}
function tdPaintBattle(v){
  if (!_td.view) return;
  var pad = $('tdPad'); if (!pad) return;
  if (_td.phase === 'settling') { var tu = $('tdTimeUp'); if (tu) tu.classList.add('show'); pad.disabled = true; }
}
// Each animation frame: the clock, the ring, the numbers and the tug-of-war follow the latest numbers smoothly.
function tdFrame(){
  _td.raf = 0;
  if (!_td.open) return;
  var now = tdClock(), ph = _td.phase;
  if (ph === 'countdown') {
    tdPaintCount();
    if (now >= _td.goAt) { _td.phase = 'live'; tdRender(); }
    _td.raf = requestAnimationFrame(tdFrame); return;
  }
  if (ph !== 'live' && ph !== 'settling') return;
  var v = _td.view || {}, total = (v.seconds || _td.secs) * 1000, left = Math.max(0, _td.endAt - now);
  if (ph === 'live' && now >= _td.endAt) { _td.phase = 'settling'; ph = 'settling'; _td.over = true; tdKick(); var pad = $('tdPad'); if (pad) pad.disabled = true; var tu = $('tdTimeUp'); if (tu) tu.classList.add('show'); var hint = $('tdHint'); if (hint) hint.style.visibility = 'hidden'; }
  var secs = $('tdSecs'); if (secs) { var s = Math.ceil(left / 1000); if (secs.textContent !== String(s)) { secs.textContent = String(s); } secs.parentNode.classList.toggle('hot', left <= 3000 && left > 0); }
  var frac = total ? left / total : 0, a = $('tdClockArc'), pa = $('tdPadArc');
  if (a) a.style.strokeDashoffset = String(100 - frac * 100); if (pa) pa.style.strokeDashoffset = String(100 - frac * 100);
  var pw = $('tdPadWrap'); if (pw) pw.classList.toggle('hot', left <= 3000 && left > 0);
  // the numbers: the server's counts of both players as of the same server instant (see tdSnap); without the shared clock (an older server) the old behaviour
  var mine, opp;
  if (_td.useStamps && _td.hist.length) { var sn = tdPickSnap(now - TD_SHOW_MS); mine = sn.me; opp = sn.opp; _td.shown[0] = mine; _td.shown[1] = opp; }
  else { mine = _td.taps; opp = Number(v.oppTaps) || 0; _td.shown[0] += (mine - _td.shown[0]) * 0.6; _td.shown[1] += (opp - _td.shown[1]) * 0.5; if (Math.abs(_td.shown[0] - mine) < 0.5) _td.shown[0] = mine; if (Math.abs(_td.shown[1] - opp) < 0.5) _td.shown[1] = opp; }
  var m = $('tdMyN'), o = $('tdOpN'); if (m && m.textContent !== String(Math.round(_td.shown[0]))) m.textContent = String(Math.round(_td.shown[0])); if (o) o.textContent = String(Math.round(_td.shown[1]));
  var sum = _td.shown[0] + _td.shown[1], share = sum > 0 ? _td.shown[0] / sum : 0.5;
  var tm = $('tdTugMe'), to = $('tdTugOpp'), kn = $('tdKnob'); if (tm) tm.style.width = (share * 100) + '%'; if (to) to.style.width = ((1 - share) * 100) + '%'; if (kn) kn.style.left = (share * 100) + '%';
  _td.raf = requestAnimationFrame(tdFrame);
}
function tdTap(ev){
  ev.preventDefault();
  if (_td.phase !== 'live') return;
  var now = tdClock(); if (now < _td.goAt || now > _td.endAt) return;
  var cap = Math.floor((now - _td.goAt - 120) / 1000 * (_td.maxTps || 12)) + 3;
  var pad = $('tdPad'), wrap = $('tdPadWrap');
  if (_td.taps >= cap) { if (pad) { pad.classList.add('slow'); setTimeout(function(){ pad.classList.remove('slow'); }, 120); } return; }
  _td.taps++;
  if (_td.useStamps) { _td.stamps.push(Math.round(now)); tdKick(); }
  try { if (navigator.vibrate) navigator.vibrate(5); } catch (e) {}
  if (pad) { pad.classList.add('hit'); clearTimeout(pad._t); pad._t = setTimeout(function(){ pad.classList.remove('hit'); }, 60); }
  if (wrap) {
    var r = pad.getBoundingClientRect(), i = document.createElement('i'); i.className = 'td-rip';
    i.style.left = (ev.clientX - r.left) + 'px'; i.style.top = (ev.clientY - r.top) + 'px'; pad.appendChild(i);
    if (pad.querySelectorAll('.td-rip').length > 10) pad.removeChild(pad.querySelector('.td-rip'));
    setTimeout(function(){ if (i.parentNode) i.parentNode.removeChild(i); }, 520);
  }
  var m = $('tdMyN'); if (m) { m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump'); }
}

/* ---- the result ---- */
function tdRenderResult(main){
  var v = _td.result || {}, res = v.result, w = res === 'win', d = res === 'draw';
  var title = w ? 'You won!' : d ? 'It\'s a draw' : 'You lost', amt = w ? '+' + tdMoney(v.net) : d ? '0' : '-' + tdMoney(Math.abs(v.net));
  var sub = w ? 'Your winnings are in your wallet.' : d ? 'Same number of taps. Your stake went back to your wallet.' : 'So close. Take your revenge.';
  var conf = ''; if (w) for (var i = 0; i < 34; i++) conf += '<i style="--x:' + Math.round(Math.random() * 100) + '%;--r:' + Math.round(Math.random() * 720 - 360) + 'deg;--d:' + (Math.random() * .7).toFixed(2) + 's;--t:' + (2.2 + Math.random() * 1.6).toFixed(2) + 's;--c:' + ['#ffb000', '#2de2ff', '#ff4d8d', '#52f0a5', '#fff'][i % 5] + '"></i>';
  var bal = Number((STATE.account || {}).walletBalance) || 0, t = ((_td.cfg || {}).tiers || [])[_td.tier], can = t ? bal + 0.5 >= t.stake : false;
  var tot = (v.myTaps || 0) + (v.oppTaps || 0), pm = tot ? Math.round(100 * v.myTaps / tot) : 50;
  main.innerHTML = '<div class="td-res ' + (w ? 'w' : d ? 'd' : 'l') + '"><div class="td-conf">' + conf + '</div>'
    + '<div class="td-medal">' + (w ? TD_ICON.trophy : d ? TD_ICON.flag : TD_ICON.bolt) + '</div><h2>' + title + '</h2><p>' + sub + '</p>'
    + '<div class="td-amt ' + (w ? 'g' : d ? '' : 'r') + '"><small>' + cur() + '</small><b id="tdAmt">' + amt + '</b></div>'
    + '<div class="td-score"><div><small>You</small><b>' + (v.myTaps || 0) + '</b></div><div class="td-sbar"><i style="width:' + pm + '%"></i></div><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTaps || 0) + '</b></div></div>'
    + '<div class="td-newbal"><small>Wallet balance</small><b>' + cur() + ' ' + tdMoney(bal) + '</b></div>'
    + '<button type="button" class="td-cta" onclick="tdAgain()">' + TD_ICON.bolt + '<span>' + (can ? 'Play again' : 'Back to lobby') + '</span></button>'
    + '<button type="button" class="td-btn alt" onclick="tdLobby()">Back to lobby</button></div>';
  try { if (navigator.vibrate) navigator.vibrate(w ? [30, 40, 30, 40, 60] : 30); } catch (e) {}
  if (w) { try { sndPlay('win'); } catch (e) {} tdCountUp($('tdAmt'), Number(v.net) || 0, '+', 2400); }   // the coins pour while the winnings count up; the rain fades out as the final number lands
}
function tdCountUp(el, to, sign, ms){
  if (!el || !to) return; var t0 = Date.now(), dur = ms || 900;
  (function step(){ var k = Math.min(1, (Date.now() - t0) / dur), e = ms ? 1 - Math.pow(1 - k, 1.6) : 1 - Math.pow(1 - k, 3); el.textContent = sign + tdMoney(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); })();
}
window.tdLobby = async function(){ _td.seat = null; _td.phase = 'lobby'; _td.taps = 0; await loadDuelConfig(true); tdRender(); };
window.tdAgain = async function(){
  var t = ((_td.cfg || {}).tiers || [])[_td.tier], bal = Number((STATE.account || {}).walletBalance) || 0;
  await tdLobby(); if (t && bal + 0.5 >= t.stake) tdJoin();
};

