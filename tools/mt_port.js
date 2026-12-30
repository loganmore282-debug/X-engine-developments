/* ====================== MATATU ======================
   Two members, the same entry fee. The server pairs them, deals the cards (5 each by default; the owner sets 4 to 8) and runs the game: it checks every move, keeps both hands and the stock (the other player's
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
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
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
    + '<h2 class="td-title"><span class="td-title-ic">' + TD_ICON.cards + '</span><span id="tdTitleTx">Matatu</span></h2>'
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
  if (!_td.open) return; _td.open = false; tdStopPoll(); tdWsClose(); clearInterval(_td.tmr); _td.tmr = 0; connStop(); mtQuitClose(true); _td.spread = null; clearTimeout(_td.holdT); _td.holdFor = null; _td.sheet = null;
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
    try { trDeepLink(); } catch (_) {}
  });
}
function tdReset(){ clearTimeout(_td.holdT); _td.holdFor = null; tdStopPoll(); tdWsClose(); _td.seat = null; _td.phase = 'lobby'; _td.cfg = null; _td.cfgAt = 0; if (_td.open) tdHide(true); }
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
  if (_td.sheet) { mtAskX(); try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }   // Back while choosing a suit = the Ace goes back to the hand
  if (_td.spread && tdEl('mtSpread')) { mtSpreadClose(); try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }   // Back with the played cards lying open = gather them back (the game stays)
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  _td.phase = 'lobby'; _td.seat = null; tdHide(true); loadDuelConfig(true).then(function(){ var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); }); loadAccount(); return true;
}
function tdRules(open){
  tdEnsure(); var box = tdEl('tdRules'); if (!box) return;
  if (!open) { box.classList.remove('show'); _td.rulesOpen = false; return; }
  var c = _td.cfg || {}, R = c.rules || {}, fee = Number(c.feePct) || 0;
  box.innerHTML = '<div class="td-rules-card"><button type="button" class="td-x" data-a="tdRulesClose" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><h3>How Matatu works</h3><ol>'
    + '<li>Pick an entry fee and press Find player. The entry fee leaves your wallet as soon as you press it.</li>'
    + '<li>You play a real person who picked the same entry fee. Each of you is dealt ' + (R.handSize || 5) + ' cards.</li>'
    + '<li>The goal is to be the first to play all the cards in your hand.</li>'
    + (R.freeOpening === false ? '<li>One plain card is turned up from the stock to start the game.</li>' : '<li>The table starts empty. The player who goes first (picked by chance) plays <b>any card</b> from their hand, and it works as it normally does: a 2, 8, Jack or Ace has its usual effect. The first player cannot pick a card. The other player must answer it with the same suit or the same number.</li>')
    + '<li>A card is valid when it has the same suit or the same number as the card on the table. An <b>Ace</b> is valid on any card.</li>'
    + '<li>To pick a card, tap the stock: you take one card' + (R.maxVoluntaryPicks === 0 ? ', and only when you have no valid card' : (R.maxVoluntaryPicks || 1) > 1 ? ' (up to ' + R.maxVoluntaryPicks + ' times in a turn when you could play, and always once when you cannot)' : ', also when you could play a card') + '. After picking, you may play any valid card in your hand. If none of your cards is valid, the turn passes.</li>'
    + '<li>A <b>2</b> makes the next player pick 2 cards, automatically, unless they answer with a 2 of their own' + (R.twoAnswer === 'bounce' ? ': then the 2 cards go back to the player who played the first 2 (never more than 2).' : ', which cancels it.') + '</li>'
    + '<li>An <b>8</b> or a <b>Jack</b> lets you play again.</li>'
    + '<li>An <b>Ace</b> lets you ask for a suit. Your opponent must play that suit, or pick a card. The ask stays until a card of that suit is played' + (R.aceUnderAsk === 'any' ? '.' : ', and an Ace played in the meantime must be of that suit.') + '</li>'
    + '<li>The card at the bottom of the stock is turned face up and lies sideways under the stock. Its suit is the cutter suit. <b>Play the 7 of that suit</b> to cut the game on your turn, when the other cards in your hand add up to less than ' + (R.cutLimit || 25) + (R.cutNeedsMatch ? ' and the 7 matches the card on the table' : '') + '. The game stops at once and the lower total wins. If your cards add up to more, it is an ordinary 7. Ace is 1, Jack 11, Queen 12, King 13, the rest are their number.</li>'
    + (R.lastCardRule === 'strict' ? '<li>Your last card cannot be a 2, 8, Jack or Ace.</li>' : '<li>Any valid card can be your last card, a 2, 8, Jack, Ace or King too. The game simply ends and you win.</li>')
    + '<li>You have ' + (R.turnSecs || 20) + ' seconds for each turn. ' + ((R.maxTimeouts || 1) <= 1 ? 'If the time runs out on your turn, you lose the game.' : 'If you are too slow, a card is played for you. Miss ' + R.maxTimeouts + ' turns in a row and you lose.') + '</li>'
    + ((R.ptsWin || R.ptsDraw || R.ptsPlay) ? '<li>Points (pts) decide the Ranks: every game you play earns ' + (R.ptsPlay || 0) + ' pts, a win adds ' + (R.ptsWin || 0) + ' more, a draw adds ' + (R.ptsDraw || 0) + '.</li>' : '')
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
  if (ph !== 'playing' && ph !== 'settling') _td.spread = null;
  if (ph !== 'tour') trPollStop();
  if (ph === 'tour') {   // a tournament's own page (mt_tour.js): the same overlay, the same Back button
    tdShow(); var tm = tdEl('tdMain'); if (!tm) return;
    var tt = tdEl('tdTitleTx'); if (tt) tt.textContent = (_tr.name || 'Tournament') + ' tournament';
    tdEl('tdRoot').dataset.phase = 'tour'; connStop(); var tw = tdEl('tdWal'); if (tw) tw.style.visibility = ''; trRenderDetail(tm); return;
  }
  var tt2 = tdEl('tdTitleTx'); if (tt2 && tt2.textContent !== 'Matatu') tt2.textContent = 'Matatu';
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
  if (_td.league === 'tour') { trRenderList(main); return; }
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
  main.innerHTML = '<div class="td-lobby">' + trSwitch() + '<section class="td-hero">' + mtDuoHtml() + ''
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
  var back = !!(_td.view && _td.view.tour);
  tdStopPoll(); _td.seat = null; _td.phase = back ? 'tour' : 'lobby'; if (back) _tr.sig = ''; await refreshAccountQuiet(); await loadDuelConfig(true); tdRender(); tdToast('That game ended. Your balance is up to date.');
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
    if (_td.holdFor === v.duelId) { _td.result = v; return; }   // the same ending again, while the table is still showing it
    var again = prev === 'done' && _td.result && _td.result.duelId === v.duelId, hold = again ? 0 : mtResultHold(v, prev);
    tdStopPoll(); clearInterval(_td.tmr); mtQuitClose(true); connStop(); _td.result = v; tdSetBal(v.walletBalance);
    if (hold > 0) { _td.holdFor = v.duelId; clearTimeout(_td.holdT); _td.holdT = setTimeout(function(){ mtShowResult(v.duelId); }, hold); return; }
    _td.phase = 'done';
    if (!again) tdRender();
    refreshAccountQuiet().then(function(){ var el = document.querySelector('.td-newbal b'); if (el) el.textContent = CUR + ' ' + tdMoney((S.acct || {}).walletBalance); });
  }
}
/* the game is over: the table stays a moment so the last card can land, and after a cut the other hand lies face up with the two totals for 2.1 s (the real app), then the result zooms in */
function mtResultHold(v, prev){
  if (!mtFly() || (prev !== 'playing' && prev !== 'settling') || !tdEl('mtTable')) return 0;
  var g = v.g || {}, count = /^(cut|turn limit|time limit)$/.test(g.reason || '') && !!g.oppHand && !!g.totals;
  var newPlay = (v.evs || []).some(function(x){ return x.n > _td.evSeen && x.ev.some(function(e){ return e.t === 'play'; }); });
  if (!count && !newPlay && !(_td.flies || []).some(function(f){ return !f.done; })) return 0;
  _td.phase = 'settling'; var rt = tdEl('tdRoot'); if (rt) rt.dataset.phase = 'settling';
  try { tdPaintTable(v, false); } catch (e) { try { console.error('mt end', e); } catch (_) {} }
  var now = Date.now(), re = _td.revealOn && _td.revealOn.id === v.duelId ? _td.revealOn : null;
  if (count && re) return Math.max(0, re.landAt + (mtRM() ? 1200 : 2100) - now);
  var rem = 0; (_td.flies || []).forEach(function(f){ if (!f.done) rem = Math.max(rem, f.at + f.T - now); });
  return Math.max(rem, 0) + 450;
}
function mtShowResult(id){
  _td.holdT = 0; _td.holdFor = null;
  if (_td.phase !== 'settling' || !_td.result || _td.result.duelId !== id) return;
  _td.phase = 'done'; _td.zin = true; tdRender();
  refreshAccountQuiet().then(function(){ var el = document.querySelector('.td-newbal b'); if (el) el.textContent = CUR + ' ' + tdMoney((S.acct || {}).walletBalance); });
}

function mtDuoHtml(){
  return '<div class="mt-duo"><span class="mt-rig"><span class="mt-dc l"><span class="mt-fl">' + mtCard('AS', 'demo', 'tabindex="-1" disabled') + '<i class="mt-c back mt-bk" aria-hidden="true"><u></u></i></span></span><span class="mt-dc r"><span class="mt-fl">' + mtCard('KH', 'demo', 'tabindex="-1" disabled') + '<i class="mt-c back mt-bk" aria-hidden="true"><u></u></i></span></span></span></div>';
}

/* ---- searching ---- */
function tdRenderSearching(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-find"><div class="mt-findduo">' + mtDuoHtml() + '</div>'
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

/* ---- sounds: the short table sounds in the order of the game. My own move plays right at the tap; the other player's moves play from the server events, one after the other so they never pile up.
   mt_sword = a cut, mt_lose = I lost the game, mt_two = a 2 was played, mt_ask = an Ace asked for a suit (a wobble). Levels: see tools/synth_mt_sfx.py (file peaks are under -3 dBFS, the gains below keep them there). ---- */
var MT_SFX_MS = { mt_play: 300, mt_draw: 190, mt_ask: 200, mt_two: 280, mt_sword: 900 };
var MT_SFX_VOL = { mt_play: .95, mt_draw: .8, mt_ask: .55, mt_two: .6, mt_no: .7, mt_sword: .95, mt_lose: .65, mt_win: .9 };
var _mtSfxAt = {};
function mtSfx(name, vol){   // never the same sound twice at once: a repeat inside 90 ms is dropped (a card flight and its event must not double the snap)
  var t = Date.now(); if (t - (_mtSfxAt[name] || 0) < 90) return; _mtSfxAt[name] = t;
  try { sndPlay(name, vol == null ? MT_SFX_VOL[name] : vol); } catch (_) {}
}
function mtSfxQueue(list){
  var at = 0; list.forEach(function(n){ setTimeout(function(){ mtSfx(n); }, at); at += MT_SFX_MS[n] || 250; });
}
/* ---- the table (one screen, painted in zones; events from the server animate the change) ---- */
function tdRenderTable(main){
  main.innerHTML = '<div class="mt-table" id="mtTable"><div class="mt-bar" id="mtBar"></div><div class="mt-opp" id="mtOpp"></div>'
    + '<div class="mt-mid" id="tdPadWrap"><div class="mt-note" id="mtNote"></div><div class="mt-row" id="mtMid"></div><div class="mt-weak" id="mtWeak" role="status" aria-live="polite"><i></i><span id="mtWeakT"></span></div></div>'
    + '<div class="mt-me" id="mtMe"></div><div class="mt-acts" id="mtActs"></div>' + tdEmoRow() + '<svg class="mt-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><linearGradient id="mtRedGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ee2a2a"/><stop offset="1" stop-color="#9a0000"/></linearGradient></defs></svg></div>';
  _td.evSeen = -1; _td.flies = []; _td.lastTop = null; _td.spread = null; _td.auto = null; _td.stockTok = (_td.stockTok || 0) + 1;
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
function mtDealPlan(total, n){
  var K = Math.max(.12, Math.min(1, (total || 3000) / 3000)), step = 165 * K, fly = 400 * K;
  return { K: K, step: step, fly: fly, turnUp: Math.round(((n || 10) - 1) * step + fly + 130 * K) };
}
function mtDealRun(D){
  var mid = tdEl('mtMid'), stock = mid && mid.querySelector('.mt-stock'), mine = [].slice.call(tdEl('mtMe').querySelectorAll('.mt-hand .mt-c')), opp = [].slice.call(tdEl('mtOpp').querySelectorAll('.mt-fan .mt-c'));
  if (!stock || !stock.animate) return;
  var P = mtDealPlan(D.total, D.cards), sr = stock.getBoundingClientRect(), sx = sr.left + sr.width / 2, sy = sr.top + sr.height / 2;
  var count = stock.querySelector('b'), left = count ? +count.textContent : 0, n = 0;
  var seq = []; for (var i = 0, hn = Math.max(mine.length, opp.length); i < hn; i++) { if (mine[i]) seq.push([mine[i], 1]); if (opp[i]) seq.push([opp[i], 0]); }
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
  // the last step: the stock shows its real number; with the OLD opening the start card is turned up now (with its snap), with an empty table (freeOpening) nothing is turned up
  setTimeout(function(){ var b = tdEl('mtMid') && tdEl('mtMid').querySelector('.mt-stock b'); if (b && tdEl('mtTable')) b.textContent = String(Math.max(0, left - D.extra)); if (D.turnUp) mtSfx('mt_play', .7); }, P.turnUp);
}
/* ---- cards in the air: my play, the other player's play, picks from the stock, the hand closing up. Only transform and opacity are animated (Web Animations), so it stays smooth on small phones.
   A played card flies as a clone inside #mtTable's overlay (table coordinates, never position:fixed). The real card in the pile stays invisible until the clone has landed. ---- */
var MT_EASE = 'cubic-bezier(.22,.8,.3,1)';
function mtRM(){ try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; } }
function mtMotion(){ try { return !!(Element.prototype.animate && !mtRM()); } catch (_) { return false; } }   // full motion (the deal, the penalty badge, the cut reveal)
function mtFly(){ try { return !!Element.prototype.animate; } catch (_) { return false; } }   // cards still travel when the phone asks for less motion, only shorter and without the spin
/* How a thrown card comes to rest. Measured on the owner's recording of the real Matatu app: the card pops to 1.2x for 100 ms, flies 500 ms in a straight line (linear) while turning
   counter-clockwise to a random final angle (90 % of them between -90 and +90 degrees, 10 % between -170 and -90), then drifts 270 ms to a random spot within 0.25 card width of the pile centre.
   The numbers come from a hash of the card and its place in the pile, so both phones (and every repaint) show the very same heap; a new card always lands at its own angle and spot.
   th = the angle it ends at, spin = the (always counter-clockwise) turn the flight makes to get there, x / y = the drift in card widths, q = a spare random number (which slot of the other row a card leaves from). */
function mtMix(h){ h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }
function mtRnd(seed, k){ return mtMix((seed + Math.imul(k + 1, 0x9e3779b1)) >>> 0) / 4294967296; }
function mtLand(c, n){
  var h = mtHash(c + '#' + n), a = mtRnd(h, 0), u = mtRnd(h, 1), th = a < .9 ? (u * 180 - 90) : (-90 - u * 80);
  return { th: th, spin: th <= 0 ? th : th - 360, x: (mtRnd(h, 2) * 2 - 1) * .25, y: (mtRnd(h, 3) * 2 - 1) * .25, q: mtRnd(h, 4) };
}
function mtIdxOf(g, c){   // the place of card c in the whole pile (0 = the start card)
  var pl = (g.pile && g.pile.length) ? g.pile : null, N = Number(g.pileN) || (pl ? pl.length : 0);
  if (pl) { var i = pl.lastIndexOf(c); if (i >= 0) return N - pl.length + i; }
  return Math.max(0, N - 1);
}
function mtTR(){ var t = tdEl('mtTable'); return t ? t.getBoundingClientRect() : null; }
function mtGeo(el, tr){   // where a card is (its centre in the table's own coordinates), how wide it is and how far it is tilted
  var r = el.getBoundingClientRect(), a = 0;
  try { var m = new DOMMatrixReadOnly(getComputedStyle(el).transform); a = Math.atan2(m.b, m.a) * 180 / Math.PI; } catch (_) {}
  return { x: r.left + r.width / 2 - tr.left, y: r.top + r.height / 2 - tr.top, w: el.offsetWidth || r.width, a: a };
}
function mtOv(){
  var t = tdEl('mtTable'); if (!t) return null; var o = t.querySelector('.mt-fly-ov');
  if (!o) { o = document.createElement('div'); o.className = 'mt-fly-ov'; o.setAttribute('aria-hidden', 'true'); t.appendChild(o); }
  return o;
}
function mtFlyLeft(){ var t = Date.now(), m = 0; (_td.flies || []).forEach(function(f){ if (!f.done) m = Math.max(m, f.at + f.T - t); }); return m; }
function mtFlyFor(c){ var l = _td.flies || []; for (var i = 0; i < l.length; i++) if (l[i].mine && !l[i].done && l[i].c === c) return l[i]; return null; }
function mtHidden(){ var o = {}; (_td.flies || []).forEach(function(f){ if (f.mine && !f.done) o[f.c] = 1; }); return o; }
function mtSyncTop(){   // the pile's real top card waits (invisible) while its clone is still in the air
  var mid = tdEl('mtMid'), top = mid && mid.querySelector('.mt-pile .top'); if (!top) return;
  var hide = (_td.flies || []).some(function(f){ return !f.done && f.c === top.dataset.c; });
  var want = hide ? '0' : ''; if (top.style.opacity !== want) top.style.opacity = want;
}
function mtFlyEnd(F){
  if (!F || F.done) return; F.done = true; clearTimeout(F.t1); clearTimeout(F.t2); clearTimeout(F.t3);
  if (F.el && F.el.parentNode) F.el.parentNode.removeChild(F.el);
  _td.flies = (_td.flies || []).filter(function(f){ return f !== F; });
  if (F.mine) { var me = tdEl('mtMe'), h = me && me.querySelector('.mt-hand .mt-c[data-c="' + F.c + '"]'); if (h) h.style.visibility = ''; }
  mtSyncTop();
}
function mtFlyDone(F){ if (F && F.landed && F.ok) mtFlyEnd(F); }
function mtFlyConfirm(g, ev){   // the server's picture now has my card in the pile
  (_td.flies || []).forEach(function(f){
    if (f.ok) return;
    if (f.c === g.top || f.c === g.prev || ev.some(function(e){ return e.t === 'play' && e.card === f.c; })) f.ok = true;
  });
}
/* one card, from where it was (s.from, table coordinates) to the pile, the way the real app does it (see mtLand): pop (my own card only), a straight linear flight with a counter-clockwise spin, a short settle drift.
   Only transform is animated. s.n = the card's place in the pile (its landing numbers), s.pop = it was just tapped. */
var MT_FLY = { pop: 100, fly: 500, settle: 270 };
function mtFlyStart(s){
  var tr = mtTR(), ov = mtOv(), mid = tdEl('mtMid'), pile = mid && mid.querySelector('.mt-pile'); if (!tr || !ov || !pile || !s.from || !pile.offsetWidth) return null;
  var P = mtGeo(pile, tr), base = pile.offsetWidth, bh = pile.offsetHeight, s0 = Math.max(.2, s.from.w / base), rm = mtRM(), L = mtLand(s.c, s.n == null ? 0 : s.n);
  var T0 = s.pop && !rm ? MT_FLY.pop : 0, TF = rm ? 200 : MT_FLY.fly, TS = rm ? 0 : MT_FLY.settle, T = T0 + TF + TS, a0 = s.from.a || 0, spin = rm ? L.th : L.spin;
  var dx = P.x - s.from.x, dy = P.y - s.from.y, ex = dx + L.x * base, ey = dy + L.y * base, sp = s0 * 1.2, kf = [];
  var tf = function(x, y, r, sc){ return 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + r.toFixed(1) + 'deg) scale(' + sc.toFixed(3) + ')'; };
  if (T0) { kf.push({ offset: 0, transform: tf(0, 0, a0, s0), easing: 'ease-out' }); kf.push({ offset: T0 / T, transform: tf(0, 0, a0 - 1.5, sp), easing: 'linear' }); }
  else kf.push({ offset: 0, transform: tf(0, 0, a0, s0), easing: 'linear' });
  if (TS) { kf.push({ offset: (T0 + TF) / T, transform: tf(dx, dy, spin, 1), easing: 'cubic-bezier(.15,.75,.3,1)' }); kf.push({ offset: 1, transform: tf(ex, ey, spin, 1) }); }
  else kf.push({ offset: 1, transform: tf(ex, ey, spin, 1) });
  var el = document.createElement('div'); el.className = 'mt-fly';
  el.style.cssText = 'width:' + base + 'px;height:' + bh + 'px;left:' + (s.from.x - base / 2).toFixed(1) + 'px;top:' + (s.from.y - bh / 2).toFixed(1) + 'px;transform:' + kf[0].transform + (s.delay ? ';opacity:0' : '');
  el.innerHTML = mtCard(s.c, '', 'tabindex="-1" disabled style="--cw:' + base + 'px"');
  ov.appendChild(el);
  var F = { c: s.c, n: s.n, el: el, mine: !!s.mine, ok: !!s.ok, landed: false, done: false, T: T, th: L.th, at: Date.now() + (s.delay || 0) };
  (_td.flies = _td.flies || []).push(F);
  var go = function(){
    if (F.done) return; el.style.opacity = ''; F.at = Date.now();
    try {
      var an = el.animate(kf, { duration: T, fill: 'forwards' }); F.an = an;
      an.onfinish = function(){ F.landed = true; if (!F.hold) F.t2 = setTimeout(function(){ mtFlyEnd(F); }, 1600); mtFlyDone(F); };
    } catch (_) { F.landed = true; F.ok = true; mtFlyEnd(F); }
  };
  if (s.delay) F.t1 = setTimeout(go, s.delay); else go();
  F.t3 = setTimeout(function(){ if (!F.hold) mtFlyEnd(F); }, (s.delay || 0) + T + 3500);   // never leave a clone behind, whatever happens to the connection
  return F;
}
function mtFlyMine(c, hold){   // the tap: the hand card turns into a flying clone at once
  if (!mtFly()) return null;
  var me = tdEl('mtMe'), el = me && me.querySelector('.mt-hand .mt-c[data-c="' + c + '"]'), tr = mtTR(), g = (_td.view || {}).g || {}; if (!el || !tr || mtFlyFor(c)) return null;
  var F = mtFlyStart({ c: c, n: Number(g.pileN) || (g.pile || []).length, from: mtGeo(el, tr), mine: true, ok: false, pop: true });
  if (F) { el.style.visibility = 'hidden'; if (hold) F.hold = true; }
  return F;
}
/* what the table looked like just before this paint: the other player's last fan card, and each card of my hand (where it was, its place in the row, its tilt) */
function mtSnap(){
  var tr = mtTR(), o = { fan: null, fans: [], hand: {} }; if (!tr) return o;
  var fan = [].slice.call(tdEl('mtOpp').querySelectorAll('.mt-fan .mt-c')); if (fan.length) { o.fans = fan.map(function(f){ return mtGeo(f, tr); }); o.fan = o.fans[o.fans.length - 1]; }
  var hand = tdEl('mtMe').querySelector('.mt-hand');
  if (hand) [].forEach.call(hand.children, function(el){ if (el.dataset.c) o.hand[el.dataset.c] = { g: mtGeo(el, tr), ox: el.offsetLeft - hand.offsetLeft, oy: el.offsetTop - hand.offsetTop, tf: getComputedStyle(el).transform }; });
  return o;
}
function mtHandFlip(old, skip, dur){   // the cards that stayed slide to their new places (from where they were drawn a moment ago), in a straight line at an even speed like the real app
  var hand = tdEl('mtMe').querySelector('.mt-hand'); if (!hand) return;
  [].forEach.call(hand.children, function(el){
    var c = el.dataset.c, o = old[c]; if (!o || skip[c]) return;
    var dx = o.ox - (el.offsetLeft - hand.offsetLeft), dy = o.oy - (el.offsetTop - hand.offsetTop); if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    var to = getComputedStyle(el).transform, tf = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)' + (o.tf && o.tf !== 'none' ? ' ' + o.tf : '');
    try { el.animate([{ transform: tf }, { transform: to === 'none' ? 'translate(0,0)' : to }], { duration: mtRM() ? 150 : (dur || 500), easing: 'linear' }); } catch (_) {}
  });
}
function mtPickIn(el, sr, delay, dur){   // one of my picked cards flies from the stock into its place in my hand: face up, straight, even speed, no turn (the real app, 430 ms)
  var r = el.getBoundingClientRect(), to = getComputedStyle(el).transform, sc = Math.max(.7, Math.min(3, sr.w / (el.offsetWidth || sr.w)));
  var dx = sr.x - (r.left + r.width / 2), dy = sr.y - (r.top + r.height / 2);
  try { el.animate([{ transform: 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + sc.toFixed(2) + ')', opacity: 0 }, { opacity: 1, offset: .04 }, { transform: to === 'none' ? 'none' : to, opacity: 1 }], { duration: mtRM() ? 160 : dur, delay: delay, easing: 'linear', fill: 'backwards' }); } catch (_) {}
}
function mtFanIn(el, sr, delay, dur){   // one of the other player's picked cards: a card back flies from the stock to the fan (a clone above the felt; the real fan card waits)
  var tr = mtTR(), ov = mtOv(); if (!tr || !ov) return;
  var r = el.getBoundingClientRect(), fw = el.offsetWidth || r.width, base = Math.max(fw, sr.w), bh = base * 1.453;
  var cx = r.left + r.width / 2 - tr.left, cy = r.top + r.height / 2 - tr.top, sx = sr.x - tr.left, sy = sr.y - tr.top, s1 = fw / base;
  var cl = document.createElement('div'); cl.className = 'mt-fly'; cl.style.cssText = 'width:' + base + 'px;height:' + bh + 'px;left:' + (sx - base / 2).toFixed(1) + 'px;top:' + (sy - bh / 2).toFixed(1) + 'px;opacity:0';
  cl.innerHTML = '<i class="mt-c back" style="--cw:' + base + 'px"><u></u></i>'; ov.appendChild(cl); el.style.opacity = '0';
  var end = function(){ if (cl.parentNode) cl.parentNode.removeChild(cl); el.style.opacity = ''; };
  setTimeout(function(){
    if (!cl.parentNode) return; cl.style.opacity = '';
    try { var an = cl.animate([{ transform: 'translate(0,0) rotate(0deg) scale(1)' }, { transform: 'translate(' + (cx - sx).toFixed(1) + 'px,' + (cy - sy).toFixed(1) + 'px) rotate(0deg) scale(' + s1.toFixed(3) + ')' }], { duration: mtRM() ? 160 : dur, easing: 'linear', fill: 'forwards' }); an.onfinish = end; } catch (_) { end(); }
  }, delay);
  setTimeout(end, delay + dur + 1500);
}
function mtStockSteps(final, times){   // the number on the stock goes down as each card leaves it
  var tok = _td.stockTok = (_td.stockTok || 0) + 1, left = times.length;
  var set = function(n){ var b = tdEl('mtMid') && tdEl('mtMid').querySelector('.mt-stock b'); if (b) b.textContent = String(n); };
  set(final + left);
  times.forEach(function(t, i){ setTimeout(function(){ if (_td.stockTok === tok) set(final + left - i - 1); }, t); });
}
/* ---- a PENALTY PICK: a 2 nobody can answer is picked at once by the server ({t:'draw', auto:true} right after the 'play'); a manual Pick 2 is the same picture.
   Order: (a) the 2 lands on the pile, (b) a gold "+2" badge pops over the stock with a short red ring, (c) the cards leave the stock one by one into the picker's hand (mine) or fan (theirs),
   the stock number counting down and a draw sound per card, (d) the badge fades and the note says who picked, (e) the turn indicator moves on. `_td.auto` holds the plan (absolute times) so that
   later repaints agree with it: while it runs, the bar says "Picking", the hand is dimmed and taps are ignored (the server is already ahead of the picture). Reduced motion: none of this, only the toast. ---- */
var MT_PEN = { lead: 280, gap: 100, fly: 430, hold: 1600, fade: 320, snd: 190 };   // the real app: the cards leave the stock 100 ms apart and fly 430 ms; its pick sound repeats every 190 ms
function mtIsPen(e){ return !!e && e.t === 'draw' && (!!e.auto || (e.n || 0) >= 2); }
function mtAutoBusy(){ var a = _td.auto; return !!(a && Date.now() < a.end); }
function mtAutoNote(){ var a = _td.auto, t = Date.now(); return a && t >= a.noteAt && t < a.noteUntil ? a.text : ''; }
function mtVal(c){ var r = String(c).slice(0, -1); return r === 'A' ? 1 : r === 'J' ? 11 : r === 'Q' ? 12 : r === 'K' ? 13 : Number(r) || 0; }
function mtAutoLag(v){   // the numbers on the table (my total, their card count) still show the old value while the picked cards are in the air
  var a = _td.auto, o = { sum: 0, opp: 0 }, t = Date.now(); if (!a) return o;
  a.items.forEach(function(x){ if (t >= x.abs) return; if (x.e.seat === v.me) (x.e.cards || []).forEach(function(c){ o.sum += mtVal(c); }); else o.opp += x.e.n || 0; });
  return o;
}
function mtAutoAlive(tok){ return !!(_td.auto && _td.auto.tok === tok && tdEl('mtTable')); }
function mtAutoRepaint(tok){ if (!mtAutoAlive(tok) || !_td.view || (_td.phase !== 'playing' && _td.phase !== 'settling')) return; try { tdPaintTable(_td.view, false); } catch (e) { try { console.error('mt pen', e); } catch (_) {} } }
function mtPenPlan(v, ev){   // when each thing happens, in ms from now
  var items = [], t = 0, M = MT_PEN, now = Date.now(), tok = (_td.autoTok = (_td.autoTok || 0) + 1);
  ev.forEach(function(e, i){
    if (!mtIsPen(e)) return;
    var p = i > 0 ? ev[i - 1] : null, f = p && p.t === 'play' ? mtFlyFor(p.card) : null;
    var bt = t + (p && p.t === 'play' ? (f && f.landed ? 120 : 350) : 60), cnt = Math.max(1, e.n || 1), dep = [], k;
    for (k = 0; k < cnt; k++) dep.push(bt + M.lead + k * M.gap);
    var arrive = dep[cnt - 1] + M.fly;
    items.push({ e: e, badgeAt: bt, dep: dep, arrive: arrive, abs: now + arrive, text: (e.seat === v.me ? 'You' : 'They') + ' picked ' + cnt + (cnt === 1 ? ' card' : ' cards') });
    t = arrive + 200;
  });
  if (!items.length) { _td.auto = null; return; }
  var last = items[items.length - 1], auto = items.some(function(x){ return !!x.e.auto; });
  _td.auto = { tok: tok, items: items, who: last.e.seat, noteAt: now + last.arrive + 160, noteUntil: now + last.arrive + 160 + M.hold, end: now + last.arrive + 160 + (auto ? M.hold : 0), text: last.text, els: [] };
  var A = _td.auto, rp = function(at){ setTimeout(function(){ mtAutoRepaint(tok); }, at + 20); };
  items.forEach(function(x){ rp(x.arrive); }); rp(last.arrive + 160); rp(last.arrive + 160 + M.hold);
}
function mtPenBadge(it, geo, tok){   // the gold "+N" badge pops over the stock, a red ring pulses on the stock
  var ov = mtOv(); if (!ov || !mtAutoAlive(tok)) return;
  var A = _td.auto, tr = geo.tr, sb = geo.sb, n = Math.max(1, it.e.n || 1);
  var ring = document.createElement('div'); ring.className = 'mt-pen-ring';
  ring.style.cssText = 'left:' + (sb.left - tr.left - 3).toFixed(1) + 'px;top:' + (sb.top - tr.top - 3).toFixed(1) + 'px;width:' + (sb.width + 6).toFixed(1) + 'px;height:' + (sb.height + 6).toFixed(1) + 'px';
  var b = document.createElement('div'); b.className = 'mt-pen'; b.setAttribute('aria-hidden', 'true');
  b.style.cssText = 'left:' + (sb.left - tr.left + sb.width / 2).toFixed(1) + 'px;top:' + (sb.top - tr.top + 6).toFixed(1) + 'px';
  b.innerHTML = '<b><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>' + n + '</b>';
  ov.appendChild(ring); ov.appendChild(b); A.els.push(ring, b);
  setTimeout(function(){ if (ring.parentNode) ring.parentNode.removeChild(ring); }, 1500);
  var out = Math.max(0, it.arrive - it.badgeAt);
  setTimeout(function(){ b.classList.add('out'); setTimeout(function(){ if (b.parentNode) b.parentNode.removeChild(b); }, MT_PEN.fade + 80); }, out);
}
function mtPenRun(v, e, it, geo, fan, fanUsed, handNew, steps){   // schedules one penalty pick; returns how many of the other player's fan cards it used
  var tok = _td.auto.tok, sr = geo.sr, mineP = e.seat === v.me, used = 0, M = MT_PEN, k;
  it.dep.forEach(function(t, i){ steps.push(t); setTimeout(function(){ if (mtAutoAlive(tok)) mtSfx('mt_draw'); }, it.dep[0] + i * M.snd); });
  setTimeout(function(){ mtPenBadge(it, geo, tok); }, it.badgeAt);
  if (mineP) (e.cards || []).forEach(function(c, i){ var el = handNew && tdEl('mtMe').querySelector('.mt-hand .mt-c[data-c="' + c + '"]'); if (el) mtPickIn(el, sr, it.dep[i] || it.dep[0], M.fly); });
  else { var n = Math.min(4, e.n || 0); for (k = 0; k < n; k++) { var fe = fan[fan.length - 1 - fanUsed - used]; if (fe) { used++; mtFanIn(fe, sr, it.dep[k] || it.dep[0], M.fly); } } }
  return used;
}
/* all the motion of one paint, once the zones have their new content */
function mtMoves(v, g, ev, pre, newMine, midNew, handNew){
  mtFlyConfirm(g, ev);
  var tr = mtTR(), mid = tdEl('mtMid'), stockEl = mid && mid.querySelector('.mt-stock'); if (!tr || !stockEl) return;
  var sb = stockEl.getBoundingClientRect(), sr = { x: sb.left + sb.width / 2, y: sb.top + sb.height / 2, w: stockEl.offsetWidth };
  var fan = [].slice.call(tdEl('mtOpp').querySelectorAll('.mt-fan .mt-c')), fanUsed = 0, at = 0, steps = [], covered = {};
  ev.forEach(function(e){
    if (e.t === 'play') {
      covered[e.card] = 1; if (mtFlyFor(e.card)) return;   // my own tap: already flying
      var from = null, n = mtIdxOf(g, e.card);
      if (e.seat === v.me) { var o = pre.hand[e.card]; from = o && o.g; }
      else if (pre.fans && pre.fans.length) from = pre.fans[Math.min(pre.fans.length - 1, Math.floor(mtLand(e.card, n).q * pre.fans.length))];   // the other player's card leaves from a random place of their row, face up from the first frame
      if (from && mtFlyStart({ c: e.card, n: n, from: from, mine: false, ok: true, delay: at })) at += 450;
    } else if (e.t === 'draw' && mtIsPen(e) && _td.auto && _td.auto.items.some(function(x){ return x.e === e; })) {
      var it = _td.auto.items.filter(function(x){ return x.e === e; })[0];
      fanUsed += mtPenRun(v, e, it, { tr: tr, sb: sb, sr: sr }, fan, fanUsed, handNew, steps);
    } else if (e.t === 'draw') {
      var n = e.seat === v.me ? (e.cards || []).length : Math.min(4, e.n || 0), k;
      for (k = 0; k < (e.n || n); k++) steps.push(at + k * 100);
      if (e.seat === v.me) (e.cards || []).forEach(function(c, i){ var el = handNew && tdEl('mtMe').querySelector('.mt-hand .mt-c[data-c="' + c + '"]'); if (el) mtPickIn(el, sr, at + i * 100, MT_PEN.fly); });
      else for (k = 0; k < n; k++) { var fe = fan[fan.length - 1 - fanUsed]; if (fe) { fanUsed++; mtFanIn(fe, sr, at + k * 100, MT_PEN.fly); } }
      at += Math.max(0, n - 1) * 100 + 250;
    }
    at = Math.min(at, 900);
  });
  // a top card that changed with no 'play' event to explain it (events lost on a bad line): same flight from where the card was
  if (_td.lastTop != null && g.top && g.top !== _td.lastTop && !covered[g.top] && !mtFlyFor(g.top)) {
    var o2 = pre.hand[g.top], n2 = mtIdxOf(g, g.top);
    if (o2) mtFlyStart({ c: g.top, n: n2, from: o2.g, mine: false, ok: true });
    else if (pre.fans && pre.fans.length) mtFlyStart({ c: g.top, n: n2, from: pre.fans[Math.min(pre.fans.length - 1, Math.floor(mtLand(g.top, n2).q * pre.fans.length))], mine: false, ok: true });
  }
  if (midNew && steps.length && steps.length <= 8) mtStockSteps(g.stockCount, steps);
}
/* ---- the cutter card (the real bottom card of the stock, face up, lying sideways under the stock) and the pile (the real last cards thrown) ---- */
function mtHash(s){ var h = 7; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
function mtCutHtml(g){
  if (!g.cutCard || !(g.stockCount > 0)) return '';
  return '<i class="mt-c mt-cutc" data-c="' + g.cutCard + '" aria-hidden="true"><img class="mt-img" src="/cards/' + g.cutCard + '.webp" alt="" draggable="false" decoding="async"></i>';
}
var MT_HEAP = 6;   // how many of the last cards show in the loose heap on the felt (the real app: the top card and 5-6 fringes under it)
function mtLandStyle(c, n){ var t = mtLand(c, n); return '--hx:' + t.x.toFixed(3) + ';--hy:' + t.y.toFixed(3) + ';--hr:' + t.th.toFixed(1) + 'deg'; }   // (fractions of a card width, see .mt-pile .mt-c)
function mtPileHtml(g, top, prev, D){
  var pl = (g.pile && g.pile.length) ? g.pile : (prev ? [prev, top] : top ? [top] : []), N = Number(g.pileN) || pl.length, b0 = N - pl.length, from = Math.max(0, pl.length - MT_HEAP);   // (no card yet: an empty table, the first player has not played; the pile is just its dashed slot)
  return pl.slice(from).map(function(c, j){
    var i = from + j, isTop = i === pl.length - 1;
    return mtCard(c, isTop ? 'top' + (D ? ' turnup' : '') : 'hist', 'tabindex="-1" disabled style="' + mtLandStyle(c, b0 + i) + '"');
  }).join('');
}

/* ---- the played cards, the way the real app does it: tap the felt (the pile, or anywhere on the table) and the last cards thrown GATHER for 200 ms, then FAN OUT over the felt at random places and angles
   (470 ms, slowing down). Every further tap does it again with a new random layout (at least 670 ms apart). No window, no labels, no close button: the cards simply lie there. Ours also closes by itself
   (a few seconds after the last tap, or at once when a card is played or picked, or on Back / Escape) so it can never be in the way of the next move. ---- */
var MT_SC = { n: 10, gather: 200, fan: 470, gap: 670, idle: 4200 };
function mtPileSig(g){ return ((g.pile && g.pile.length) ? g.pile.join(',') : String(g.top || '')) + '|' + (g.pileN || 0); }
function mtSpPile(){ var w = tdEl('tdPadWrap'); return w && w.querySelector('.mt-pile'); }
function mtRand(a, b){ return a + Math.random() * (b - a); }
function mtClamp(x, a, b){ return a > b ? (a + b) / 2 : Math.max(a, Math.min(b, x)); }
function mtHeapTf(it, pc){ return 'translate(' + (it.L.x * pc).toFixed(1) + 'px,' + (it.L.y * pc).toFixed(1) + 'px) rotate(' + it.L.th.toFixed(1) + 'deg)'; }
function mtSpreadOpen(how, tries){
  var v = _td.view, wrap = tdEl('tdPadWrap'), pile = mtSpPile();
  if (_td.spread && !tdEl('mtSpread')) _td.spread = null;
  if (_td.spread) { mtScatter(); return; }   // already lying there: another tap shuffles them again
  if (!v || !v.g || !pile || !wrap || (v.phase !== 'playing' && v.phase !== 'settling') || _td.qsheet || _td.sheet) return;
  var dr = _td.dealRun; if (dr && dr.id === v.duelId && Date.now() < dr.end + 120) return;   // not while the cards are being served
  if ((_td.flies || []).some(function(f){ return !f.done; }) && (tries || 0) < 8) { setTimeout(function(){ mtSpreadOpen(how, (tries || 0) + 1); }, 80); return; }   // a card is still in the air: wait for it to land
  var old = tdEl('mtSpread'); if (old && old.parentNode) old.parentNode.removeChild(old);
  if (!(v.g.pile && v.g.pile.length) && !v.g.top) return;   // an empty table: no card has been played yet, there is nothing to spread
  var g = v.g, pl = (g.pile && g.pile.length) ? g.pile : g.top ? [g.top] : [], N = Number(g.pileN) || pl.length, take = Math.min(MT_SC.n, pl.length), b0 = N - take;
  var wr = wrap.getBoundingClientRect(), pr = pile.getBoundingClientRect(), pc = pile.offsetWidth, ph = pile.offsetHeight, cx = pr.left + pr.width / 2 - wr.left, cy = pr.top + pr.height / 2 - wr.top;
  var el = document.createElement('div'); el.id = 'mtSpread'; el.className = 'mt-scat'; el.setAttribute('aria-hidden', 'true');
  var items = pl.slice(pl.length - take).map(function(c, i){ return { c: c, L: mtLand(c, b0 + i), vis: take - i <= MT_HEAP }; });
  el.innerHTML = items.map(function(it){
    return mtCard(it.c, '', 'tabindex="-1" disabled style="--cw:' + pc + 'px;left:' + (cx - pc / 2).toFixed(1) + 'px;top:' + (cy - ph / 2).toFixed(1) + 'px;transform:' + mtHeapTf(it, pc) + (it.vis ? '' : ';opacity:0') + '"');
  }).join('');
  [].forEach.call(el.children, function(ch, i){ items[i].el = ch; items[i].tf = mtHeapTf(items[i], pc); });
  wrap.appendChild(el); pile.classList.add('away');
  _td.spread = { sig: mtPileSig(g), n: take, how: how || 'tap', items: items, pc: pc, ph: ph, cx: cx, cy: cy, W: wrap.clientWidth, H: wrap.clientHeight, last: 0, taps: 0, timer: 0 };
  mtScatter();
}
function mtScatter(){
  var S = _td.spread, el = tdEl('mtSpread'); if (!S || !el) return;
  var now = Date.now(); if (now - S.last < MT_SC.gap) return; S.last = now; S.taps++; clearTimeout(S.timer);
  var rm = mtRM(), A = rm ? 0 : MT_SC.gather, B = rm ? 160 : MT_SC.fan, T = A + B, pc = S.pc, mx = pc * .88 + 5, my = pc * .88 + 5, n = S.items.length, newest = n - 1, topZ = Math.random() < .7;
  var order = S.items.map(function(_, i){ return i; }).sort(function(){ return Math.random() - .5; });
  S.items.forEach(function(it, i){
    var tx, ty, r;
    if (i === newest) { tx = mtRand(-.2, .2) * pc; ty = mtRand(-.1, .1) * pc; r = it.L.th; }   // the newest stays near the middle, at its own angle
    else { tx = mtRand(-2.3, 1.7) * pc; ty = mtRand(-1.25, 1.25) * pc; r = Math.random() < .85 ? mtRand(-100, 100) : mtRand(-180, 180); }
    tx = mtClamp(tx, mx - S.cx, S.W - mx - S.cx); ty = mtClamp(ty, my - S.cy, S.H - my - S.cy);
    var to = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) rotate(' + r.toFixed(1) + 'deg)', from = it.tf;
    if (S.taps > 1) { try { var cs = getComputedStyle(it.el).transform; if (cs && cs !== 'none') from = cs; } catch (_) {} }
    var gath = 'translate(' + (tx * .25).toFixed(1) + 'px,' + (ty * .25).toFixed(1) + 'px) rotate(' + (r * .5).toFixed(1) + 'deg) scale(.92)';
    it.el.style.zIndex = String(i === newest ? (topZ ? n + 2 : 1 + order.indexOf(i)) : 1 + order.indexOf(i));
    var kf = A ? [{ transform: from, opacity: it.vis || S.taps > 1 ? 1 : 0, easing: 'cubic-bezier(.4,0,.6,1)' }, { transform: gath, opacity: 1, offset: A / T, easing: 'cubic-bezier(.2,.8,.25,1)' }, { transform: to + ' scale(1)', opacity: 1 }]
      : [{ transform: from, opacity: it.vis || S.taps > 1 ? 1 : 0 }, { transform: to + ' scale(1)', opacity: 1 }];
    it.tf = to; it.vis = true;
    try {
      var an = it.el.animate(kf, { duration: T, fill: 'forwards' });
      an.onfinish = function(){ it.el.style.transform = to; it.el.style.opacity = '1'; try { an.cancel(); } catch (_) {} };
    } catch (_) { it.el.style.transform = to; it.el.style.opacity = '1'; }
  });
  S.timer = setTimeout(function(){ mtSpreadClose(); }, MT_SC.gap + MT_SC.idle);
}
function mtSpreadClose(how){
  var S = _td.spread; if (!S) return; _td.spread = null; clearTimeout(S.timer);
  var el = tdEl('mtSpread'), done = function(){
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (!_td.spread) { var p = mtSpPile(); if (p) p.classList.remove('away'); }
  };
  if (!el) { var p0 = mtSpPile(); if (p0) p0.classList.remove('away'); return; }
  if (!mtFly()) { done(); return; }
  var fast = how === 'fast', dur = mtRM() ? 120 : fast ? 190 : 320;
  el.classList.add('closing');
  S.items.forEach(function(it){
    var cur = ''; try { cur = getComputedStyle(it.el).transform; } catch (_) {}
    try { it.el.getAnimations().forEach(function(a){ a.cancel(); }); } catch (_) {}
    var from = cur && cur !== 'none' ? cur : it.tf, home = mtHeapTf(it, S.pc), deep = take0(it);
    it.el.style.transform = from;
    try { it.el.animate([{ transform: from, opacity: 1 }, { transform: home, opacity: deep ? 0 : 1 }], { duration: dur, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'forwards' }); } catch (_) {}
  });
  function take0(it){ return S.items.length - S.items.indexOf(it) > MT_HEAP; }   // the cards deep in the pile go back under the ones above
  setTimeout(done, dur + 40);
}
window.mtPile = function(){ if (_td.noClick) return; mtSpreadOpen('tap'); };
(function(){   // rubbing: a finger (or the mouse) goes down on the pile and moves about 10 px
  var rub = null;
  document.addEventListener('pointerdown', function(e){
    var p = e.target && e.target.closest && e.target.closest('.mt-pile');
    rub = p && !(e.pointerType === 'mouse' && e.button !== 0) ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  }, true);
  document.addEventListener('pointermove', function(e){
    if (!rub || rub.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - rub.x, e.clientY - rub.y) < 10) return;
    rub = null; _td.noClick = true; mtSpreadOpen('rub');
  }, true);
  var up = function(e){ if (rub && rub.id === e.pointerId) rub = null; if (_td.noClick) setTimeout(function(){ _td.noClick = false; }, 60); };   // the click that follows a rub must not shuffle it again
  document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true);
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && _td.sheet && !_td.qsheet) { mtAskX(); return; }
    if (e.key === 'Escape' && _td.spread && !_td.qsheet) { mtSpreadClose(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('mt-pile')) { e.preventDefault(); window.mtPile(); }
  });
  document.addEventListener('click', function(e){   // a tap on the bare felt does the same as a tap on the pile (not on the stock, and not on anything with its own job)
    var t = e.target; if (!t || !t.closest || _td.noClick) return;
    var w = t.closest('#tdPadWrap'); if (!w || t.closest('[data-a]') || t.closest('.mt-ask') || t.closest('.mt-fly-ov')) return;
    if (_td.phase !== 'playing' && _td.phase !== 'settling') return;
    if (_td.sheet) { window.mtAskX(); return; }   // a tap beside the suit panel takes the Ace back
    window.mtPile();
  });
})();
function tdPaintTable(v, first){
  if (!tdEl('mtTable')) return;
  // THE DEAL: for the first seconds of a game the cards are served one by one from the stock (me, them, me, them...), then the start card is turned up.
  // The animation runs once, so the next syncs must not repaint the zones while it is playing (a repaint would snap every card into place).
  var D = null;
  if (v.phase === 'playing' && v.dealIn > 0 && !!tdEl('mtMe')) {
    var dr = _td.dealRun;
    if (!dr || dr.id !== v.duelId) { var nDealt = 2 * ((v.g.mine || []).length || 5), hasStart = !!v.g.top; D = _td.dealRun = { id: v.duelId, end: Date.now() + v.dealIn, total: v.dealIn, cards: nDealt, extra: nDealt + (hasStart ? 1 : 0), turnUp: hasStart }; }   // (an empty table, freeOpening: the cards are served and nothing is turned up; the stock count while serving is the dealt cards plus the start card, if there is one)
    else if (Date.now() < dr.end - 40 && tdEl('mtMe').firstChild) { connView(v); return; }
  }
  var g = v.g, over = v.phase === 'settling' || v.phase === 'done', mine = mtSort(g.mine), can = g.can || {};
  // events not seen yet (what the other player just did, what I just did)
  var ev = [], hi = _td.evSeen;
  (v.evs || []).forEach(function(x){ if (x.n > _td.evSeen) { ev = ev.concat(x.ev.map(function(e){ return Object.assign({ n: x.n }, e); })); hi = Math.max(hi, x.n); } });
  var quiet = first || _td.evSeen < 0; _td.evSeen = Math.max(hi, 0); if (quiet) ev = [];   // (a table with no events yet starts counting at 0, so the very first move of a game is animated too)
  if (_td.spread && !tdEl('mtSpread')) _td.spread = null;
  if (_td.spread && (ev.length || _td.spread.sig !== mtPileSig(g))) mtSpreadClose('fast');   // a card was played (or picked) while the played cards were open: they gather back at once, then the move flies
  if (over && !(_td.revealOn && _td.revealOn.id === v.duelId) && /^(cut|turn limit|time limit)$/.test(g.reason || '') && g.oppHand && g.totals) _td.revealOn = { id: v.duelId, at: Date.now(), landAt: Date.now() + (mtFlyLeft() || (ev.some(function(e){ return e.t === 'play'; }) ? (mtRM() ? 200 : MT_FLY.pop + MT_FLY.fly + MT_FLY.settle) : 0)) };
  var rev = over && _td.revealOn && _td.revealOn.id === v.duelId ? _td.revealOn : null;   // the cut (or a count at the limit): the other hand is turned face up in place, two total circles appear
  var newMine = {}; ev.forEach(function(e){ if (e.t === 'draw' && e.seat === v.me && e.cards) e.cards.forEach(function(c){ newMine[c] = 1; }); });
  // the table as it was a moment ago (before the zones below are rebuilt), for the flights; none while the deal is being served
  var dr0 = _td.dealRun, still = !D && !(dr0 && Date.now() < dr0.end + 120), go = still && mtFly(), pre = { fan: null, fans: [], hand: {} };
  if (go) { try { pre = mtSnap(); } catch (_) {} }
  // a penalty pick in these events (a 2 nobody could answer, or a manual Pick 2): plan the picture, so the bar / hand / note below agree with it
  var penShown = false;
  if (go && mtMotion() && ev.some(mtIsPen)) { try { mtPenPlan(v, ev); penShown = !!_td.auto; } catch (e2) { _td.auto = null; } }
  else if (over) _td.auto = null;
  var busy = mtAutoBusy(), my = !!v.yourTurn && !over && !busy, lag = mtAutoLag(v);
  var midNew = false, handNew = false, hid = mtHidden(), html, el;
  // top bar: my total, whose turn, the timer, the pot
  var turnTxt = over ? 'Counting' : v.dealIn > 0 ? 'Dealing' : busy ? (_td.auto.who === v.me ? 'Picking' : 'They pick') : my ? 'Your turn' : 'Their turn';
  tdEl('mtBar').innerHTML = '<div class="mt-tot"><small>Your cards</small><b>' + (g.mySum - lag.sum) + '</b></div>'
    + '<div class="mt-turn' + (my ? ' me' : '') + '"><div class="mt-ring" id="mtRing"><span id="mtSecs"></span></div><em>' + turnTxt + '</em></div>'
    + (v.tour ? '<div class="mt-pot tr"><small>' + esc(v.tour.name) + '</small><b>' + esc(v.tour.stage) + '</b></div>' : '<div class="mt-pot"><small>Pot</small><b>' + tdMoney(v.pot) + '</b></div>');
  // (a zone is only rebuilt when its content really changed, so a card still sliding or flying is never cut short by a repeat of the same picture)
  html = tdAvatar((v.opp || {}).tag, 'opp') + '<div class="mt-ot"><b>' + esc((v.opp || {}).tag || 'Player') + '</b><small>' + (v.oppAway ? 'Connection lost' : (g.oppCount - lag.opp) + (g.oppCount - lag.opp === 1 ? ' card' : ' cards')) + '</small></div>'
    + (rev ? '<div class="mt-fan rev" style="--n:' + (g.oppHand || []).length + '">' + mtSort(g.oppHand || []).map(function(c){ return mtCard(c, 'rv', 'tabindex="-1" disabled'); }).join('') + '</div>'
      : '<div class="mt-fan">' + Array.apply(null, Array(Math.min(g.oppCount, 12))).map(function(){ return mtBack('f'); }).join('') + '</div>');
  el = tdEl('mtOpp'); if (el._h !== html) { el.innerHTML = html; el._h = html; }
  // the middle: the stock, the table, the cutter suit
  var stockCls = (can.draw && my && !(can.play || []).length ? ' go' : '') + (g.pending && my ? ' pen' : '');   // (it glows only when picking is the only thing to do; with a valid card in hand a pick is still allowed)
  var top = g.top, prev = g.prev, empty = !top && !(g.pile && g.pile.length);   // an empty table (freeOpening, before the first card): the pile is only its soft dashed slot
  var tuMs = D && D.turnUp ? mtDealPlan(D.total, D.cards).turnUp : 0;
  html = '<button type="button" class="mt-stock' + stockCls + '" data-a="mtDraw" aria-label="Pick a card' + (g.cutSuit ? '. The cutter suit is ' + MT_NAME[g.cutSuit] : '') + '">' + mtCutHtml(g) + mtBack('s2') + mtBack('s1') + mtBack('s0') + '<b>' + (D ? g.stockCount + D.extra : g.stockCount) + '</b></button>'
    + '<div class="mt-pile' + (D && D.turnUp ? ' dealing' : '') + (empty ? ' slot' : '') + '" role="button" tabindex="0" data-a="mtPile" aria-label="' + (empty ? 'The table is empty' : 'Show played cards') + '"' + (D && D.turnUp ? ' style="--tu:' + tuMs + 'ms"' : '') + '>' + mtPileHtml(g, top, prev, D && D.turnUp) + '</div>';
  el = tdEl('mtMid'); if (el._h !== html) { el.innerHTML = html; el._h = html; midNew = true; _td.stockTok = (_td.stockTok || 0) + 1; }
  if (midNew && _td.spread) { var pw0 = el.querySelector('.mt-pile'); if (pw0) pw0.classList.add('away'); }   // the pile was rebuilt while the spread is open: its cards stay away
  // the note under the middle: what is going on
  var note = '', an = over ? '' : mtAutoNote(), openHint = false;
  if (over) note = '';
  else if (an) note = an;
  else if (busy) note = '';
  else if (empty && v.dealIn <= 0) { openHint = true; note = my ? 'You start. Play any card.' : 'Waiting for ' + esc((v.opp || {}).tag || 'the other player') + ' to start...'; }   // the opening: nothing on the table, the first player plays any card
  else if (g.pending) note = my ? 'Pick ' + g.pending + ' cards, or play a 2 to ' + ((g.rules || {}).twoAnswer === 'bounce' ? 'send it back' : 'stop it') : 'They must pick ' + g.pending + ' cards, or answer with a 2';
  else if (g.string && my) note = 'Play again';
  else if (!my && !over && v.dealIn <= 0 && !g.ask) note = 'Waiting for ' + esc((v.opp || {}).tag || 'the other player') + '...';
  tdEl('mtNote').innerHTML = note;
  tdEl('mtNote').className = 'mt-note' + (an ? ' got' : g.pending && !busy ? ' warn' : '') + (openHint ? ' open' : '');
  // my hand
  var W = (tdEl('tdMain') || {}).clientWidth || 360, n = mine.length, cw = 58, step = n <= 1 ? 0 : Math.min(cw + 6, Math.max(22, (W - 28 - cw) / (n - 1)));
  var playable = {}; (can.play || []).forEach(function(c){ playable[c] = 1; });
  html = '<div class="mt-hand' + (n > 8 ? ' wide' : '') + '" style="--st:' + (step - cw) + 'px;--n:' + n + '">' + mine.map(function(c, i){
    var cls = (playable[c] && my ? 'ok ' : my && !over ? 'dim ' : '');
    return mtCard(c, cls, 'style="--i:' + i + (hid[c] ? ';visibility:hidden' : '') + '" data-a="mtPlay"');
  }).join('') + '</div>';
  el = tdEl('mtMe'); if (el._h !== html) { el.innerHTML = html; el._h = html; handNew = true; }
  // buttons
  var acts = '';
  if (my && !over) {
    if (can.cut) acts += '<span class="mt-hint mt-cuthint">Tap your 7 to cut the game (' + (g.mySum - mtCutterVal(g)) + ' without it)</span>';   // no Cut button: playing the cutter 7 IS the cut
    if (can.draw && g.pending) acts += '<button type="button" class="mt-btn go" data-a="mtDraw">Pick ' + g.pending + '</button>';   // the stock is the plain "pick a card" button; only a penalty gets a labelled one
  } else acts = '<span class="mt-hint">' + (over ? '' : v.dealIn > 0 ? 'Dealing the cards...' : busy ? (_td.auto.who === v.me ? 'Picking cards...' : 'They are picking...') : 'Their turn') + '</span>';
  tdEl('mtActs').innerHTML = acts;
  if (D) mtDealRun(D);
  else if (go) { try { mtMoves(v, g, ev, pre, newMine, midNew, handNew); if (handNew) mtHandFlip(pre.hand, newMine, Object.keys(newMine).length ? 430 : 500); } catch (e) { try { console.error('mt motion', e); } catch (_) {} } }
  else mtFlyConfirm(g, ev);
  if (_td.sheet && (!v.yourTurn || over)) mtAskX();   // the turn moved on while a suit was being chosen
  mtAskSync(v, g, ev, over); mtTotals(v, g, rev);
  mtSyncTop(); (_td.flies || []).slice().forEach(mtFlyDone); _td.lastTop = g.top || '';
  // what just happened, in words
  ev.forEach(function(e){
    if (e.t === 'silenced') tdToast(e.seat === v.me ? 'You stopped the 2' : 'They stopped the 2');
    else if (e.t === 'bounce') tdToast(e.seat === v.me ? 'You sent the 2 back' : 'They sent the 2 back');
    else if (e.t === 'timeout') tdToast(e.seat === v.me ? 'Too slow: a card was played for you' : 'They were too slow');
    else if (mtIsPen(e) && !penShown) tdToast((e.seat === v.me ? 'You' : 'They') + ' picked ' + e.n + (e.n === 1 ? ' card' : ' cards'));   // with motion the note line says it, after the cards have flown
  });
  var sfx = [], prevTimeout = false;
  ev.forEach(function(e){
    if (e.t === 'timeout') { prevTimeout = e.seat === v.me; return; }
    if (e.t === 'play') { if (!e.cut && (e.seat !== v.me || prevTimeout)) sfx.push(mtRank(e.card) === '2' ? 'mt_two' : 'mt_play'); }   // (the cutter 7 is the sword, not a card snap; a 2 has its own dive tone)
    else if (e.t === 'draw') { if (mtIsPen(e) && penShown) return; if (e.seat !== v.me || (mtIsPen(e) && !penShown && e.auto)) for (var k = 0; k < Math.min(3, Math.max(1, e.n || 1)); k++) sfx.push('mt_draw'); }   // (a penalty pick with motion plays its sounds with the cards)
    else if (e.t === 'ask') { if (e.seat !== v.me) mtSfx('mt_ask'); }   // the Ace's wobble sounds together with the card
    else if (e.t === 'cut') mtSfx('mt_sword');   // both phones: the slash and the clang
    prevTimeout = false;
  });
  if (sfx.length) mtSfxQueue(sfx);
  if (v.yourTurn && !over && ev.length && !first) { try { if (navigator.vibrate) navigator.vibrate(18); } catch (_) {} }
  mtTick();
  connView(v);
}
/* ---- what the member does ---- */
async function mtSend(m){
  if (_td.spread) mtSpreadClose('fast');   // a move closes the played cards first
  if (_td.mvBusy || !_td.seat) return; var v = _td.view; if (!v || v.phase !== 'playing') return;
  _td.mvBusy = true; var mvT = setTimeout(function(){ _td.mvBusy = false; }, 6000);   // one move at a time: it stays shut until the server has answered (a safety release after 6 s if the answer never comes). Before, it re-opened after 120 ms and a fast tapper sent a card per tap, each one flying to the pile
  var F = m.t === 'play' ? (mtFlyFor(m.c) || mtFlyMine(m.c)) : null;   // the card leaves my hand at the tap and flies to the pile while the server answers (an Ace has been flying since the tap, waiting for its suit)
  if (F && F.hold) mtFlyRelease(F);
  var r = await post('/duel/move', { seat: _td.seat, m: m });
  clearTimeout(mvT); _td.mvBusy = false;
  if (r.status === 'success') { tdApply(r, Date.now()); return; }
  mtFlyEnd(F); mtAskDrop();   // the move did not go through: the clone goes away and the card is back in my hand
  if (r.code === 'GONE') { tdGone(); return; }
  if (r.code === 'DEALING') { tdToast('The cards are being dealt'); return; }
  if (r.code === 'OVER') { tdKick(); return; }
  tdToast(r.message || 'That did not work'); tdKick();
}
function mtBlock(){ var v = _td.view; return !v || v.phase !== 'playing' || !v.yourTurn || (_td.sheet ? true : false); }
window.mtPlay = function(el){
  var v = _td.view, c = el.dataset.c; if (!v || v.phase !== 'playing') return;
  if (_td.sheet) { mtAskX(); return; }   // another card tapped while a suit is being chosen: the Ace goes back first
  if (mtAutoBusy()) return;   // the cards of a penalty pick are still flying: the picture catches up first
  if (_td.mvBusy) return;   // a move is already on its way to the server: a second tap does nothing (no second card flies)
  if (!v.yourTurn) { tdToast(v.dealIn > 0 ? 'The cards are being dealt' : 'Wait for your turn'); return; }
  var can = v.g.can || {};
  if ((can.play || []).indexOf(c) < 0) {
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); mtSfx('mt_no', .7);
    tdToast(v.g.pending ? 'Play a 2, or pick the cards' : v.g.ask ? 'Play ' + MT_NAME[v.g.ask] + (can.draw ? ' or pick a card' : '') : 'That card does not match');
    return;
  }
  if (mtRank(c) === 'A' && (v.g.mine || []).length > 1) { if (!_td.sheet) mtSuitSheet(c); return; }   // (an Ace that finishes the game asks for nothing)
  if (!(can.cut && mtRank(c) === '7')) mtSfx(mtRank(c) === '2' ? 'mt_two' : 'mt_play');   // (the cutter 7 is played the same way, and the sword sounds when the server says it cut; a 2 has its own dive tone)
  mtSend({ t: 'play', c: c });
};
window.mtDraw = function(){ var v = _td.view; if (!v || v.phase !== 'playing' || mtAutoBusy()) return; if (_td.sheet) { mtAskX(); return; } if (!v.yourTurn) { tdToast('Wait for your turn'); return; } if (!(v.g.can || {}).draw) { tdToast(!v.g.top && !(v.g.pile && v.g.pile.length) ? 'The table is empty. Play any card.' : v.g.picks ? 'You have already picked this turn' : (v.g.can || {}).play && v.g.can.play.length ? 'Play a card, or pick when your turn allows' : 'No card left to pick'); mtSfx('mt_no', .7); return; } if (!(v.g.pending > 1 && mtMotion())) mtSfxQueue(v.g.pending > 1 ? ['mt_draw', 'mt_draw'] : ['mt_draw']); mtSend({ t: 'draw' }); };
function mtCutterVal(g){ var c = (g.mine || []).filter(function(x){ return mtRank(x) === '7' && x.slice(-1) === g.cutSuit; })[0]; return c ? 7 : 0; }
/* ---- asking for a suit (the Ace), the way the real app does it: the Ace takes off at the tap, 230 ms later a translucent panel with the four bare suit glyphs (2 x 2: hearts, clubs / spades, diamonds) pops in on the felt;
   tap one and the other three shrink into it while it grows to 1.6x. That one big glyph STAYS on the felt (on both phones) as the announcement until a card of that suit is played, then it shrinks away.
   No words, no toast (a hidden line of text is there for screen readers). Back / Escape / a tap on the bare felt takes the Ace back before a suit is chosen. ---- */
var MT_ASK_ORDER = ['H', 'C', 'S', 'D'];
function mtAskEl(){ return tdEl('mtAsk'); }
function mtAskGlyph(s){ return mtSuit(s, mtRed(s) ? 'red' : 'blk'); }
function mtAskMake(cls, html, label){
  var wrap = tdEl('tdPadWrap'), old = mtAskEl(); if (!wrap) return null; if (old && old.parentNode) old.parentNode.removeChild(old);
  var el = document.createElement('div'); el.id = 'mtAsk'; el.className = 'mt-ask ' + cls; el._t = Date.now(); if (label) el.setAttribute('aria-label', label);
  el.innerHTML = html; wrap.appendChild(el); return el;
}
function mtSuitSheet(card){
  if (_td.spread) mtSpreadClose('fast');
  if (!tdEl('tdPadWrap') || mtAskEl() && mtAskEl().classList.contains('pick') && !mtAskEl().classList.contains('chosen')) return; _td.sheet = card;
  var F = mtFlyMine(card, true), open = function(){
    if (_td.sheet !== card) return;
    var el = mtAskMake('pick', MT_ASK_ORDER.map(function(s){ return '<button type="button" class="' + (mtRed(s) ? 'red' : '') + '" data-a="mtAsk" data-s="' + s + '" aria-label="' + MT_NAME[s] + '">' + mtAskGlyph(s) + '</button>'; }).join(''), 'Ask for a suit');
    if (el) { el.setAttribute('role', 'group'); var b = el.querySelector('button'); try { if (b) b.focus({ preventScroll: true }); } catch (_) {} }
  };
  mtSfx(mtRank(card) === '2' ? 'mt_two' : 'mt_play');
  if (F && !mtRM()) setTimeout(open, 230); else open();
}
function mtFlyRelease(F){
  if (!F || !F.hold) return; F.hold = false; clearTimeout(F.t3); F.t3 = setTimeout(function(){ mtFlyEnd(F); }, 3500);
  if (F.landed) { clearTimeout(F.t2); F.t2 = setTimeout(function(){ mtFlyEnd(F); }, 1600); mtFlyDone(F); }
}
function mtAskDrop(){   // the panel goes away at once (a move that failed, the game ended)
  var el = mtAskEl(); if (el && el.parentNode) el.parentNode.removeChild(el);
}
window.mtAsk = function(el){
  var c = _td.sheet, s = el.dataset.s, pn = mtAskEl(); if (!c || !pn || !pn.classList.contains('pick') || pn.classList.contains('chosen')) return;
  _td.sheet = null; pn.dataset.suit = s; pn.dataset.pend = '1'; pn.classList.add('chosen');
  var btns = [].slice.call(pn.querySelectorAll('button')), sel = btns.filter(function(b){ return b.dataset.s === s; })[0], pr = pn.getBoundingClientRect(), pcx = pr.left + pr.width / 2, pcy = pr.top + pr.height / 2;
  btns.forEach(function(b){ var r = b.getBoundingClientRect(); b.style.setProperty('--tx', (pcx - r.left - r.width / 2).toFixed(1) + 'px'); b.style.setProperty('--ty', (pcy - r.top - r.height / 2).toFixed(1) + 'px'); if (b !== sel) b.disabled = true; });   // the other three shrink into the middle, where the chosen one grows to 1.6x
  sel.classList.add('sel'); pn.removeAttribute('aria-label'); pn.setAttribute('role', 'status');
  var vh = document.createElement('span'); vh.className = 'mt-vh'; vh.textContent = 'You asked for ' + MT_NAME[s]; pn.appendChild(vh);
  mtSfx('mt_ask');
  mtSend({ t: 'play', c: c, suit: s });
};
window.mtAskX = function(){   // the Ace goes back to the hand (nothing was sent)
  var c = _td.sheet; if (!c) return; _td.sheet = null;
  var el = mtAskEl(); if (el && el.classList.contains('pick') && !el.classList.contains('chosen')) { if (el.parentNode) el.parentNode.removeChild(el); }
  var F = mtFlyFor(c); if (F) { F.hold = false; mtFlyEnd(F); }
};
/* the announcement: shows while the server says an ask is open, from either phone; the other player's Ace gets the same panel with only the one big glyph */
function mtAskSync(v, g, ev, over){
  var el = mtAskEl(); if (_td.sheet) return;   // (I am still choosing)
  var want = !over && g.ask ? g.ask : '';
  if (want) {
    if (el && el.dataset.suit === want && !el.classList.contains('out')) { el.dataset.pend = ''; return; }
    var fresh = ev.some(function(e){ return e.t === 'ask'; });
    el = mtAskMake('one' + (fresh && !mtRM() ? ' pop' : ''), '<i class="g ' + (mtRed(want) ? 'red' : 'blk') + '">' + mtAskGlyph(want) + '</i><span class="mt-vh">Suit asked: ' + MT_NAME[want] + '</span>', null);
    if (el) { el.dataset.suit = want; el.setAttribute('role', 'status'); }
  } else if (el && !el.classList.contains('out') && !(el.classList.contains('pick') && !el.classList.contains('chosen'))) {
    if (el.dataset.pend === '1' && Date.now() - (el._t || 0) < 6000 && !over) return;   // my own ask is on its way to the server
    el.classList.add('out'); setTimeout(function(){ if (el.parentNode && el.classList.contains('out')) el.parentNode.removeChild(el); }, 340);
  }
}
/* the two total circles of the cut: the other player's top left of the felt, mine bottom left */
function mtTotals(v, g, rev){
  var el = tdEl('mtTots'), wrap = tdEl('tdPadWrap'); if (!wrap) return;
  if (!rev || !g.totals) { if (el && el.parentNode) el.parentNode.removeChild(el); return; }
  if (el) return;
  var mine = g.totals[v.me], theirs = g.totals[1 - v.me];
  el = document.createElement('div'); el.id = 'mtTots'; el.className = 'mt-tots';
  el.innerHTML = '<span class="mt-tc opp" role="img" aria-label="Their cards add up to ' + theirs + '">' + theirs + '</span><span class="mt-tc me" role="img" aria-label="Your cards add up to ' + mine + '">' + mine + '</span>';
  wrap.appendChild(el);
}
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
  return 'Card total ' + (h.myTotal || 0) + ' to ' + (h.oppTotal || 0) + (y === 'voided' ? ' - cancelled' : (h.pts > 0 ? ' - +' + h.pts + ' pts' : ''));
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
  if (v.tour) { sub = w ? 'Well played! Go back to the tournament to see what comes next.' : d ? 'Nobody won, so this game will be played again.' : 'Go back to the tournament to see where you stand.'; why = mtWhyText(v, w, d); if (ab || v.why === 'disconnected' || v.why === 'quit') sub = why + ' ' + sub; if (ab || v.why === 'disconnected' || v.why === 'quit') why = ''; }
  var offIc = ab || (!w && v.why === 'disconnected');
  var bal = Number((S.acct || {}).walletBalance) || 0, t = ((_td.cfg || {}).tiers || [])[_td.tier], can = t ? bal + 0.5 >= t.stake : false;
  var theirs = (g.oppHand || []).length ? '<div class="mt-reveal"><small>Their cards</small><div>' + mtSort(g.oppHand).map(mtMini).join('') + '</div></div>' : '';
  var proof = g.seed ? '<details class="mt-proof"><summary>Fair shuffle proof</summary><p>Shown before the game: <code>' + esc(String(g.commit || '').slice(0, 16)) + '...</code></p><p>Secret seed, shown now: <code>' + esc(String(g.seed).slice(0, 16)) + '...</code></p><p>The deck is built from the seed, and the seed matches the fingerprint you were shown. Nothing was changed during the game.</p>' + (g.rules ? '<p>Rules of this game: ' + g.rules.handSize + ' cards each, cut under ' + g.rules.cutLimit + '.</p>' : '') + '</details>' : '';
  var zin = _td.zin; _td.zin = false;
  main.innerHTML = '<div class="td-res ' + (w ? 'w' : d ? 'd' : 'l') + (zin ? ' zin' : '') + (v.tour ? ' tr' : '') + '">'
    + (w ? '<div class="mt-trophy">' + MT_TROPHY + '</div>' : '<div class="td-medal">' + (offIc ? TD_ICON.nowifi : d ? TD_ICON.flag : TD_ICON.cards) + '</div>') + '<h2>' + title + '</h2><p>' + sub + '</p>'
    + '<div class="td-amt ' + (w ? 'g' : d ? '' : 'r') + '"><small>' + CUR + '</small><b id="tdAmt">' + amt + '</b></div>'
    + (v.pts > 0 ? '<div class="mt-ptsline">+' + v.pts + ' pts</div>' : '')
    + '<div class="td-score"><div>' + tdAvatar('you', 'me') + '<small>You</small><b>' + (v.myTotal || 0) + '</b><em>' + (v.myCards || 0) + ' left</em></div><div class="td-sbar"><i style="width:50%"></i></div><div>' + tdAvatar((v.opp || {}).tag, 'opp') + '<small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTotal || 0) + '</b><em>' + (v.oppCards || 0) + ' left</em></div></div>'
    + (why ? '<p class="mt-why">' + esc(why) + '</p>' : '') + theirs + tdEmoRow()
    + '<div class="td-newbal"><small>Wallet balance</small><b>' + CUR + ' ' + tdMoney(bal) + '</b></div>' + proof
    + (v.tour ? '<button type="button" class="td-cta" onclick="trBack()">' + TR_IC.trophy + '<span>Back to the tournament</span></button></div>'
      : '<button type="button" class="td-cta" onclick="tdAgain()">' + TD_ICON.cards + '<span>' + (can ? 'Play again' : 'Back to lobby') + '</span></button>'
      + '<button type="button" class="td-btn alt" onclick="tdLobby()">Back to lobby</button></div>');
  try { if (navigator.vibrate) navigator.vibrate(w ? [30, 40, 30, 40, 60] : 30); } catch (e) {}
  if (!w && !d && _td.loseFor !== v.duelId) { _td.loseFor = v.duelId; mtSfx('mt_lose'); }   // I lost (a cut, the count, running out of time, a disconnect or a quit)
  if (w) { mtSfx('mt_win'); try { if (window.mtConfetti) window._mtShow = window.mtConfetti({ origin: 'both', intensity: 1, duration: 3800, zIndex: 9000 }); } catch (e) {} tdCountUp(tdEl('tdAmt'), Number(v.net) || 0, '+', 2400); }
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
