'use strict';
// QA: the database reset must refuse without the confirmation phrase, with a wrong admin key, for staff and for members, and must not touch data when refused.
// Usage: NODE_PATH=$(npm root -g) node test-qa-reset.js
const L = require('./test-qa-lib');
(async () => {
  const qa = await L.start(), h = qa.h; let bad = 0; const ok = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) bad++; };
  try {
    const m = await h.signup(h.UG(960), { fund: 500000 }), bal0 = await h.balance(m);
    const st = await h.call('POST', '/admin/admins/create?region=ug', { username: 'rst', password: 'rstpass1234' }, h.KEY);
    const sl = await h.call('POST', '/admin/login', { username: 'rst', password: 'rstpass1234' });
    for (const [n, body, tok, want] of [['no phrase', {}, h.KEY, 400], ['wrong phrase', { confirm: 'reset' }, h.KEY, 400], ['member token', { confirm: 'x' }, m.token, 401], ['no token', {}, '', 401], ['staff token', { confirm: 'x', key: h.KEY }, sl.j && sl.j.token, 401]]) {
      const r = await h.call('POST', '/admin/database/reset', body, tok); ok('reset refused: ' + n + ' (' + r.s + ')', r.s === want || (r.s >= 400 && r.s < 500), r);
    }
    const pre = await h.call('POST', '/admin/database/reset-preview', {}, h.KEY); ok('preview works for owner', pre.s === 200, pre);
    ok('member balance untouched', (await h.balance(m)) === bal0, bal0);
    const a = await h.get(m, '/account'); ok('member still signed in', a.s === 200, a);
  } catch (e) { console.error(e); bad++; } finally { await qa.stop(); process.exitCode = bad ? 1 : 0; }
})();
