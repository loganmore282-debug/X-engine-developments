'use strict';
// QA: with no cached account to open from, a saved sign-in must survive the server being unreachable when the app opens (it used to sign the member out).
// Usage: NODE_PATH=$(npm root -g) node test-qa-restore.js
const L = require('./test-qa-lib');
(async () => {
  const qa = await L.start(), h = qa.h; let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
  try {
    for (const rk of ['ug', 'ci']) {
      const m = await h.signup(rk === 'ug' ? h.UG(971) : h.CI(971), { fund: 50000 });
      const p = await qa.page({ region: rk, member: m, width: 390, height: 844, wait: 2500 });
      ok(await p.evaluate(() => !!sessionStorage.getItem('choco_auth_session')), rk + ': signed in to start with');
      p.setServerDown(true); await p.evaluate(() => { Object.keys(sessionStorage).filter(k => k !== 'choco_auth_session').forEach(k => sessionStorage.removeItem(k)); }); await p.reload(); await p.waitForTimeout(3500);
      ok(await p.evaluate(() => !!sessionStorage.getItem('choco_auth_session')), rk + ': the session is still saved with the server down');
      ok(await p.evaluate(() => !!document.getElementById('retryScreen')), rk + ': the "Try again" screen is shown');
      p.setServerDown(false); await p.locator('#retryBtn').click(); await p.waitForTimeout(3500);
      ok(await p.evaluate(() => !document.getElementById('retryScreen') && document.getElementById('app').style.display !== 'none'), rk + ': Try again opens the app again, no password typed');
      await p._ctx.close();
    }
  } catch (e) { console.error(e); bad++; } finally { await qa.stop(); process.exitCode = bad ? 1 : 0; }
})();
