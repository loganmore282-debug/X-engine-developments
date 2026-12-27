'use strict';
// LINKED ACCOUNTS (owner, 2026-12-27): two accounts in one referral line that share an IP address, an account holder name, a payout number or a deposit wallet
// earn each other NO referral reward and the newer one is banned automatically; and the admin dashboard shows the BankPay balance.
const http = require('http'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const acorn = require('acorn'), harness = require('./test-helpers/harness');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8'), tree = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
const fnSrc = n => { const x = tree.body.find(t => t.type === 'FunctionDeclaration' && t.id.name === n); assert(x, 'missing ' + n); return src.slice(x.start, x.end); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0; const ok = (c, m, x) => { if (c) console.log('PASS ' + m); else { fail++; console.log('FAIL ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
const fake = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/Pay-Trade-getBalance.aspx')) return res.end(JSON.stringify({ returncode: '00', balance: 1234567.5 })); res.end(JSON.stringify({ returncode: '99' })); }); });

// pure helpers, straight from server.js
{ const c = vm.createContext({ Set, String, Array, Math }); vm.runInContext(['cleanIp', 'normHolderName', 'linkReasonsOf'].map(fnSrc).join('\n') + '\nvar LINK_REASON_TEXT={};', c);
  ok(c.cleanIp('41.210.1.5') === '41.210.1.5' && c.cleanIp('::ffff:41.210.1.5') === '41.210.1.5', 'a public IPv4 (also in its IPv6-mapped form) is kept');
  ok(['127.0.0.1', '10.1.2.3', '172.20.0.9', '192.168.1.4', '169.254.1.1', '::1', '', 'abc', 'fd00::1', 'fe80::1'].every(x => c.cleanIp(x) === ''), 'loopback, private and malformed addresses are ignored');
  ok(c.cleanIp('2001:db8:aa:bb:1:2:3:4') === c.cleanIp('2001:0db8:00aa:00bb:ffff::9') && c.cleanIp('2001:db8:aa:bb:1:2:3:4') !== c.cleanIp('2001:db8:aa:cc:1:2:3:4'), 'an IPv6 address counts as its /64 (one home or phone)');
  ok(c.normHolderName('Mukasa  John') === c.normHolderName('john MUKASA!') && c.normHolderName('Mukasa John') !== '', 'the same name in another order, case or spacing is the same name');
  ok(c.normHolderName('John') === '' && c.normHolderName('J K') === '', 'one word, or initials only, never count as a name');
  const f = (o) => Object.assign({ ips: new Set(), names: new Set(), nums: new Set(), senders: new Set() }, o);
  ok(JSON.stringify(c.linkReasonsOf({}, f({ senders: new Set(['0xabc']) }), f({ senders: new Set(['0xabc']) }))) === '["deposit_number"]', 'a shared USDT sender wallet is a link');
  ok(c.linkReasonsOf({ linkGuardIpOn: false }, f({ ips: new Set(['1.1.1.1']) }), f({ ips: new Set(['1.1.1.1']) })).length === 0 && c.linkReasonsOf({}, f({ ips: new Set(['1.1.1.1']) }), f({ ips: new Set(['1.1.1.1']) })).length === 1, 'the IP check can be switched off on its own');
  ok(c.linkReasonsOf({}, f({ names: new Set(['a b']), nums: new Set(['1']) }), f({ names: new Set(['c d']), nums: new Set(['2']) })).length === 0, 'nothing shared = no link'); }

(async () => {
  // what a member's facts are made of (payout names and numbers, USDT sender wallets, clean IPs), and where USDT sender wallets come from
  { const fdb = { collection: n => ({ where: () => ({ get: async () => ({ docs: n === 'bankAccounts' ? [{ data: () => ({ holder: 'Alice Nakato', phone: '0772000021' }) }] : [{ data: () => ({ fromAddress: '0xABC' }) }, { data: () => ({}) }] }) }) }) };
    const c2 = vm.createContext({ db: fdb, Set, String, Array, Promise }); vm.runInContext(['cleanIp', 'normHolderName', 'memberLinkFacts'].map(fnSrc).join('\n'), c2);
    const f = await c2.memberLinkFacts('u', { knownIps: ['41.1.1.1', '10.0.0.1'] });
    ok(f.senders.has('0xabc') && f.names.has('alice nakato') && f.nums.has('0772000021') && f.ips.has('41.1.1.1') && !f.ips.has('10.0.0.1'), 'a member\'s facts: payout name and number, USDT sender wallet (lower case), public IPs only');
    const rs = fnSrc('resolveUsdtDeposit'), ix = rs.indexOf("sweepLinks(dep.userId, 'deposit')");
    ok(/fromAddress: result\.from/.test(rs) && ix > 0 && ix < rs.indexOf("creditDeposit(snap, 'usdt')"), 'a verified USDT payment records its sender wallet and is checked BEFORE it is credited (a first-deposit reward sees it)');
    ok((fnSrc('verifyUsdtTx').match(/from: addrCore\(transfer\.result\.from\)/g) || []).length === 2 && /from: '0x' \+/.test(fnSrc('verifyBep20Tx')), 'both USDT networks (TRON, BNB Smart Chain) report the sender wallet'); }
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const h = await harness.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'k-test', BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port } });
  const R = async (m, p, b, tok, ip) => { const r = await fetch(h.base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, ip ? { 'x-forwarded-for': ip } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const users = async () => { const r = await fetch(h.base + '/admin/users', { headers: { authorization: 'Bearer ' + h.key } }); return (await r.json()).users; };
  const who = async phone => (await users()).find(u => String(u.phone).endsWith(phone.slice(-9)));
  let n = 0;
  const mk = async (ref, ip) => { const phone = '07711' + String(40000 + (++n)); const cap = await R('GET', '/auth/captcha'); const su = await R('POST', '/auth/signup', { phone, password: 'secret12', captchaId: cap.j.id, captchaCode: '0000' }, null, ip);
    const reg = await R('POST', '/register', { pin: '123456', referralCode: ref || '' }, su.j.token, ip); return { tok: su.j.token, code: reg.j.referralCode, phone }; };
  const settle = async (phone, want, ms = 4000) => { const t0 = Date.now(); let u; while (Date.now() - t0 < ms) { u = await who(phone); if (u && want(u)) return u; await sleep(150); } return u; };
  const save = (m, holder, phone) => R('POST', '/bank/save', { holder, network: 'MTN Mobile Money', phone }, m.tok);
  const setS = s => h.A('/admin/settings/update', { settings: s });
  try {
    await setS({ welcomeBonus: 500000, signupCaptcha: false });
    const prods = ((await R('GET', '/public/products')).j.products || []).filter(p => p.price > 0).sort((a, b) => a.price - b.price);
    const P = prods[0], reward = Math.round(P.price * 25 / 100);
    const buy = m => R('POST', '/invest/create', { tierKey: P.key }, m.tok);

    // 1. control: different IPs, nothing shared -> the reward is paid, nobody is banned
    let U = await mk('', '41.10.1.1'), D = await mk(U.code, '41.10.2.2');
    ok((await buy(D)).j.status === 'success', 'control: the invited member buys a product');
    let u = await settle(U.phone, x => x.teamCommission > 0); ok(u && u.teamCommission === reward, 'control: the referrer is paid the reward (' + reward + ')', u && u.teamCommission);
    ok((await who(D.phone)).status !== 'banned' && (await who(U.phone)).status !== 'banned', 'control: nobody is banned');

    // 2a. the same IP: the newer account is banned at once, nothing is paid
    U = await mk('', '41.20.1.1'); D = await mk(U.code, '41.20.1.1');
    let d = await settle(D.phone, x => x.status === 'banned');
    ok(d && d.status === 'banned' && d.autoBanned === true && /same IP address/.test(d.banReason || ''), 'same IP: the invited (newer) account is banned automatically', d && [d.status, d.banReason]);
    ok((await who(U.phone)).status !== 'banned', 'same IP: the older account stays active');
    const b1 = await buy(D); ok(b1.s === 401 || b1.s === 403, 'same IP: the banned account cannot buy (its sessions ended), so the referrer earns nothing from it', b1.s);
    ok((await who(U.phone)).teamCommission === 0, 'same IP: the referrer got no reward');

    // 2b. ban switched off: only the reward is withheld, and the pair is listed
    await setS({ linkGuardBanOn: false });
    U = await mk('', '41.21.1.1'); D = await mk(U.code, '41.21.1.1'); await sleep(900);
    ok((await who(D.phone)).status !== 'banned', 'ban off: the newer account is not banned');
    ok((await buy(D)).j.status === 'success', 'ban off: it can buy');
    await sleep(1200); ok((await who(U.phone)).teamCommission === 0, 'ban off: the reward is still withheld');
    const fl = (await R('POST', '/admin/link-flags', {}, h.key)).j; const row = (fl.flags || []).find(x => (x.phones[x.newerId] || '').endsWith(D.phone.slice(-9)));
    ok(row && row.banned === false && row.reasons.includes('same IP address') && row.withheld === reward, 'ban off: Admin lists the pair with what was withheld', row);
    await setS({ linkGuardBanOn: true });

    // 2c. the whole guard off / IP check off -> reward paid
    await setS({ linkGuardOn: false });
    U = await mk('', '41.22.1.1'); D = await mk(U.code, '41.22.1.1'); await sleep(900); await buy(D);
    u = await settle(U.phone, x => x.teamCommission > 0); ok(u && u.teamCommission === reward && (await who(D.phone)).status !== 'banned', 'guard off: same IP is paid and nobody is banned');
    await setS({ linkGuardOn: true, linkGuardIpOn: false });
    U = await mk('', '41.23.1.1'); D = await mk(U.code, '41.23.1.1'); await sleep(900); await buy(D);
    u = await settle(U.phone, x => x.teamCommission > 0); ok(u && u.teamCommission === reward && (await who(D.phone)).status !== 'banned', 'IP check off: same IP is paid and nobody is banned');
    await setS({ linkGuardIpOn: true });

    // 2d. unrelated accounts on one IP (not in one referral line) are left alone
    const X1 = await mk('', '41.24.1.1'), X2 = await mk('', '41.24.1.1'); await sleep(900);
    ok((await who(X1.phone)).status !== 'banned' && (await who(X2.phone)).status !== 'banned', 'two strangers on one IP (no referral between them) are not touched');

    // 3. the same account holder name (any order/case), then a single common word
    U = await mk('', '41.30.1.1'); D = await mk(U.code, '41.30.2.2');
    ok((await save(U, 'Mukasa John', '0772000001')).s === 200, 'referrer saves a payout account');
    ok((await save(D, 'john  MUKASA', '0772000002')).s === 200, 'the invited member saves one with the same name, other number');
    d = await settle(D.phone, x => x.status === 'banned'); ok(d && d.status === 'banned' && /same account holder name/.test(d.banReason), 'same holder name: the newer account is banned', d && d.banReason);
    U = await mk('', '41.31.1.1'); D = await mk(U.code, '41.31.2.2'); await save(U, 'John', '0772000011'); await save(D, 'John', '0772000012'); await sleep(900);
    ok((await who(D.phone)).status !== 'banned', 'one common word as the name is not enough');

    // 4. trying a payout number somebody holds: refused for everyone, and banned only inside a referral line
    U = await mk('', '41.40.1.1'); D = await mk(U.code, '41.40.2.2'); const S = await mk('', '41.40.3.3');
    await save(U, 'Alice Nakato', '0772000021');
    const t1 = await save(D, 'Bob Okello', '0772000021'); ok(t1.s === 409 && t1.j.code === 'WALLET_TAKEN', 'a number another member holds is refused');
    d = await settle(D.phone, x => x.status === 'banned'); ok(d && d.status === 'banned' && /same payout number/.test(d.banReason), 'trying the referrer\'s payout number: the newer account is banned', d && d.banReason);
    const t2 = await save(S, 'Carl Ssemakula', '0772000021'); await sleep(900);
    ok(t2.s === 409 && (await who(S.phone)).status !== 'banned', 'a stranger trying the same number is refused but not banned');

    // 5. an admin unban clears the account for good
    const du = await who(D.phone);
    ok((await R('POST', '/admin/ban', { userId: du.id, action: 'unban' }, h.key)).j.status === 'success', 'admin unbans the account');
    d = await who(D.phone); ok(d.status === 'active' && d.linkReviewOk === true && d.autoBanned === false, 'the unbanned account is marked as reviewed', [d.status, d.linkReviewOk, d.autoBanned]);
    D.tok = (await R('POST', '/auth/login', { phone: D.phone, password: 'secret12', captchaId: '', captchaCode: '' }, null, '41.40.2.2')).j.token || D.tok;
    await save(D, 'Alice Nakato', '0772000029'); await sleep(1500);
    ok((await who(D.phone)).status !== 'banned', 'a reviewed account is not auto-banned again');

    // 6. the list in Admin > Referrals
    const list = (await R('POST', '/admin/link-flags', {}, h.key)).j;
    ok(list.status === 'success' && list.flags.length >= 4 && list.flags.every(x => x.reasons.length && x.phones[x.newerId]), 'Admin lists every flagged pair with its reasons', list.flags && list.flags.length);
  } finally {}

  // 7. the admin dashboard shows the BankPay balance (and says so plainly when BankPay is not connected)
  const { chromium } = require('playwright'); const br = await chromium.launch();
  const dash = async hh => { const pg = await (await br.newContext({ viewport: { width: 1100, height: 800 } })).newPage(); await pg.goto(hh.front + '/admin/'); await pg.waitForSelector('#keyInput', { timeout: 15000 });
    await pg.fill('#keyInput', hh.key); await pg.click('#loginBtn'); await pg.waitForSelector('#dashBpN', { timeout: 15000 }); await pg.waitForFunction(() => document.getElementById('dashBpN').textContent !== '…', null, { timeout: 15000 });
    return pg.evaluate(() => [document.getElementById('dashBpN').textContent, document.getElementById('dashBpL').textContent]); };
  try {
    const a = await dash(h); ok(a[0] === 'UGX 1,234,567.50' && a[1] === 'BankPay balance', 'Dashboard: the BankPay balance card shows the balance with two decimals', a);
  } finally { await br.close(); await h.stop(); }
  const h2 = await harness.start({ env: {} }); const br2 = await chromium.launch();
  try { const pg = await (await br2.newContext({ viewport: { width: 1100, height: 800 } })).newPage(); await pg.goto(h2.front + '/admin/'); await pg.waitForSelector('#keyInput'); await pg.fill('#keyInput', h2.key); await pg.click('#loginBtn');
    await pg.waitForSelector('#dashBpN'); await pg.waitForFunction(() => document.getElementById('dashBpN').textContent !== '…', null, { timeout: 15000 });
    const b = await pg.evaluate(() => [document.getElementById('dashBpN').textContent, document.getElementById('dashBpL').textContent]); ok(b[0] === '—' && /not connected/i.test(b[1]), 'Dashboard: says so when BankPay is not connected', b);
  } finally { await br2.close(); await h2.stop(); fake.close(); }
  console.log(fail ? 'FAILED: ' + fail : 'PASS: linked accounts + BankPay balance'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
