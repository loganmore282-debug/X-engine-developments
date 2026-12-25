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
  if (ph !== 'countdown' && ph !== 'live' && ph !== 'settling') { try { musStop(true); } catch (e) {} }   // the music belongs to a duel in progress only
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

# --- wording: "stake" is "entry fee", "win" is "earn" ---
for a,b in [
 ("<li>Pick a stake and how long the round lasts. The stake leaves your wallet as soon as you press Find opponent.</li>","<li>Pick an entry fee and how long the round lasts. The entry fee leaves your wallet as soon as you press Find opponent.</li>"),
 ("<li>We pair you with a real player who picked the same stake and the same length.</li>","<li>We pair you with a real player who picked the same entry fee and the same length.</li>"),
 ("<li>The most taps wins both stakes' + (fee > 0 ? ', less ' + fee + '% of the loser\\'s stake.' : '.') + '</li>","<li>The most taps earns both entry fees' + (fee > 0 ? ', less ' + fee + '% of the loser\\'s entry fee.' : '.') + '</li>"),
 ("<li>Same number of taps is a draw: both stakes go back, with no fee.</li>","<li>Same number of taps is a draw: both entry fees go back, with no fee.</li>"),
 ("<li>No opponent within 30 seconds: your stake goes back to your wallet.</li>","<li>No opponent within 30 seconds: your entry fee goes back to your wallet.</li>"),
 ("<small>Win ' + tdMoney(x.win)","<small>Earn ' + tdMoney(x.win)"),
 ("<h4 class=\"td-h4\">Choose your stake</h4>","<h4 class=\"td-h4\">Choose your entry fee</h4>"),
 ("<small>Your stake</small>","<small>Your entry fee</small>"),
 ("<small>You win</small>","<small>You earn</small>"),
 ("'Stakes were updated'","'Entry fees were updated'"),
 ("Search cancelled. Your st","Search cancelled. Your entry fee"),
 ("No opponent found. Your stake is back in your wallet.","No opponent found. Your entry fee is back in your wallet."),
 ("Search cancelled. Your stake is back.","Search cancelled. Your entry fee is back."),
 ("Waiting for a player with the same stake.","Waiting for a player with the same entry fee."),
 ("<span><small>Stake</small>","<span><small>Entry fee</small>"),
 ("Cancel and take my stake back","Cancel and take my entry fee back"),
 ("but for a different stake or round length. Pick the same stake and the same seconds","but for a different entry fee or round length. Pick the same entry fee and the same seconds"),
 ("<small>Winner takes</small>","<small>Winner earns</small>"),
 ("Your winnings are in your wallet.","Your earnings are in your wallet."),
 ("Same number of taps. Your stake went back to your wallet.","Same number of taps. Your entry fee went back to your wallet."),
 ]:
    src=src.replace(a,b)

# --- one finger, +1 animation, own number never waits for the network, input facts for the auto-tapper check ---
NEWTAP = """var _tdPtr = {};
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
}"""
src=repl_fn(src,'function tdTap(',NEWTAP)
# my own number is the number of MY taps, at once (it used to wait for the server's count, and froze when the network was slow)
assert "mine = sn.me; opp = sn.opp;" in src
src=src.replace("mine = sn.me; opp = sn.opp;","mine = _td.taps; opp = sn.opp;")
# the facts about the input go with the stamps
a="body.stamps = _td.stamps.slice(_td.ack, _td.ack + 240); body.from = _td.ack; body.total = n; body.fin = !!_td.over;"
assert a in src
src=src.replace(a,a+" body.pos = _td.pos.slice(_td.ack * 2, (_td.ack + 240) * 2); body.meta = { tr: _td.synth ? 0 : 1, pt: _td.ptype || '', wd: navigator.webdriver ? 1 : 0, mt: _td.multi || 0 };")
a="_td.taps = 0; _td.stamps = []; _td.ack = 0; _td.over = false;"
assert src.count(a)>=1
src=src.replace(a,"_td.taps = 0; _td.stamps = []; _td.pos = []; _td.multi = 0; _td.synth = 0; _td.ack = 0; _td.over = false;")
a="_td.stamps = []; _td.ack = Number(v.ack) || 0; for (var q = 0; q < _td.ack; q++) _td.stamps.push(0); }"
assert a in src
src=src.replace(a,"_td.stamps = []; _td.pos = []; _td.ack = Number(v.ack) || 0; for (var q = 0; q < _td.ack; q++) { _td.stamps.push(0); _td.pos.push(0, 0); } }")
src=src.replace("var _td = { open: false,","var _td = { pos: [], multi: 0, synth: 0, ptype: '', open: false,",1)

src=src.replace("var sub = w ? ","var sub = v.flag ? (d ? 'Auto-tapping was detected on both sides, so the entry fees went back.' : 'Auto-tapping was detected on your side, so this duel was lost.') : w ? ",1)
exec(open('boost_patch.py').read())
exec(open('react_patch.py').read())
exec(open('cpu_patch.py').read())
open('td_port.js','w').write(src)
print(len(src.split('\n')),'lines')
for k in ['STATE','duelFabSync','notify(','refreshAfterWithdraw','openDepositSheet','numGroup(','post(','$(']:
    print(k, src.count(k))
