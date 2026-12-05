import re,sys
src=open('td_raw.js').read()
def find_fn(s, head):
    i=s.index(head)
    j=s.index('{', i)
    d=0; k=j
    while True:
        c=s[k]
        if c=='{': d+=1
        elif c=='}':
            d-=1
            if d==0: break
        k+=1
    # include trailing ; and newline if present
    e=k+1
    if s[e:e+1]==';': e+=1
    return i,e
def repl_fn(s, head, new):
    i,e=find_fn(s,head); return s[:i]+new+s[e:]
def del_fn(s, head):
    i,e=find_fn(s,head); 
    while s[e:e+1]=='\n': e+=1
    return s[:i]+s[e:]
# 1. FAB removal
for h in ['function tdFabSvg(', 'function ensureDuelFab(', 'function duelFabSync(']:
    src=del_fn(src,h)
src=src.replace("var _tdFabState = { shown: false };\n","")
src=src.replace("  duelFabSync();\n","")
src=re.sub(r"duelFabSync\(\);\s*","",src)
# 2. generic mapping
src=re.sub(r"\$\('([A-Za-z]+)'\)", r"tdEl('\1')", src)
src=src.replace("STATE.account","S.acct").replace("STATE.user","S.uid").replace("STATE.page","cur().name")
src=src.replace("cur()","CUR")
src=src.replace("CUR.name","cur().name")   # undo for the one STATE.page replacement
src=src.replace("api('/duel/config', { quiet: true })","getj('/duel/config')")
src=src.replace("api('/account', { quiet: true })","getj('/account')")
src=src.replace("try { patchHomeBalances(); } catch (_) {}","patchBal();")
src=src.replace("try { notify(msg); } catch (_) {}","toast(msg);")
src=src.replace("try { if (S.uid) refreshAfterWithdraw(); } catch (_) {}","loadAccount();")
src=src.replace("try { openDepositSheet(); } catch (_) {}","go('deposit');")
# 3. control functions
src=repl_fn(src,"function tdEnsure(",r"""function tdEnsure(){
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
}""")
src=repl_fn(src,"window.tdOpen = async function(",r"""/* the duel screens other than the lobby fill the whole phone; the lobby itself is part of Home */
function tdShow(){
  var el = tdEnsure(); if (_td.open) return; _td.open = true; tdSetBal();
  el.classList.add('show'); document.body.classList.add('td-open');
  try { if (history.state && history.state.td) history.replaceState({ td: 1 }, ''); else history.pushState({ td: 1 }, ''); } catch (e) {}
}
function tdHide(fromPop){
  if (!_td.open) return; _td.open = false; tdStopPoll(); cancelAnimationFrame(_td.raf); _td.raf = 0;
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
function tdReset(){ tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; _td.cfg = null; _td.cfgAt = 0; if (_td.open) tdHide(true); }""")
src=repl_fn(src,"function tdFlash(","function tdFlash(msg){ toast(msg); }")
src=repl_fn(src,"function tdLeave(","function tdLeave(fromPop){ tdHide(fromPop); loadDuelConfig(true).catch(function(){}); loadAccount(); }")
src=repl_fn(src,"window.tdBack = function(","window.tdBack = function(){ if (!tdGuard()) return; _td.phase = 'lobby'; _td.seat = null; tdRender(); };")
src=repl_fn(src,"function tdGuard(",r"""function tdGuard(){
  var p = _td.phase;
  if (p === 'searching') { tdCancel(true); return false; }
  if (p === 'countdown' || p === 'live' || p === 'settling') { tdToast('Finish the duel first'); return false; }
  return true;
}""")
src=repl_fn(src,"function tdPop(",r"""function tdPop(){
  if (_td.ignorePop) { _td.ignorePop = false; return true; }
  if (_td.rulesOpen) { tdRules(false); try { history.pushState(history.state, ''); } catch (e) {} return true; }
  if (!_td.open) return false;
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  _td.phase = 'lobby'; _td.seat = null; tdHide(true); loadDuelConfig(true).then(function(){ var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); }); loadAccount(); return true;
}""")
src=repl_fn(src,"function tdRender(",r"""function tdRender(){
  var ph = _td.phase;
  if (ph === 'lobby') { if (_td.open) { _td.open = true; tdHide(false); } var box = tdEl('tdLobbyBox'); if (box && cur().name === 'home') tdRenderLobby(box); return; }
  tdShow(); var main = tdEl('tdMain'); if (!main) return;
  tdEl('tdRoot').dataset.phase = ph;
  var wal = tdEl('tdWal'); if (wal) wal.style.visibility = (ph === 'live' || ph === 'countdown') ? 'hidden' : '';
  if (ph === 'searching') tdRenderSearching(main);
  else if (ph === 'countdown') tdRenderCountdown(main);
  else if (ph === 'live' || ph === 'settling') tdRenderBattle(main);
  else if (ph === 'done') tdRenderResult(main);
}""")
src=src.replace("var t = tdEl('tdToast'); if (!t) return;","var t = tdEl('tdToast'); if (!t || !_td.open) { toast(msg); return; }")
src=src.replace("if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); }","if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); var ls = r.lengths || []; if (!_td.secs || ls.indexOf(_td.secs) < 0) _td.secs = ls[Math.min(1, ls.length - 1)] || 20; if (_td.tier >= (r.tiers || []).length) _td.tier = 0; }")
# rules: ensure the root exists
src=src.replace("function tdRules(open){\n  var box = tdEl('tdRules'); if (!box) return;","function tdRules(open){\n  tdEnsure(); var box = tdEl('tdRules'); if (!box) return;")
src=src.replace('<button type="button" class="td-btn alt" onclick="tdRules(false)">Got it</button>','<button type="button" class="td-btn alt" data-a="tdRulesClose">Got it</button>')
# lobby wrapper: inline on Home
src=src.replace("main.innerHTML = '<div class=\"td-scroll\"><section class=\"td-hero\">","main.innerHTML = '<div class=\"td-lobby\"><section class=\"td-hero\">")
src=src.replace("tdRenderLobby(tdEl('tdMain'))","tdRenderLobby(tdEl('tdLobbyBox'))")
src=src.replace("if (r.code === 'FUNDS') {","if (r.code === 'NEEDS_DEPOSIT') { tdToast(r.message || 'Make your first deposit to play'); setTimeout(function(){ go('deposit'); }, 700); return; }\n    if (r.code === 'FUNDS') {")

# --- review fixes ---
# the Add funds button: the local `var go` hid the page function go(), so go('deposit') crashed
src=src.replace("_td.busy = true; var go = tdEl('tdGo'); if (go) go.disabled = true;","_td.busy = true; var gob = tdEl('tdGo'); if (gob) gob.disabled = true;")
src=src.replace("_td.busy = false; if (go) go.disabled = false;","_td.busy = false; if (gob) gob.disabled = false;")
src=src.replace("if (bal + 0.5 < t.stake) { tdLeave(false); setTimeout(function(){ go('deposit'); }, 400); return; }","if (bal + 0.5 < t.stake) { go('deposit'); return; }")
# the rules sheet: a close cross, tap on the dark area closes, Escape closes
src=src.replace('<div class="td-rules-card"><h3>How Tap Duel works</h3><ol>','<div class="td-rules-card"><button type="button" class="td-x" data-a="tdRulesClose" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><h3>How Tap Duel works</h3><ol>')
src=src.replace("box.classList.add('show'); _td.rulesOpen = true;","box.classList.add('show'); _td.rulesOpen = true; box.onclick = function(e){ if (e.target === box) tdRules(false); };\n  var cd = box.querySelector('.td-rules-card'); if (cd) cd.scrollTop = 0;")

# --- the players' profile photos in the duel ---
src=src.replace("""function tdAvatar(tag, cls){
  var h = 0, s = String(tag || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return '<span class="td-av ' + (cls || '') + '" style="--h:' + h + '">' + TD_ICON.person + '</span>';
}""","""function tdAvatar(tag, cls){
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
}""")
src=src.replace("function tdRenderCountdown(main){\n  var v = _td.view || {};","function tdRenderCountdown(main){\n  var v = _td.view || {}; tdLoadOppPhoto();")
src=src.replace("function tdRenderBattle(main){\n  var v = _td.view || {};","function tdRenderBattle(main){\n  var v = _td.view || {}; tdLoadOppPhoto();")

# result screen: both players' pictures beside the score
src=src.replace("""'<div class="td-score"><div><small>You</small><b>' + (v.myTaps || 0) + '</b></div><div class="td-sbar"><i style="width:' + pm + '%"></i></div><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTaps || 0) + '</b></div>""","""'<div class="td-score"><div>' + tdAvatar('you', 'me') + '<small>You</small><b>' + (v.myTaps || 0) + '</b></div><div class="td-sbar"><i style="width:' + pm + '%"></i></div><div>' + tdAvatar((v.opp || {}).tag, 'opp') + '<small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTaps || 0) + '</b></div>""")
open('td_port.js','w').write(src)
print(len(src.split('\n')),'lines')
for k in ['STATE','duelFabSync','notify(','refreshAfterWithdraw','openDepositSheet','numGroup(','post(','$(']:
    print(k, src.count(k))
