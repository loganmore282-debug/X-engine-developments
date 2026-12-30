/* ====================== MATATU LEAGUE: TOURNAMENTS (member screens) ======================
   The lobby has two parts: "2x Games" (the quick head-to-head, the winner takes the whole pot) and "Tournaments" (this file). A tournament has a fixed number of places and a joining fee;
   when every place is taken registration closes and it begins: groups of 4 (top 2 go through), then knockout rounds, then the Grand Final. The champion takes the owner's share of the pool.
   Everything the server decides is read from /tour/list and /tour/info; this file only draws it. The games themselves are the ordinary Matatu table (a tournament game has no pot). */
var _tr = { list: null, listSig: '', listT: 0, info: null, id: '', name: '', sig: '', pollT: 0, cdT: 0, skew: 0, confirm: '', busy: false, inflight: false, bars: {} };
try { _td.league = localStorage.getItem('mt_league') === 'tour' ? 'tour' : 'duo'; } catch (_) { _td.league = 'duo'; }
var TR_IC = {
  trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a2 2 0 0 0 0 4h3M16 6h3a2 2 0 0 1 0 4h-3"/><path d="M12 13v4M8.5 20h7M9.5 17h5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.2 2.7-5 6-5s6 1.8 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M17 14.2c2.4 0 4.2 1.4 4.2 4"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v13M6.5 13 12 18.5 17.5 13"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>'
};
var trMoney = function(n){ return CUR + ' ' + tdMoney(n); };
var trN = function(n){ return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };   // 2048 -> 2,048
function trNow(){ return Date.now() + (_tr.skew || 0); }   // the server's clock
function trTime(ms){ var s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60); return m + ':' + ('0' + (s % 60)).slice(-2); }
function trCd(end){ return '<b class="tr-cd" data-cd="' + (Number(end) || 0) + '">' + trTime((Number(end) || 0) - trNow()) + '</b>'; }

/* ---- the link a member shares and the link that opens a tournament ---- */
function trLinkType(){
  try {
    var q = new URLSearchParams(location.search), tp = q.get('tour');
    if (tp) { sessionStorage.setItem('mt_tour', String(tp).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)); q.delete('tour'); var rest = q.toString(); history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '')); }
    return sessionStorage.getItem('mt_tour') || '';
  } catch (_) { return ''; }
}
trLinkType();   // read at once: a link opened before signing in keeps its tournament through the sign-up
window.trDeepLink = async function(){
  var tp = trLinkType(); if (!tp || !S.uid) return;
  try { sessionStorage.removeItem('mt_tour'); } catch (_) {}
  var r = await getj('/tour/info?type=' + encodeURIComponent(tp));
  if (r.status !== 'success') { toast(r.message || 'That tournament is not available.'); return; }
  _tr.id = r.id; _tr.name = r.name; _tr.info = r; _tr.sig = ''; _tr.confirm = '';
  if (_td.phase === 'lobby') { _td.phase = 'tour'; tdRender(); }
};
function trShareUrl(typeId){ return shareOrigin() + '/reg?code=' + encodeURIComponent(String((S.acct || {}).referralCode || '').toLowerCase()) + '&tour=' + encodeURIComponent(typeId || ''); }
window.trShare = function(){
  var i = _tr.info; if (!i) return; var u = trShareUrl(i.typeId);
  var text = 'Join the ' + i.name + ' tournament on Matatu. Joining fee ' + trMoney(i.fee) + ', the champion takes ' + trMoney(i.prize) + '.';
  if (navigator.share) { navigator.share({ title: 'Matatu ' + i.name + ' tournament', text: text, url: u }).catch(function(){}); }
  else copyText(text + ' ' + u, 'Link copied');
};

/* ---- the League switch at the top of the lobby ---- */
window.trSwitch = function(){
  var t = _td.league === 'tour';
  return '<div class="tr-lg"><div class="tr-lg-h"><i>' + TR_IC.trophy + '</i><b>Matatu League</b></div>'
    + '<div class="tr-seg" role="tablist"><button type="button" role="tab" class="' + (t ? '' : 'on') + '" onclick="trLeague(\'duo\')">2x Games</button><button type="button" role="tab" class="' + (t ? 'on' : '') + '" onclick="trLeague(\'tour\')">Tournaments</button></div></div>';
};
window.trLeague = function(k){
  _td.league = k === 'tour' ? 'tour' : 'duo'; try { localStorage.setItem('mt_league', _td.league); } catch (_) {}
  try { sndPlay('sel'); } catch (_) {}
  var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b);
};

/* ---- the list of tournaments ---- */
function trCard(t){
  var pct = Math.min(100, Math.round(t.joined * 100 / Math.max(1, t.cap)));
  return '<button type="button" class="tr-card' + (t.mine ? ' mine' : '') + '" onclick="trOpen(\'' + esc(t.id) + '\')">'
    + '<span class="tr-ic">' + TR_IC.trophy + '</span>'
    + '<span class="tr-mid"><b>' + esc(t.name) + '</b><small>Joining fee ' + trMoney(t.fee) + '</small><span class="tr-bar"><i data-k="c:' + esc(t.id) + '" data-to="' + pct + '" style="width:' + pct + '%"></i></span><small>' + trN(t.joined) + ' / ' + trN(t.cap) + ' players</small></span>'
    + '<span class="tr-end"><small>Champion wins</small><b>' + trMoney(t.prize) + '</b><em class="tr-pill' + (t.mine ? ' in' : '') + '">' + (t.mine ? 'Joined' : 'Join') + '</em></span></button>';
}
function trMineCard(t){
  var chip = t.status === 'full' ? 'Starting' : t.status === 'paying' ? 'Finishing' : t.out ? 'Out' : 'Playing';
  return '<button type="button" class="tr-card mine run" onclick="trOpen(\'' + esc(t.id) + '\')"><span class="tr-ic">' + TR_IC.trophy + '</span><span class="tr-mid"><b>' + esc(t.name) + '</b><small>' + trN(t.cap) + ' players - champion wins ' + trMoney(t.prize) + '</small></span><span class="tr-end"><em class="tr-pill ' + (t.out ? 'out' : 'in') + '">' + chip + '</em></span></button>';
}
/* a bar that changes SLIDES to its new width (a join, a leave); the page is drawn again each time, so the old width is remembered here and the bar is first drawn there.
   The bar on a tournament page also grows from empty the first time the page opens. */
function trBars(root){
  try {
    root.querySelectorAll('.tr-bar i[data-k]').forEach(function(el){
      var k = el.getAttribute('data-k'), to = Number(el.getAttribute('data-to')) || 0, first = el.getAttribute('data-first') === '0';
      var from = (k in _tr.bars) ? _tr.bars[k] : (first ? 0 : to); _tr.bars[k] = to;
      if (from === to) return;
      el.style.width = from + '%'; void el.offsetWidth;
      requestAnimationFrame(function(){ requestAnimationFrame(function(){ el.style.width = to + '%'; }); });
    });
  } catch (_) {}
}
window.trRenderList = function(main){
  var d = _tr.list, head = '<div class="td-lobby tr-lob">' + trSwitch();
  if (!d) { main.innerHTML = head + '<div class="nomore"><i class="spk"></i></div></div>'; trListLoad(); trListStart(); return; }
  if (d.enabled === false) { main.innerHTML = head + '<div class="td-empty">Tournaments are not available right now.</div></div>'; trListStart(); return; }
  var mine = (d.mine || []).map(trMineCard).join(''), cards = (d.tournaments || []).map(trCard).join('');
  var recent = (d.recent || []).slice(0, 5).map(function(x){ return '<div class="td-h w"><span class="td-hc">CHAMP</span><div><b>' + esc(x.champion) + '</b><small>' + esc(x.name) + ' - ' + trN(x.cap) + ' players</small></div><em>+' + tdMoney(x.payout) + '</em></div>'; }).join('');
  main.innerHTML = head
    + '<section class="tr-intro"><h3>Win the whole pool</h3><p>Pay the joining fee, play your group, then the knockout rounds. The champion takes <b>' + (d.champPct || 75) + '%</b> of the pool.</p></section>'
    + (mine ? '<h4 class="td-h4">MY TOURNAMENTS</h4><div class="tr-list">' + mine + '</div>' : '')
    + '<h4 class="td-h4">JOIN A TOURNAMENT</h4><div class="tr-list">' + (cards || '<div class="td-empty">No tournaments are open right now.</div>') + '</div>'
    + (recent ? '<h4 class="td-h4">RECENT CHAMPIONS</h4><div class="td-hist">' + recent + '</div>' : '') + '</div>';
  trBars(main); trListStart();
};
async function trListLoad(){
  var r = await getj('/tour/list'); if (r.status !== 'success') return;
  var sig = JSON.stringify([r.enabled, r.tournaments, r.mine, r.recent]);
  var first = !_tr.list; _tr.list = r;
  if (first || sig !== _tr.listSig) { _tr.listSig = sig; var b = tdEl('tdLobbyBox'); if (b && _td.league === 'tour' && _td.phase === 'lobby' && cur().name === 'home' && !busyInput()) tdRenderLobby(b); }
}
function trListStart(){
  if (_tr.listT) return;
  _tr.listT = setInterval(function(){
    if (document.hidden) return;
    if (_td.league !== 'tour' || _td.phase !== 'lobby' || !tdEl('tdLobbyBox') || cur().name !== 'home') { clearInterval(_tr.listT); _tr.listT = 0; return; }
    trListLoad();
  }, 4000);
}

/* ---- one tournament ---- */
window.trOpen = function(id){
  var t = ((_tr.list || {}).tournaments || []).concat((_tr.list || {}).mine || []).find(function(x){ return x.id === id; });
  _tr.id = id; _tr.name = t ? t.name : ''; _tr.info = null; _tr.sig = ''; _tr.confirm = '';
  try { sndPlay('sel'); } catch (_) {}
  _td.phase = 'tour'; tdRender();
};
function trPollStop(){ clearTimeout(_tr.pollT); _tr.pollT = 0; clearInterval(_tr.cdT); _tr.cdT = 0; }
function trPollStart(){
  if (_tr.pollT) return;
  var step = function(){ _tr.pollT = 0; if (_td.phase !== 'tour') return; trFetch().then(function(){ if (_td.phase === 'tour') { var m = (_tr.info || {}).match; _tr.pollT = setTimeout(step, m && (m.status === 'ready' || m.status === 'live') ? 900 : 2000); } }); };
  _tr.pollT = setTimeout(step, 1200);
  if (!_tr.cdT) _tr.cdT = setInterval(function(){
    if (_td.phase !== 'tour') return;
    document.querySelectorAll('.tr-cd').forEach(function(el){ var e = Number(el.getAttribute('data-cd')) || 0; el.textContent = trTime(e - trNow()); });
  }, 500);
}
async function trFetch(){
  if (_td.phase !== 'tour' || !_tr.id || _tr.inflight) return; _tr.inflight = true;
  var id = _tr.id, r; try { r = await getj('/tour/info?id=' + encodeURIComponent(id)); } catch (_) { r = null; }
  _tr.inflight = false;
  if (_td.phase !== 'tour' || id !== _tr.id) return;
  if (!r || r.status !== 'success') { if (!_tr.info && r && r.message) { tdToast(r.message); _td.phase = 'lobby'; tdRender(); } return; }
  _tr.skew = (Number(r.serverNow) || Date.now()) - Date.now(); _tr.info = r; _tr.name = r.name; tdSetBal(r.walletBalance);
  var m = r.match;
  if (m && m.status === 'live' && m.seat) { trEnterGame(r, m); return; }   // the game is on: straight to the table
  var sig = JSON.stringify([r.state, r.joined, r.stage, r.round, r.roundDone, r.mine, r.match, r.me, r.group, r.champion, r.nextAt, r.startAt]);
  if (sig !== _tr.sig) { _tr.sig = sig; trPaint(); }
}
function trEnterGame(r, m){
  trPollStop(); _td.tourId = r.id; _td.seat = m.seat; _td.result = null;
  try { sndPlay('trade'); } catch (_) {}
  tdStartPoll();
}
function trPaint(){
  var main = tdEl('tdMain'); if (!main || _td.phase !== 'tour') return;
  var top = main.scrollTop; trRenderDetail(main); main.scrollTop = top;
}
window.trBack = function(){   // from the result of a tournament game
  try { if (window._mtShow) window._mtShow.stop(); } catch (e) {}
  tdStopPoll(); _td.seat = null; _td.result = null; _td.view = null; _tr.sig = ''; _td.phase = 'tour'; tdRender(); refreshAccountQuiet().catch(function(){});
};
/* joining and leaving ask with the app's own prompt (the same one that asks to allow notifications) */
window.trAsk = function(k){
  var i = _tr.info; if (!i) return; var fee = trMoney(i.fee);
  if (k === 'join') dialog({ title: 'Join ' + i.name + '?', text: 'Join the ' + i.name + ' tournament for ' + fee + '. The joining fee leaves your wallet now. You can leave and get it back until every place is taken.', ok: 'Yes, join', no: 'Cancel', onOk: function(){ trJoin(); } });
  else if (k === 'leave') dialog({ title: 'Leave tournament?', text: 'Your joining fee of ' + fee + ' comes back to your wallet.', ok: 'Leave', no: 'Stay', onOk: function(){ trLeave(); } });
};
window.trJoin = async function(){
  var i = _tr.info; if (!i || _tr.busy) return;
  var bal = Number((S.acct || {}).walletBalance) || 0; if (bal + 0.5 < i.fee) { go('deposit'); return; }
  _tr.busy = true; try { sndPlay('trade'); } catch (_) {}
  var r = await post('/tour/join', { id: i.id }); _tr.busy = false; _tr.confirm = '';
  if (r.status !== 'success') {
    if (r.code === 'NEEDS_DEPOSIT') { tdToast(r.message || 'Make your first deposit to play'); setTimeout(function(){ go('deposit'); }, 700); return; }
    tdToast(r.message || 'Could not join'); await trFetch(); _tr.sig = ''; trPaint(); return;
  }
  _tr.info = r; _tr.list = null; tdSetBal(r.walletBalance); _tr.sig = ''; trPaint(); refreshAccountQuiet().catch(function(){});
  tdToast(r.state === 'full' ? 'You are in. The tournament is full and begins soon.' : 'You joined the ' + r.name + ' tournament.');
};
window.trLeave = async function(){
  var i = _tr.info; if (!i || _tr.busy) return; _tr.busy = true;
  var r = await post('/tour/leave', { id: i.id }); _tr.busy = false; _tr.confirm = '';
  if (r.status !== 'success') { tdToast(r.message || 'Could not leave'); await trFetch(); _tr.sig = ''; trPaint(); return; }
  _tr.info = r; _tr.list = null; tdSetBal(r.walletBalance); _tr.sig = ''; trPaint(); refreshAccountQuiet().catch(function(){});
  tdToast('You left. Your joining fee is back in your wallet.');
};
window.trPlay = async function(){
  var i = _tr.info; if (!i || _tr.busy) return; _tr.busy = true; try { sndPlay('trade'); } catch (_) {}
  var r = await post('/tour/play', { id: i.id }); _tr.busy = false;
  if (r.status !== 'success') { tdToast(r.message || 'Could not start'); await trFetch(); return; }
  _tr.skew = (Number(r.serverNow) || Date.now()) - Date.now(); _tr.info = r; _tr.sig = ''; trPaint();
};

/* ---- the page ---- */
function trStageLine(s, k, n){
  if (s.id === 'group') return { a: trN(s.players) + ' players in the tournament', b: '4 players in each group', c: 'Top 2 qualify \u00b7 Bottom 2 eliminated' };
  if (s.players === 2) return { a: '2 finalists \u00b7 1 champion', b: '', c: '' };
  return { a: trN(s.players) + (k === 1 ? ' qualified players' : ' players'), b: '', c: '' };
}
function trFlow(i){
  var st = i.stages || [], html = '';
  st.forEach(function(s, k){
    var now = i.state === 'running' && i.stage === s.name, fin = s.players === 2, ln = trStageLine(s, k, st.length), g = s.id === 'group';
    html += '<div class="tr-stage' + (now ? ' now' : '') + (fin ? ' final' : '') + '"><small>' + (fin ? '<i>' + TR_IC.trophy + '</i>' : '') + esc(s.name).toUpperCase() + '</small><b>' + (g ? '4 Players' : esc(ln.a)) + '</b>' + (g ? '<em>' + esc(ln.c) + '</em>' : '') + '</div>'
      + (k < st.length - 1 ? '<i class="tr-arr">' + TR_IC.down + '</i>' : '');
  });
  return html;
}
function trHow(i){
  var steps = ['Player selects a tournament.', 'Player pays the joining fee.', 'Player gets assigned to a group.', 'Group competitions begin.', 'Top players advance through elimination rounds.',
    'The final champion receives ' + (i.champPct || 75) + '% of the total pool.', 'Platform house fee is ' + (100 - (i.champPct || 75)) + '%.'];
  return '<ol class="tr-how">' + steps.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>'
    + '<p class="tr-fine">Tournaments have a fixed number of players. Once all the places are taken, registration closes and the tournament begins. Your game opens at the start of each round: tap Play within the time shown, or your opponent wins by walkover.</p>';
}
function trGroup(i){
  var g = i.group; if (!g || !g.rows) return '';
  return '<h4 class="td-h4">' + esc(g.name).toUpperCase() + '</h4><div class="tr-tbl"><div class="tr-tr th"><span>#</span><span>Player</span><span>W</span><span>L</span><span>Cards</span></div>'
    + g.rows.map(function(r){ return '<div class="tr-tr' + (r.you ? ' you' : '') + (r.qualified ? ' q' : '') + '"><span>' + r.rank + '</span><span>' + esc(r.tag) + (r.you ? ' (you)' : '') + '</span><span>' + r.wins + '</span><span>' + r.losses + '</span><span>' + (r.margin > 0 ? '+' : '') + r.margin + '</span></div>'; }).join('')
    + '<p class="tr-fine">The top 2 qualify. Order: wins, then the card margin (the other player\'s cards left minus yours).</p></div>';
}
function trMatch(i){
  var m = i.match; if (!m) return '';
  var vs = '<div class="tr-vs"><span>You</span><i>vs</i><span>' + esc(m.opp.tag) + '</span></div>', body = '';
  if (m.status === 'ready') {
    if (!m.iReady) body = '<p>Tap Play when you are ready. You have ' + trCd(m.joinBy) + ' left. If you do not, your opponent wins by walkover.</p>' + (m.note === 'level' || m.note === 'voided' ? '<p class="tr-fine">The last game ended level, so it is played again.</p>' : '') + '<button type="button" class="td-cta tr-main" onclick="trPlay()">' + TR_IC.play + '<span>Play</span></button>';
    else body = '<p class="tr-wait"><i></i>Waiting for ' + esc(m.opp.tag) + (m.oppReady ? ' to start' : ' to tap Play') + '... ' + trCd(m.joinBy) + '</p>';
  } else if (m.status === 'live') body = '<p class="tr-wait"><i></i>Your game is starting...</p>';
  return '<div class="tr-match"><small>' + esc(m.stage).toUpperCase() + '</small>' + vs + body + '</div>';
}
function trState(i){
  var me = i.me || {}, fee = trMoney(i.fee), bal = Number((S.acct || {}).walletBalance) || 0, left = Math.max(0, i.cap - i.joined);
  if (i.state === 'cancelled') return '<div class="tr-note"><b>Cancelled</b><p>This tournament was cancelled and every joining fee was returned.</p></div>';
  if (i.state === 'done') {
    if (me.champion) return '<div class="tr-champ"><i>' + TR_IC.trophy + '</i><h3>You are the champion!</h3><p>' + trMoney(i.payout) + ' is in your wallet.</p></div>';
    return '<div class="tr-note"><b>Finished</b><p>Champion: ' + esc(i.champion || 'Player') + ' won ' + trMoney(i.payout) + '.</p>' + (i.mine ? '<p>Thank you for playing.</p>' : '') + '</div>';
  }
  if (i.state === 'open') {
    if (!i.mine) {
      if (left <= 0) return '<div class="tr-note"><b>Full</b><p>All the places are taken. Registration is closed.</p></div>';
      return '<button type="button" class="td-cta tr-main" onclick="' + (bal + 0.5 >= i.fee ? 'trAsk(\'join\')' : 'go(\'deposit\')') + '">' + (bal + 0.5 >= i.fee ? TR_IC.users + '<span>Join for ' + fee + '</span>' : '<span>Not enough balance - Add funds</span>') + '</button>';
    }
    var lv = '<button type="button" class="tr-btn" onclick="trAsk(\'leave\')">Leave and get my fee back</button>';
    return '<div class="tr-in"><i>' + TR_IC.check + '</i><div><b>You are in</b><small>Waiting for ' + trN(left) + ' more ' + (left === 1 ? 'player' : 'players') + '. The tournament begins when every place is taken.</small></div></div>'
      + '<button type="button" class="td-cta tr-main" onclick="trShare()">' + TR_IC.share + '<span>Share and invite players</span></button>' + lv;
  }
  if (i.state === 'full') return '<div class="tr-in"><i>' + TR_IC.clock + '</i><div><b>All the places are taken</b><small>Registration is closed. ' + (i.mine ? 'The first games open in ' : 'The tournament begins in ') + trCd(i.startAt) + '</small></div></div>';
  // running (or paying the champion)
  var head = '<div class="tr-round"><small>NOW PLAYING</small><b>' + esc(i.stage || 'Starting') + (i.round ? ' \u00b7 Round ' + i.round + ' of 3' : '') + '</b>' + (i.roundTotal ? '<em>' + i.roundDone + ' of ' + i.roundTotal + ' games finished</em>' : '') + '</div>';
  if (!i.mine) return head + '<button type="button" class="tr-btn" onclick="trShare()">' + TR_IC.share + '<span>Share this tournament</span></button>';
  if (me.out) return head + '<div class="tr-out"><b>You are out</b><p>You went out at the ' + esc(me.out) + '. Thank you for playing.</p></div>';
  if (i.match) return head + trMatch(i);
  var l = me.last, msg = !l ? 'Your game for this round is not ready yet.' : l.won ? 'You won your game. Well played!' : l.draw ? 'Your game had no winner.' : 'You did not win that game.';
  return head + '<div class="tr-in"><i>' + TR_IC.clock + '</i><div><b>' + esc(msg) + '</b><small>' + (i.nextAt ? 'The next round opens in ' + trCd(i.nextAt) : 'Waiting for the other games to finish. Your next game opens as soon as the round starts.') + '</small></div></div>';
}
window.trRenderDetail = function(main){
  var i = _tr.info;
  if (!i) { main.innerHTML = '<div class="tr-pg"><div class="nomore"><i class="spk"></i></div></div>'; trFetch(); trPollStart(); return; }
  var pct = Math.min(100, Math.round(i.joined * 100 / Math.max(1, i.cap))), chip = i.state === 'open' ? 'Open' : i.state === 'full' ? 'Starting soon' : i.state === 'running' ? 'Playing' : i.state === 'done' ? 'Finished' : i.state === 'paying' ? 'Finishing' : 'Cancelled';
  main.innerHTML = '<div class="tr-pg"><section class="tr-hero"><span class="tr-trophy">' + TR_IC.trophy + '</span><div class="tr-ht"><h3>' + esc(i.name) + '</h3><em class="tr-chip ' + esc(i.state) + '">' + chip + '</em></div>'
    + '<div class="tr-prize"><small>Champion wins</small><b>' + trMoney(i.prize) + '</b></div>'
    + '<div class="tr-facts"><span><small>Joining fee</small><b>' + trMoney(i.fee) + '</b></span><span><small>Players</small><b>' + trN(i.joined) + ' / ' + trN(i.cap) + '</b></span><span><small>Total pool</small><b>' + trMoney(i.fee * i.cap) + '</b></span></div>'
    + '<div class="tr-bar big"><i data-k="h:' + esc(i.id) + '" data-to="' + pct + '" data-first="0" style="width:' + pct + '%"></i></div><small class="tr-split">Champion ' + (i.champPct || 75) + '% \u00b7 House fee ' + (100 - (i.champPct || 75)) + '%</small></section>'
    + '<div class="tr-state">' + trState(i) + '</div>' + trGroup(i)
    + '<h4 class="td-h4">HOW IT WORKS</h4>' + trHow(i)
    + '<h4 class="td-h4">THE ROAD TO THE FINAL</h4><div class="tr-flow">' + trFlow(i) + '</div></div>';
  trBars(main); trPollStart();
};
