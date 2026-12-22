/* ====================== MATATU ======================
   Two members, the same entry fee. The server pairs them, deals 5 cards each and runs the game: it checks every move, keeps both hands and the stock (the other player's
   cards are never sent to this phone), plays a turn for a player who is too slow, and pays the whole pot to the winner. This screen only shows what the server says and sends
   the member's own moves (/duel/move). What happens on the table arrives as a live push; the phone also asks about 3 times a second as a back-up. */
var _td = { open: false, cfg: null, tier: 0, seat: null, phase: 'lobby', poll: null, polling: false, view: null, rcv: 0, lastNow: 0, evSeen: -1, inflight: false, lastSend: 0, stream: null, noStream: false,
  busy: false, toastT: null, cfgAt: 0, ignorePop: false, rulesOpen: false, balAt: 0, mvBusy: false, sheet: null, tmr: 0 };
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
  person: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.1"/><path d="M4 21c.5-4.5 4-7 8-7s7.5 2.5 8 7Z"/></svg>',
  cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="5.2" width="11.4" height="15.4" rx="2.4" transform="rotate(-9 8.9 12.9)"/><rect x="9.4" y="3.4" width="11.4" height="15.4" rx="2.4" transform="rotate(9 15.1 11.1)" fill="currentColor" fill-opacity=".16"/><path d="M15.6 8.2c-.9 1.6-2.4 2.4-2.4 3.7a1.3 1.3 0 0 0 2.4.7c0 .7-.2 1.2-.6 1.7h1.9c-.4-.5-.6-1-.6-1.7a1.3 1.3 0 0 0 2.4-.7c0-1.3-1.5-2.1-2.4-3.7Z" fill="currentColor" stroke="none"/></svg>'
};
// On Home only, while the owner has Matatu on. Sits just above the Lucky Wheel icon (and drops into its place when the wheel is off).
async function loadDuelConfig(force){
  if (!S.uid) return null;
  if (!force && _td.cfg && Date.now() - _td.cfgAt < 20000) { return _td.cfg; }
  var r = await getj('/duel/config');
  if (r.stale) return null;
  if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); tdCfgSave(); if (_td.tier >= (r.tiers || []).length) _td.tier = 0; }
  else if (!_td.cfg) _td.cfg = { enabled: false };
  return _td.cfg;
}
window.loadDuelConfig = loadDuelConfig;

/* ---------- the page ---------- */
function tdEnsure(){
  var el = tdEl('tdRoot'); if (el) return el;
  el = document.createElement('div'); el.id = 'tdRoot'; el.className = 'td-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Matatu');
  el.innerHTML = '<div class="td-bg"><i class="td-glow a"></i><i class="td-glow b"></i></div>'
    + '<header class="td-top"><button type="button" class="td-ib" id="tdBack" aria-label="Back" data-a="tdBack">' + TD_ICON.back + '</button>'
    + '<h2 class="td-title"><span class="td-title-ic">' + TD_ICON.cards + '</span>Matatu</h2>'
    + '<div class="td-wal" id="tdWal">' + TD_ICON.wallet + '<b id="tdBal">0</b></div></header>'
    + '<main class="td-main" id="tdMain"></main><div class="td-toast" id="tdToast" role="status"></div>'
    + '<button type="button" class="mt-quit" id="mtQuit" onclick="mtQuitAsk()" aria-label="Quit the game">' + '<span class="mt-qc">' + TD_ICON.flag + 'Quit</span></button>';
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
    connOk();   // anything the server sends is proof the line works
    if (m.t === 'hi') { w.ready = w.ever = true; _td.wsFails = 0; tdCloseStream(); return; }
    if ((m.t === 'view' || m.t === 'gone') && m.n && w.pend[m.n]) { var f = w.pend[m.n]; delete w.pend[m.n]; f(m); return; }
    if (m.t === 'view' || m.t === 'done' || m.t === 'react') tdPush(m);
  };
  ws.onclose = function(){
    if (_td.ws === w) _td.ws = null; w.ready = false;
    Object.keys(w.pend).forEach(function(k){ var f = w.pend[k]; delete w.pend[k]; f(null); });
    if (w.closing) return;
    if (!w.ever) { _td.wsFails = (_td.wsFails || 0) + 1; _td.wsRetryAt = Date.now() + 15000 * Math.min(4, _td.wsFails); }   // never got in (a network that refuses it): try again later, not every sync
    else _td.wsRetryAt = Date.now() + 300;
    if (_td.polling) { tdOpenStream(); tdKick(); }   // the live counts keep coming the old way meanwhile; and one plain HTTP sync goes out now, to find out whether the line itself is down
  };
  ws.onerror = function(){};
}
/* a socket that stopped answering (a phone that lost its signal keeps the socket open for minutes): close it, use HTTP, try the socket again a little later */
function tdWsDead(w){ if (_td.ws !== w) return; _td.ws = null; w.closing = true; w.ready = false; _td.wsRetryAt = Date.now() + 1500; try { w.s.close(); } catch (_) {} Object.keys(w.pend).forEach(function(k){ var f = w.pend[k]; delete w.pend[k]; f(null); }); }
function tdWsClose(){ var w = _td.ws; if (!w) return; w.closing = true; _td.ws = null; try { w.s.close(); } catch (_) {} }
function tdWsCall(body){
  var w = _td.ws; if (!w || !w.ready || w.s.readyState !== 1) return null;
  return new Promise(function(res){
    var id = ++w.k, to = setTimeout(function(){ if (w.pend[id]) { delete w.pend[id]; res(null); tdWsDead(w); } }, 1800);   // no answer in 1.8 s = a dead socket: drop it and use plain HTTP at once
    w.pend[id] = function(m){ clearTimeout(to); res(m); };
    try { w.s.send(JSON.stringify(Object.assign({ t: 'sync', n: id }, body))); } catch (_) { clearTimeout(to); delete w.pend[id]; res(null); }
  });
}
async function tdSyncVia(body){
  tdWsOpen();
  var p = tdWsCall(body);
  if (p) { var m = await p; if (m) { if (m.t === 'gone') return { status: 'error', code: 'GONE' }; delete m.t; delete m.n; return m; } }
  return post('/duel/sync', body, { timeout: 5000 });   // a sync is tiny: if it has no answer in 5 s the line is bad, and the next one starts at once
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
  var h = 0, s = String(tag || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  var ph = cls === 'me' ? (S.acct || {}).photo : (cls === 'opp' && _td.oppPh && _td.oppPh.id === (_td.view || {}).duelId) ? _td.oppPh.photo : '';
  return '<span class="td-av ' + (cls || '') + (ph ? ' ph' : '') + '" style="--h:' + h + '">' + (ph ? '<img alt="" src="' + esc(ph) + '">' : TD_ICON.person) + '</span>';
}
function tdLoadOppPhoto(){
  var v = _td.view || {}; if (!v.duelId || !v.seat || (_td.oppPh && _td.oppPh.id === v.duelId)) return;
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
  if (!_td.open) return; _td.open = false; tdStopPoll(); tdWsClose(); clearInterval(_td.tmr); _td.tmr = 0; connStop(); mtQuitClose(true);
  var el = tdEl('tdRoot'); if (el) el.classList.remove('show');
  document.body.classList.remove('td-open');
  if (!fromPop) { try { if (history.state && history.state.td) { _td.ignorePop = true; setTimeout(function(){ _td.ignorePop = false; }, 700); history.back(); } } catch (e) {} }
}
/* after signing in: look for a duel that is still running (the app was closed in the middle of one) and pick it up */
function tdBoot(){
  loadDuelConfig(true).then(function(c){
    if (c && c.enabled && c.active && c.active.seat && _td.phase === 'lobby') {
      _td.seat = c.active.seat; _td.tier = Math.max(0, (c.tiers || []).findIndex(function(t){ return t.stake === c.active.stake; }));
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
  if (p === 'playing') { mtQuitAsk(); return false; }   // Back during a live game opens the same Leave the game? sheet as the Quit button
  if (p === 'settling') { tdToast('Finish the game first'); return false; }
  return true;
}
function tdPop(){
  if (_td.ignorePop) { _td.ignorePop = false; return true; }
  if (_td.rulesOpen) { tdRules(false); try { history.pushState(history.state, ''); } catch (e) {} return true; }
  if (!_td.open) return false;
  if (_td.qsheet) { mtQuitClose(); try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }   // Back with the Leave sheet open = Stay
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  _td.phase = 'lobby'; _td.seat = null; tdHide(true); loadDuelConfig(true).then(function(){ var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); }); loadAccount(); return true;
}
function tdRules(open){
  tdEnsure(); var box = tdEl('tdRules'); if (!box) return;
  if (!open) { box.classList.remove('show'); _td.rulesOpen = false; return; }
  var c = _td.cfg || {}, R = c.rules || {}, fee = Number(c.feePct) || 0;
  box.innerHTML = '<div class="td-rules-card"><button type="button" class="td-x" data-a="tdRulesClose" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><h3>How Matatu works</h3><ol>'
    + '<li>Pick an entry fee and press Find player. The entry fee leaves your wallet as soon as you press it.</li>'
    + '<li>You play a real person who picked the same entry fee. Each of you is dealt 5 cards.</li>'
    + '<li>The goal is to be the first to play all the cards in your hand.</li>'
    + '<li>A card is valid when it has the same suit or the same number as the card on the table. With no valid card, pick one card from the stock: play it if it fits, or keep it and pass.</li>'
    + '<li>A <b>2</b> makes the next player pick 2 cards. They can stop it by playing a 2 of their own.</li>'
    + '<li>An <b>8</b> or a <b>Jack</b> lets you play again.</li>'
    + '<li>An <b>Ace</b> lets you ask for a suit. Your opponent must play that suit, or pick a card.</li>'
    + '<li>The card at the bottom of the stock shows the cutter suit. The <b>7 of that suit</b> cuts the game, if your cards add up to less than ' + (R.cutLimit || 25) + '. Then the lower total wins. Ace is 1, Jack 11, Queen 12, King 13, the rest are their number.</li>'
    + '<li>Your last card cannot be a 2, 8, Jack or Ace.</li>'
    + '<li>You have ' + (R.turnSecs || 20) + ' seconds for each turn. ' + ((R.maxTimeouts || 1) <= 1 ? 'If the time runs out on your turn, you lose the game.' : 'If you are too slow, a card is played for you. Miss ' + R.maxTimeouts + ' turns in a row and you lose.') + '</li>'
    + '<li>A game that goes past ' + (R.maxMinutes || 10) + ' minutes or ' + (R.maxTurns || 60) + ' turns ends, and the lower card total wins.</li>'
    + '<li>The winner takes the whole pot' + (fee > 0 ? ', less ' + fee + '%' : '') + '. If nobody is found, the game is cancelled or the totals are equal, both entry fees go back.</li>'
    + '<li>The deck is shuffled by the server before anyone sees it. Its fingerprint is shown during the game and its secret is shown after, so you can see it was not changed.</li></ol>'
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
    if (_td.tier >= c.tiers.length) _td.tier = 0;
  } catch (_) {}
}
function tdRender(){
  var ph = _td.phase;
  if (ph === 'lobby') { clearInterval(_td.tmr); if (_td.open) { _td.open = true; tdHide(false); } var box = tdEl('tdLobbyBox'); if (box && cur().name === 'home') tdRenderLobby(box); return; }
  tdShow(); var main = tdEl('tdMain'); if (!main) return;
  tdEl('tdRoot').dataset.phase = ph;
  if (ph === 'playing' || ph === 'settling') connStart(); else connStop();
  var wal = tdEl('tdWal'); if (wal) wal.style.visibility = (ph === 'playing') ? 'hidden' : '';
  if (ph === 'searching') tdRenderSearching(main);
  else if (ph === 'playing' || ph === 'settling') { tdLoadOppPhoto(); tdRenderTable(main); tdPaintTable(_td.view, true); }
  else if (ph === 'done') { clearInterval(_td.tmr); tdRenderResult(main); }
}

/* ---- lobby ---- */
/* Live games: games being played now and the latest finished ones, refreshed every 2 seconds while it is on screen */
function tdLiveHtml(){
  var d = _td.live; if (!d) return '<div class="td-empty">Loading the live games...</div>';
  var rows = (d.live || []).map(function(x){
    return '<div class="td-h live"><span class="td-hc">LIVE</span><div><b>' + esc(x.a.tag) + ' ' + x.left[0] + ' : ' + x.left[1] + ' ' + esc(x.b.tag) + '</b><small>Entry fee ' + tdMoney(x.stake) + ' - cards left - turn ' + x.turns + '</small></div><em>Earn ' + tdMoney(x.earn) + '</em></div>';
  }).join('');
  var done = (d.recent || []).map(function(x){
    return '<div class="td-h ' + (x.draw ? 'd' : 'w') + '"><span class="td-hc">' + (x.draw ? 'DRAW' : 'WON') + '</span><div><b>' + esc(x.winner) + (x.draw ? ' and ' : ' beat ') + esc(x.loser) + '</b><small>Entry fee ' + tdMoney(x.stake) + (x.why === 'abandoned' ? ' - connection lost' : x.draw ? ' - draw' : x.why === 'quit' ? ' - quit' : x.why === 'disconnected' ? ' - disconnected' : '') + '</small></div><em>' + (x.draw ? '0' : '+' + tdMoney(x.earned)) + '</em></div>';
  }).join('');
  if (!rows && !done) return '<div class="td-empty">No games yet. Be the first to play.</div>';
  return rows + (rows && done ? '<div class="td-sep">Finished</div>' : '') + done;
}
function tdLiveLoad(){ getj('/duel/live').then(function(r){ if (r.status !== 'success') return; _td.live = r; var l = tdEl('tdHomeList'); if (l && _td.homeTab !== 'my') l.innerHTML = tdLiveHtml(); }); }
function tdLiveStart(){
  if (_td.homeTab !== 'my') tdLiveLoad();
  if (_td.liveT) return;
  _td.liveT = setInterval(function(){
    if (document.hidden) return;
    if (!tdEl('tdHomeList')) { clearInterval(_td.liveT); _td.liveT = 0; return; }
    if (_td.homeTab === 'my' || _td.phase !== 'lobby') return;
    tdLiveLoad();
  }, 2000);
}
window.tdHomeTab = function(t){ _td.homeTab = t; var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); };
function tdRenderLobby(main){
  mtPreload();
  var c = _td.cfg || {}, tiers = c.tiers || [], bal = Number((S.acct || {}).walletBalance) || 0, t = tiers[_td.tier] || tiers[0] || { stake: 0, win: 0 }, R = c.rules || {};
  var online = Number(c.online) || 0, fee = Number(c.feePct) || 0;
  var stakes = tiers.map(function(x, i){
    var can = bal + 0.5 >= x.stake;
    return '<button type="button" class="td-stake' + (i === _td.tier ? ' on' : '') + (can ? '' : ' no') + '" onclick="tdPickTier(' + i + ')"><b>' + tdMoney(x.stake) + '</b><small>Earn ' + tdMoney(x.win) + '</small>' + (can ? '' : '<i class="td-lk">' + TD_ICON.lock + '</i>') + '</button>';
  }).join('');
  var hist = (c.history || []).slice(0, 6).map(function(h){
    var cls = h.result === 'win' ? 'w' : h.result === 'lose' ? 'l' : 'd', word = h.result === 'win' ? 'WIN' : h.result === 'lose' ? 'LOSS' : 'DRAW';
    var amt = h.result === 'draw' ? '0' : (h.net > 0 ? '+' : '-') + tdMoney(Math.abs(h.net));
    return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You vs ' + esc(h.tag || 'Player') + '</b><small>' + mtHistNote(h) + '</small></div><em>' + amt + '</em></div>';
  }).join('');
  var can = bal + 0.5 >= t.stake;
  main.innerHTML = '<div class="td-lobby"><section class="td-hero"><div class="mt-duo"><span class="mt-rig"><span class="mt-dc l"><span class="mt-fl">' + mtCard('AS', 'demo', 'tabindex="-1" disabled') + '<i class="mt-c back mt-bk" aria-hidden="true"><u></u></i></span></span><span class="mt-dc r"><span class="mt-fl">' + mtCard('KH', 'demo', 'tabindex="-1" disabled') + '<i class="mt-c back mt-bk" aria-hidden="true"><u></u></i></span></span></span></div>'
    + '<h3>Empty your hand first.</h3><p>Face a real player. The first to play all the cards takes the whole pot.</p>'
    + '<div class="td-online"><i></i>' + (online > 0 ? '<b>' + online + '</b> ' + (online === 1 ? 'player in the arena' : 'players in the arena') : 'Be the first in the arena') + '</div></section>'
    + '<h4 class="td-h4">Choose your entry fee</h4><div class="td-stakes">' + stakes + '</div>'
    + '<div class="td-sum"><div><small>Your entry fee</small><b>' + CUR + ' ' + tdMoney(t.stake) + '</b></div><div><small>Winner takes</small><b class="g">' + CUR + ' ' + tdMoney(t.win) + '</b></div><div><small>' + (fee > 0 ? 'Fee' : 'Each turn') + '</small><b>' + (fee > 0 ? fee + '%' : (R.turnSecs || 20) + ' sec') + '</b></div></div>'
    + '<button type="button" class="td-cta" id="tdGo" onclick="tdJoin()">' + (can ? TD_ICON.cards + '<span>Find player</span>' : '<span>Not enough balance - Add funds</span>') + '</button>'
    + '<div class="td-tabs2"><button type="button" class="' + (_td.homeTab !== 'my' ? 'on' : '') + '" onclick="tdHomeTab(\'live\')">Live Games</button><button type="button" class="' + (_td.homeTab === 'my' ? 'on' : '') + '" onclick="tdHomeTab(\'my\')">My Games</button></div>'
    + '<div class="td-hist" id="tdHomeList">' + (_td.homeTab === 'my' ? (hist || '<div class="td-empty">No games yet. Your first one is waiting.</div>') : tdLiveHtml()) + '</div></div>';
  tdLiveStart();
}
window.tdPickTier = function(i){ var ch = _td.tier !== i; _td.tier = i; tdRenderLobby(tdEl('tdLobbyBox')); if (ch) { try { sndPlay('sel'); } catch (e) {} tdPopEl('.td-stake', i); } };
/* the card you just picked pops and sends out a ring once (the lobby is repainted on every pick, so it is added after the paint) */
function tdPopEl(sel, i){ var el = document.querySelectorAll(sel)[i]; if (!el) return; el.classList.add('pop'); setTimeout(function(){ try { el.classList.remove('pop'); } catch (e) {} }, 700); }

/* ---- join / cancel ---- */
window.tdJoin = async function(){
  try { sndPlay('trade'); } catch (e) {}
  var c = _td.cfg; if (!c || _td.busy) return;
  var t = (c.tiers || [])[_td.tier]; if (!t) return;
  var bal = Number((S.acct || {}).walletBalance) || 0;
  if (bal + 0.5 < t.stake) { go('deposit'); return; }
  _td.busy = true; var gob = tdEl('tdGo'); if (gob) gob.disabled = true;
  // the searching screen opens at once; the server's answer fills it in (and puts the lobby back if it said no)
  _td.pend = true; _td.cancelAsk = false;
  _td.view = { phase: 'searching', stake: t.stake, searchLeft: ((c.rules || {}).searchSecs || 30) * 1000, searchTotal: ((c.rules || {}).searchSecs || 30) * 1000, online: 1 };
  _td.phase = 'searching'; tdRender(); tdPaintSearch(_td.view);
  var cb = tdEl('tdCancelBtn'); if (cb) cb.classList.add('wait');
  var r = await post('/duel/join', { tier: _td.tier, v: c.v });
  _td.busy = false; _td.pend = false; if (gob) gob.disabled = false;
  if (r.stale || r.status !== 'success') {
    if (!(r.status !== 'success' && r.code === 'ACTIVE' && r.seat)) { _td.phase = 'lobby'; _td.view = null; _td.cancelAsk = false; tdRender(); }
  }
  if (r.stale) return;
  if (r.status !== 'success') {
    if (r.code === 'STALE') { await loadDuelConfig(true); tdToast(r.message || 'Entry fees were updated'); tdRender(); return; }
    if (r.code === 'ACTIVE' && r.seat) { _td.seat = r.seat; tdStartPoll(); return; }
    if (r.code === 'NEEDS_DEPOSIT') { tdToast(r.message || 'Make your first deposit to play'); setTimeout(function(){ go('deposit'); }, 700); return; }
    if (r.code === 'FUNDS') { tdToast(r.message || 'Not enough balance'); try { await refreshAccountQuiet(); } catch (_) {} tdRender(); return; }
    tdToast(r.message || 'Could not start the game'); return;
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

/* ---- the live loop: pushes from the server (WebSocket, or the line stream) paint the table at once; asking about 3 times a second is the back-up ---- */
function tdStopPoll(){ clearTimeout(_td.poll); _td.poll = null; _td.polling = false; tdCloseStream(); }
function tdStartPoll(){ tdStopPoll(); _td.lastNow = 0; _td.polling = true; tdSyncOnce(); }
function tdEvery(){ var p = _td.phase; return p === 'playing' ? 350 : p === 'settling' ? 250 : p === 'searching' ? 700 : 450; }
function tdKick(){ if (!_td.polling || !_td.seat || _td.inflight) return; clearTimeout(_td.poll); tdSyncOnce(); }
function tdOpenStream(){
  if (_td.ws && _td.ws.ready) return;   // the WebSocket carries the pushes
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
  if (m.t === 'view') { if (m.seat && m.seat === _td.seat) { delete m.t; tdApply(m, Date.now()); } return; }
  if (m.t === 'done') tdKick();
}
async function tdSyncOnce(){
  if (!_td.polling || !_td.seat || _td.inflight) return;
  _td.inflight = true; _td.lastSend = Date.now();
  var r; try { r = await tdSyncVia({ seat: _td.seat }); } catch (_) { r = null; }
  _td.inflight = false;
  if (!_td.polling) return;
  if (r && r.stale) return;
  if (!r || (r.status !== 'success' && r.code !== 'GONE')) { if (r && r._s > 0 && r._s < 500) connOk(); _td.poll = setTimeout(tdSyncOnce, 900); return; }   // an answer with an error (not 5xx) still means the line works
  connOk();
  if (r.code === 'GONE') { tdGone(); return; }
  tdApply(r, Date.now());
  if (_td.polling) { clearTimeout(_td.poll); _td.poll = setTimeout(tdSyncOnce, tdEvery()); }
}
// The server restarted, or the game is long gone: whatever was staked came back (or the result is in the history).
async function tdGone(){
  tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; await refreshAccountQuiet(); await loadDuelConfig(true); tdRender(); tdToast('That game ended. Your balance is up to date.');
}
function tdApply(v, got){
  connOk();   // any picture of the game from the server counts as contact, even a late one
  // an older answer (a slow request that arrived after a push) never replaces a newer picture
  if (typeof v.serverNow === 'number') { if (v.serverNow < (_td.lastNow || 0)) return; _td.lastNow = v.serverNow; }
  var prev = _td.phase;
  _td.view = v; _td.rcv = got;
  tdEmoSync(v);
  var ph = v.phase;
  if (ph === 'searching') { _td.phase = 'searching'; if (prev !== 'searching') tdRender(); tdPaintSearch(v); return; }
  if (ph === 'cancelled') {
    tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; tdSetBal(v.walletBalance); tdRender();
    refreshAccountQuiet().then(function(){ return loadDuelConfig(true); }).then(function(){ if (_td.phase === 'lobby') tdRender(); });
    tdToast(v.reason === 'nobody' ? 'No player found. Your entry fee is back in your wallet.' : 'Search cancelled. Your entry fee is back.'); return;
  }
  if (ph === 'gone') { tdGone(); return; }
  if (ph === 'playing' || ph === 'settling') {
    tdOpenStream();
    var was = prev === 'playing' || prev === 'settling';
    _td.phase = ph;
    if (!was || !tdEl('mtTable')) tdRender();
    else { var rt = tdEl('tdRoot'); if (rt) rt.dataset.phase = ph; tdPaintTable(v, false); }
    return;
  }
  if (ph === 'done') {
    var again = prev === 'done' && _td.result && _td.result.duelId === v.duelId;
    _td.phase = 'done'; tdStopPoll(); clearInterval(_td.tmr); mtQuitClose(true); connStop(); _td.result = v; tdSetBal(v.walletBalance);
    if (!again) tdRender();
    refreshAccountQuiet().then(function(){ var el = document.querySelector('.td-newbal b'); if (el) el.textContent = CUR + ' ' + tdMoney((S.acct || {}).walletBalance); });
  }
}

/* ---- searching ---- */
function tdRenderSearching(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-find"><div class="td-radar"><i></i><i></i><i></i><span class="td-me">' + TD_ICON.cards + '</span></div>'
    + '<h3>Finding a player</h3><p id="tdFindSub">Waiting for a player with the same entry fee.</p>'
    + '<div class="td-chips"><span><small>Entry fee</small><b>' + CUR + ' ' + tdMoney(v.stake) + '</b></span><span><small>Winner takes</small><b>' + CUR + ' ' + tdMoney((v.stake || 0) * 2) + '</b></span></div>'
    + '<div class="td-bar"><i id="tdFindBar"></i></div><div class="td-find-t"><span id="tdFindT">30</span> s left to find a player</div>'
    + '<div class="td-online"><i></i><b id="tdFindOn">0</b> <span id="tdFindOnW">players in the arena</span></div>'
    + '<button type="button" class="td-btn alt" id="tdCancelBtn" onclick="tdCancel()">Cancel and take my entry fee back</button></div>';
}
function tdPaintSearch(v){
  var t = tdEl('tdFindT'); if (!t) return;
  t.textContent = Math.ceil((v.searchLeft || 0) / 1000);
  var b = tdEl('tdFindBar'); if (b) b.style.width = Math.max(0, Math.min(100, 100 * (v.searchLeft || 0) / (v.searchTotal || 30000))) + '%';
  var sub = tdEl('tdFindSub'); if (sub) sub.textContent = (v.others > 0 && !(v.same > 0)) ? 'Players are waiting, but for a different entry fee. Pick the same entry fee as them to be matched.' : 'Waiting for a player with the same entry fee.';
  var o = tdEl('tdFindOn'); if (o) o.textContent = String(v.online || 1); var ow = tdEl('tdFindOnW'); if (ow) ow.textContent = (v.online || 1) === 1 ? 'player in the arena' : 'players in the arena';
}

/* ---- cards: SVG suits (no emoji), a face drawn in HTML ---- */
var MT_SUIT = { S: 'M12 2C9 6.5 4 9.5 4 14a4.2 4.2 0 0 0 7 3.1c-.1 1.8-.7 3.2-1.8 4.9h5.6c-1.1-1.7-1.7-3.1-1.8-4.9A4.2 4.2 0 0 0 20 14c0-4.5-5-7.5-8-12Z',
  H: 'M12 21C5 15.5 3 12 3 8.7A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 9 2.1C21 12 19 15.5 12 21Z', D: 'M12 2 20 12 12 22 4 12Z',
  C: 'M12 2a4.2 4.2 0 0 0-3.6 6.3A4.2 4.2 0 1 0 10.2 15c-.1 2-.7 4-1.7 6h7c-1-2-1.6-4-1.7-6A4.2 4.2 0 1 0 15.6 8.3 4.2 4.2 0 0 0 12 2Z' };
var MT_NAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' }, MT_ORDER = { S: 0, H: 1, C: 2, D: 3 }, MT_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
function mtSuit(s, cls){ return '<svg class="mt-s ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + MT_SUIT[s] + '"/></svg>'; }
function mtRank(c){ return c.slice(0, -1); }
function mtSuitOf(c){ return c.slice(-1); }
function mtRed(s){ return s === 'H' || s === 'D'; }
/* The faces are the standard English-pattern deck (Byron Knoll's public-domain set), drawn once into /cards/<rank><suit>.webp. */
function mtCard(c, cls, extra){
  var r = mtRank(c), s = mtSuitOf(c);
  return '<button type="button" class="mt-c ' + (mtRed(s) ? 'red ' : '') + (cls || '') + '" data-c="' + c + '" ' + (extra || '') + ' aria-label="' + r + ' of ' + MT_NAME[s] + '"><img class="mt-img" src="/cards/' + c + '.webp" alt="" draggable="false" decoding="async"></button>';
}
var MT_ALL = (function(){ var o = []; ['S','H','D','C'].forEach(function(s){ MT_RANKS.forEach(function(r){ o.push(r + s); }); }); return o; })();
function mtPreload(){
  if (window._mtPre) return; window._mtPre = true;
  var i = 0, go = function(){ for (var k = 0; k < 4 && i < MT_ALL.length; k++, i++) { var im = new Image(); im.decoding = 'async'; im.src = '/cards/' + MT_ALL[i] + '.webp'; } if (i < MT_ALL.length) setTimeout(go, 160); };
  (window.requestIdleCallback || function(f){ setTimeout(f, 900); })(go);
}
function mtBack(cls){ return '<i class="mt-c back ' + (cls || '') + '"><u></u></i>'; }
function mtSort(list){ return list.slice().sort(function(a, b){ return (MT_ORDER[mtSuitOf(a)] - MT_ORDER[mtSuitOf(b)]) || (MT_RANKS.indexOf(mtRank(a)) - MT_RANKS.indexOf(mtRank(b))); }); }
function mtLeftMs(v){ return Math.max(0, (Number(v.turnLeft) || 0) - (Date.now() - (_td.rcv || Date.now()))); }

/* ---- sounds: five short sounds in the order of the game. My own move plays right at the tap; the other player's moves play from the server events, one after the other so they never pile up. ---- */
var MT_SFX_MS = { mt_play: 300, mt_draw: 330, mt_ask: 200 };
function mtSfx(name, vol){ try { sndPlay(name, vol); } catch (_) {} }
function mtSfxQueue(list){
  var at = 0; list.forEach(function(n){ setTimeout(function(){ mtSfx(n, n === 'mt_ask' ? .55 : n === 'mt_draw' ? .8 : .95); }, at); at += MT_SFX_MS[n] || 250; });
}
/* ---- the table (one screen, painted in zones; events from the server animate the change) ---- */
function tdRenderTable(main){
  main.innerHTML = '<div class="mt-table" id="mtTable"><div class="mt-bar" id="mtBar"></div><div class="mt-opp" id="mtOpp"></div>'
    + '<div class="mt-mid" id="tdPadWrap"><div class="mt-note" id="mtNote"></div><div class="mt-row" id="mtMid"></div><div class="mt-weak" id="mtWeak" role="status" aria-live="polite"><i></i><span id="mtWeakT"></span></div></div>'
    + '<div class="mt-me" id="mtMe"></div><div class="mt-acts" id="mtActs"></div>' + tdEmoRow() + '</div>';
  _td.evSeen = -1;
  clearInterval(_td.tmr); _td.tmr = setInterval(mtTick, 100);
}
function mtTick(){
  var v = _td.view; if (!v || !tdEl('mtBar')) { clearInterval(_td.tmr); return; }
  var ring = tdEl('mtRing'), t = tdEl('mtSecs'); if (!ring || !t) return;
  if (v.dealIn > 0 && Date.now() - (_td.rcv || 0) < v.dealIn) { t.textContent = '...'; ring.style.setProperty('--p', 0); return; }
  var left = Math.max(0, mtLeftMs(v) - Math.max(0, v.dealIn - (Date.now() - (_td.rcv || 0)))), total = v.turnMs || 20000;
  t.textContent = String(Math.ceil(left / 1000)); ring.style.setProperty('--p', Math.max(0, Math.min(1, left / total)));
  ring.classList.toggle('low', left < 5000 && v.yourTurn);
}
/* ---- the deal: when each card leaves the stock, how long it flies, when the start card is turned up (all scaled down if the phone joins late) ---- */
function mtDealPlan(total){
  var K = Math.max(.12, Math.min(1, (total || 3000) / 3000)), step = 165 * K, fly = 400 * K;
  return { K: K, step: step, fly: fly, turnUp: Math.round(9 * step + fly + 130 * K) };
}
function mtDealRun(D){
  var mid = tdEl('mtMid'), stock = mid && mid.querySelector('.mt-stock'), mine = [].slice.call(tdEl('mtMe').querySelectorAll('.mt-hand .mt-c')), opp = [].slice.call(tdEl('mtOpp').querySelectorAll('.mt-fan .mt-c'));
  if (!stock || !stock.animate) return;
  var P = mtDealPlan(D.total), sr = stock.getBoundingClientRect(), sx = sr.left + sr.width / 2, sy = sr.top + sr.height / 2;
  var count = stock.querySelector('b'), left = count ? +count.textContent : 0, n = 0;
  var seq = []; for (var i = 0; i < 5; i++) { if (mine[i]) seq.push([mine[i], 1]); if (opp[i]) seq.push([opp[i], 0]); }
  seq.forEach(function(it, k){
    var el = it[0], r = el.getBoundingClientRect(), dx = sx - (r.left + r.width / 2), dy = sy - (r.top + r.height / 2), to = getComputedStyle(el).transform, delay = Math.round(k * P.step);
    var rot = it[1] ? -14 : 14;
    try { el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + rot + 'deg) scale(.86)', opacity: 0 }, { opacity: 1, offset: .12 }, { transform: to === 'none' ? 'none' : to, opacity: 1 }], { duration: Math.round(P.fly), delay: delay, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'backwards' }); } catch (_) {}
    setTimeout(function(){
      if (!tdEl('mtTable')) return;
      var b = tdEl('mtMid') && tdEl('mtMid').querySelector('.mt-stock b'); if (b) b.textContent = String(Math.max(0, left - (++n)));
      mtSfx('mt_draw', .5);
    }, delay);
  });
  setTimeout(function(){ var b = tdEl('mtMid') && tdEl('mtMid').querySelector('.mt-stock b'); if (b && tdEl('mtTable')) b.textContent = String(Math.max(0, left - 11)); mtSfx('mt_play', .7); }, P.turnUp);
}
function tdPaintTable(v, first){
  if (!tdEl('mtTable')) return;
  // THE DEAL: for the first seconds of a game the cards are served one by one from the stock (me, them, me, them...), then the start card is turned up.
  // The animation runs once, so the next syncs must not repaint the zones while it is playing (a repaint would snap every card into place).
  var D = null;
  if (v.phase === 'playing' && v.dealIn > 0 && !!tdEl('mtMe')) {
    var dr = _td.dealRun;
    if (!dr || dr.id !== v.duelId) D = _td.dealRun = { id: v.duelId, end: Date.now() + v.dealIn, total: v.dealIn };
    else if (Date.now() < dr.end - 40 && tdEl('mtMe').firstChild) { connView(v); return; }
  }
  var g = v.g, over = v.phase === 'settling', mine = mtSort(g.mine), can = g.can || {}, my = !!v.yourTurn && !over;
  // events not seen yet (what the other player just did, what I just did)
  var ev = [], hi = _td.evSeen;
  (v.evs || []).forEach(function(x){ if (x.n > _td.evSeen) { ev = ev.concat(x.ev.map(function(e){ return Object.assign({ n: x.n }, e); })); hi = Math.max(hi, x.n); } });
  var quiet = first || _td.evSeen < 0; _td.evSeen = hi; if (quiet) ev = [];
  var newMine = {}; ev.forEach(function(e){ if (e.t === 'draw' && e.seat === v.me && e.cards) e.cards.forEach(function(c){ newMine[c] = 1; }); });
  var oppPlay = ev.some(function(e){ return e.t === 'play' && e.seat !== v.me; }), myPlay = ev.some(function(e){ return e.t === 'play' && e.seat === v.me; });
  var oppDrew = ev.reduce(function(n, e){ return n + (e.t === 'draw' && e.seat !== v.me ? (e.n || 0) : 0); }, 0);
  // top bar: my total, whose turn, the timer, the pot
  var turnTxt = over ? 'Counting' : v.dealIn > 0 ? 'Dealing' : my ? 'Your turn' : 'Their turn';
  tdEl('mtBar').innerHTML = '<div class="mt-tot"><small>Your cards</small><b>' + g.mySum + '</b></div>'
    + '<div class="mt-turn' + (my ? ' me' : '') + '"><div class="mt-ring" id="mtRing"><span id="mtSecs"></span></div><em>' + turnTxt + '</em></div>'
    + '<div class="mt-pot"><small>Pot</small><b>' + tdMoney(v.pot) + '</b></div>';
  tdEl('mtOpp').innerHTML = tdAvatar((v.opp || {}).tag, 'opp') + '<div class="mt-ot"><b>' + esc((v.opp || {}).tag || 'Player') + '</b><small>' + (v.oppAway ? 'Connection lost' : g.oppCount + (g.oppCount === 1 ? ' card' : ' cards')) + '</small></div>'
    + '<div class="mt-fan' + (oppDrew ? ' got' : '') + '">' + Array.apply(null, Array(Math.min(g.oppCount, 12))).map(function(_, i){ return mtBack('f' + (i === Math.min(g.oppCount, 12) - 1 && oppDrew ? ' in' : '')); }).join('') + '</div>';
  // the middle: the stock, the table, the cutter suit
  var stockCls = (can.draw && my ? ' go' : '') + (g.pending && my ? ' pen' : '');
  var top = g.top, prev = g.prev;
  var tuMs = D ? mtDealPlan(D.total).turnUp : 0;
  tdEl('mtMid').innerHTML = '<button type="button" class="mt-stock' + stockCls + '" data-a="mtDraw" aria-label="Pick a card">' + mtBack('s2') + mtBack('s1') + mtBack('s0') + '<b>' + (D ? g.stockCount + 11 : g.stockCount) + '</b></button>'
    + '<div class="mt-pile' + (D ? ' dealing' : '') + '" role="button" tabindex="0" data-a="mtPass" aria-label="The table"' + (D ? ' style="--tu:' + tuMs + 'ms"' : '') + '>' + (prev ? mtCard(prev, 'under', 'tabindex="-1" disabled') : '') + mtCard(top, 'top' + (D ? ' turnup' : '') + (oppPlay ? ' from-opp' : '') + (myPlay ? ' from-me' : ''), 'tabindex="-1" disabled') + '</div>'
    + '<div class="mt-cut"><span class="' + (mtRed(g.cutSuit) ? 'red' : '') + '">' + mtSuit(g.cutSuit) + '</span><small>Cutter suit</small></div>';
  // the note under the middle: what is going on
  var note = '';
  if (over) note = g.reason === 'cut' ? 'The game was cut. Counting the cards...' : 'Counting the cards...';
  else if (g.pending) note = my ? 'Pick ' + g.pending + ' cards, or play a 2 to stop it' : 'They must pick ' + g.pending + ' cards, or answer with a 2';
  else if (g.ask) note = (my ? 'Play ' : 'They must play ') + MT_NAME[g.ask] + ' ' + mtSuit(g.ask, 'mt-ni');
  else if (g.string && my) note = 'Play again';
  else if (!my && !over && v.dealIn <= 0) note = 'Waiting for ' + esc((v.opp || {}).tag || 'the other player') + '...';
  tdEl('mtNote').innerHTML = note;
  tdEl('mtNote').className = 'mt-note' + (g.pending ? ' warn' : '');
  // my hand
  var W = (tdEl('tdMain') || {}).clientWidth || 360, n = mine.length, cw = 58, step = n <= 1 ? 0 : Math.min(cw + 6, Math.max(22, (W - 28 - cw) / (n - 1)));
  var playable = {}; (can.play || []).forEach(function(c){ playable[c] = 1; });
  tdEl('mtMe').innerHTML = '<div class="mt-hand' + (n > 8 ? ' wide' : '') + '" style="--st:' + (step - cw) + 'px;--n:' + n + '">' + mine.map(function(c, i){
    var cls = (playable[c] && my ? 'ok ' : my && !over ? 'dim ' : '') + (newMine[c] ? 'new ' : '');
    return mtCard(c, cls, 'style="--i:' + i + '" data-a="mtPlay"');
  }).join('') + '</div>';
  // buttons
  var acts = '';
  if (my && !over) {
    if (can.cut) acts += '<button type="button" class="mt-btn cut" data-a="mtCut">Cut (' + g.mySum + ' in hand)</button>';
    if (can.draw && g.pending) acts += '<button type="button" class="mt-btn go" data-a="mtDraw">Pick ' + g.pending + '</button>';   // the stock is the plain "pick a card" button; only a penalty gets a labelled one
    if (can.pass) acts += '<button type="button" class="mt-btn" data-a="mtPass">Keep it and pass</button>';
  } else acts = '<span class="mt-hint">' + (over ? '' : v.dealIn > 0 ? 'Dealing the cards...' : 'Their turn') + '</span>';
  tdEl('mtActs').innerHTML = acts;
  if (D) mtDealRun(D);
  // what just happened, in words
  ev.forEach(function(e){
    if (e.t === 'silenced') tdToast(e.seat === v.me ? 'You stopped the 2' : 'They stopped the 2');
    else if (e.t === 'ask') tdToast((e.seat === v.me ? 'You asked' : 'They asked') + ' for ' + MT_NAME[e.suit]);
    else if (e.t === 'timeout') tdToast(e.seat === v.me ? 'Too slow: a card was played for you' : 'They were too slow');
    else if (e.t === 'draw' && e.seat === v.me && g.pending === 0 && e.n >= 2) tdToast('You picked ' + e.n + ' cards');
    else if (e.t === 'cut') tdToast((e.seat === v.me ? 'You' : 'They') + ' cut the game');
  });
  var sfx = [], prevTimeout = false;
  ev.forEach(function(e){
    if (e.t === 'timeout') { prevTimeout = e.seat === v.me; return; }
    if (e.t === 'play') { if (e.seat !== v.me || prevTimeout) sfx.push('mt_play'); }
    else if (e.t === 'draw') { if (e.seat !== v.me) for (var k = 0; k < Math.min(3, Math.max(1, e.n || 1)); k++) sfx.push('mt_draw'); }
    else if (e.t === 'ask') { if (e.seat !== v.me) sfx.push('mt_ask'); }
    prevTimeout = false;
  });
  if (sfx.length) mtSfxQueue(sfx);
  if (my && ev.length && !first) { try { if (navigator.vibrate) navigator.vibrate(18); } catch (_) {} }
  mtTick();
  connView(v);
}
/* ---- what the member does ---- */
async function mtSend(m){
  if (_td.mvBusy || !_td.seat) return; var v = _td.view; if (!v || v.phase !== 'playing') return;
  _td.mvBusy = true; setTimeout(function(){ _td.mvBusy = false; }, 120);
  var r = await post('/duel/move', { seat: _td.seat, m: m });
  _td.mvBusy = false;
  if (r.status === 'success') { tdApply(r, Date.now()); return; }
  if (r.code === 'GONE') { tdGone(); return; }
  if (r.code === 'DEALING') { tdToast('The cards are being dealt'); return; }
  if (r.code === 'OVER') { tdKick(); return; }
  tdToast(r.message || 'That did not work'); tdKick();
}
function mtBlock(){ var v = _td.view; return !v || v.phase !== 'playing' || !v.yourTurn || (_td.sheet ? true : false); }
window.mtPlay = function(el){
  var v = _td.view, c = el.dataset.c; if (!v || v.phase !== 'playing') return;
  if (!v.yourTurn) { tdToast(v.dealIn > 0 ? 'The cards are being dealt' : 'Wait for your turn'); return; }
  var can = v.g.can || {};
  if ((can.play || []).indexOf(c) < 0) {
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); mtSfx('mt_no', .7);
    tdToast(v.g.pending ? 'Play a 2, or pick the cards' : v.g.ask ? 'Play ' + MT_NAME[v.g.ask] : v.g.drawn ? 'Play the card you picked, or pass' : 'That card does not match');
    return;
  }
  if (mtRank(c) === 'A') { mtSuitSheet(c); return; }
  mtSfx('mt_play', .95);
  mtSend({ t: 'play', c: c });
};
window.mtDraw = function(){ var v = _td.view; if (!v || v.phase !== 'playing') return; if (!v.yourTurn) { tdToast('Wait for your turn'); return; } if (!(v.g.can || {}).draw) { tdToast('You have a card to play'); mtSfx('mt_no', .7); return; } mtSfxQueue(v.g.pending > 1 ? ['mt_draw', 'mt_draw'] : ['mt_draw']); mtSend({ t: 'draw' }); };
window.mtPass = function(){ var v = _td.view; if (!v || v.phase !== 'playing' || !v.yourTurn) return; if ((v.g.can || {}).pass) mtSend({ t: 'pass' }); };
window.mtCut = function(){ var v = _td.view; if (!v || !v.yourTurn || !(v.g.can || {}).cut) return; dialog({ title: 'Cut the game?', text: 'Your cards add up to ' + v.g.mySum + '. The lower total wins the pot. If your opponent has less, you lose.', ok: 'Cut', onOk: function(){ mtSend({ t: 'cut' }); } }); };
function mtSuitSheet(card){
  var root = tdEl('tdRoot'); if (!root || tdEl('mtSheet')) return; _td.sheet = card;
  var el = document.createElement('div'); el.id = 'mtSheet'; el.className = 'mt-sheet';
  el.innerHTML = '<div class="mt-sheet-c"><h3>Ask for a suit</h3><p>Your opponent must play this suit or pick a card</p><div class="mt-suits">' + ['S', 'H', 'D', 'C'].map(function(s){ return '<button type="button" class="' + (mtRed(s) ? 'red' : '') + '" data-a="mtAsk" data-s="' + s + '">' + mtSuit(s) + '<span>' + MT_NAME[s] + '</span></button>'; }).join('') + '</div><button type="button" class="td-btn alt" data-a="mtAskX">Cancel</button></div>';
  root.appendChild(el); requestAnimationFrame(function(){ el.classList.add('on'); });
}
function mtSheetClose(){ var el = tdEl('mtSheet'); _td.sheet = null; if (!el) return; el.classList.remove('on'); setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, 220); }
window.mtAsk = function(el){ var c = _td.sheet, s = el.dataset.s; mtSheetClose(); if (c) { mtSfx('mt_play', .95); mtSend({ t: 'play', c: c, suit: s }); } };
window.mtAskX = mtSheetClose;
function mtGraceSecs(v){ return Math.max(1, Math.round((Number((v || {}).graceMs) || _cn.grace || 10000) / 1000)); }
function mtWhyText(v, w, d){
  var y = v.why;
  if (y === 'disconnected') return w ? 'Player disconnected.' : 'You were disconnected for more than ' + mtGraceSecs(v) + ' seconds.';
  if (y === 'quit') return w ? 'The other player left the game.' : 'You left the game.';
  if (y === 'abandoned') return 'Both phones lost connection. Both entry fees are back in your wallets.';
  if (y === 'voided') return 'The game was cancelled. Both entry fees went back.';
  if (y === 'emptied') return w ? 'You played your last card.' : 'The other player played their last card.';
  if (y === 'forfeit') return w ? 'The other player ran out of time.' : 'You ran out of time.';
  var lead = y === 'cut' ? 'The game was cut.' : y === 'time limit' ? 'The game ran out of time.' : y === 'turn limit' ? 'The game reached its turn limit.' : 'The game ended.';
  return lead + (d ? ' The card totals are equal.' : ' The lower card total wins.');
}
/* the small line under a finished game in the lists (Home > My Games, Account > Matatu history): why it ended, when the cards do not tell the story */
function mtHistNote(h){
  var y = h.why, win = h.result === 'win';
  if (y === 'disconnected') return win ? 'Other player disconnected' : 'You were disconnected';
  if (y === 'quit') return win ? 'Other player left the game' : 'You left the game';
  if (y === 'abandoned') return 'Cancelled - both phones lost connection';
  return 'Card total ' + (h.myTotal || 0) + ' to ' + (h.oppTotal || 0) + (y === 'voided' ? ' - cancelled' : '');
}
function mtMini(c){ return mtCard(c, 'mt-sm', 'disabled tabindex="-1"'); }
function tdRenderResult(main){
  var v = _td.result || {}, res = v.result, ab = v.why === 'abandoned', w = res === 'win' && !ab, d = res === 'draw' || ab, g = v.g || {}, cut = ab || v.why === 'voided';
  var title = w ? 'You won!' : d ? (cut ? 'Game cancelled' : 'It\'s a draw') : 'You lost', amt = w ? '+' + tdMoney(v.net) : d ? '0' : '-' + tdMoney(Math.abs(v.net));
  var why = mtWhyText(v, w, d);
  var sub = w ? 'The whole pot is in your wallet.' : d ? (v.why === 'voided' ? 'Your entry fee is back in your wallet.' : 'Your entry fee went back to your wallet.') : 'So close. Take your revenge.';
  // a game that ended because of the phone line (or a Quit): the reason is the line under the title; the pot line moves down
  if (v.why === 'disconnected' || v.why === 'quit') { sub = why; why = w ? 'The whole pot is in your wallet.' : 'The pot went to the other player.'; }
  else if (ab) { sub = why; why = ''; }
  var offIc = ab || (!w && v.why === 'disconnected');
  var bal = Number((S.acct || {}).walletBalance) || 0, t = ((_td.cfg || {}).tiers || [])[_td.tier], can = t ? bal + 0.5 >= t.stake : false;
  var theirs = (g.oppHand || []).length ? '<div class="mt-reveal"><small>Their cards</small><div>' + mtSort(g.oppHand).map(mtMini).join('') + '</div></div>' : '';
  var proof = g.seed ? '<details class="mt-proof"><summary>Fair shuffle proof</summary><p>Shown before the game: <code>' + esc(String(g.commit || '').slice(0, 16)) + '...</code></p><p>Secret seed, shown now: <code>' + esc(String(g.seed).slice(0, 16)) + '...</code></p><p>The deck is built from the seed, and the seed matches the fingerprint you were shown. Nothing was changed during the game.</p></details>' : '';
  main.innerHTML = '<div class="td-res ' + (w ? 'w' : d ? 'd' : 'l') + '">'
    + (w ? '<div class="mt-trophy">' + MT_TROPHY + '</div>' : '<div class="td-medal">' + (offIc ? TD_ICON.nowifi : d ? TD_ICON.flag : TD_ICON.cards) + '</div>') + '<h2>' + title + '</h2><p>' + sub + '</p>'
    + '<div class="td-amt ' + (w ? 'g' : d ? '' : 'r') + '"><small>' + CUR + '</small><b id="tdAmt">' + amt + '</b></div>'
    + '<div class="td-score"><div>' + tdAvatar('you', 'me') + '<small>You</small><b>' + (v.myTotal || 0) + '</b><em>' + (v.myCards || 0) + ' left</em></div><div class="td-sbar"><i style="width:50%"></i></div><div>' + tdAvatar((v.opp || {}).tag, 'opp') + '<small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTotal || 0) + '</b><em>' + (v.oppCards || 0) + ' left</em></div></div>'
    + (why ? '<p class="mt-why">' + esc(why) + '</p>' : '') + theirs + tdEmoRow()
    + '<div class="td-newbal"><small>Wallet balance</small><b>' + CUR + ' ' + tdMoney(bal) + '</b></div>' + proof
    + '<button type="button" class="td-cta" onclick="tdAgain()">' + TD_ICON.cards + '<span>' + (can ? 'Play again' : 'Back to lobby') + '</span></button>'
    + '<button type="button" class="td-btn alt" onclick="tdLobby()">Back to lobby</button></div>';
  try { if (navigator.vibrate) navigator.vibrate(w ? [30, 40, 30, 40, 60] : 30); } catch (e) {}
  if (w) { mtSfx('mt_win', .9); try { if (window.mtConfetti) window._mtShow = window.mtConfetti({ origin: 'both', intensity: 1, duration: 3800, zIndex: 9000 }); } catch (e) {} tdCountUp(tdEl('tdAmt'), Number(v.net) || 0, '+', 2400); }
}


/* ---- emojis: ten to pick from, as many as you like (one every half second), they float up above the other player's tap circle for two seconds ---- */
var TD_EMO = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'];
var TD_EMO_ANIM = ['spin', 'cry', 'pop', 'drop', 'clap', 'down', 'up', 'shake', 'glow', 'jit'];   // each emoji moves in its own way (laugh spins 270 degrees, cry shakes and fades, cowboy pops in and out ...)
function tdEmoRow(){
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

function tdCountUp(el, to, sign, ms){
  if (!el || !to) return; var t0 = Date.now(), dur = ms || 900;
  (function step(){ var k = Math.min(1, (Date.now() - t0) / dur), e = ms ? 1 - Math.pow(1 - k, 1.6) : 1 - Math.pow(1 - k, 3); el.textContent = sign + tdMoney(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); })();
}
window.tdLobby = async function(){ try { if (window._mtShow) window._mtShow.stop(); } catch (e) {} _td.seat = null; _td.phase = 'lobby'; await loadDuelConfig(true); tdRender(); };
window.tdAgain = async function(){ try { if (window._mtShow) window._mtShow.stop(); } catch (e) {}
  var t = ((_td.cfg || {}).tiers || [])[_td.tier], bal = Number((S.acct || {}).walletBalance) || 0;
  await tdLobby(); if (t && bal + 0.5 >= t.stake) tdJoin();
};
