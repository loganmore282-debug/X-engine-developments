/* ====================== TAP DUEL ======================
   Two members, the same stake, the same round length. The server pairs them, counts 3-2-1, and for the length of the round each one taps the big circle.
   The most taps takes both stakes (less the owner's fee on the loser's). The server counts the taps it is told about (never more than a person can tap), so
   everything on screen about the OTHER player comes from /duel/sync, about 4 times a second. The phone's own count is shown at once so a tap always feels instant. */
var _td = { pos: [], multi: 0, synth: 0, ptype: '', open: false, cfg: null, tier: 0, secs: 0, seat: null, phase: 'lobby', poll: null, polling: false, taps: 0, shown: [0, 0], view: null, goAt: 0, endAt: 0, ref: 0, bestRtt: 1e9, raf: 0, hist: [], off: 0, offOk: false, samples: [], stamps: [], ack: 0, inflight: false, lastSend: 0, over: false, useStamps: false, stream: null, noStream: false,
  maxTps: 12, busy: false, toastT: null, lastCount: -1, cfgAt: 0, ignorePop: false, rulesOpen: false, balAt: 0 };
var TD_ICON = {
  cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13v1.5M14.5 13v1.5M3 12.5v3M21 12.5v3"/><circle cx="12" cy="3.5" r="1" fill="currentColor"/></svg>',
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
// On Home only, while the owner has Tap Duel on. Sits just above the Lucky Wheel icon (and drops into its place when the wheel is off).
async function loadDuelConfig(force){
  if (!S.uid) return null;
  if (!force && _td.cfg && Date.now() - _td.cfgAt < 20000) { return _td.cfg; }
  var r = await getj('/duel/config');
  if (r.stale) return null;
  if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); tdCfgSave(); var ls = r.lengths || []; if (!_td.secs || ls.indexOf(_td.secs) < 0) _td.secs = ls[Math.min(1, ls.length - 1)] || 20; if (_td.tier >= (r.tiers || []).length) _td.tier = 0; }
  else if (!_td.cfg) _td.cfg = { enabled: false };
  return _td.cfg;
}
window.loadDuelConfig = loadDuelConfig;

/* ---------- the page ---------- */
function tdEnsure(){
  var el = tdEl('tdRoot'); if (el) return el;
  el = document.createElement('div'); el.id = 'tdRoot'; el.className = 'td-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Tap Duel');
  el.innerHTML = '<div class="td-bg"><i class="td-glow a"></i><i class="td-glow b"></i></div>'
    + '<header class="td-top"><button type="button" class="td-ib" id="tdBack" aria-label="Back" data-a="tdBack">' + TD_ICON.back + '</button>'
    + '<h2 class="td-title"><span class="td-title-ic">' + TD_ICON.bolt + '</span>Tap Duel</h2>'
    + '<div class="td-wal" id="tdWal">' + TD_ICON.wallet + '<b id="tdBal">0</b></div></header>'
    + '<main class="td-main" id="tdMain"></main><div class="td-toast" id="tdToast" role="status"></div>';
  document.body.appendChild(el);
  var r = document.createElement('div'); r.id = 'tdRules'; r.className = 'td-rules'; document.body.appendChild(r);
  return el;
}
/* ---- WebSocket (wss on https): logs in with its first message, then every sync is one small message; the other player's count and the end of the round are pushed down it. A phone or a network that
   refuses it just keeps using POST /duel/sync (same answers), and the connection is tried again later. ---- */
function tdWsUrl(){ var u = new URL(API_BASE + '/duel/ws', location.href); u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; return u.href; }
function tdWsOpen(){
  if (_td.ws || typeof WebSocket === 'undefined' || Date.now() < (_td.wsRetryAt || 0)) return;
  var ws; try { ws = new WebSocket(tdWsUrl()); } catch (_) { _td.wsRetryAt = Date.now() + 30000; return; }
  var w = { s: ws, ready: false, ever: false, pend: {}, k: 0, closing: false }; _td.ws = w;
  ws.onopen = async function(){ var tok = ''; try { if (window.fbAuth && window.fbAuth.currentUser) tok = await window.fbAuth.currentUser.getIdToken(); } catch (_) {} try { ws.send(JSON.stringify({ t: 'auth', token: tok })); } catch (_) {} };
  ws.onmessage = function(e){
    var m; try { m = JSON.parse(e.data); } catch (_) { return; }
    if (m.t === 'hi') { w.ready = w.ever = true; _td.wsFails = 0; tdCloseStream(); return; }
    if ((m.t === 'view' || m.t === 'gone') && w.pend[m.n]) { var f = w.pend[m.n]; delete w.pend[m.n]; f(m); return; }
    if (m.t === 'opp' || m.t === 'done' || m.t === 'react') tdPush(m);
  };
  ws.onclose = function(){
    if (_td.ws === w) _td.ws = null; w.ready = false;
    Object.keys(w.pend).forEach(function(k){ var f = w.pend[k]; delete w.pend[k]; f(null); });
    if (w.closing) return;
    if (!w.ever) { _td.wsFails = (_td.wsFails || 0) + 1; _td.wsRetryAt = Date.now() + 15000 * Math.min(4, _td.wsFails); }   // never got in (a network that refuses it): try again later, not every sync
    else _td.wsRetryAt = Date.now() + 300;
    if (_td.polling) tdOpenStream();   // the live counts keep coming the old way meanwhile
  };
  ws.onerror = function(){};
}
function tdWsClose(){ var w = _td.ws; if (!w) return; w.closing = true; _td.ws = null; try { w.s.close(); } catch (_) {} }
function tdWsCall(body){
  var w = _td.ws; if (!w || !w.ready || w.s.readyState !== 1) return null;
  return new Promise(function(res){
    var id = ++w.k, to = setTimeout(function(){ if (w.pend[id]) { delete w.pend[id]; res(null); } }, 3500);
    w.pend[id] = function(m){ clearTimeout(to); res(m); };
    try { w.s.send(JSON.stringify(Object.assign({ t: 'sync', n: id }, body))); } catch (_) { clearTimeout(to); delete w.pend[id]; res(null); }
  });
}
async function tdSyncVia(body){
  tdWsOpen();
  var p = tdWsCall(body);
  if (p) { var m = await p; if (m) { if (m.t === 'gone') return { status: 'error', code: 'GONE' }; delete m.t; delete m.n; return m; } }
  return post('/duel/sync', body);   // (a repeated sync is harmless: the server counts every stamped tap once)
}
function tdMoney(n){ return numGroup(Number(n) || 0, false); }
function tdToast(msg){
  var t = tdEl('tdToast'); if (!t || !_td.open) { toast(msg); return; } t.textContent = msg; t.classList.add('show');
  clearTimeout(_td.toastT); _td.toastT = setTimeout(function(){ t.classList.remove('show'); }, 2600);
}
function tdSetBal(v){
  if (typeof v === 'number' && S.acct) { S.acct.walletBalance = v; patchBal(); }
  var b = tdEl('tdBal'); if (b) b.textContent = tdMoney((S.acct || {}).walletBalance);
}
function tdAvatar(tag, cls){
  if (cls === 'opp' && (_td.view || {}).vs === 'computer') return '<span class="td-av opp cpu">' + TD_ICON.cpu + '</span>';
  var h = 0, s = String(tag || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  var ph = cls === 'me' ? (S.acct || {}).photo : (cls === 'opp' && _td.oppPh && _td.oppPh.id === (_td.view || {}).duelId) ? _td.oppPh.photo : '';
  return '<span class="td-av ' + (cls || '') + (ph ? ' ph' : '') + '" style="--h:' + h + '">' + (ph ? '<img alt="" src="' + esc(ph) + '">' : TD_ICON.person) + '</span>';
}
function tdLoadOppPhoto(){
  var v = _td.view || {}; if (v.vs === 'computer') return; if (!v.duelId || !v.seat || (_td.oppPh && _td.oppPh.id === v.duelId)) return;
  var id = v.duelId; _td.oppPh = { id: id, photo: '' };
  getj('/duel/photo?seat=' + encodeURIComponent(v.seat)).then(function(r){
    if (r.status !== 'success' || !r.photo || !_td.view || _td.view.duelId !== id) return; _td.oppPh = { id: id, photo: r.photo };
    document.querySelectorAll('.td-av.opp').forEach(function(el){ el.classList.add('ph'); el.innerHTML = '<img alt="" src="' + esc(r.photo) + '">'; });
  });
}
/* the duel screens other than the lobby fill the whole phone; the lobby itself is part of Home */
function tdShow(){
  var el = tdEnsure(); if (_td.open) return; _td.open = true; tdSetBal();
  el.classList.add('show'); document.body.classList.add('td-open');
  try { if (history.state && history.state.td) history.replaceState({ td: 1 }, ''); else history.pushState({ td: 1 }, ''); } catch (e) {}
}
function tdHide(fromPop){
  if (!_td.open) return; _td.open = false; tdStopPoll(); tdWsClose(); cancelAnimationFrame(_td.raf); _td.raf = 0;
  var el = tdEl('tdRoot'); if (el) el.classList.remove('show');
  document.body.classList.remove('td-open');
  if (!fromPop) { try { if (history.state && history.state.td) { _td.ignorePop = true; setTimeout(function(){ _td.ignorePop = false; }, 700); history.back(); } } catch (e) {} }
}
/* after signing in: look for a duel that is still running (the app was closed in the middle of one) and pick it up */
function tdBoot(){
  loadDuelConfig(true).then(function(c){
    if (c && c.enabled && c.active && c.active.seat && _td.phase === 'lobby') {
      _td.seat = c.active.seat; _td.tier = Math.max(0, (c.tiers || []).findIndex(function(t){ return t.stake === c.active.stake; })); _td.secs = c.active.seconds || _td.secs;
      tdStartPoll();
    } else if (cur().name === 'home') { var b = tdEl('tdLobbyBox'); if (b && _td.phase === 'lobby') tdRenderLobby(b); }
  });
}
function tdReset(){ tdStopPoll(); tdWsClose(); _td.seat = null; _td.phase = 'lobby'; _td.cfg = null; _td.cfgAt = 0; if (_td.open) tdHide(true); }
function tdFlash(msg){ toast(msg); }
// Back closes the page and stays on Home; while waiting it backs out (the stake returns); once a round is on, it stays.
function tdLeave(fromPop){ tdHide(fromPop); loadDuelConfig(true).catch(function(){}); loadAccount(); }
window.tdBack = function(){ if (!tdGuard()) return; _td.phase = 'lobby'; _td.seat = null; tdRender(); };
// false = the member must stay (a round is running)
function tdGuard(){
  var p = _td.phase;
  if (p === 'searching') { tdCancel(true); return false; }
  if (p === 'countdown' || p === 'live' || p === 'settling') { tdToast('Finish the duel first'); return false; }
  return true;
}
function tdPop(){
  if (_td.ignorePop) { _td.ignorePop = false; return true; }
  if (_td.rulesOpen) { tdRules(false); try { history.pushState(history.state, ''); } catch (e) {} return true; }
  if (!_td.open) return false;
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  _td.phase = 'lobby'; _td.seat = null; tdHide(true); loadDuelConfig(true).then(function(){ var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); }); loadAccount(); return true;
}
function tdRules(open){
  tdEnsure(); var box = tdEl('tdRules'); if (!box) return;
  if (!open) { box.classList.remove('show'); _td.rulesOpen = false; return; }
  var c = _td.cfg || {}, fee = Number(c.feePct) || 0;
  box.innerHTML = '<div class="td-rules-card"><button type="button" class="td-x" data-a="tdRulesClose" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><h3>How Tap Duel works</h3><ol>'
    + '<li>Pick an entry fee and how long the round lasts. The entry fee leaves your wallet as soon as you press Find opponent.</li>'
    + '<li>We pair you with a real player who picked the same entry fee and the same length.</li>'
    + '<li>After the 3-2-1 countdown, tap the big circle as fast as you can until the clock stops.</li>'
    + '<li>The most taps earns both entry fees' + (fee > 0 ? ', less ' + fee + '% of the loser\'s entry fee.' : '.') + '</li>'
    + '<li>Same number of taps is a draw: both entry fees go back, with no fee.</li>'
    + '<li>No opponent within 30 seconds: your entry fee goes back to your wallet.</li>'
    + '<li>Taps faster than a person can tap are not counted, so auto-tappers do not help.</li></ol>'
    + '<button type="button" class="td-btn alt" data-a="tdRulesClose">Got it</button></div>';
  box.classList.add('show'); _td.rulesOpen = true; box.onclick = function(e){ if (e.target === box) tdRules(false); };
  var cd = box.querySelector('.td-rules-card'); if (cd) cd.scrollTop = 0;
}
window.tdRules = tdRules;
function tdCfgSave(){ try { if (_td.cfg && S.uid) localStorage.setItem('td_cfg', JSON.stringify({ uid: S.uid, c: _td.cfg })); } catch (_) {} }
function tdCfgLoad(){
  try {
    var b = JSON.parse(localStorage.getItem('td_cfg') || 'null'), c = b && b.c;
    if (!c || b.uid !== S.uid || !c.enabled || !(c.tiers || []).length || _td.cfg) return;
    delete c.active; _td.cfg = c; _td.cfgAt = 0;
    var ls = c.lengths || []; if (!_td.secs || ls.indexOf(_td.secs) < 0) _td.secs = ls[Math.min(1, ls.length - 1)] || 20; if (_td.tier >= c.tiers.length) _td.tier = 0;
  } catch (_) {}
}
function tdRender(){
  var ph = _td.phase;
  if (ph !== 'countdown' && ph !== 'live' && ph !== 'settling') { try { musStop(true); } catch (e) {} }   // the music belongs to a duel in progress only
  if (ph === 'lobby') { if (_td.open) { _td.open = true; tdHide(false); } var box = tdEl('tdLobbyBox'); if (box && cur().name === 'home') tdRenderLobby(box); return; }
  tdShow(); var main = tdEl('tdMain'); if (!main) return;
  tdEl('tdRoot').dataset.phase = ph;
  var wal = tdEl('tdWal'); if (wal) wal.style.visibility = (ph === 'live' || ph === 'countdown') ? 'hidden' : '';
  if (ph === 'searching') tdRenderSearching(main);
  else if (ph === 'countdown') tdRenderCountdown(main);
  else if (ph === 'live' || ph === 'settling') tdRenderBattle(main);
  else if (ph === 'done') tdRenderResult(main);
}

/* ---- lobby ---- */
function tdBoostChip(){
  var b = (S.acct || {}).boost, now = Date.now(); if (!b || !b.until) return '';
  var left = b.until - (b.now + (now - (S.acctAt || now))); if (!(left > 0)) return '';
  return '<button type="button" class="td-bchip" onclick="go(\'boosts\')"><span>' + TD_ICON.bolt + '</span><b>+' + b.level + ' boost</b><em>' + tdLeft(left) + ' left</em></button>';
}
/* Live Duels: rounds being played now and the latest finished ones, refreshed every 2 seconds while it is on screen */
function tdLiveHtml(){
  var d = _td.live; if (!d) return '<div class="td-empty">Loading the live duels...</div>';
  var rows = (d.live || []).map(function(x){
    var st = x.startsIn > 0 ? 'Starts in ' + Math.ceil(x.startsIn / 1000) + 's' : Math.ceil(x.left / 1000) + 's left';
    var bd = function(q){ return q.boost ? ' <u>+' + q.boost + '</u>' : ''; };
    return '<div class="td-h live"><span class="td-hc">LIVE</span><div><b>' + esc(x.a.tag) + bd(x.a) + ' ' + x.a.taps + ' : ' + x.b.taps + ' ' + esc(x.b.tag) + bd(x.b) + '</b><small>Entry fee ' + tdMoney(x.stake) + ' - ' + x.seconds + ' sec - ' + st + '</small></div><em>Earn ' + tdMoney(x.earn) + '</em></div>';
  }).join('');
  var done = (d.recent || []).map(function(x){
    return '<div class="td-h ' + (x.draw ? 'd' : 'w') + '"><span class="td-hc">' + (x.draw ? 'DRAW' : 'WON') + '</span><div><b>' + esc(x.winner) + ' ' + x.taps[0] + ' : ' + x.taps[1] + ' ' + esc(x.loser) + '</b><small>Entry fee ' + tdMoney(x.stake) + ' - ' + x.seconds + ' sec' + (x.draw ? ' - draw' : '') + '</small></div><em>' + (x.draw ? '0' : '+' + tdMoney(x.earned)) + '</em></div>';
  }).join('');
  if (!rows && !done) return '<div class="td-empty">No duels yet. Be the first to play.</div>';
  return rows + (rows && done ? '<div class="td-sep">Finished</div>' : '') + done;
}
function tdLiveLoad(){ getj('/duel/live').then(function(r){ if (r.status !== 'success') return; _td.live = r; var l = tdEl('tdHomeList'); if (l && _td.homeTab !== 'my') l.innerHTML = tdLiveHtml(); }); }
function tdLiveStart(){
  if (_td.homeTab !== 'my') tdLiveLoad();
  if (_td.liveT) return;
  _td.liveT = setInterval(function(){
    if (document.hidden) return;
    if (!tdEl('tdHomeList')) { clearInterval(_td.liveT); _td.liveT = 0; return; }
    var bc = tdEl('tdBchipBox'); if (bc) bc.innerHTML = tdBoostChip();
    if (_td.homeTab === 'my' || _td.phase !== 'lobby') return;
    tdLiveLoad();
  }, 2000);
}
window.tdHomeTab = function(t){ _td.homeTab = t; var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); };
function tdRenderLobby(main){
  var c = _td.cfg || {}, tiers = c.tiers || [], bal = Number((S.acct || {}).walletBalance) || 0, t = tiers[_td.tier] || tiers[0] || { stake: 0, win: 0 };
  var online = Number(c.online) || 0, fee = Number(c.feePct) || 0;
  var stakes = tiers.map(function(x, i){
    var can = bal + 0.5 >= x.stake;
    return '<button type="button" class="td-stake' + (i === _td.tier ? ' on' : '') + (can ? '' : ' no') + '" onclick="tdPickTier(' + i + ')"><b>' + tdMoney(x.stake) + '</b><small>Earn ' + tdMoney(x.win) + '</small>' + (can ? '' : '<i class="td-lk">' + TD_ICON.lock + '</i>') + '</button>';
  }).join('');
  var lens = (c.lengths || []).map(function(s){ return '<button type="button" class="td-len' + (s === _td.secs ? ' on' : '') + '" onclick="tdPickLen(' + s + ')">' + TD_ICON.clock + '<b>' + s + '</b><small>sec</small></button>'; }).join('');
  var hist = (c.history || []).slice(0, 6).map(function(h){
    var cls = h.result === 'win' ? 'w' : h.result === 'lose' ? 'l' : 'd', word = h.result === 'win' ? 'WIN' : h.result === 'lose' ? 'LOSS' : 'DRAW';
    var amt = h.result === 'draw' ? '0' : (h.net > 0 ? '+' : '-') + tdMoney(Math.abs(h.net));
    return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You ' + h.myTaps + ' : ' + h.oppTaps + ' ' + esc(h.tag || 'Player') + '</b><small>' + h.seconds + ' sec</small></div><em>' + amt + '</em></div>';
  }).join('');
  var can = bal + 0.5 >= t.stake;
  main.innerHTML = '<div class="td-lobby"><section class="td-hero"><div class="td-orbs"><i class="o1"></i><i class="o2"></i><span class="td-clash">' + TD_ICON.bolt + '</span></div>'
    + '<h3>Tap faster. Take the pot.</h3><p>Face a real player. Most taps wins the money.</p>'
    + '<div class="td-online"><i></i>' + (online > 0 ? '<b>' + online + '</b> ' + (online === 1 ? 'player in the arena' : 'players in the arena') : 'Be the first in the arena') + '</div></section>'
    + '<h4 class="td-h4">Choose your entry fee</h4><div class="td-stakes">' + stakes + '</div>'
    + '<h4 class="td-h4">Round length</h4><div class="td-lens">' + lens + '</div>'
    + '<div class="td-sum"><div><small>Your entry fee</small><b>' + CUR + ' ' + tdMoney(t.stake) + '</b></div><div><small>You earn</small><b class="g">' + CUR + ' ' + tdMoney(t.win) + '</b></div><div><small>Fee</small><b>' + fee + '%</b></div></div>'
    + '<button type="button" class="td-cta" id="tdGo" onclick="tdJoin()">' + (can ? TD_ICON.bolt + '<span>Find opponent</span>' : '<span>Not enough balance - Add funds</span>') + '</button>'
    + (c.computer ? '<button type="button" class="td-cta cpu" id="tdGoCpu" onclick="tdJoin(true)">' + TD_ICON.cpu + '<span>' + (can ? 'Play the computer' : 'Not enough balance - Add funds') + '</span></button><p class="td-cpuhint">Always ready. Same entry fee, same prize. Beat it and you earn; it takes no place on the ranks.</p>' : '')
    + '<div id="tdBchipBox">' + tdBoostChip() + '</div>'
    + '<div class="td-tabs2"><button type="button" class="' + (_td.homeTab !== 'my' ? 'on' : '') + '" onclick="tdHomeTab(\'live\')">Live Duels</button><button type="button" class="' + (_td.homeTab === 'my' ? 'on' : '') + '" onclick="tdHomeTab(\'my\')">My Duels</button></div>'
    + '<div class="td-hist" id="tdHomeList">' + (_td.homeTab === 'my' ? (hist || '<div class="td-empty">No duels yet. Your first one is waiting.</div>') : tdLiveHtml()) + '</div></div>';
  tdLiveStart();
}
window.tdPickTier = function(i){ var ch = _td.tier !== i; _td.tier = i; tdRenderLobby(tdEl('tdLobbyBox')); if (ch) { try { sndPlay('sel'); } catch (e) {} tdPopEl('.td-stake', i); } };
window.tdPickLen = function(s){ var ch = _td.secs !== s; _td.secs = s; tdRenderLobby(tdEl('tdLobbyBox')); if (ch) { try { sndPlay('dur'); } catch (e) {} tdPopEl('.td-len', ((_td.cfg || {}).lengths || []).indexOf(s)); } };
/* the card you just picked pops and sends out a ring once (the lobby is repainted on every pick, so it is added after the paint) */
function tdPopEl(sel, i){ var el = document.querySelectorAll(sel)[i]; if (!el) return; el.classList.add('pop'); setTimeout(function(){ try { el.classList.remove('pop'); } catch (e) {} }, 700); }

/* ---- join / cancel ---- */
window.tdJoin = async function(vsComputer){
  vsComputer = vsComputer === true;
  try { sndPlay('trade'); musWarm(_td.secs); } catch (e) {}   // the 'order placed' blip, right on the tap; the song for this round length starts downloading now so it is ready at the match
  var c = _td.cfg; if (!c || _td.busy) return;
  var t = (c.tiers || [])[_td.tier]; if (!t) return;
  var bal = Number((S.acct || {}).walletBalance) || 0;
  if (bal + 0.5 < t.stake) { go('deposit'); return; }
  _td.busy = true; var gob = tdEl('tdGo'), gob2 = tdEl('tdGoCpu'); if (gob) gob.disabled = true; if (gob2) gob2.disabled = true;
  // the searching screen opens at once; the server's answer fills it in (and puts the lobby back if it said no)
  _td.pend = true; _td.cancelAsk = false;
  _td.view = { phase: 'searching', stake: t.stake, seconds: _td.secs, searchLeft: 30000, searchTotal: 30000, online: 1, vs: vsComputer ? 'computer' : undefined };
  _td.phase = 'searching'; tdRender(); tdPaintSearch(_td.view);
  var cb = tdEl('tdCancelBtn'); if (cb) cb.classList.add('wait');
  var r = await post('/duel/join', vsComputer ? { tier: t.tier, seconds: _td.secs, v: c.v, computer: true } : { tier: t.tier, seconds: _td.secs, v: c.v });
  _td.busy = false; _td.pend = false; if (gob) gob.disabled = false; if (gob2) gob2.disabled = false;
  if (r.stale || r.status !== 'success') {
    if (!(r.status !== 'success' && r.code === 'ACTIVE' && r.seat)) { _td.phase = 'lobby'; _td.view = null; _td.cancelAsk = false; tdRender(); }
  }
  if (r.stale) return;
  if (r.status !== 'success') {
    if (r.code === 'NO_COMPUTER') { await loadDuelConfig(true); tdToast(r.message || 'The computer is not playing right now'); tdRender(); return; }
    if (r.code === 'STALE') { await loadDuelConfig(true); tdToast(r.message || 'Entry fees were updated'); tdRender(); return; }
    if (r.code === 'ACTIVE' && r.seat) { _td.seat = r.seat; tdStartPoll(); return; }
    if (r.code === 'NEEDS_DEPOSIT') { tdToast(r.message || 'Make your first deposit to play'); setTimeout(function(){ go('deposit'); }, 700); return; }
    if (r.code === 'FUNDS') { tdToast(r.message || 'Not enough balance'); try { await refreshAccountQuiet(); } catch (_) {} tdRender(); return; }
    tdToast(r.message || 'Could not start the duel'); return;
  }
  _td.seat = r.seat; tdSetBal(r.walletBalance); tdApply(r, Date.now());
  if (_td.cancelAsk && r.phase === 'searching') { _td.cancelAsk = false; _td.phase = 'searching'; tdCancel(); return; }
  _td.cancelAsk = false; var cb2 = tdEl('tdCancelBtn'); if (cb2) cb2.classList.remove('wait');
  tdStartPoll();
};
async function refreshAccountQuiet(){ var a = await getj('/account'); if (a && a.status === 'success' && a.account) { S.acct = a.account; tdSetBal(); } }
window.tdCancel = async function(fromBack){
  if (!_td.seat && _td.pend && _td.phase === 'searching') { _td.cancelAsk = true; var cw = tdEl('tdCancelBtn'); if (cw) cw.disabled = true; return; }
  if (!_td.seat || _td.phase !== 'searching') return;
  var b = tdEl('tdCancelBtn'); if (b) b.disabled = true;
  var r = await post('/duel/cancel', { seat: _td.seat });
  if (r.status === 'success' || r.code === 'GONE') { tdStopPoll(); tdSetBal(r.walletBalance); _td.seat = null; _td.phase = 'lobby'; await loadDuelConfig(true); tdRender(); tdToast('Search cancelled. Your entry fee is back.'); if (fromBack === true && false) tdLeave(false); }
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
  if (_td.ws && _td.ws.ready) return;   // the WebSocket carries the live counts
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
  if (m.t === 'react') { tdEmoIn([{ n: m.n, e: m.e, at: m.at }], m.serverNow); return; }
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
  if (_td.useStamps) { body.stamps = _td.stamps.slice(_td.ack, _td.ack + 240); body.from = _td.ack; body.total = n; body.fin = !!_td.over; body.pos = _td.pos.slice(_td.ack * 2, (_td.ack + 240) * 2); body.meta = { tr: _td.synth ? 0 : 1, pt: _td.ptype || '', wd: navigator.webdriver ? 1 : 0, mt: _td.multi || 0 }; }
  try { r = await tdSyncVia(body); } catch (_) { r = null; }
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
  tdEmoSync(v);
  if (v.maxTps) _td.maxTps = v.maxTps;
  if (v.duelId) _td.boost = v.boost && v.boost.until ? v.boost : null;
  var ph = v.phase;
  if (ph === 'searching') { _td.phase = 'searching'; if (prev !== 'searching') tdRender(); tdPaintSearch(v); return; }
  if (ph === 'cancelled') {
    tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; tdSetBal(v.walletBalance); tdRender();
    refreshAccountQuiet().then(function(){ return loadDuelConfig(true); }).then(function(){ if (_td.phase === 'lobby') tdRender(); });
    tdToast(v.reason === 'nobody' ? 'No opponent found. Your entry fee is back in your wallet.' : 'Search cancelled. Your entry fee is back.'); return;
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
      if (cur0 !== 'countdown' && cur0 !== 'live' && cur0 !== 'settling') { try { musStart(v.seconds || _td.secs, _td.goAt, _td.endAt, tdClock); } catch (e) {} _td.taps = 0; _td.stamps = []; _td.pos = []; _td.multi = 0; _td.synth = 0; _td.ack = 0; _td.over = false; _td.hist = []; _td.shown = [0, 0]; _td.phase = 'countdown'; tdRender(); }
    } else if (ph === 'live') {
      if (cur0 !== 'live' && cur0 !== 'settling') {
        if (cur0 !== 'countdown') { try { musStart(v.seconds || _td.secs, _td.goAt, _td.endAt, tdClock); } catch (e) {} _td.taps = Math.max(_td.taps, v.myTaps || 0); _td.shown = [_td.taps, 0]; _td.over = false; _td.hist = []; _td.stamps = []; _td.pos = []; _td.ack = Number(v.ack) || 0; for (var q = 0; q < _td.ack; q++) { _td.stamps.push(0); _td.pos.push(0, 0); } }   // opened mid-round (the app was closed): carry on from the server's count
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
    + '<h3>' + (v.vs === 'computer' ? 'Getting the computer ready' : 'Finding an opponent') + '</h3><p id="tdFindSub">' + (v.vs === 'computer' ? 'Your match starts in a moment.' : 'Waiting for a player with the same entry fee.') + '</p>'
    + '<div class="td-chips"><span><small>Entry fee</small><b>' + CUR + ' ' + tdMoney(v.stake) + '</b></span><span><small>Round</small><b>' + (v.seconds || _td.secs) + ' sec</b></span></div>'
    + '<div class="td-bar"><i id="tdFindBar"></i></div><div class="td-find-t"><span id="tdFindT">30</span> s left to find a match</div>'
    + '<div class="td-online"><i></i><b id="tdFindOn">0</b> <span id="tdFindOnW">players in the arena</span></div>'
    + '<button type="button" class="td-btn alt" id="tdCancelBtn" onclick="tdCancel()">Cancel and take my entry fee back</button></div>';
}
function tdPaintSearch(v){
  var t = tdEl('tdFindT'); if (!t) return;
  t.textContent = Math.ceil((v.searchLeft || 0) / 1000);
  var b = tdEl('tdFindBar'); if (b) b.style.width = Math.max(0, Math.min(100, 100 * (v.searchLeft || 0) / (v.searchTotal || 30000))) + '%';
  var sub = tdEl('tdFindSub'); if (sub) sub.textContent = (v.others > 0 && !(v.same > 0)) ? 'Players are waiting, but for a different entry fee or round length. Pick the same entry fee and the same seconds as them to be matched.' : 'Waiting for a player with the same entry fee.';
  var o = tdEl('tdFindOn'); if (o) o.textContent = String(v.online || 1); var ow = tdEl('tdFindOnW'); if (ow) ow.textContent = (v.online || 1) === 1 ? 'player in the arena' : 'players in the arena';
}

/* ---- match found + 3-2-1 ---- */
function tdRenderCountdown(main){
  var v = _td.view || {}; tdLoadOppPhoto();
  main.innerHTML = '<div class="td-cd"><div class="td-vsrow"><div class="td-who me">' + tdAvatar('you', 'me') + '<b>You</b></div><div class="td-vs">VS</div><div class="td-who opp">' + tdAvatar((v.opp || {}).tag, 'opp') + '<b>' + esc((v.opp || {}).tag || 'Player') + '</b></div></div>'
    + '<div class="td-pot2"><small>Winner earns</small><b>' + CUR + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-bigcount" id="tdBigCount"><span id="tdBigN">Match found</span></div><p class="td-cdhint">Get ready to tap the circle as fast as you can.</p>' + tdEmoRow() + '</div>';
  _td.lastCount = -1;
}
function tdPaintCount(){
  var n = tdEl('tdBigN'); if (!n) return;
  var left = _td.goAt - tdClock(), k = left > 3000 ? 4 : Math.max(0, Math.ceil(left / 1000));
  if (k === _td.lastCount) return; _td.lastCount = k;
  n.textContent = k >= 4 ? 'Match found' : k > 0 ? String(k) : 'GO!';
  n.className = k >= 4 ? 'small' : k > 0 ? 'n' : 'go'; var bc = tdEl('tdBigCount'); if (bc) { bc.classList.remove('pop'); void bc.offsetWidth; bc.classList.add('pop'); }
  try { if (navigator.vibrate) navigator.vibrate(k === 0 ? 40 : 12); } catch (e) {}
}

/* ---- the battle ---- */
function tdRenderBattle(main){
  var v = _td.view || {}; tdLoadOppPhoto();
  main.innerHTML = '<div class="td-arena"><div class="td-vsbar"><div class="td-side me">' + tdAvatar('you', 'me') + '<div><small>You</small><b id="tdMyN">0</b></div></div>'
    + '<div class="td-clock"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/><circle class="fg" id="tdClockArc" cx="32" cy="32" r="28" pathLength="100"/></svg><b id="tdSecs">' + (v.seconds || _td.secs) + '</b></div>'
    + '<div class="td-side opp"><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b id="tdOpN">0</b></div>' + tdAvatar((v.opp || {}).tag, 'opp') + '</div></div>'
    + '<div class="td-tug"><i class="me" id="tdTugMe"></i><i class="opp" id="tdTugOpp"></i><u id="tdKnob">' + TD_ICON.bolt + '</u></div>'
    + '<div class="td-pot3"><small>Winner earns</small><b>' + CUR + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-padwrap" id="tdPadWrap"><svg class="td-padring" viewBox="0 0 200 200" aria-hidden="true"><circle class="bg" cx="100" cy="100" r="94"/><circle class="fg" id="tdPadArc" cx="100" cy="100" r="94" pathLength="100"/></svg>'
    + '<button type="button" class="td-pad" id="tdPad" aria-label="Tap"><span class="td-gloss"></span><span class="td-padbolt">' + TD_ICON.bolt + '</span><b>TAP!</b></button></div>'
    + tdBoostBar()
    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'
    + tdEmoRow()
    + '<div class="td-time" id="tdTimeUp"><span>Time!</span><small>Counting the taps...</small></div></div>';
  var pad = tdEl('tdPad');
  if (_td.phase === 'settling') { var tu0 = tdEl('tdTimeUp'); if (tu0) tu0.classList.add('show'); if (pad) pad.disabled = true; }
  if (pad) { pad.addEventListener('pointerdown', tdTap, { passive: false }); pad.addEventListener('contextmenu', function(e){ e.preventDefault(); }); pad.addEventListener('dragstart', function(e){ e.preventDefault(); }); }
}
function tdLeft(ms){ var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h > 0 ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m > 0 ? m + 'm ' + (s % 60 < 10 ? '0' : '') + (s % 60) + 's' : s + 's'; }
function tdBoostBar(){
  var b = _td.boost; if (!b || !(b.until > tdClock())) return '';
  return '<div class="td-boost" id="tdBoost"><span class="td-bb-ic">' + TD_ICON.bolt + '</span><b>+' + b.level + '</b><i><u id="tdBoostFill"></u></i><em id="tdBoostLeft"></em></div>';
}
function tdBoostTick(now){
  var el = tdEl('tdBoost'), b = _td.boost; if (!el) return;
  var left = b ? b.until - now : 0; if (!(left > 0)) { el.parentNode.removeChild(el); _td.boost = null; return; }
  var total = (Number((_td.cfg || {}).boostHours) || 24) * 3600000, f = tdEl('tdBoostFill'), t = tdEl('tdBoostLeft');
  if (f) f.style.width = Math.max(2, Math.min(100, left / total * 100)) + '%'; var txt = tdLeft(left); if (t && t.textContent !== txt) t.textContent = txt;
}
function tdPaintBattle(v){
  if (!_td.view) return;
  var pad = tdEl('tdPad'); if (!pad) return;
  if (_td.phase === 'settling') { var tu = tdEl('tdTimeUp'); if (tu) tu.classList.add('show'); pad.disabled = true; }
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
  if (ph === 'live' && now >= _td.endAt) { _td.phase = 'settling'; ph = 'settling'; _td.over = true; tdKick(); var pad = tdEl('tdPad'); if (pad) pad.disabled = true; var tu = tdEl('tdTimeUp'); if (tu) tu.classList.add('show'); var hint = tdEl('tdHint'); if (hint) hint.style.visibility = 'hidden'; }
  tdBoostTick(now);
  var secs = tdEl('tdSecs'); if (secs) { var s = Math.ceil(left / 1000); if (secs.textContent !== String(s)) { secs.textContent = String(s); } secs.parentNode.classList.toggle('hot', left <= 3000 && left > 0); }
  var frac = total ? left / total : 0, a = tdEl('tdClockArc'), pa = tdEl('tdPadArc');
  if (a) a.style.strokeDashoffset = String(100 - frac * 100); if (pa) pa.style.strokeDashoffset = String(100 - frac * 100);
  var pw = tdEl('tdPadWrap'); if (pw) pw.classList.toggle('hot', left <= 3000 && left > 0);
  // the numbers: the server's counts of both players as of the same server instant (see tdSnap); without the shared clock (an older server) the old behaviour
  var mine, opp;
  if (_td.useStamps && _td.hist.length) { var sn = tdPickSnap(now - TD_SHOW_MS); mine = _td.taps; opp = sn.opp; _td.shown[0] = mine; _td.shown[1] = opp; }
  else { mine = _td.taps; opp = Number(v.oppTaps) || 0; _td.shown[0] += (mine - _td.shown[0]) * 0.6; _td.shown[1] += (opp - _td.shown[1]) * 0.5; if (Math.abs(_td.shown[0] - mine) < 0.5) _td.shown[0] = mine; if (Math.abs(_td.shown[1] - opp) < 0.5) _td.shown[1] = opp; }
  var m = tdEl('tdMyN'), o = tdEl('tdOpN'); if (m && m.textContent !== String(Math.round(_td.shown[0]))) m.textContent = String(Math.round(_td.shown[0])); if (o) o.textContent = String(Math.round(_td.shown[1]));
  var sum = _td.shown[0] + _td.shown[1], share = sum > 0 ? _td.shown[0] / sum : 0.5;
  var tm = tdEl('tdTugMe'), to = tdEl('tdTugOpp'), kn = tdEl('tdKnob'); if (tm) tm.style.width = (share * 100) + '%'; if (to) to.style.width = ((1 - share) * 100) + '%'; if (kn) kn.style.left = (share * 100) + '%';
  _td.raf = requestAnimationFrame(tdFrame);
}
var _tdPtr = {};
function tdPtrUp(e){ delete _tdPtr[e.pointerId]; }
window.addEventListener('pointerup', tdPtrUp, true); window.addEventListener('pointercancel', tdPtrUp, true); window.addEventListener('blur', function(){ _tdPtr = {}; });
function tdPlusFly(x, y, n){
  var host = tdEl('tdRoot'), tgt = tdEl('tdMyN'); if (!host || !tgt) return;
  var live = host.querySelectorAll('.td-plus'); if (live.length > 14) host.removeChild(live[0]);
  var r = tgt.getBoundingClientRect(), i = document.createElement('i'); i.className = 'td-plus' + (n > 1 ? ' big' : ''); i.textContent = '+' + (n || 1);
  i.style.left = x + 'px'; i.style.top = y + 'px'; i.style.setProperty('--dx', Math.round(r.left + r.width / 2 - x) + 'px'); i.style.setProperty('--dy', Math.round(r.top + r.height / 2 - y) + 'px');
  host.appendChild(i); setTimeout(function(){ if (i.parentNode) i.parentNode.removeChild(i); }, 640);
}
function tdTap(ev){
  ev.preventDefault();
  // ONE finger only: while one finger is down, a second one on the circle is not a tap
  var id = ev.pointerId, t0 = Date.now(), k, other = false;
  for (k in _tdPtr) { if (t0 - _tdPtr[k] > 1500) delete _tdPtr[k]; else if (String(k) !== String(id)) other = true; }
  _tdPtr[id] = t0;
  if (other || ev.isPrimary === false) { _td.multi = (_td.multi || 0) + 1; return; }
  // a tap made by a script (not a real touch or click) is never counted
  if (ev.isTrusted === false) { _td.synth = (_td.synth || 0) + 1; return; }
  if (_td.phase !== 'live') return;
  var now = tdClock(); if (now < _td.goAt || now > _td.endAt) return;
  var cap = Math.floor((now - _td.goAt - 120) / 1000 * (_td.maxTps || 12)) + 3;
  var pad = tdEl('tdPad'), wrap = tdEl('tdPadWrap');
  var phys = _td.useStamps ? _td.stamps.length : _td.taps;
  if (phys >= cap) { if (pad) { pad.classList.add('slow'); setTimeout(function(){ pad.classList.remove('slow'); }, 120); } return; }
  var mult = (_td.boost && now < _td.boost.until) ? _td.boost.level : 1; _td.taps += mult;
  var r = pad.getBoundingClientRect();
  if (_td.useStamps) { _td.stamps.push(Math.round(now)); _td.pos.push(Math.round(ev.clientX - r.left), Math.round(ev.clientY - r.top)); _td.ptype = ev.pointerType || ''; tdKick(); }
  try { if (navigator.vibrate) navigator.vibrate(5); } catch (e) {}
  if (pad) { pad.classList.add('hit'); clearTimeout(pad._t); pad._t = setTimeout(function(){ pad.classList.remove('hit'); }, 60); }
  if (wrap) {
    var i = document.createElement('i'); i.className = 'td-rip';
    i.style.left = (ev.clientX - r.left) + 'px'; i.style.top = (ev.clientY - r.top) + 'px'; pad.appendChild(i);
    if (pad.querySelectorAll('.td-rip').length > 10) pad.removeChild(pad.querySelector('.td-rip'));
    setTimeout(function(){ if (i.parentNode) i.parentNode.removeChild(i); }, 520);
  }
  tdPlusFly(ev.clientX, ev.clientY, mult);
  var m = tdEl('tdMyN'); if (m) { m.textContent = String(_td.taps); m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump'); }
}

/* ---- the result ---- */
function tdRenderResult(main){
  var v = _td.result || {}, res = v.result, w = res === 'win', d = res === 'draw';
  var title = w ? 'You won!' : d ? 'It\'s a draw' : 'You lost', amt = w ? '+' + tdMoney(v.net) : d ? '0' : '-' + tdMoney(Math.abs(v.net));
  var sub = v.flag ? (d ? 'Auto-tapping was detected on both sides, so the entry fees went back.' : 'Auto-tapping was detected on your side, so this duel was lost.') : w ? 'Your earnings are in your wallet.' : d ? 'Same number of taps. Your entry fee went back to your wallet.' : 'So close. Take your revenge.';
  var conf = ''; if (w) for (var i = 0; i < 34; i++) conf += '<i style="--x:' + Math.round(Math.random() * 100) + '%;--r:' + Math.round(Math.random() * 720 - 360) + 'deg;--d:' + (Math.random() * .7).toFixed(2) + 's;--t:' + (2.2 + Math.random() * 1.6).toFixed(2) + 's;--c:' + ['#ffb000', '#2de2ff', '#ff4d8d', '#52f0a5', '#fff'][i % 5] + '"></i>';
  var bal = Number((S.acct || {}).walletBalance) || 0, t = ((_td.cfg || {}).tiers || [])[_td.tier], can = t ? bal + 0.5 >= t.stake : false;
  var tot = (v.myTaps || 0) + (v.oppTaps || 0), pm = tot ? Math.round(100 * v.myTaps / tot) : 50;
  main.innerHTML = '<div class="td-res ' + (w ? 'w' : d ? 'd' : 'l') + '"><div class="td-conf">' + conf + '</div>'
    + '<div class="td-medal">' + (w ? TD_ICON.trophy : d ? TD_ICON.flag : TD_ICON.bolt) + '</div><h2>' + title + '</h2><p>' + sub + '</p>'
    + '<div class="td-amt ' + (w ? 'g' : d ? '' : 'r') + '"><small>' + CUR + '</small><b id="tdAmt">' + amt + '</b></div>'
    + '<div class="td-score"><div>' + tdAvatar('you', 'me') + '<small>You</small><b>' + (v.myTaps || 0) + '</b></div><div class="td-sbar"><i style="width:' + pm + '%"></i></div><div>' + tdAvatar((v.opp || {}).tag, 'opp') + '<small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTaps || 0) + '</b></div></div>'
    + tdEmoRow()
    + '<div class="td-newbal"><small>Wallet balance</small><b>' + CUR + ' ' + tdMoney(bal) + '</b></div>'
    + '<button type="button" class="td-cta" onclick="tdAgain()">' + TD_ICON.bolt + '<span>' + (can ? 'Play again' : 'Back to lobby') + '</span></button>'
    + '<button type="button" class="td-btn alt" onclick="tdLobby()">Back to lobby</button></div>';
  try { if (navigator.vibrate) navigator.vibrate(w ? [30, 40, 30, 40, 60] : 30); } catch (e) {}
  if (w) { try { sndPlay('win'); } catch (e) {} tdCountUp(tdEl('tdAmt'), Number(v.net) || 0, '+', 2400); }
  tdNudgeMaybe(v);   // the coins pour while the winnings count up; the rain fades out as the final number lands
}

/* ---- emojis: ten to pick from, as many as you like (one every half second), they float up above the other player's tap circle for two seconds ---- */
var TD_EMO = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'];
var TD_EMO_ANIM = ['spin', 'cry', 'pop', 'drop', 'clap', 'down', 'up', 'shake', 'glow', 'jit'];   // each emoji moves in its own way (laugh spins 270 degrees, cry shakes and fades, cowboy pops in and out ...)
function tdEmoRow(){
  if ((_td.view || {}).vs === 'computer') return '';
  var pg = _td.emoPage ? 1 : 0, b = '', i;
  for (i = 0; i < 5; i++) b += '<button type="button" class="td-eb" onclick="tdEmoSend(' + (pg * 5 + i) + ')" aria-label="Send this emoji">' + TD_EMO[pg * 5 + i] + '</button>';
  return '<div class="td-emo" id="tdEmo"><div class="td-emo-b">' + b + '<button type="button" class="td-eb more" onclick="tdEmoMore()" aria-label="More emojis"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg></button></div></div>';
}
function tdEmoPaint(){ var el = tdEl('tdEmo'); if (!el || !el.parentNode) return; var t = document.createElement('div'); t.innerHTML = tdEmoRow(); el.parentNode.replaceChild(t.firstChild, el); }
window.tdEmoMore = function(){ _td.emoPage = _td.emoPage ? 0 : 1; tdEmoPaint(); };
// what the server says: a new duel starts the count again; the other player's list is played once each (a note that arrived first is not played twice)
function tdEmoSync(v){
  if (!v || !v.duelId) return;
  if (_td.reactDuel !== v.duelId) { _td.reactDuel = v.duelId; _td.reactSeen = 0; _td.emoPage = 0; _td.emoBusy = false; }
  if (Array.isArray(v.reacts) && v.reacts.length) tdEmoIn(v.reacts, v.serverNow);
}
function tdEmoIn(list, now){
  for (var i = 0; i < list.length; i++) {
    var r = list[i], n = Number(r && r.n) || 0; if (!n || n <= (Number(_td.reactSeen) || 0)) continue;
    _td.reactSeen = n;
    if (typeof now === 'number' && typeof r.at === 'number' && now - r.at > 4000) continue;   // an old one found in a late answer: not worth showing
    tdEmoPlay(String(r.e || ''), false);
  }
}
window.tdEmoSend = function(i){
  var e = TD_EMO[i], v = _td.view; if (!e || !_td.seat || !v || !v.duelId || !_td.open) return;
  if (_td.emoBusy) return; _td.emoBusy = true; setTimeout(function(){ _td.emoBusy = false; }, 520);   // one every half second, as fast as the server takes them
  tdEmoPlay(e, true);
  try { if (navigator.vibrate) navigator.vibrate(8); } catch (x) {}
  post('/duel/react', { seat: _td.seat, emoji: e }).then(function(r){ if (r.status !== 'success' && r.code !== 'REACT_FAST' && r.code !== 'GONE' && r.message) tdToast(r.message); });
};
// one emoji on screen: the other player's above the tap circle (or high on the screen when there is no circle), mine as a small one rising from the picker
function tdEmoPlay(e, mine){
  var root = tdEl('tdRoot'); if (!root || !_td.open || !e) return;
  var layer = tdEl('tdEmoLayer'); if (!layer) { layer = document.createElement('div'); layer.id = 'tdEmoLayer'; layer.className = 'td-emol'; root.appendChild(layer); }
  var rr = root.getBoundingClientRect(), pw = tdEl('tdPadWrap'), top, k = TD_EMO_ANIM[TD_EMO.indexOf(e)] || 'pop';
  if (mine) { var bar = tdEl('tdEmo'); top = bar ? bar.getBoundingClientRect().top - rr.top - 4 : rr.height - 120; k = 'mine'; }
  else if (pw) top = pw.getBoundingClientRect().top - rr.top + 8;
  else top = rr.height * .3;
  var el = document.createElement('div'); el.className = 'td-ef ' + k; el.textContent = e;
  el.style.top = Math.max(60, top) + 'px'; el.style.setProperty('--dx', (mine ? 0 : Math.round(Math.random() * 90 - 45)) + 'px');
  layer.appendChild(el); while (layer.children.length > 5) layer.removeChild(layer.firstChild);
  setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, mine ? 1100 : 2100);
  if (!mine) { try { if (navigator.vibrate) navigator.vibrate(14); } catch (x) {} }
}

/* ---- the lose screen: the winner had a boost and I had none ---- */
function tdNudgeMaybe(v){
  v = v || {}; var c = _td.cfg || {}, list = c.boosts || [];
  if (v.result !== 'lose' || v.flag || !(Number(v.oppBoost) > 0) || (v.boost && Number(v.boost.level) > 0) || !list.length || _td.nudged === v.duelId) return;
  _td.nudged = v.duelId;
  setTimeout(function(){ if (_td.open && _td.phase === 'done' && _td.result && _td.result.duelId === v.duelId) tdNudgeShow(v, list, c); }, 1100);
}
function tdNudgeShow(v, list, c){
  var root = tdEl('tdRoot'); if (!root || tdEl('tdNudge')) return;
  var low = list.reduce(function(a, b){ return !a || Number(b.price) < Number(a.price) ? b : a; }, null), hrs = Number(c.boostHours) || 24, lv = Number(v.oppBoost);
  var el = document.createElement('div'); el.id = 'tdNudge'; el.className = 'td-nudge';
  el.innerHTML = '<div class="td-nudge-c" role="dialog" aria-label="Boost"><div class="td-nudge-ic">' + TD_ICON.bolt + '</div>'
    + '<h3>Your opponent had a +' + lv + ' boost</h3>'
    + '<p>Every tap of theirs counted ' + lv + ' times. Buy your boost now and increase your chances of winning.</p>'
    + (low ? '<div class="td-nudge-p">Boosts from <b>' + CUR + ' ' + tdMoney(low.price) + '</b> &middot; lasts ' + hrs + ' hours</div>' : '')
    + '<button type="button" class="td-cta" onclick="tdNudgeGo()">' + TD_ICON.bolt + '<span>Buy a boost</span></button>'
    + '<button type="button" class="td-btn alt" onclick="tdNudgeClose()">Not now</button></div>';
  root.appendChild(el); requestAnimationFrame(function(){ el.classList.add('on'); });
  try { if (navigator.vibrate) navigator.vibrate(20); } catch (x) {}
}
window.tdNudgeClose = function(){ var el = tdEl('tdNudge'); if (!el) return; el.classList.remove('on'); setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, 260); };
window.tdNudgeGo = function(){
  tdNudgeClose(); _td.seat = null; _td.phase = 'lobby'; tdRender();
  setTimeout(function(){ try { go('boosts'); } catch (x) {} }, 450);   // after the duel screen has closed and its history step has gone
};
function tdCountUp(el, to, sign, ms){
  if (!el || !to) return; var t0 = Date.now(), dur = ms || 900;
  (function step(){ var k = Math.min(1, (Date.now() - t0) / dur), e = ms ? 1 - Math.pow(1 - k, 1.6) : 1 - Math.pow(1 - k, 3); el.textContent = sign + tdMoney(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); })();
}
window.tdLobby = async function(){ _td.seat = null; _td.phase = 'lobby'; _td.taps = 0; await loadDuelConfig(true); tdRender(); };
window.tdAgain = async function(){
  var t = ((_td.cfg || {}).tiers || [])[_td.tier], bal = Number((S.acct || {}).walletBalance) || 0;
  await tdLobby(); if (t && bal + 0.5 >= t.stake) tdJoin();
};

