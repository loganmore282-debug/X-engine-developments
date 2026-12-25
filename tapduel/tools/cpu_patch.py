# --- PLAY THE COMPUTER (applied to the ported duel script, after react_patch): a second button in the lobby, the opponent shown as "Computer", no emoji row against it.
# (raw strings: the JS below carries its own quotes and escapes)
def _csub(s, a, b, n=1):
    assert s.count(a) == n, (s.count(a), a[:80])
    return s.replace(a, b)

CPU_ICON = r"""  cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13v1.5M14.5 13v1.5M3 12.5v3M21 12.5v3"/><circle cx="12" cy="3.5" r="1" fill="currentColor"/></svg>',
"""
src = _csub(src, "var TD_ICON = {\n", "var TD_ICON = {\n" + CPU_ICON)
# the lobby: a second button under Find opponent (shown only while the owner has the computer on)
src = _csub(src, r"""    + '<div id="tdBchipBox">' + tdBoostChip() + '</div>'""",
r"""    + (c.computer ? '<button type="button" class="td-cta cpu" id="tdGoCpu" onclick="tdJoin(true)">' + TD_ICON.cpu + '<span>' + (can ? 'Play the computer' : 'Not enough balance - Add funds') + '</span></button><p class="td-cpuhint">Always ready. Same entry fee, same prize. Beat it and you earn; it takes no place on the ranks.</p>' : '')
    + '<div id="tdBchipBox">' + tdBoostChip() + '</div>'""")
src = _csub(src, "window.tdJoin = async function(){", "window.tdJoin = async function(vsComputer){\n  vsComputer = vsComputer === true;")
src = _csub(src, "_td.busy = true; var gob = tdEl('tdGo'); if (gob) gob.disabled = true;", "_td.busy = true; var gob = tdEl('tdGo'), gob2 = tdEl('tdGoCpu'); if (gob) gob.disabled = true; if (gob2) gob2.disabled = true;")
src = _csub(src, "_td.view = { phase: 'searching', stake: t.stake, seconds: _td.secs, searchLeft: 30000, searchTotal: 30000, online: 1 };\n  _td.phase = 'searching'; tdRender(); tdPaintSearch(_td.view);",
            "_td.view = { phase: 'searching', stake: t.stake, seconds: _td.secs, searchLeft: 30000, searchTotal: 30000, online: 1, vs: vsComputer ? 'computer' : undefined };\n  _td.phase = 'searching'; tdRender(); tdPaintSearch(_td.view);")
src = _csub(src, "var r = await post('/duel/join', { tier: t.tier, seconds: _td.secs, v: c.v });\n  _td.busy = false; _td.pend = false; if (gob) gob.disabled = false;",
            "var r = await post('/duel/join', vsComputer ? { tier: t.tier, seconds: _td.secs, v: c.v, computer: true } : { tier: t.tier, seconds: _td.secs, v: c.v });\n  _td.busy = false; _td.pend = false; if (gob) gob.disabled = false; if (gob2) gob2.disabled = false;")
src = _csub(src, "    if (r.code === 'STALE') {", "    if (r.code === 'NO_COMPUTER') { await loadDuelConfig(true); tdToast(r.message || 'The computer is not playing right now'); tdRender(); return; }\n    if (r.code === 'STALE') {")
src = _csub(src, "<h3>Finding an opponent</h3><p id=\"tdFindSub\">Waiting for a player with the same entry fee.</p>",
            "<h3>' + (v.vs === 'computer' ? 'Getting the computer ready' : 'Finding an opponent') + '</h3><p id=\"tdFindSub\">' + (v.vs === 'computer' ? 'Your match starts in a moment.' : 'Waiting for a player with the same entry fee.') + '</p>")
# the opponent's circle is a robot, and there is no photo to fetch
src = _csub(src, "function tdAvatar(tag, cls){\n", "function tdAvatar(tag, cls){\n  if (cls === 'opp' && (_td.view || {}).vs === 'computer') return '<span class=\"td-av opp cpu\">' + TD_ICON.cpu + '</span>';\n")
src = _csub(src, "function tdLoadOppPhoto(){\n  var v = _td.view || {}; if (!v.duelId", "function tdLoadOppPhoto(){\n  var v = _td.view || {}; if (v.vs === 'computer') return; if (!v.duelId")
# nobody to hear an emoji
src = _csub(src, "function tdEmoRow(){\n", "function tdEmoRow(){\n  if ((_td.view || {}).vs === 'computer') return '';\n")
