'use strict';
// QA sweep of the BUILT admin on the REAL server with data: every tab at 390 and 1280 px, both countries (and "all"). Owner login with the key, then a staff login.
// Reports JS errors, console errors, 4xx/5xx and slow requests, horizontal overflow, small tap targets, tabs that stay empty or on a spinner, owner-only tabs visible to staff.
// Usage: NODE_PATH=$(npm root -g) node test-qa-admin-sweep.js [out.json]
const fs = require('fs'), L = require('./test-qa-lib'), { AUDIT } = require('./test-qa-audit');
const OUT = process.argv[2] || '/tmp/claude-0/s/928644339500/scratchpad/qa/admin-sweep.json';
(async () => {
  const qa = await L.start(), h = qa.h, res = {};
  try {
    const ug = await qa.seed('ug', 1), ci = await qa.seed('ci', 2);
    // a pending withdrawal + an order of data for each country so the tabs have rows
    for (const m of [ug, ci]) await h.post(m, '/withdraw/request', { amount: m.region === 'ug' ? 50000 : 8000, network: m.net, phone: m.phone, pin: m.pin });
    await h.call('POST', '/admin/admins/create?region=ug', { username: 'staffer', password: 'staffpass123' }, h.KEY);
    for (const [role, w, hh] of [['owner', 1280, 800], ['owner', 390, 844], ['staff', 1280, 800], ['staff', 390, 844]]) {
      const p = await qa.page({ admin: true, width: w, height: hh, mobile: w < 600, wait: 1500 });
      const log = p.qa;
      if (role === 'owner') { await p.fill('#keyInput', h.KEY); await p.locator('#loginBtn').click(); }
      else { await p.fill('#userInput', 'staffer'); await p.fill('#keyInput', 'staffpass123'); await p.locator('#loginBtn').click(); }
      await p.waitForTimeout(3000);
      const tabs = await p.$$eval('#tabs .tab', e => e.map(x => ({ id: x.dataset.tab, hidden: x.classList.contains('hidden') || getComputedStyle(x).display === 'none' })));
      res[role + ' ' + w + ' tabs'] = tabs;
      for (const region of role === 'owner' ? ['ug', 'ci', 'all'] : ['ug']) {
        await p.selectOption('#regionSwitch', region).catch(e => { res[role + ' ' + w + ' regionErr'] = String(e).slice(0, 100); }); await p.waitForTimeout(800);
        for (const t of tabs.filter(x => !x.hidden)) {
          const key = [role, w, region, t.id].join(' ');
          try {
            await p.locator('#tabs .tab[data-tab="' + t.id + '"]').click({ timeout: 5000 }); await p.waitForTimeout(1400);
            const a = await p.evaluate(AUDIT, { lang: 'en', dpr: 1 });
            const info = await p.evaluate(() => { const v = document.querySelector('.view:not(.hidden), #view, main'); return { text: (v ? v.innerText : document.body.innerText).replace(/\s+/g, ' ').slice(0, 160), spinner: !!document.querySelector('.spinner:not(.hidden)') && !!(v && v.querySelector('.spinner')) }; });
            res[key] = { overflowX: a.overflowX, wide: a.wide.slice(0, 6), clipped: a.clipped.slice(0, 6), small: a.small.slice(0, 12), noname: a.noname.slice(0, 8), inputsNoLabel: a.inputsNoLabel.slice(0, 8), contrast: a.contrast.length, info };
            if (region === 'ug' && (t.id === 'users' || t.id === 'withdrawals' || t.id === 'dashboard')) await qa.shot(p, 'admin-' + role + '-' + w + '-' + t.id);
          } catch (e) { res[key] = { error: String(e).slice(0, 160) }; }
        }
      }
      res[role + ' ' + w + ' LOG'] = { errors: log.errors, consoleErr: log.consoleErr, warns: log.warns.slice(0, 8), bad: log.bad.map(b => b.m + ' ' + b.p + ' ' + b.s), slow: log.slow.map(b => b.p + ' ' + b.ms) };
      await p._ctx.close();
    }
  } catch (e) { console.error(e); } finally { fs.writeFileSync(OUT, JSON.stringify(res, null, 1)); await qa.stop(); console.log('wrote', OUT, Object.keys(res).length); }
})();
