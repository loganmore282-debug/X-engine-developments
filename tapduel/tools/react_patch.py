# --- EMOJIS between the two players + the boost nudge on the lose screen (applied to the ported duel script, after boost_patch)
# (raw strings: the JS below carries its own \u{...} escapes)
def _sub(s, a, b, n=1):
    assert a in s, a[:80]
    return s.replace(a, b, n)

# the opponent's emoji arrives over the live line (WebSocket or stream) the moment it is sent; the next sync carries the same list in case it is missed
src = _sub(src, "    if (m.t === 'opp' || m.t === 'done') tdPush(m);", "    if (m.t === 'opp' || m.t === 'done' || m.t === 'react') tdPush(m);")
src = _sub(src, "function tdPush(m){\n", "function tdPush(m){\n  if (m.t === 'react') { tdEmoIn([{ n: m.n, e: m.e, at: m.at }], m.serverNow); return; }\n")
# every answer of the server: the list of the other player's emojis and how many of mine are used
src = _sub(src, "  _td.view = v;\n  if (v.maxTps) _td.maxTps = v.maxTps;", "  _td.view = v;\n  tdEmoSync(v);\n  if (v.maxTps) _td.maxTps = v.maxTps;")
# the picker row: under the hint in the battle, under the hint in the countdown, above the wallet line on the result
src = _sub(src, """    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'""", """    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'\n    + tdEmoRow()""")
src = _sub(src, """Get ready to tap the circle as fast as you can.</p></div>'""", """Get ready to tap the circle as fast as you can.</p>' + tdEmoRow() + '</div>'""")
src = _sub(src, """    + '<div class="td-newbal"><small>Wallet balance</small>""", """    + tdEmoRow()\n    + '<div class="td-newbal"><small>Wallet balance</small>""")
# the lose screen: when the winner had a boost and I had none, a nudge shows a moment after the result
src = _sub(src, "  if (w) { try { sndPlay('win'); } catch (e) {} tdCountUp(tdEl('tdAmt'), Number(v.net) || 0, '+', 2400); }",
 "  if (w) { try { sndPlay('win'); } catch (e) {} tdCountUp(tdEl('tdAmt'), Number(v.net) || 0, '+', 2400); }\n  tdNudgeMaybe(v);")

JS = r"""
/* ---- emojis: ten to pick from, five sent per player per duel, they float up above the other player's tap circle for two seconds ---- */
var TD_EMO = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'];
var TD_EMO_ANIM = ['spin', 'cry', 'pop', 'drop', 'clap', 'down', 'up', 'shake', 'glow', 'jit'];   // each emoji moves in its own way (laugh spins 270 degrees, cry shakes and fades, cowboy pops in and out ...)
var TD_EMO_MAX = 5;
function tdEmoLeft(){ var m = Number((_td.view || {}).reactMax) || TD_EMO_MAX; return Math.max(0, m - (Number(_td.reactUsed) || 0)); }
function tdEmoRow(){
  var pg = _td.emoPage ? 1 : 0, left = tdEmoLeft(), max = Number((_td.view || {}).reactMax) || TD_EMO_MAX, b = '', d = '', i;
  for (i = 0; i < 5; i++) b += '<button type="button" class="td-eb" onclick="tdEmoSend(' + (pg * 5 + i) + ')" aria-label="Send this emoji">' + TD_EMO[pg * 5 + i] + '</button>';
  for (i = 0; i < max; i++) d += '<i class="' + (i < max - left ? 'x' : '') + '"></i>';
  return '<div class="td-emo' + (left <= 0 ? ' off' : '') + '" id="tdEmo"><div class="td-emo-b">' + b + '<button type="button" class="td-eb more" onclick="tdEmoMore()" aria-label="More emojis"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg></button></div>'
    + '<div class="td-emo-d" id="tdEmoD">' + d + '<span>' + (left > 0 ? left + ' left' : 'No emojis left') + '</span></div></div>';
}
function tdEmoPaint(){ var el = tdEl('tdEmo'); if (!el || !el.parentNode) return; var t = document.createElement('div'); t.innerHTML = tdEmoRow(); el.parentNode.replaceChild(t.firstChild, el); }
window.tdEmoMore = function(){ _td.emoPage = _td.emoPage ? 0 : 1; tdEmoPaint(); };
// what the server says: a new duel starts the count again; the other player's list is played once each (a note that arrived first is not played twice)
function tdEmoSync(v){
  if (!v || !v.duelId) return;
  if (_td.reactDuel !== v.duelId) { _td.reactDuel = v.duelId; _td.reactSeen = 0; _td.reactUsed = 0; _td.emoPage = 0; _td.emoBusy = false; }
  var used = Number(v.myReacts) || 0; if (used > (Number(_td.reactUsed) || 0)) { _td.reactUsed = used; tdEmoPaint(); }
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
window.tdEmoSend = async function(i){
  var e = TD_EMO[i], v = _td.view; if (!e || !_td.seat || !v || !v.duelId || !_td.open) return;
  if (tdEmoLeft() <= 0) { tdToast('You used your ' + (Number(v.reactMax) || TD_EMO_MAX) + ' emojis for this duel'); return; }
  if (_td.emoBusy) return; _td.emoBusy = true; setTimeout(function(){ _td.emoBusy = false; }, 560);
  var was = Number(_td.reactUsed) || 0; _td.reactUsed = was + 1; tdEmoPaint(); tdEmoPlay(e, true);
  try { if (navigator.vibrate) navigator.vibrate(8); } catch (x) {}
  var r = await post('/duel/react', { seat: _td.seat, emoji: e });
  if (_td.view && _td.view.duelId !== v.duelId) return;
  if (r.status === 'success') { var u = (Number(v.reactMax) || TD_EMO_MAX) - (Number(r.left) || 0); if (u > (Number(_td.reactUsed) || 0)) _td.reactUsed = u; }
  else if (r.code === 'REACT_MAX') _td.reactUsed = Number(v.reactMax) || TD_EMO_MAX;
  else { _td.reactUsed = Math.max(0, (Number(_td.reactUsed) || 1) - 1); if (r.code !== 'REACT_FAST' && r.message) tdToast(r.message); }
  tdEmoPaint();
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
"""
src = _sub(src, "function tdCountUp(el, to, sign, ms){", JS + "function tdCountUp(el, to, sign, ms){")
