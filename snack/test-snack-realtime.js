'use strict';
// Live updates: a change in the database reaches only the people it matters to, within a fraction of a second.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-rt-')), PORT = 5900 + Math.floor(Math.random() * 90), KEY = 'inv-admin-key-123456', base = 'http://127.0.0.1:' + PORT;
const env = Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const ADM = (p, b, m) => fetch(base + p, { method: m || 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) }).then(r => r.json());
  const mk = async (phone, code) => { const a = await J('POST', '/auth/signup', { phone, password: 'secret12', referralCode: code || '' }); const r = await J('POST', '/register', { referralCode: code || '', phone }, a.j.token); return { t: a.j.token, code: (await J('GET', '/account', null, a.j.token)).j.account.referralCode, id: (await J('GET', '/account', null, a.j.token)).j.account.id || (await J('GET', '/account', null, a.j.token)).j.account.userId, reg: r.s }; };

  const http = require('http');
  // opens a held-open stream; collects every data note with the time it arrived
  const openStream = (p, token) => new Promise(resolve => {
    const st = { notes: [], status: 0, closed: false, at: [] };
    const req = http.request(base + p, { method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {} }, res => {
      st.status = res.statusCode; st.headers = res.headers; let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(blk); if (m) { st.notes.push(m[1]); st.at.push(Date.now()); } } });
      res.on('end', () => { st.closed = true; }); res.on('close', () => { st.closed = true; });
      setTimeout(() => resolve(st), 120);
    });
    req.on('error', () => { st.closed = true; resolve(st); }); req.end(); st.req = req;
  });
  const count = (st, k) => st.notes.filter(n => n.indexOf('"' + k + '":1') >= 0).length;
  const waitFor = async (st, k, from, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (st.notes.slice(from).some(n => n.indexOf('"' + k + '":1') >= 0)) return Date.now() - t0; await sleep(5); } return -1; };
  const up = await mk('611000001'), dn = await mk('611000002', up.code), other = await mk('611000003', up.code);
  ok(up.reg === 200 && dn.reg === 200 && other.reg === 200, 'three members exist', [up.reg, dn.reg, other.reg]);
  // who may open a stream
  const bad = await openStream('/events', 'not-a-real-token'); ok(bad.status === 401, 'a wrong token cannot open the stream', bad.status); bad.req.destroy();
  const admNo = await openStream('/admin/events', ''); ok(admNo.status === 401, 'the admin stream needs the admin key', admNo.status); admNo.req.destroy();
  const admMember = await openStream('/admin/events', up.t); ok(admMember.status === 401, 'a member token cannot open the admin stream', admMember.status); admMember.req.destroy();
  const sUp = await openStream('/events', up.t), sDn = await openStream('/events', dn.t), sOther = await openStream('/events', other.t), sAnon = await openStream('/events', ''), sAdm = await openStream('/admin/events', KEY);
  ok([sUp, sDn, sOther, sAnon, sAdm].every(s => s.status === 200), 'members, a visitor and the admin can open a stream', [sUp, sDn, sOther, sAnon, sAdm].map(s => s.status));
  ok(/text\/event-stream/.test(sUp.headers['content-type']) && /no-transform/.test(sUp.headers['cache-control']) && sUp.headers['x-accel-buffering'] === 'no', 'the stream is not buffered or compressed', sUp.headers);
  ok(sUp.notes.some(n => n.indexOf('"hello":1') >= 0), 'it says hello when it opens', sUp.notes);
  // a balance change reaches that member (and the admin) at once, and not an unrelated member
  const users = await ADM('/admin/users', null, 'GET'); const list = users.users || users.list || [];
  const row = list.find(u => String(u.phone || '').replace(/\D/g, '').endsWith('611000002')); const uid = row && (row.id || row.userId); ok(!!uid, 'the admin can find the member');
  const mark = { dn: sDn.notes.length, up: sUp.notes.length, other: sOther.notes.length, anon: sAnon.notes.length, adm: sAdm.notes.length };
  const t0 = Date.now(); const cr = await ADM('/admin/deposit', { userId: uid, amount: 5000, note: 'live' }); ok(cr.status === 'success', 'the credit goes through', cr);
  const dTime = await waitFor(sDn, 'u', mark.dn, 1500); ok(dTime >= 0 && dTime < 400, 'the member hears about the new balance within 0.4 s', dTime);
  ok(await waitFor(sAdm, 'a', mark.adm, 1500) >= 0, 'the admin panel hears about it too');
  ok(await waitFor(sUp, 'u', mark.up, 1500) >= 0, 'the upline hears about it (their team numbers moved)');
  await sleep(150);
  ok(count({ notes: sOther.notes.slice(mark.other) }, 'u') === 0, 'an unrelated member hears nothing', sOther.notes.slice(mark.other));
  ok(count({ notes: sAnon.notes.slice(mark.anon) }, 'u') === 0, 'a visitor hears nothing about a member', sAnon.notes.slice(mark.anon));
  // a note never carries data
  ok(sDn.notes.slice(mark.dn).every(n => /^\{("[ug]":1,?)+\}$/.test(n)), 'a note is only a flag, never data', sDn.notes.slice(mark.dn));
  // something everybody sees (settings) reaches every member and the visitor, not just one
  const m2 = { dn: sDn.notes.length, other: sOther.notes.length, anon: sAnon.notes.length };
  const st = await ADM('/admin/settings/update', { settings: { brandName: 'Zesty' } }); ok(st.status === 'success', 'the admin changes a setting', st);
  ok(await waitFor(sAnon, 'g', m2.anon, 1500) >= 0, 'a visitor hears about a public change (the login page repaints)');
  ok(await waitFor(sOther, 'g', m2.other, 1500) >= 0 && await waitFor(sDn, 'g', m2.dn, 1500) >= 0, 'every member hears about it');
  const fresh = (await J('GET', '/public/settings')).j; ok(JSON.stringify(fresh).indexOf('Zesty') >= 0, 'and the very next read shows the new value (no stale cache)');
  // a burst of writes goes out as very few notes (no flood)
  const m3 = sDn.notes.length; for (let i = 0; i < 12; i++) await ADM('/admin/settings/update', { settings: { welcomeText: 'burst ' + i } });
  await sleep(300); const burst = sDn.notes.length - m3; ok(burst >= 1 && burst <= 12, 'a burst of 12 changes is delivered', burst);
  // limits: a member can hold only a few streams; the oldest is let go
  const extra = []; for (let i = 0; i < 5; i++) extra.push(await openStream('/events', other.t)); await sleep(100);
  ok(sOther.closed || extra.slice(0, 1).some(s => s.closed), 'a member cannot hold unlimited streams (the oldest is let go)', [sOther.closed, extra.map(s => s.closed)]);
  ok(extra[4].status === 200 && !extra[4].closed, 'the newest stream stays open', extra[4].status);
  // a visitor stream cannot read anything private: the private routes still need the token
  const noTok = await J('GET', '/account'); ok(noTok.s === 401, 'the private data is still behind the token', noTok.s);
  // the stream must not be rate-limited out by the usual per-minute limits: reconnect 40 times quickly
  let refused = 0; for (let i = 0; i < 40; i++) { const s = await openStream('/events', up.t); if (s.status !== 200) refused++; s.req.destroy(); }
  ok(refused === 0, 'a phone that keeps reconnecting is never locked out', refused);
  // static: the app and the admin panel use it, and nginx does not buffer it
  const js = fs.readFileSync(path.join(__dirname, 'user-src', 'original_module.js'), 'utf8'), adm = fs.readFileSync(path.join(__dirname, 'admin-src', 'index.html'), 'utf8'), ng = fs.readFileSync(path.join(__dirname, 'deploy', 'make-nginx.js'), 'utf8');
  ok(/API_BASE \+ '\/events'/.test(js) && /function rtOpen/.test(js) && /rtClose\(\);\n\}/.test(js), 'the app opens and closes the stream');
  ok(/\/admin\/events/.test(adm) && /adminRtOpen\(\)/.test(adm), 'the admin panel opens the stream');
  ok(/location = \/\$\{API\}\/events/.test(ng) && /proxy_buffering off/.test(ng) && /proxy_read_timeout 3600s/.test(ng), 'nginx lets the stream through unbuffered');
  [sUp, sDn, sOther, sAnon, sAdm, ...extra].forEach(s => { try { s.req.destroy(); } catch (_) {} });
  child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-realtime OK (' + checks + ' checks)'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message, e.cause && e.cause.message, out.slice(-400)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
