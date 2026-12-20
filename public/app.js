'use strict';
(function () {
  const I={trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',home:'<path d="M2.600 11.800L12 3.500l9.400 8.300"/><path d="M4.900 9.800v9.800a1.500 1.500 0 001.500 1.500h11.200a1.500 1.500 0 001.500-1.500V9.800"/><path d="M9.700 21.100v-7.900h4.600v7.900"/>',cat:'<path d="M4 6h16M4 12h16M4 18h16"/>',gift:'<rect x="2.500" y="8" width="19" height="4.200" rx="1"/><path d="M3.800 12.200v7.800a1.500 1.500 0 001.500 1.500h13.400a1.500 1.500 0 001.500-1.500v-7.800M10.600 8v13.500M13.400 8v13.500"/><path d="M12 8C9.600 8 7.400 7 7.400 5.300c0-1.500 1.700-1.900 2.800-1 1.100.9 1.800 2.500 1.800 3.700zM12 8c2.400 0 4.600-1 4.600-2.700 0-1.500-1.700-1.900-2.800-1-1.100.9-1.800 2.500-1.800 3.700z"/>',hist:'<path d="M3.100 12.500A8.900 8.900 0 105.700 5.700L3.300 8.100"/><path d="M3.300 3.800v4.300h4.300"/><path d="M12 7.500V12l3.500 2.400"/>',lock:'<rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3"/>',ball:'<circle cx="12" cy="12" r="9" /><path d="M12 8l3 2-1 4h-4l-1-4zM12 3v5M20 10h-5M16 20l-2-6M8 20l2-6M4 10h5"/>',star:'<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',goal:'<path d="M4 18h16M7 18V9m5 9V5m5 13v-7"/>',cal:'<rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4"/>',back:'<path d="M15 5l-7 7 7 7"/>',check:'<path d="M5 12l5 5 9-10"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9"/>',ext:'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',mon:'<path d="M12 3v18M16 7c-1-2-7-2-7 1s7 2 7 5-6 3-7 1"/>',gear:'<circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',sun:'<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',moon:'<path d="M20 14A8 8 0 019.500 4 8 8 0 1020 14z"/>',share:'<circle cx="6" cy="12" r="2.500" /><circle cx="18" cy="6" r="2.500" /><circle cx="18" cy="18" r="2.500" /><path d="M8.300 11l7.400-4M8.300 13l7.400 4"/>',crown:'<circle cx="12" cy="4.400" r="1.500"/><circle cx="3.800" cy="8.200" r="1.500"/><circle cx="20.200" cy="8.200" r="1.500"/><path d="M3.800 9.700l1.800 5.700M20.200 9.700l-1.800 5.700M5.100 8.800L8 10.600l3-4.900M18.900 8.800L16 10.600l-3-4.900"/><rect x="5.600" y="15.400" width="12.800" height="3.200" rx=".6"/>',news:'<path d="M16.200 8.400V4.900a3.500 3.500 0 00-3.500-3.500H5.900a3.500 3.500 0 00-3.500 3.500v14.600a3.500 3.500 0 003.500 3.500H10"/><path d="M5.400 1.500v2.100a2.600 2.600 0 002.600 2.600h2.600a2.600 2.600 0 002.600-2.600V1.500M5.400 9.600h7.800M5.400 13h4.900M5.400 16.500h3.400M5.400 19.800h3.200"/><circle cx="16.300" cy="16.900" r="5.700"/><path d="M16.300 15.600l1.400 1.200-.5 1.200h-1.800l-.5-1.200zM16.300 15.600v-3.400M17.700 16.800l2.600-2.300M14.900 16.800l-2.500-2.100M17.200 18l2.800 1.800M15.400 18l-2.600 2"/>',trend:'<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>'};
  const ic = (n, c = 'currentColor', s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[n] || ''}</svg>`;
  const FL=`<svg width="15" height="15" viewBox="0 0 24 24" fill="#ff7a1a" stroke="#ff7a1a" stroke-width="1.5" stroke-linejoin="round" style="margin-left:5px"><path d="M12 2.5c.8 3.2 5.5 5.3 5.5 10.8a5.5 5.5 0 01-11 0c0-2.4 1.2-3.7 2.400-4.800.1 1.800.9 2.800 1.900 3.100C10 8.500 10.300 5 12 2.500z"/></svg>`;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ugx = n => 'UGX ' + Number(n || 0).toLocaleString('en-US');
  const od = n => Number(n).toFixed(2);
  const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dp = d => new Date(d + 'T00:00:00Z');
  const dShort = d => DOW[dp(d).getUTCDay()], dLong = d => dShort(d) + ' ' + dp(d).getUTCDate() + ' ' + MON[dp(d).getUTCMonth()];

  // device id: this phone's "account" (no sign-in on this site)
  let DEV = lsGet('kt_dev');
  if (!/^[a-f0-9]{32}$/.test(DEV || '')) { const a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a); DEV = Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); lsSet('kt_dev', DEV); }
  let THEME = lsGet('kt_theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const applyTheme = () => { document.body.className = THEME; const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = '#252a2d'; };
  applyTheme();

  async function api(path, opt) {
    const o = Object.assign({ method: 'GET' }, opt || {});
    o.headers = Object.assign({ 'x-device': DEV }, o.body ? { 'Content-Type': 'application/json' } : {});
    if (o.body && typeof o.body !== 'string') o.body = JSON.stringify(o.body);
    let r; try { r = await fetch('/api' + path, o); } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
    return d;
  }
  let toastT = null;
  function toast(m) { const o = document.querySelector('.toast'); if (o) o.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200); }

  // ---------- pieces (same markup as the approved design) ----------
  const MN = [['home', 'Home', '#/'], ['crown', 'VIP', '#/vip'], ['gift', 'Free tips', '#/free'], ['news', 'News', '#/news'], ['hist', 'History', '#/history']];
  const nav = on => `<div class="nav">${MN.map(([k, l, h]) => `<div data-go="${h}" class="${k === on ? 'on' : ''}">${ic(k, 'currentColor', 21)}${l}</div>`).join('')}</div>`;
  const TG = () => `<div class="ibtn" id="tg" aria-label="Theme">${ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17)}</div>`;
  const head = (title, right, back) => `<div class="top">${back ? `<div class="t2"><span class="bk" data-back="1">${ic('back', '#fff', 20)}</span>${title}</div>` : `<div class="logo">${title}</div>`}<div class="tr">${right || ''}</div></div>`;
  const GM = (g, day, unlocked) => `<div class="g"><div class="tm0"><b>${esc(g.time)}</b><small>${esc(dShort(day))}</small></div><div class="mi"><b>${esc(g.match)}</b><small>${esc(g.league)}</small>${unlocked ? `<div class="tipl">${esc(g.tip)}</div>` : ''}</div><div class="rt"><span class="odd">${od(g.odds)}</span>${unlocked ? '' : `<div class="lk">${ic('lock', 'currentColor', 16)}</div>`}</div></div>`;
  const RS = (g, day) => { const w = g.result === 'won'; return `<div class="${w ? 'won' : 'lost'}"><div class="row"><span class="s">${esc(g.league)} &middot; ${esc(dShort(day))} ${esc(g.time)}</span><span class="res">${w ? 'WON' : 'LOST'}</span></div><div class="tm" style="margin:3px 0">${esc(g.match)}${g.score ? ` <span class="s">&middot; ${esc(g.score)}</span>` : ''}</div><div class="row"><span class="s">${esc(g.tip)}</span><b>Odds ${od(g.odds)}</b></div></div>`; };
  const RESULTS = (gs, day) => gs.map(g => (g.result === 'won' || g.result === 'lost') ? RS(g, day) : GM(g.result === 'void' ? Object.assign({}, g, { tip: g.tip + ' (void)' }) : g, day, true)).join('');
  const SEG = (on, id) => `<div class="seg"><div data-seg="y" class="${on === 'y' ? 'on' : ''}">Yesterday</div><div data-seg="t" class="${on === 't' ? 'on' : ''}">Today</div></div>`;
  const CTA = t => `<div class="cta"><div class="btn" id="cta">${ic('lock', '#112500', 18)}${t}</div></div>`;
  const sub = c => `${c.games} game${c.games === 1 ? '' : 's'}${c.totalOdds ? ' &middot; total odds ' + od(c.totalOdds) : ''}`;
  const CR = c => `<div class="catrow" data-go="#/c/${esc(c.id)}"><div class="ic">${ic(c.icon || 'ball', '#8dc73f', 24)}</div><div class="mid"><b>${esc(c.name)}${c.hot ? FL : ''}</b><small>${sub(c)}</small>${c.yesterday ? `<span class="yc">${ic('check', '#112500', 11)}Yesterday ${c.yesterday.won}/${c.yesterday.total} won</span>` : ''}</div><div class="pr">${c.free ? '<div class="p" style="color:var(--g)">FREE</div>' : `<div class="p">${ugx(c.price)}</div><div class="l">${ic('lock', 'currentColor', 11)}Locked</div>`}</div></div>`;
  const FOOT = '<div class="foot">18+ &middot; Tips are opinions, not guarantees. Bet responsibly.</div>';
const SPN = '<svg class="spn" viewBox="0 0 36 36" aria-label="Loading">' + [0,1,2,3,4,5,6,7].map(i => `<line x1="18" y1="3.5" x2="18" y2="10.5" transform="rotate(${i * 45} 18 18)" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>`).join('') + '</svg>';
  // The spinner is only for the categories (home, the Categories list and opening a category); other pages keep the plain skeleton cards.
  const skel = spin => `<div class="${spin ? 'lw' : ''}"><div style="height:12px"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div>${spin ? `<div class="sk"></div><div class="ld">${SPN}</div>` : ''}</div>`;
  const homeSkel = () => `<div class="lw"><div class="sk bn"></div><div class="sk hd"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="ld" style="top:230px">${SPN}</div></div>`;

  const app = $('app');
  let cur = { seq: 0 };
  function page(html, onMount) { app.innerHTML = html; const sc = app.querySelector('.sc'); if (sc) sc.scrollTop = 0; if (onMount) onMount(); }
  function wire() {
    app.querySelectorAll('[data-go]').forEach(e => e.addEventListener('click', () => { location.hash = e.getAttribute('data-go'); }));
    app.querySelectorAll('[data-back]').forEach(e => e.addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = '#/'; }));
    const tg = $('tg'); if (tg) tg.addEventListener('click', () => { THEME = THEME === 'light' ? 'dark' : 'light'; lsSet('kt_theme', THEME); applyTheme(); route(); });
  }
  const failView = (m, retry) => { page(head('pawa<b>Tips</b>', TG()) + `<div class="sc"><div class="empty">${esc(m)}<div class="btn alt" id="retry" style="margin-top:14px">Try again</div></div></div>` + nav('home')); wire(); const r = $('retry'); if (r) r.onclick = retry; };

  // ---------- screens ----------
  let banT = null;
  const bannerHtml = list => (list && list.length) ? `<div class="bn" id="bn">${list.map((b, i) => `<img src="/b/${esc(b.id)}" alt="" class="${i === 0 ? 'on' : ''}" ${i === 0 ? '' : 'loading="lazy"'}>`).join('')}${list.length > 1 ? `<div class="dots">${list.map((b, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>` : '';
  function startBanners() {
    clearInterval(banT); const bn = $('bn'); if (!bn) return; const im = bn.querySelectorAll('img'), dt = bn.querySelectorAll('.dots i'); if (im.length < 2) return; let k = 0;
    banT = setInterval(() => { if (!document.body.contains(bn)) return clearInterval(banT); im[k].classList.remove('on'); dt[k].classList.remove('on'); k = (k + 1) % im.length; im[k].classList.add('on'); dt[k].classList.add('on'); }, 4500);
  }
  async function vHome(seq) {
    page(head('pawa<b>Tips</b>', TG() + `<div class="ibtn" data-go="#/history">${ic('hist', '#a0e31a', 17)}</div>`) + `<div class="sc">${homeSkel()}</div>` + nav('home')); wire();
    let d; try { d = await api('/home'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const cats = d.categories.filter(c => !c.free);
    page(head('pawa<b>Tips</b>', TG() + `<div class="ibtn" data-go="#/history">${ic('hist', '#a0e31a', 17)}</div>`) + `<div class="sc">
${bannerHtml(d.banners)}
${d.free ? `<h2>Free tip <small data-go="#/free" style="cursor:pointer">See all</small></h2><div class="card"><div class="row"><span class="lg">${esc(d.free.league)} &middot; ${esc(d.free.time)}</span><span class="tag tf">FREE</span></div><div class="tm">${esc(d.free.match)}</div><div class="tip"><span>Tip</span><b>${esc(d.free.tip)} &middot; ${od(d.free.odds)}</b></div></div>` : ''}
<h2>Categories <small>Pay once per category</small></h2>${cats.length ? cats.map(CR).join('') : '<div class="empty">No categories yet. Check back soon.</div>'}${d.footerNotice ? FOOT : ''}</div>` + nav('home')); wire(); startBanners();
  }
  async function vVip(seq) {
    page(head('VIP', TG()) + `<div class="sc">${skel(1)}</div>` + nav('crown')); wire();
    let d; try { d = await api('/home'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const v = d.categories.filter(c => c.vip);
    page(head('VIP', TG()) + `<div class="sc"><div style="height:10px"></div>${v.length ? v.map(CR).join('') : '<div class="empty">No VIP tips yet. Check back soon.</div>'}${d.footerNotice ? FOOT : ''}</div>` + nav('crown')); wire();
  }
  async function vFree(seq) {
    page(head('Free tips', TG()) + `<div class="sc">${skel()}</div>` + nav('gift')); wire();
    let d; try { d = await api('/free'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    page(head('Free tips', TG()) + `<div class="sc"><div style="height:10px"></div>${d.games.length ? d.games.map(g => `<div class="card"><div class="row"><span class="lg">${esc(g.category)} &middot; ${esc(g.league)} &middot; ${esc(g.time)}</span><span class="tag tf">FREE</span></div><div class="tm">${esc(g.match)}</div><div class="tip"><span>Tip</span><b>${esc(g.tip)} &middot; ${od(g.odds)}</b></div></div>`).join('') : '<div class="empty">No free tips today yet. Check back soon.</div>'}</div>` + nav('gift')); wire();
  }
  const fdate = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kampala' });
  async function vNews(seq) {
    page(head('News', TG()) + `<div class="sc">${skel()}</div>` + nav('news')); wire();
    let d; try { d = await api('/news'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    page(head('News', TG()) + `<div class="sc"><div style="height:10px"></div>${d.news.length ? d.news.map(n => `<div class="nw" data-go="#/n/${esc(n.id)}">${n.img ? `<img src="/n/${esc(n.id)}?v=${n.img}" alt="" loading="lazy">` : ''}<div class="nb"><small>${esc(fdate(n.at))}</small><b>${esc(n.title)}</b><p>${esc(n.excerpt)}</p></div></div>`).join('') : '<div class="empty">No news yet. Check back soon.</div>'}</div>` + nav('news')); wire();
  }
  async function vArticle(seq, id) {
    page(head('News', TG(), true) + `<div class="sc">${skel()}</div>` + nav('news')); wire();
    let d; try { d = await api('/news/' + id); } catch (e) { return seq === cur.seq && failView(e.message, () => { location.hash = '#/news'; }); }
    if (seq !== cur.seq) return; const a = d.article;
    page(head('News', TG(), true) + `<div class="sc">${a.img ? `<img class="ai" src="/n/${esc(a.id)}?v=${a.img}" alt="">` : ''}<div class="ab"><small>${esc(fdate(a.at))}</small><h1>${esc(a.title)}</h1><div class="at">${esc(a.body)}</div></div></div>` + nav('news')); wire();
  }
  async function vCategory(seq, id, yest) {
    page(head('&nbsp;', TG(), true) + `<div class="sc">${skel(1)}</div>` + nav('home')); wire();
    let d; try { d = await api('/category/' + encodeURIComponent(id) + (yest ? '?day=yesterday' : '')); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const c = d.category, n = d.games.length, title = esc(c.name) + (c.hot ? FL : '');
    let body = '', cta = '', right = TG();
    const segHtml = SEG(yest ? 'y' : 't');
    if (yest) {
      const t = d.summary || { won: 0, total: 0 };
      body = (t.total ? `<div class="sum"><div><div class="k">Yesterday's record</div><div class="big">${t.won} of ${t.total}</div></div><div class="r"><b>${Math.round(t.won * 100 / t.total)}% won</b><span>Marked after full time</span></div></div>` : '')
        + (n ? RESULTS(d.games, d.day) : '<div class="empty">No tips were posted in this category yesterday.</div>');
    } else if (!n) {
      body = '<div class="empty">No tips have been added to this category yet today. Check back soon.</div>';
    } else if (d.unlocked) {
      const open = d.link ? `<a class="btn alt" style="margin-top:8px" href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${ic('ext', 'currentColor', 16)}Open on betPawa</a>` : '';
      const ph = d.phone ? '0' + d.phone.slice(0, 3) + ' ' + d.phone.slice(3, 6) + ' ' + d.phone.slice(6) : '';
      right = `<div class="pill">${ic('check', '#a0e31a', 14)}${c.free ? 'Free' : 'Unlocked'}</div>`;
      body = (d.code ? `<div class="code" style="margin-top:10px;border-style:solid"><div class="row"><div class="lg">betPawa booking code</div>${ph ? `<div class="lg">Texted to ${esc(ph)}</div>` : ''}</div><div class="row"><div class="c">${esc(d.code)}</div><div class="small" id="cp">${ic('copy', '#112500', 14)}Copy</div></div>${open}</div>` : '')
        + `<div class="tot"><span>Total odds (${n} game${n === 1 ? '' : 's'})</span><b>${od(d.totalOdds)}</b></div>` + d.games.map(g => GM(g, d.day, true)).join('')
        + (d.orderId ? `<div class="ln2" style="text-align:center"><span id="again" style="text-decoration:underline;cursor:pointer">Text me these tips again</span></div>` : '');
    } else {
      body = `<div class="sum"><div><div class="k">Total odds</div><div class="big">${od(d.totalOdds)}</div></div><div class="r"><b>${n} game${n === 1 ? '' : 's'}</b><span>First kick-off ${esc(d.firstKickoff || '')}</span></div></div>` + d.games.map(g => GM(g, d.day, false)).join('')
        + (d.hasCode ? `<div class="code"><div class="lg">betPawa booking code</div><div class="c" style="color:var(--m)">&bull;&bull;&bull;&bull;&bull;&bull;</div></div>` : '');
      cta = CTA(`Unlock all ${n} tip${n === 1 ? '' : 's'} &middot; ${ugx(c.price)}`);
    }
    if (yest && !c.free) { /* today's tips may still be locked: offer the unlock from the yesterday view too */
      try { const t = await api('/category/' + encodeURIComponent(id)); if (seq !== cur.seq) return; if (!t.unlocked && t.games.length) { d.todayGames = t.games.length; cta = CTA(`Unlock today's ${t.games.length} tip${t.games.length === 1 ? '' : 's'} &middot; ${ugx(c.price)}`); d.canUnlock = true; } } catch (_) {}
    }
    page(head(title, right, true) + segHtml + `<div class="sc">${body}${cta ? '' : ''}</div>${cta}` + nav('home'), () => {
      wire();
      app.querySelectorAll('[data-seg]').forEach(e => e.addEventListener('click', () => { const y = e.getAttribute('data-seg') === 'y'; if (y !== !!yest) location.hash = '#/c/' + id + (y ? '?d=y' : ''); }));
      const cb = $('cta'); if (cb) cb.onclick = () => openSheet(c, d.games.length || d.todayGames || 0, () => { location.hash = '#/c/' + id; route(); });
      const cp = $('cp'); if (cp) cp.onclick = () => copyText(d.code);
      const ag = $('again'); if (ag) ag.onclick = async () => { try { await api('/order/' + d.orderId + '/resend', { method: 'POST', body: {} }); toast('Sent. The text is on its way.'); } catch (e) { toast(e.message); } };
    });
  }
  function copyText(t) { const ok = () => toast('Copied ' + t); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => fallback()); else fallback(); function fallback() { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); ok(); } catch (_) { toast(t); } a.remove(); } }

  // ---------- unlock sheet (pay with mobile money) ----------
  let sheetEl = null, pollT = null;
  function closeSheet() { clearTimeout(pollT); pollT = null; if (sheetEl) { sheetEl.remove(); sheetEl = null; } }
  function openSheet(c, n, done) {
    closeSheet();
    sheetEl = document.createElement('div');
    const render = (inner) => { sheetEl.innerHTML = `<div class="dim" id="dim"></div><div class="sheet"><div class="grab"></div>${inner}</div>`; $('dim').onclick = () => { if (!sheetEl.__busy) closeSheet(); }; };
    document.body.appendChild(sheetEl);
    const saved = (lsGet('kt_phone') || '').replace(/\D/g, '').slice(-9);
    const form = (err) => {
      render(`<div class="row"><div style="font-size:18px;font-weight:800">Unlock ${esc(c.name)}</div><b style="color:var(--g);font-size:16px">${ugx(c.price)}</b></div>
<div style="margin-top:10px"><div class="ck"><i>${ic('check', '#112500', 12)}</i>All ${n} tip${n === 1 ? '' : 's'}, readable straight away</div><div class="ck"><i>${ic('check', '#112500', 12)}</i>betPawa booking code and link</div><div class="ck"><i>${ic('check', '#112500', 12)}</i>A copy texted to your number</div></div>
<div class="lbl">Mobile money number</div><div class="inp"><span class="pf">+256</span><input id="ph" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="12" placeholder="772 000 111" value="${esc(saved)}"></div>
${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="note">You'll get a payment prompt on this phone. Approve it and the tips unlock here.</div><div class="btn" id="pay">Pay ${ugx(c.price)}</div>`);
      $('pay').onclick = start;
    };
    async function start() {
      const phone = $('ph').value.replace(/\s/g, ''); if (!/^0?7\d{8}$/.test(phone)) return form('Enter a valid MTN or Airtel number, like 0772 000 111.');
      lsSet('kt_phone', phone); sheetEl.__busy = true; waiting(null, 'Sending the payment prompt');
      let r; try { r = await api('/pay', { method: 'POST', body: { device: DEV, categoryId: c.id, phone } }); } catch (e) { sheetEl.__busy = false; return form(e.message); }
      poll(r.orderId, Date.now());
    }
    function waiting(id, msg) { render(`<div class="wait"><div class="spin"></div><b>${esc(msg || 'Check your phone')}</b><div class="lg">${id ? 'Approve the mobile money prompt on your phone. This page unlocks by itself once you do.' : 'Please wait a moment.'}</div></div>`); }
    function poll(id, t0) {
      waiting(id, 'Approve the payment on your phone');
      const tick = async () => {
        if (!sheetEl) return;
        let s; try { s = await api('/order/' + id); } catch (_) { pollT = setTimeout(tick, 3000); return; }
        if (s.status === 'paid') { sheetEl.__busy = false; closeSheet(); toast('Unlocked. The tips are also texted to your number.'); done(); return; }
        if (s.status === 'failed') { sheetEl.__busy = false; return form(s.message || 'The payment was not completed.'); }
        if (Date.now() - t0 > 4 * 60000) { sheetEl.__busy = false; return form('We did not get the payment confirmation. If money left your phone, your tips will still unlock and be texted to you.'); }
        pollT = setTimeout(tick, 2000);
      };
      pollT = setTimeout(tick, 2000);
    }
    form('');
  }

  // ---------- history ----------
  let HF = 'all';
  async function vHistory(seq) {
    const top = head('My tips', '<div class="pill">This phone</div>', true);
    page(top + `<div class="sc">${skel()}</div>` + nav('hist')); wire();
    let d; try { d = await api('/history'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const stat = o => o.status === 'pending' ? 'waiting' : (o.games === 0 || o.decided < o.games) ? 'pending' : (o.won * 2 > o.decided ? 'won' : 'lost');
    const when = o => { const ms = o.createdAt, t = new Date(ms + 3 * 3600000), day = t.toISOString().slice(0, 10), now = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), y = new Date(Date.now() + 3 * 3600000 - 86400000).toISOString().slice(0, 10); return day === now ? 'Today ' + t.toISOString().slice(11, 16) : day === y ? 'Yesterday' : dLong(day); };
    const list = d.orders.filter(o => HF === 'all' || stat(o) === HF);
    const cards = list.map(o => {
      const s = stat(o), bars = o.bar.length ? o.bar.map(b => `<i class="${b === 'l' ? 'l' : b === 'p' ? 'p' : ''}"></i>`).join('') : '<i class="p"></i>';
      const line = s === 'waiting' ? 'Waiting for payment' : s === 'pending' ? `${o.games} tip${o.games === 1 ? '' : 's'} &middot; pending` : `<b style="color:var(--g);font-size:13px">${o.won} of ${o.decided} won</b>`;
      return `<div class="hc" ${s === 'waiting' ? '' : `data-go="#/o/${esc(o.id)}"`}><div class="row"><b>${esc(o.category.name)}${o.category.hot ? FL : ''}</b><span class="lg">${esc(when(o))}</span></div><div class="bar">${bars}</div><div class="row"><span class="lg">${line}</span><span class="lg">${ugx(o.amount)}</span></div></div>`;
    }).join('');
    page(top + `<div class="chips">${[['all', 'All'], ['won', 'Won'], ['lost', 'Lost'], ['pending', 'Pending']].map(([k, l]) => `<div class="chip ${HF === k ? 'on' : ''}" data-f="${k}">${l}</div>`).join('')}</div><div class="sc">${cards || '<div class="empty">Nothing here yet. Tips you unlock will show up here.</div>'}
<div class="card" style="margin-top:4px"><div class="tm">New phone or cleared browser?</div><div class="lg">We text a 4-digit code to your payment number to bring your tips back.</div><div class="btn alt" id="rec" style="margin-top:10px">Recover my tips</div></div></div>` + nav('hist'), () => {
      wire(); app.querySelectorAll('[data-f]').forEach(e => e.addEventListener('click', () => { HF = e.getAttribute('data-f'); route(); }));
      $('rec').onclick = openRecover;
    });
  }
  function openRecover() {
    closeSheet(); sheetEl = document.createElement('div'); document.body.appendChild(sheetEl);
    const render = inner => { sheetEl.innerHTML = `<div class="dim" id="dim"></div><div class="sheet"><div class="grab"></div>${inner}</div>`; $('dim').onclick = closeSheet; };
    let phone = (lsGet('kt_phone') || '').replace(/\D/g, '').slice(-9);
    const one = err => { render(`<div style="font-size:18px;font-weight:800">Recover my tips</div><div class="lbl">The number you paid with</div><div class="inp"><span class="pf">+256</span><input id="ph" type="tel" inputmode="numeric" maxlength="12" placeholder="772 000 111" value="${esc(phone)}"></div>${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="note">If this number has bought tips, we text it a 4-digit code.</div><div class="btn" id="go">Send me the code</div>`);
      $('go').onclick = async () => { const p = $('ph').value.replace(/\s/g, ''); if (!/^0?7\d{8}$/.test(p)) return one('Enter a valid MTN or Airtel number.'); phone = p; try { await api('/recover/request', { method: 'POST', body: { phone: p } }); } catch (e) { return one(e.message); } two(''); }; };
    const two = err => { render(`<div style="font-size:18px;font-weight:800">Enter the code</div><div class="note" style="text-align:left">If that number has bought tips, a 4-digit code is on its way. It works for 10 minutes.</div><div class="inp"><input id="cd" type="tel" inputmode="numeric" maxlength="4" placeholder="0000" style="letter-spacing:8px;font-size:22px;text-align:center"></div>${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="btn" id="ok" style="margin-top:12px">Bring my tips back</div>`);
      $('ok').onclick = async () => { const code = $('cd').value.trim(); if (!/^\d{4}$/.test(code)) return two('Enter the 4-digit code.'); try { const r = await api('/recover/confirm', { method: 'POST', body: { phone, code, device: DEV } }); lsSet('kt_phone', phone); closeSheet(); toast(r.restored ? 'Your tips are back on this phone.' : 'Done. Nothing new to restore.'); route(); } catch (e) { two(e.message); } }; };
    one('');
  }
  async function vOrder(seq, id) {
    page(head('&nbsp;', TG(), true) + `<div class="sc">${skel()}</div>` + nav('hist')); wire();
    let d; try { d = await api('/order/' + encodeURIComponent(id) + '/tips'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const c = d.category, t = d.summary, n = d.games.length;
    page(head(esc(c.name) + (c.hot ? FL : ''), `<div class="pill">${esc(dLong(d.day))}</div>`, true) + `<div class="sc">`
      + (t.total ? `<div class="sum"><div><div class="k">Record</div><div class="big">${t.won} of ${t.total}</div></div><div class="r"><b>${Math.round(t.won * 100 / t.total)}% won</b><span>${n} tip${n === 1 ? '' : 's'}</span></div></div>` : '')
      + (d.code ? `<div class="code" style="border-style:solid"><div class="row"><div class="lg">betPawa booking code</div></div><div class="row"><div class="c">${esc(d.code)}</div><div class="small" id="cp">${ic('copy', '#112500', 14)}Copy</div></div>${d.link ? `<a class="btn alt" style="margin-top:8px" href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${ic('ext', 'currentColor', 16)}Open on betPawa</a>` : ''}</div>` : '')
      + `<div class="tot"><span>Total odds (${n} game${n === 1 ? '' : 's'})</span><b>${od(d.totalOdds)}</b></div>` + RESULTS(d.games, d.day)
      + `<div class="ln2" style="text-align:center"><span id="again" style="text-decoration:underline;cursor:pointer">Text me these tips again</span></div></div>` + nav('hist'), () => {
      wire(); const cp = $('cp'); if (cp) cp.onclick = () => copyText(d.code);
      $('again').onclick = async () => { try { await api('/order/' + d.orderId + '/resend', { method: 'POST', body: {} }); toast('Sent. The text is on its way.'); } catch (e) { toast(e.message); } };
    });
  }

  function route() {
    closeSheet(); clearInterval(banT); const seq = ++cur.seq, h = (location.hash || '#/').slice(1), q = h.indexOf('?'), p = q < 0 ? h : h.slice(0, q), qs = q < 0 ? '' : h.slice(q + 1);
    let m;
    if (p === '/' || p === '') vHome(seq);
    else if (p === '/vip') vVip(seq);
    else if (p === '/free') vFree(seq);
    else if (p === '/news') vNews(seq);
    else if ((m = /^\/n\/([a-f0-9-]{36})$/.exec(p))) vArticle(seq, m[1]);
    else if (p === '/history') vHistory(seq);
    else if ((m = /^\/c\/([A-Za-z0-9-]+)$/.exec(p))) vCategory(seq, m[1], /(^|&)d=y(&|$)/.test(qs));
    else if ((m = /^\/o\/([A-Za-z0-9-]+)$/.exec(p))) vOrder(seq, m[1]);
    else vHome(seq);
  }
  window.addEventListener('hashchange', route);
  route();
  // The start-up loader (#splash in index.html) shows 1.5 s and fades; the spinner then shows where the categories load.
  (function () {
    const sp = $('splash'), t0 = Date.now(); if (!sp) return;
    const done = () => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); };
    const tick = () => { const el = Date.now() - t0; if (el >= 1500) done(); else setTimeout(tick, 100); };
    tick();
  })();
  setInterval(() => { if (document.visibilityState === 'visible' && /^#?\/?$|^#\/(categories|free|news)$/.test(location.hash || '#/') && !sheetEl) { cur.seq++; route(); } }, 60000);
})();
