
'use strict';
(function () {
  const I={trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',home:'<path d="M4 11l8-7 8 7v9H4z"/>',cat:'<path d="M4 6h16M4 12h16M4 18h16"/>',gift:'<rect x="4" y="9" width="16" height="11" rx="2" /><path d="M12 9v11M3 9h18M12 9c-3 0-4-4-1-4s2 4 1 4zm0 0c3 0 4-4 1-4"/>',hist:'<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2"/>',lock:'<rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3"/>',ball:'<circle cx="12" cy="12" r="9" /><path d="M12 8l3 2-1 4h-4l-1-4zM12 3v5M20 10h-5M16 20l-2-6M8 20l2-6M4 10h5"/>',star:'<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',goal:'<path d="M4 18h16M7 18V9m5 9V5m5 13v-7"/>',cal:'<rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4"/>',back:'<path d="M15 5l-7 7 7 7"/>',check:'<path d="M5 12l5 5 9-10"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9"/>',ext:'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',mon:'<path d="M12 3v18M16 7c-1-2-7-2-7 1s7 2 7 5-6 3-7 1"/>',gear:'<circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',sun:'<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',moon:'<path d="M20 14A8 8 0 019.500 4 8 8 0 1020 14z"/>',share:'<circle cx="6" cy="12" r="2.500" /><circle cx="18" cy="6" r="2.500" /><circle cx="18" cy="18" r="2.500" /><path d="M8.300 11l7.400-4M8.300 13l7.400 4"/>',news:'<path d="M16.200 8.400V4.900a3.500 3.500 0 00-3.500-3.500H5.900a3.500 3.500 0 00-3.500 3.500v14.600a3.500 3.500 0 003.500 3.500H10"/><path d="M5.400 1.500v2.100a2.600 2.600 0 002.600 2.600h2.600a2.600 2.600 0 002.600-2.600V1.500M5.400 9.600h7.800M5.400 13h4.900M5.400 16.500h3.400M5.400 19.800h3.200"/><circle cx="16.300" cy="16.900" r="5.700"/><path d="M16.300 15.600l1.400 1.200-.5 1.200h-1.800l-.5-1.200zM16.300 15.600v-3.400M17.700 16.800l2.600-2.300M14.900 16.800l-2.500-2.100M17.200 18l2.800 1.800M15.400 18l-2.600 2"/>',trend:'<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>'};
  const ic = (n, c = 'currentColor', s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[n] || ''}</svg>`;
  const FL=`<svg width="15" height="15" viewBox="0 0 24 24" fill="#ff7a1a" stroke="#ff7a1a" stroke-width="1.5" stroke-linejoin="round" style="margin-left:5px"><path d="M12 2.5c.8 3.2 5.5 5.3 5.5 10.8a5.5 5.5 0 01-11 0c0-2.4 1.2-3.7 2.400-4.800.1 1.800.9 2.800 1.900 3.100C10 8.500 10.300 5 12 2.500z"/></svg>`;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ugx = n => 'UGX ' + Number(n || 0).toLocaleString('en-US');
  const od = n => Number(n).toFixed(2);
  let THEME = 'dark'; try { THEME = localStorage.getItem('kt_theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); } catch (_) {}
  document.body.className = THEME;
  const base = location.pathname.replace(/[^/]*$/, '');
  let KEY = ''; try { KEY = sessionStorage.getItem('kt_key') || ''; } catch (_) {}
  async function api(path, method, body) {
    let r; try { r = await fetch(base + 'api' + path, { method: method || 'GET', headers: Object.assign({ 'x-admin-key': KEY }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined }); } catch (_) { throw new Error('No connection.'); }
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (r.status === 401) { KEY = ''; try { sessionStorage.removeItem('kt_key'); } catch (_) {} const e = new Error(d.error || 'Wrong key.'); e.auth = true; throw e; }
    if (!r.ok) throw new Error(d.error || 'Something went wrong.');
    return d;
  }
  let toastT; function toast(m) { const o = document.querySelector('.toast'); if (o) o.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3000); }
  const app = $('app');
  const AN = [['list', 'Categories', 'cats'], ['ball', 'Games', 'games'], ['news', 'News', 'news'], ['mon', 'Sales', 'sales'], ['gear', 'Settings', 'set']];
  const nav = on => `<div class="nav">${AN.map(([k, l, t]) => `<div data-tab="${t}" class="${t === on ? 'on' : ''}">${ic(k, 'currentColor', 21)}${l}</div>`).join('')}</div>`;
  const TG = () => `<div class="ibtn" id="tg">${ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17)}</div>`;
  const CR = c => `<div class="catrow" data-edit="${esc(c.id)}"><div class="ic">${ic(c.icon || 'ball', '#8dc73f', 24)}</div><div class="mid"><b>${esc(c.name)}${c.hot ? FL : ''}</b><small>${c.games} game${c.games === 1 ? '' : 's'} today &middot; ${c.free ? 'free' : 'paid'}${c.hot ? ' &middot; hot' : ''}${c.vip ? ' &middot; VIP' : ''}</small>${c.yesterday ? `<span class="yc">${ic('check', '#112500', 11)}Yesterday ${c.yesterday.won}/${c.yesterday.total} won</span>` : ''}</div><div class="pr"><div class="p">${c.free ? 'FREE' : ugx(c.price)}</div>${c.free ? '' : `<div class="l">${ic('lock', 'currentColor', 11)}Locked</div>`}</div></div>`;
  const AF = (a, id, v, extra) => `<div class="lbl" style="padding:8px 0 5px">${a}</div><div class="inpf"><input id="${id}" value="${esc(v)}" ${extra || ''}></div>`;
  const SW = (id, on) => `<div class="sw ${on ? '' : 'off'}" id="${id}" data-on="${on ? 1 : 0}"></div>`;
  let tab = 'cats', S = { news: null, npic: undefined, cats: [], gcat: '', gday: 't', editing: null, eg: null, bulk: null };

  function shell(title, right, inner, on, back) { app.innerHTML = `<div class="top"><div class="t2">${back ? `<span class="bk" id="bk">${ic('back', '#fff', 20)}</span>` : ''}${title}</div><div class="tr">${right || ''}${TG()}</div></div><div class="sc">${inner}</div>${nav(on)}`; app.querySelectorAll('[data-tab]').forEach(e => e.onclick = () => { tab = e.getAttribute('data-tab'); S.editing = null; draw(); }); $('tg').onclick = () => { THEME = THEME === 'light' ? 'dark' : 'light'; try { localStorage.setItem('kt_theme', THEME); } catch (_) {} document.body.className = THEME; draw(); }; const b = $('bk'); if (b) b.onclick = () => { S.editing = null; draw(); }; }
  function login(err) {
    app.innerHTML = `<div class="top"><div class="logo">pawa<b>Tips</b> admin</div></div><div class="sc"><div class="card" style="margin-top:20px"><div class="tm">Admin key</div>${AF('Type your admin key', 'k', '', 'type="password" autocomplete="current-password"')}${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="btn" id="go" style="margin-top:12px">Open admin</div></div></div>`;
    const go = async () => { KEY = $('k').value.trim(); if (!KEY) return; try { await api('/check'); try { sessionStorage.setItem('kt_key', KEY); } catch (_) {} draw(); } catch (e) { login(e.message); } };
    $('go').onclick = go; $('k').onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  async function draw() {
    if (!KEY) return login('');
    try { if (tab === 'cats') await dCats(); else if (tab === 'games') await dGames(); else if (tab === 'news') await dNews(); else if (tab === 'sales') await dSales(); else await dSet(); }
    catch (e) { if (e.auth) return login(e.message); toast(e.message); }
  }
  async function dCats() {
    const d = await api('/categories'); S.cats = d.categories;
    const e = S.editing === null ? null : (S.editing ? S.cats.find(x => x.id === S.editing) : { name: '', price: 0, free: false, hot: false, code: '', link: '', icon: 'ball' });
    if (S.editing && !e) S.editing = null;
    const c = S.editing === null ? null : e;
    const form = c ? `<div class="card" id="frm"><div class="tm" style="margin:0 0 4px">${S.editing ? 'Edit: ' + esc(c.name) : 'New category'}</div>${AF('Name', 'n', c.name, 'maxlength="30"')}<div class="two"><div>${AF('Price (UGX)', 'p', c.price || '', 'inputmode="numeric"')}</div><div><div class="lbl" style="padding:8px 0 5px">Free</div><div style="padding-top:8px">${SW('free', c.free)}</div></div></div>
<div class="lbl" style="padding:8px 0 5px">Picture</div><div class="inpf"><select id="i">${['ball', 'goal', 'star', 'cal'].map(x => `<option value="${x}" ${x === c.icon ? 'selected' : ''}>${{ ball: 'Football', goal: 'Goals', star: 'Star (VIP)', cal: 'Calendar' }[x]}</option>`).join('')}</select></div>
${AF('betPawa booking code', 'cd', c.code, 'maxlength="24"')}${AF('Booking link', 'lk', c.link, 'maxlength="200" inputmode="url"')}
<div class="row" style="margin-top:12px"><span>Hot <small style="color:var(--m)">(shows a flame)</small></span>${SW('hot', c.hot)}</div><div class="row" style="margin-top:12px"><span>VIP <small style="color:var(--m)">(also shows in the VIP tab)</small></span>${SW('vip', c.vip)}</div><div class="btn" id="save" style="margin-top:12px">Save category</div>${S.editing ? '<div class="btn alt" id="del" style="margin-top:10px;color:#e60000;border-color:#e60000">Delete category</div>' : ''}</div>` : '';
    shell('Admin &middot; Categories', '<div class="pill" id="add" style="cursor:pointer">+ Add</div>', `<div style="height:10px"></div>${d.categories.length ? d.categories.map(CR).join('') : '<div class="empty">No categories yet. Tap + Add to make the first one.</div>'}${form}`, 'cats');
    $('add').onclick = () => { S.editing = ''; draw().then(() => { const f = $('frm'); if (f) f.scrollIntoView({ block: 'start' }); }); };
    app.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => { S.editing = x.getAttribute('data-edit'); draw().then(() => { const f = $('frm'); if (f) f.scrollIntoView({ block: 'start' }); }); });
    if (!c) return;
    ['free', 'hot', 'vip'].forEach(id => $(id).onclick = () => { const e2 = $(id), on = e2.getAttribute('data-on') !== '1'; e2.setAttribute('data-on', on ? 1 : 0); e2.classList.toggle('off', !on); });
    $('save').onclick = async () => { const b = { name: $('n').value, price: $('p').value.replace(/[^\d]/g, ''), free: $('free').getAttribute('data-on') === '1', hot: $('hot').getAttribute('data-on') === '1', vip: $('vip').getAttribute('data-on') === '1', icon: $('i').value, code: $('cd').value, link: $('lk').value }; try { if (S.editing) await api('/categories/' + S.editing, 'PUT', b); else await api('/categories', 'POST', b); S.editing = null; toast('Saved'); draw(); } catch (e3) { toast(e3.message); } };
    const del = $('del'); if (del) del.onclick = async () => { if (!confirm('Delete this category and all its games?')) return; try { await api('/categories/' + S.editing, 'DELETE'); S.editing = null; draw(); } catch (e3) { toast(e3.message); } };
  }
  const EX = '20:00 | Premier League | Liverpool vs Spurs | Both teams to score | 1.72\n21:45 | Serie A | Inter vs Napoli | Over 2.5 goals | 1.85';
  function bulkCard() {
    const B = S.bulk; if (!B) return '<div class="btn alt" id="bulkb" style="margin:10px 16px 0">Paste many games</div>';
    const rows = B.rows ? B.rows.map((r, i) => `<div class="gd" style="${r.ok ? '' : 'border-color:#e60000'}"><div class="row"><div style="display:flex;gap:6px;flex:1"><div class="inpf" style="width:74px;padding:8px"><input data-i="${i}" data-f="time" value="${esc(r.time)}" placeholder="20:00" maxlength="5"></div><div class="inpf" style="width:70px;padding:8px"><input data-i="${i}" data-f="odds" value="${esc(r.odds)}" placeholder="odds" inputmode="decimal"></div></div><span class="mini" data-rm="${i}">${ic('trash', 'currentColor', 12)}</span></div><div class="two" style="margin-top:6px"><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="home" value="${esc(r.home)}" placeholder="Home"></div><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="away" value="${esc(r.away)}" placeholder="Away"></div></div><div class="two" style="margin-top:6px"><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="league" value="${esc(r.league)}" placeholder="League"></div><div class="inpf" style="padding:8px"><input data-i="${i}" data-f="tip" value="${esc(r.tip)}" placeholder="Tip"></div></div>${r.ok ? '' : `<div class="err" style="text-align:left;margin:4px 0 0">${esc(r.why)}</div>`}</div>`).join('') : '';
    const bad = B.rows ? B.rows.filter(r => !r.ok).length : 0;
    return `<div class="card" style="margin-top:10px"><div class="row"><div class="tm" style="margin:0">Paste many games</div><span class="mini" id="bulkx">Close</span></div><div class="lg" style="margin:4px 0 8px">One game per line, split with | like this, then tap Arrange. Time, teams ("A vs B"), tip and odds are found for you.</div><div class="lg" style="font-family:ui-monospace,Menlo,monospace;font-size:10.5px;white-space:pre-wrap;margin-bottom:8px">${esc(EX)}</div><div class="inpf"><textarea id="bt" rows="7" placeholder="Paste your games here" style="background:none;border:0;outline:0;color:var(--t);font:inherit;width:100%;resize:vertical">${esc(B.text)}</textarea></div><div class="btn" id="barr" style="margin-top:10px">Arrange</div></div>${B.rows ? (B.rows.length ? `<div class="tot"><span>${B.rows.length} game${B.rows.length === 1 ? '' : 's'} found${bad ? ` &middot; <b style="font-size:13px;color:#e60000">${bad} to fix</b>` : ''}</span><b>${esc(cats().find(c => c.id === S.gcat).name)}</b></div>${rows}<div class="btn ${bad ? 'dis' : ''}" id="badd" style="margin:0 16px 10px">${bad ? 'Fix the red games first' : `Add ${B.rows.length} game${B.rows.length === 1 ? '' : 's'} to ${S.gday === 'y' ? 'yesterday' : 'today'}`}</div>` : '<div class="empty">I could not find any games in that text.</div>') : ''}`;
  }
  const cats = () => S.cats;
  function wireBulk() {
    const open = $('bulkb'); if (open) { open.onclick = () => { S.bulk = { text: '', rows: null }; draw(); }; return; }
    const B = S.bulk; if (!B) return;
    $('bulkx').onclick = () => { S.bulk = null; draw(); };
    $('barr').onclick = () => { B.text = $('bt').value; B.rows = window.ktParse.parse(B.text); draw(); };
    $('bt').oninput = ev => { B.text = ev.target.value; };
    const recheck = () => { const bad = B.rows.filter(r => !r.ok).length, add = $('badd'); if (add) { add.classList.toggle('dis', !!bad); add.textContent = bad ? 'Fix the red games first' : `Add ${B.rows.length} game${B.rows.length === 1 ? '' : 's'} to ${S.gday === 'y' ? 'yesterday' : 'today'}`; } };
    app.querySelectorAll('[data-f]').forEach(inp => inp.oninput = () => {
      const r = B.rows[+inp.getAttribute('data-i')]; r[inp.getAttribute('data-f')] = inp.value;
      r.why = !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? 'kick-off time must look like 20:00' : !r.home || !r.away ? 'no teams' : !r.tip ? 'no tip' : !(Number(r.odds) >= 1.01) ? 'no odds' : ''; r.ok = !r.why;
      const box = inp.closest('.gd'); box.style.borderColor = r.ok ? '' : '#e60000'; let er = box.querySelector('.err'); if (!r.ok && !er) { er = document.createElement('div'); er.className = 'err'; er.style.cssText = 'text-align:left;margin:4px 0 0'; box.appendChild(er); } if (er) { if (r.ok) er.remove(); else er.textContent = r.why; } recheck();
    });
    app.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { B.rows.splice(+x.getAttribute('data-rm'), 1); draw(); });
    const add = $('badd'); if (add) add.onclick = async () => { if (B.rows.some(r => !r.ok)) return; try { const r = await api('/games/bulk', 'POST', { categoryId: S.gcat, day: S.gday === 'y' ? 'yesterday' : 'today', games: B.rows.map(r => ({ time: r.time, home: r.home, away: r.away, league: r.league, tip: r.tip, odds: r.odds })) }); S.bulk = null; toast(r.added + ' games added'); draw(); } catch (e) { toast(e.message); } };
  }
  async function dGames() {
    const cs = (await api('/categories')).categories; S.cats = cs;
    if (!cs.length) { shell('Games', '', '<div class="empty">Add a category first.</div>', 'games'); return; }
    if (!cs.find(c => c.id === S.gcat)) S.gcat = cs[0].id;
    const cat = cs.find(c => c.id === S.gcat), g = await api('/games?categoryId=' + encodeURIComponent(S.gcat) + '&day=' + (S.gday === 'y' ? 'yesterday' : 'today'));
    const e = S.eg && g.games.find(x => x.id === S.eg) || { home: '', away: '', league: '', time: '', tip: '', odds: '' };
    if (S.eg && !g.games.find(x => x.id === S.eg)) S.eg = null;
    const rows = g.games.map(x => `<div class="row" style="align-items:flex-start"><span data-ed="${esc(x.id)}" style="cursor:pointer;min-width:0">${esc(x.home)} vs ${esc(x.away)}<div class="lg">${esc(x.time)} &middot; ${esc(x.tip)} &middot; ${od(x.odds)}</div></span><span class="acts" data-g="${esc(x.id)}"><span class="mini ${x.result === 'won' ? 'on' : ''}" data-r="won">Won</span><span class="mini red ${x.result === 'lost' ? 'on' : ''}" data-r="lost">Lost</span><span class="mini ${x.result === 'void' ? 'on' : ''}" data-r="void">Void</span><span class="mini" data-x="1">${ic('trash', 'currentColor', 12)}</span></span></div>`).join('');
    shell('Games' + (cat.hot ? FL : ''), `<div class="pill"><select id="gc" style="background:none;border:0;color:#a0e31a;font:inherit;font-weight:700;max-width:130px;outline:0">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === S.gcat ? 'selected' : ''} style="color:#161a1d">${esc(c.name)}</option>`).join('')}</select></div>`, `<div class="seg"><div data-d="y" class="${S.gday === 'y' ? 'on' : ''}">Yesterday</div><div data-d="t" class="${S.gday === 't' ? 'on' : ''}">Today</div></div>
${bulkCard()}<div class="card" style="margin-top:6px"><div class="two"><div>${AF('Home', 'h', e.home, 'maxlength="30"')}</div><div>${AF('Away', 'a', e.away, 'maxlength="30"')}</div></div><div class="two"><div>${AF('League', 'l', e.league, 'maxlength="40"')}</div><div>${AF('Kick-off', 'tm', e.time, 'placeholder="20:00" maxlength="5"')}</div></div><div class="two" style="align-items:flex-end"><div style="flex:1.6">${AF('Tip (hidden until paid)', 'tp', e.tip, 'maxlength="60"')}</div><div>${AF('Odds (shown)', 'o', e.odds, 'inputmode="decimal"')}</div></div><div class="btn" id="addg" style="margin-top:12px">${S.eg ? 'Save game' : 'Add game'}</div>${S.eg ? '<div class="btn alt" id="newg" style="margin-top:8px">New game</div>' : ''}</div>
<div class="tot"><span>Total odds (set automatically)</span><b>${g.totalOdds ? od(g.totalOdds) : '&ndash;'}</b></div><div class="tbl">${rows || '<div class="row"><span class="lg">No games here yet.</span></div>'}</div>`, 'games');
    wireBulk();
    $('gc').onchange = ev => { S.gcat = ev.target.value; S.eg = null; draw(); };
    app.querySelectorAll('[data-d]').forEach(x => x.onclick = () => { S.gday = x.getAttribute('data-d'); S.eg = null; draw(); });
    app.querySelectorAll('[data-ed]').forEach(x => x.onclick = () => { S.eg = x.getAttribute('data-ed'); draw(); });
    const ng = $('newg'); if (ng) ng.onclick = () => { S.eg = null; draw(); };
    $('addg').onclick = async () => { const b = { home: $('h').value, away: $('a').value, league: $('l').value, time: $('tm').value, tip: $('tp').value, odds: $('o').value }; try { if (S.eg) await api('/games/' + S.eg, 'PUT', b); else await api('/games', 'POST', Object.assign({ categoryId: S.gcat, day: S.gday === 'y' ? 'yesterday' : 'today' }, b)); toast(S.eg ? 'Saved' : 'Added'); S.eg = null; draw(); } catch (e2) { toast(e2.message); } };
    app.querySelectorAll('[data-g]').forEach(box => { const id = box.getAttribute('data-g');
      box.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => { const r = b.getAttribute('data-r'); let score = ''; if ((r === 'won' || r === 'lost') && !b.classList.contains('on')) score = prompt('Final score (optional), like 2-1', '') || ''; try { await api('/games/' + id + '/result', 'POST', { result: b.classList.contains('on') ? 'pending' : r, score }); draw(); } catch (e2) { toast(e2.message); } });
      box.querySelector('[data-x]').onclick = async () => { if (!confirm('Delete this game?')) return; try { await api('/games/' + id, 'DELETE'); S.eg = null; draw(); } catch (e2) { toast(e2.message); } }; });
  }
  async function dSales() {
    const d = await api('/sales');
    shell('Admin &middot; Sales', '<div class="pill">Today</div>', `<div class="kp"><div class="card"><div class="lg">Sales today</div><b style="font-size:19px;color:var(--g)">${ugx(d.salesToday)}</b></div><div class="card"><div class="lg">Categories bought</div><b style="font-size:19px">${d.categoriesBought}</b></div><div class="card"><div class="lg">Texts sent</div><b style="font-size:19px">${d.textsUsed} / ${d.textsCap}</b></div><div class="card"><div class="lg">Track record</div><b style="font-size:19px">${d.rate7 == null ? '&ndash;' : d.rate7 + '% won'}</b></div></div>
<h2>Latest payments</h2><div class="tbl">${d.latest.length ? d.latest.map(x => `<div class="row"><span>${esc(x.phone)}</span><span>${ugx(x.amount)} &middot; ${esc(x.status)}</span></div>`).join('') : '<div class="row"><span class="lg">No payments yet.</span></div>'}</div>
<h2>Settings</h2><div class="tbl"><div class="row"><span>Daily text cap</span><b>${d.textsCap}</b></div><div class="row"><span>Footer notice</span><b>${d.footerNotice ? '18+ on' : 'off'}</b></div></div>`, 'sales');
  }
  function shrink(file) {
    return new Promise((ok, bad) => {
      const fr = new FileReader(); fr.onerror = () => bad(new Error('Could not read that file.'));
      fr.onload = () => { const im = new Image(); im.onerror = () => bad(new Error('That file is not a picture.')); im.onload = () => {
        const W = Math.min(1200, im.width), H = Math.round(im.height * W / im.width), c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(im, 0, 0, W, H);
        let q = 0.85, d = c.toDataURL('image/jpeg', q); while (d.length > 880000 && q > 0.4) { q -= 0.1; d = c.toDataURL('image/jpeg', q); } ok(d); }; im.src = fr.result; };
      fr.readAsDataURL(file);
    });
  }
  const fd = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kampala' });
  async function dNews() {
    const d = await api('/news'), list = d.news, ed = S.news === null ? null : (S.news ? list.find(x => x.id === S.news) : { id: '', title: '', body: '', img: 0 });
    if (S.news && !ed) S.news = null;
    const shown = S.npic === undefined ? (ed && ed.img ? '/n/' + ed.id + '?v=' + ed.img : '') : S.npic;
    const form = ed ? `<div class="card" id="frm"><div class="tm" style="margin:0 0 4px">${S.news ? 'Edit article' : 'New article'}</div>${AF('Title', 'nt', ed.title, 'maxlength="120"')}
<div class="lbl" style="padding:8px 0 5px">Text</div><div class="inpf"><textarea id="nb" maxlength="8000">${esc(ed.body)}</textarea></div>
<div class="lbl" style="padding:8px 0 5px">Picture (optional)</div><div id="npv">${shown ? `<div class="thumbs"><div class="th"><img src="${esc(shown)}" alt=""><span class="x" id="npx">${ic('trash', '#fff', 14)}</span></div></div>` : ''}</div>
<input type="file" id="nf" accept="image/jpeg,image/png,image/webp" style="display:none"><div class="btn alt" id="npb" style="margin-top:8px">${shown ? 'Change picture' : 'Choose a picture'}</div>
<div class="btn" id="nsv" style="margin-top:12px">${S.news ? 'Save article' : 'Post article'}</div>${S.news ? '<div class="btn alt" id="ndel" style="margin-top:10px;color:#e60000;border-color:#e60000">Delete article</div>' : ''}</div>` : '';
    shell('Admin &middot; News', '<div class="pill" id="add" style="cursor:pointer">+ New</div>', `<div style="height:10px"></div>${list.length ? list.map(n => `<div class="catrow" data-edit="${esc(n.id)}">${n.img ? `<img class="nthumb" src="/n/${esc(n.id)}?v=${n.img}" alt="">` : `<div class="ic">${ic('news', '#8dc73f', 24)}</div>`}<div class="mid"><b>${esc(n.title)}</b><small>${esc(fd(n.at))} &middot; ${esc(n.excerpt.slice(0, 50))}</small></div></div>`).join('') : '<div class="empty">No articles yet. Tap + New to post the first one.</div>'}${form}`, 'news');
    const open = id => { S.news = id; S.npic = undefined; S.nrm = false; draw().then(() => { const f = $('frm'); if (f) f.scrollIntoView({ block: 'start' }); }); };
    $('add').onclick = () => open('');
    app.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => open(x.getAttribute('data-edit')));
    if (!ed) return;
    const pv = src => src ? `<div class="thumbs"><div class="th"><img src="${esc(src)}" alt=""><span class="x" id="npx">${ic('trash', '#fff', 14)}</span></div></div>` : '';
    const bindX = () => { const x = $('npx'); if (x) x.onclick = () => { S.npic = ''; S.nrm = true; $('npv').innerHTML = ''; $('npb').textContent = 'Choose a picture'; }; };
    $('npb').onclick = () => $('nf').click();
    $('nf').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { S.npic = await shrink(f); S.nrm = false; $('npv').innerHTML = pv(S.npic); $('npb').textContent = 'Change picture'; bindX(); } catch (e) { toast(e.message); } };
    bindX();
    $('nsv').onclick = async () => {
      const b = { title: $('nt').value, body: $('nb').value }; if (S.npic) b.image = S.npic; else if (S.nrm) b.removeImage = true;
      const btn = $('nsv'); btn.textContent = 'Saving...';
      try { if (S.news) await api('/news/' + S.news, 'PUT', b); else await api('/news', 'POST', b); S.news = null; S.npic = undefined; S.nrm = false; S.draft = null; toast('Saved'); } catch (e3) { toast(e3.message); }
      draw();
    };
    const del = $('ndel'); if (del) del.onclick = async () => { if (!confirm('Delete this article?')) return; try { await api('/news/' + S.news, 'DELETE'); S.news = null; S.npic = undefined; } catch (e3) { toast(e3.message); } draw(); };
  }
  async function dSet() {
    const s = await api('/settings'), bn = (await api('/banners')).banners;
    shell('Settings', '', `<div class="card" style="margin-top:10px"><div class="tm" style="margin:0 0 4px">Home banners</div><div class="lg">They show at the top of the home page and slide one after another. Best size: wide, about 1200 x 525 pixels. Up to 8.</div>
<div class="thumbs">${bn.map(x => `<div class="th"><img src="/b/${esc(x.id)}" alt=""><span class="x" data-del="${esc(x.id)}">${ic('trash', '#fff', 14)}</span></div>`).join('')}</div>
<input type="file" id="bf" accept="image/jpeg,image/png,image/webp" style="display:none"><div class="btn" id="addb" style="margin-top:12px">${bn.length ? 'Add another banner' : 'Upload a banner'}</div></div>
<div class="card">${AF('Daily text limit (0 stops all texts)', 'cap', s.smsDailyCap, 'inputmode="numeric"')}<div class="row" style="margin-top:12px"><span>Show the 18+ notice</span>${SW('ft', s.footerNotice)}</div><div class="btn" id="sv" style="margin-top:12px">Save settings</div></div>
<div class="tbl"><div class="row"><span>MarzPay key</span><b>${s.marzpay ? 'set' : 'NOT set'}</b></div><div class="row"><span>MarzSMS key</span><b>${s.marzsms ? 'set' : 'NOT set'}</b></div></div>`, 'set');
    $('addb').onclick = () => $('bf').click();
    $('bf').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; const b = $('addb'); b.textContent = 'Uploading...'; try { await api('/banners', 'POST', { image: await shrink(f) }); toast('Banner added'); } catch (e) { toast(e.message); } draw(); };
    app.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => { if (!confirm('Delete this banner?')) return; try { await api('/banners/' + x.getAttribute('data-del'), 'DELETE'); } catch (e) { toast(e.message); } draw(); });
    $('ft').onclick = () => { const e = $('ft'), on = e.getAttribute('data-on') !== '1'; e.setAttribute('data-on', on ? 1 : 0); e.classList.toggle('off', !on); };
    $('sv').onclick = async () => { try { await api('/settings', 'PUT', { smsDailyCap: $('cap').value.replace(/[^\d]/g, '') || 0, footerNotice: $('ft').getAttribute('data-on') === '1' }); toast('Saved'); } catch (e) { toast(e.message); } };
  }
  draw();
})();
