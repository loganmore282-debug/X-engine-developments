# --- typo from the wording change
src=src.replace("Your entry feeake is back.","Your entry fee is back.")
# --- boost: the round's own boost (level and the exact second it ends, on the server's clock)
a="  _td.view = v;\n  if (v.maxTps) _td.maxTps = v.maxTps;"
assert a in src
src=src.replace(a,a+"\n  if (v.duelId) _td.boost = v.boost && v.boost.until ? v.boost : null;",1)
# --- the boost bar under the tap circle
a="""    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'"""
assert a in src
src=src.replace(a,"    + tdBoostBar()\n"+a,1)
a="function tdPaintBattle(v){"
assert a in src
src=src.replace(a,"""function tdLeft(ms){ var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h > 0 ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m > 0 ? m + 'm ' + (s % 60 < 10 ? '0' : '') + (s % 60) + 's' : s + 's'; }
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
"""+a,1)
a="  var secs = tdEl('tdSecs'); if (secs) {"
assert a in src
src=src.replace(a,"  tdBoostTick(now);\n"+a,1)
# --- Home: Live Duels | My Duels
a="""    + '<h4 class="td-h4">Your recent duels</h4><div class="td-hist">' + (hist || '<div class="td-empty">No duels yet. Your first one is waiting.</div>') + '</div></div>';"""
assert a in src
src=src.replace(a,"""    + '<div id="tdBchipBox">' + tdBoostChip() + '</div>'
    + '<div class="td-tabs2"><button type="button" class="' + (_td.homeTab !== 'my' ? 'on' : '') + '" onclick="tdHomeTab(\\'live\\')">Live Duels</button><button type="button" class="' + (_td.homeTab === 'my' ? 'on' : '') + '" onclick="tdHomeTab(\\'my\\')">My Duels</button></div>'
    + '<div class="td-hist" id="tdHomeList">' + (_td.homeTab === 'my' ? (hist || '<div class="td-empty">No duels yet. Your first one is waiting.</div>') : tdLiveHtml()) + '</div></div>';
  tdLiveStart();""",1)
a="function tdRenderLobby(main){"
assert a in src
src=src.replace(a,"""function tdBoostChip(){
  var b = (S.acct || {}).boost, now = Date.now(); if (!b || !b.until) return '';
  var left = b.until - (b.now + (now - (S.acctAt || now))); if (!(left > 0)) return '';
  return '<button type="button" class="td-bchip" onclick="go(\\'boosts\\')"><span>' + TD_ICON.bolt + '</span><b>+' + b.level + ' boost</b><em>' + tdLeft(left) + ' left</em></button>';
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
"""+a,1)

# ---- SPEED: Find opponent answers at once; the lobby paints from the last known entry fees ----
a="""  _td.busy = true; var gob = tdEl('tdGo'); if (gob) gob.disabled = true;
  var r = await post('/duel/join', { tier: t.tier, seconds: _td.secs, v: c.v });
  _td.busy = false; if (gob) gob.disabled = false;
  if (r.stale) return;
  if (r.status !== 'success') {"""
b="""  _td.busy = true; var gob = tdEl('tdGo'); if (gob) gob.disabled = true;
  // the searching screen opens at once; the server's answer fills it in (and puts the lobby back if it said no)
  _td.pend = true; _td.cancelAsk = false;
  _td.view = { phase: 'searching', stake: t.stake, seconds: _td.secs, searchLeft: 30000, searchTotal: 30000, online: 1 };
  _td.phase = 'searching'; tdRender(); tdPaintSearch(_td.view);
  var cb = tdEl('tdCancelBtn'); if (cb) cb.classList.add('wait');
  var r = await post('/duel/join', { tier: t.tier, seconds: _td.secs, v: c.v });
  _td.busy = false; _td.pend = false; if (gob) gob.disabled = false;
  if (r.stale || r.status !== 'success') {
    if (!(r.status !== 'success' && r.code === 'ACTIVE' && r.seat)) { _td.phase = 'lobby'; _td.view = null; _td.cancelAsk = false; tdRender(); }
  }
  if (r.stale) return;
  if (r.status !== 'success') {"""
assert a in src; src=src.replace(a,b,1)
a="  _td.seat = r.seat; tdSetBal(r.walletBalance); tdApply(r, Date.now());\n  tdStartPoll();\n};"
b="  _td.seat = r.seat; tdSetBal(r.walletBalance); tdApply(r, Date.now());\n  if (_td.cancelAsk && r.phase === 'searching') { _td.cancelAsk = false; _td.phase = 'searching'; tdCancel(); return; }\n  _td.cancelAsk = false; var cb2 = tdEl('tdCancelBtn'); if (cb2) cb2.classList.remove('wait');\n  tdStartPoll();\n};"
assert a in src; src=src.replace(a,b,1)
a="  if (!_td.seat || _td.phase !== 'searching') return;\n  var b = tdEl('tdCancelBtn');"
assert a in src
src=src.replace(a,"  if (!_td.seat && _td.pend && _td.phase === 'searching') { _td.cancelAsk = true; var cw = tdEl('tdCancelBtn'); if (cw) cw.disabled = true; return; }\n"+a,1)
# remember the entry fees on this phone
a="function tdRender(){"
assert a in src
src=src.replace(a,"""function tdCfgSave(){ try { if (_td.cfg && S.uid) localStorage.setItem('td_cfg', JSON.stringify({ uid: S.uid, c: _td.cfg })); } catch (_) {} }
function tdCfgLoad(){
  try {
    var b = JSON.parse(localStorage.getItem('td_cfg') || 'null'), c = b && b.c;
    if (!c || b.uid !== S.uid || !c.enabled || !(c.tiers || []).length || _td.cfg) return;
    delete c.active; _td.cfg = c; _td.cfgAt = 0;
    var ls = c.lengths || []; if (!_td.secs || ls.indexOf(_td.secs) < 0) _td.secs = ls[Math.min(1, ls.length - 1)] || 20; if (_td.tier >= c.tiers.length) _td.tier = 0;
  } catch (_) {}
}
"""+a,1)
a="_td.cfg = r; _td.cfgAt = Date.now();"
assert a in src
src=src.replace(a,"_td.cfg = r; _td.cfgAt = Date.now(); tdCfgSave();",1)
