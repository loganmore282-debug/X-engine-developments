'use strict';
// WITHDRAWAL NUMBER CHECK (MarzPay Phone Verification) on the REAL Snack server (Uganda copy) with a FAKE MarzPay (no internet): a member taps Verify and gets the name registered on the number;
// saving the number uses that name (not what was typed) and a number with no registered name is refused; a day's total of lookups is capped, a member may look up only a few numbers a day, a
// number checked before is remembered (no second bill); if the check is unavailable (not subscribed, key refused, service busy) saving still works with the typed name.   node test-snack-verify.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-ver-')), API = 5400 + Math.floor(Math.random() * 90), API2 = API + 100, MZP = API + 200, KEY = 'ver-admin-key-123456';
const GOOD_KEY = 'a2V5LWZvci12ZXJpZnktdGVzdHM6c2VjcmV0LXNlY3JldA==';
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }, eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- the fake MarzPay: only the number-check routes ----------
const NAMES = { '256771000001': { first: 'MARY', last: 'NAKAMYA' }, '256771000002': { first: 'JOHN', last: 'OKELLO' }, '256771000003': { first: 'SARAH', last: 'ATIM' }, '256771000004': { first: 'PETER', last: 'MUGISHA' }, '256771000005': { first: 'GRACE', last: 'AUMA' }, '256771000006': { first: 'DAVID', last: 'SSALI' }, '256771000007': { first: 'RUTH', last: 'NALWOGA' }, '256771000008': { first: 'PAUL', last: 'KATO' }, '256771000009': { first: 'ESTHER', last: 'ACEN' } };
let mode = 'ok', lookups = []; // mode: ok | notsub (403) | refuse (401) | busy (503) | slow-fail
const mp = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Basic ' + GOOD_KEY) return send(401, { success: false, message: 'Invalid credentials' });
    if (req.method === 'GET' && req.url === '/api/v1/phone-verification/subscription-status') return mode === 'notsub' ? send(403, { success: false, message: 'Not subscribed' }) : send(200, { success: true, data: { subscribed: true } });
    if (req.method === 'POST' && req.url === '/api/v1/phone-verification/verify') {
      let j = {}; try { j = JSON.parse(body); } catch (_) {}
      if (mode === 'refuse') return send(401, { success: false, message: 'IP not whitelisted' });
      if (mode === 'notsub') return send(403, { success: false, message: 'Business is not subscribed' });
      if (mode === 'missing') return send(404, { success: false, message: 'Not found' });
      if (mode === 'busy') return send(503, { success: false, message: 'Service unavailable' });
      lookups.push(j.phone_number);
      const x = NAMES[String(j.phone_number)];
      if (!x) return send(400, { success: false, message: 'Phone number is not registered' });
      return send(200, { success: true, message: 'Phone number verified successfully', data: { phone_number: j.phone_number, first_name: x.first, last_name: x.last, full_name: x.first + ' ' + x.last, verification_status: 'verified' } });
    }
    send(404, { success: false, message: 'no route' });
  });
}).listen(MZP);

(async () => {
  const base = { PORT: String(API), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0', SNACK_REGION: 'ug', SNACK_VERIFY_MEMBER_DAILY: '4', MARZPAY_KEY: GOOD_KEY, MARZPAY_BASE: 'http://127.0.0.1:' + MZP + '/api/v1' };
  let out = ''; const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, base) }); child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  const J = async (m, p, b, tok, adm, port) => { const r = await fetch('http://127.0.0.1:' + (port || API) + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const up = async port => { for (let i = 0; i < 120; i++) { try { if ((await fetch('http://127.0.0.1:' + port + '/health')).ok) return; } catch (_) {} await sleep(250); } };
  const rnd = (a, b) => String(a + Math.floor(Math.random() * b));
  const mk = async () => { const ph = '7' + rnd(10000000, 89000000), r = await J('POST', '/auth/signup', { phone: ph, password: 'ver-pass-12345' }); await J('POST', '/register', { referralCode: '', pin: '123456', phone: ph }, r.j.token); return { ph, tok: r.j.token }; };
  await up(API);
  try {
    // 1) the app is told the check exists; the admin sees it is ready
    let r = await J('GET', '/public/settings'); eq([r.j.settings.verifyFeature, r.j.settings.walletVerify, r.j.settings.verifyDailyCap], [true, true, 300], 'the app is told the number check is on, with a cap of 300');
    r = await J('GET', '/admin/verify/status', undefined, null, true); eq([r.s, r.j.ready, r.j.subscribed, r.j.used, r.j.cap], [200, true, true, 0, 300], 'the admin sees: ready, subscribed, none used today');
    ok(!JSON.stringify(r.j).includes(GOOD_KEY), 'without the key');

    // 2) Verify: the name registered on the number
    const A = await mk();
    r = await J('POST', '/bank/verify', { phone: '0771000001' }); eq(r.s, 401, 'Verify needs a signed-in member');
    r = await J('POST', '/bank/verify', { phone: '0771000001' }, 'not-a-token'); eq(r.s, 401, 'a bad token is refused');
    r = await J('POST', '/bank/verify', { phone: 'abc' }, A.tok); eq(r.s, 400, 'a number that is not a number is refused');
    r = await J('POST', '/bank/verify', { phone: '0712345' }, A.tok); eq(r.s, 400, 'a short number is refused');
    r = await J('POST', '/bank/verify', { phone: '0771000001' }, A.tok); eq([r.s, r.j.result, r.j.name], [200, 'ok', 'MARY NAKAMYA'], 'a registered number answers its name');
    eq(lookups, ['256771000001'], 'MarzPay was asked once, with 256 and no plus sign');
    r = await J('POST', '/bank/verify', { phone: '+256771000001' }, A.tok); eq(r.j.result, 'ok', 'the same number typed another way'); eq(lookups.length, 1, 'is remembered: no second billed lookup');
    r = await J('POST', '/bank/verify', { phone: '0771999999' }, A.tok); eq([r.s, r.j.result], [200, 'not_registered'], 'a number with no registered name says so'); ok(/no registered mobile-money name/i.test(r.j.message), 'in plain words', r.j.message);
    const before = lookups.length; r = await J('POST', '/bank/verify', { phone: '0771999999' }, A.tok); eq([r.j.result, lookups.length], ['not_registered', before], 'and "no name" is remembered too');

    // 3) saving: the registered name is the holder, whatever was typed
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771000001', holder: 'Someone Else' }, A.tok); eq(r.s, 200, 'a verified number can be saved');
    r = await J('GET', '/bank/list', undefined, A.tok); eq([r.j.accounts.length, r.j.accounts[0].holder, r.j.accounts[0].verified, r.j.accounts[0].phone], [1, 'MARY NAKAMYA', true, '+256771000001'], 'the holder is the registered name, marked verified');
    const B = await mk();
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771999998', holder: 'Made Up' }, B.tok); eq([r.s, r.j.code], [400, 'NOT_REGISTERED'], 'a number with no registered name cannot be saved, even with no Verify tap');
    r = await J('GET', '/bank/list', undefined, B.tok); eq(r.j.accounts.length, 0, 'nothing was saved');
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771000002', holder: 'x', verified: true, name: 'FAKE NAME' }, B.tok); eq(r.s, 200, 'saving without tapping Verify still checks the number on the server');
    r = await J('GET', '/bank/list', undefined, B.tok); eq(r.j.accounts[0].holder, 'JOHN OKELLO', 'and a client that claims a name changes nothing (the registered name is used)');

    // 4) a number another member holds is refused without a billed lookup
    const C = await mk(); const l0 = lookups.length;
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771000001', holder: 'Mary' }, C.tok); eq([r.s, r.j.code], [409, 'WALLET_TAKEN'], 'a number another member holds is refused as before');
    eq(lookups.length, l0, 'with no new lookup');

    // 5) a member may check only a few new numbers a day (4 in this test)
    const D = await mk(); const tryNums = ['0771000003', '0771000004', '0771000005', '0771000006', '0771000007'];
    const res = []; for (const t of tryNums) { r = await J('POST', '/bank/verify', { phone: t }, D.tok); res.push([r.s, r.j.result || r.j.code]); }
    eq(res.slice(0, 4), [[200, 'ok'], [200, 'ok'], [200, 'ok'], [200, 'ok']], 'four new numbers are checked'); eq(res[4], [429, 'VERIFY_LIMIT'], 'the fifth is refused for the day');
    r = await J('POST', '/bank/verify', { phone: '0771000003' }, D.tok); eq(r.j.result, 'ok', 'a number already checked still answers (it costs nothing)');
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771000008', holder: 'x' }, D.tok); eq([r.s, r.j.code], [429, 'VERIFY_LIMIT'], 'saving a new number past the limit is refused too (the limit cannot be skipped by saving)');

    // 6) the check is unavailable: saving still works with the typed name; nothing is counted
    mode = 'notsub'; const E = await mk(); const stBefore = (await J('GET', '/admin/verify/status', undefined, null, true)).j.used;
    r = await J('POST', '/bank/verify', { phone: '0771000008' }, E.tok); eq([r.s, r.j.result], [200, 'unavailable'], 'not subscribed: Verify says unavailable (the app lets the member type the name)');
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771000008', holder: 'Paul Kato' }, E.tok); eq(r.s, 200, 'not subscribed: saving still works');
    r = await J('GET', '/bank/list', undefined, E.tok); eq([r.j.accounts[0].holder, r.j.accounts[0].verified], ['Paul Kato', false], 'with the typed name, marked not verified');
    mode = 'missing'; r = await J('POST', '/bank/verify', { phone: '0771000009' }, E.tok); eq(r.j.result, 'unavailable', 'a missing route is the service being unavailable, not "no name"');
    mode = 'refuse'; r = await J('POST', '/bank/verify', { phone: '0771000009' }, E.tok); eq(r.j.result, 'unavailable', 'key refused: unavailable'); mode = 'busy'; r = await J('POST', '/bank/verify', { phone: '0771000009' }, E.tok); eq(r.j.result, 'unavailable', 'service busy: unavailable');
    eq((await J('GET', '/admin/verify/status', undefined, null, true)).j.used, stBefore, 'lookups that did not happen are not counted');
    mode = 'notsub'; r = await J('GET', '/admin/verify/status', undefined, null, true); eq(r.j.subscribed, false, 'the admin is told the business is not subscribed'); mode = 'ok';

    // 7) the owner: switch, cap, test
    r = await J('POST', '/admin/verify/test', { to: '0771000009' }, null, true); eq([r.s, r.j.status], [200, 'success'], 'the admin check works'); ok(/ESTHER ACEN/.test(r.j.message), 'and shows the name', r.j.message);
    await sleep(3100); r = await J('POST', '/admin/verify/test', { to: '0771000999' }, null, true); eq([r.s, r.j.status], [200, 'success'], 'a number with no name is a plain answer'); ok(/no registered/i.test(r.j.message), 'saying so', r.j.message);
    await sleep(3100); r = await J('POST', '/admin/verify/test', { to: 'abc' }, null, true); eq(r.s, 400, 'a bad number is refused'); r = await J('POST', '/admin/verify/test', { to: '0771000001' }); eq(r.s, 401, 'the test needs the owner');
    r = await J('POST', '/admin/settings/update', { settings: { verifyDailyCap: 0 } }, null, true); eq(r.s, 200, 'the owner sets the cap to 0');
    const F = await mk(); r = await J('POST', '/bank/verify', { phone: '0771000005' }, F.tok); eq(r.j.result, 'ok', 'a remembered number still answers with the cap at 0'); r = await J('POST', '/bank/verify', { phone: '0771000009' }, F.tok); eq(r.j.result, 'ok', '(remembered by the admin test)');
    r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771999000', holder: 'Typed Name' }, F.tok); eq([r.s], [200], 'cap 0: a new number cannot be looked up, so saving works with the typed name');
    r = await J('POST', '/admin/settings/update', { settings: { verifyDailyCap: 300, walletVerify: false } }, null, true); eq(r.s, 200, 'the owner switches the check off');
    const G = await mk(); const l1 = lookups.length; r = await J('POST', '/bank/verify', { phone: '0771000002' }, G.tok); eq(r.j.result, 'unavailable', 'switched off: Verify says unavailable'); r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '0771999777', holder: 'Plain Name' }, G.tok); eq(r.s, 200, 'switched off: saving needs no check'); eq(lookups.length, l1, 'and asks MarzPay nothing');
    r = await J('POST', '/admin/settings/update', { settings: { walletVerify: true, verifyFeature: false } }, null, true); eq(r.s, 200, 'the owner switches the check back on'); r = await J('GET', '/public/settings'); eq([r.j.settings.verifyFeature, r.j.settings.walletVerify], [true, true], 'a save cannot switch the feature itself off');
    r = await J('POST', '/admin/settings/update', { settings: { verifyDailyCap: -5 } }, null, true); eq(r.s, 400, 'a negative cap is refused'); r = await J('POST', '/admin/settings/update', { settings: { verifyDailyCap: 'lots' } }, null, true); ok(r.s === 400 || r.s === 200, 'a word is refused or ignored', r.s);
    r = await J('GET', '/public/settings'); ok(Number.isFinite(Number(r.j.settings.verifyDailyCap)) && Number(r.j.settings.verifyDailyCap) >= 0, 'the cap is still a number', r.j.settings.verifyDailyCap);

    // 8) the Cameroon copy has none of it
    const noFeat = Object.assign({}, process.env, base); delete noFeat.SNACK_REGION;
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-ver2-')), c2 = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, noFeat, { PORT: String(API2), SNACK_DATA_DIR: dir2, SNACK_BACKUP_DIR: dir2 + '/bk' }) });
    try {
      await up(API2); r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.verifyFeature, r.j.settings.walletVerify], [false, false], 'Cameroon: the app is told there is no number check');
      const ph = '6' + rnd(31000000, 9000000), sg = await J('POST', '/auth/signup', { phone: ph, password: 'cm-pass-123' }, null, false, API2); await J('POST', '/register', { referralCode: '', pin: '123456', phone: ph }, sg.j.token, false, API2);
      r = await J('POST', '/bank/verify', { phone: '671000001' }, sg.j.token, false, API2); eq(r.s, 404, 'Cameroon: no Verify route'); r = await J('GET', '/admin/verify/status', undefined, null, true, API2); eq(r.s, 404, 'Cameroon: no admin check');
      r = await J('POST', '/bank/save', { network: 'MTN Money', phone: '671000001', holder: 'Typed Name' }, sg.j.token, false, API2); eq(r.s, 200, 'Cameroon: saving works exactly as before'); r = await J('GET', '/bank/list', undefined, sg.j.token, false, API2); eq([r.j.accounts[0].holder, r.j.accounts[0].verified], ['Typed Name', false], 'with the typed name');
      await J('POST', '/admin/settings/update', { settings: { walletVerify: true, verifyDailyCap: 5 } }, null, true, API2); r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.walletVerify, r.j.settings.verifyFeature], [false, false], 'Cameroon: a settings save cannot switch it on');
    } finally { c2.kill('SIGKILL'); }
    console.log('snack verify: all ' + n + ' checks pass');
  } finally { child.kill('SIGKILL'); mp.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAILED:', e.message.slice(0, 900)); process.exitCode = 1; mp.close(); setTimeout(() => process.exit(1), 300); });
