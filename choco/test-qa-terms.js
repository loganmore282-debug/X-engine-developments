'use strict';
// QA: the 18+/Terms checkbox on the Register tab must block sign-up when it is unticked. Usage: NODE_PATH=$(npm root -g) node test-qa-terms.js
const L = require('./test-qa-lib');
(async () => {
  const qa = await L.start(), h = qa.h; let bad = 0;
  try {
    for (const rk of ['ug', 'ci']) {
      const p = await qa.page({ region: rk, width: 390, height: 844, wait: 2200 });
      await p.evaluate(() => showAuthTab('register')); await p.waitForTimeout(400);
      const local = (rk === 'ug' ? h.UG(951) : h.CI(951)).phone;
      await p.fill('#regUsername', 'user' + Math.random().toString(36).slice(2, 8)); await p.fill('#regPhone', local); await p.fill('#regPassword', 'secret123'); await p.fill('#regPassword2', 'secret123');
      await p.locator('#regTermsBox').click(); // untick
      const st = await p.evaluate(() => ({ aria: document.getElementById('regTermsBox').getAttribute('aria-checked'), cls: document.getElementById('regTermsBox').className }));
      await p.locator('#regBtn').click(); await p.waitForTimeout(2500);
      const signups = p.qa.reqs.filter(r => /\/auth\/signup/.test(r.p)).length, signedIn = await p.evaluate(() => !!localStorage.getItem('choco_auth_session'));
      console.log(rk, 'box', JSON.stringify(st), 'signup requests', signups, 'signed in', signedIn, signups || signedIn ? 'BUG: registered with the box unticked' : 'ok (blocked)');
      const tst = await p.evaluate(() => (document.getElementById('toast') || {}).innerText); console.log(rk, 'toast after untick:', JSON.stringify(tst));
      if (signups || signedIn) bad++;
      await p._ctx.close();
    }
  } catch (e) { console.error(e); bad++; } finally { await qa.stop(); process.exitCode = bad ? 1 : 0; }
})();
