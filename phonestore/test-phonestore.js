'use strict';
// PHONE STORE server additions on the real server (own database, child process): check-in once a day, gift codes, Task Center claims (once, and daily salary),
// the daily-income product (180 equal daily payments, no price back), up to three saved bank accounts + delete + the owner's bank list, withdrawal records,
// the pictures (versions + files) and the ticker.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-test-')), PORT = 5500 + Math.floor(Math.random() * 90), KEY = 'ps-admin-key-123456789012';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j, h: r.headers };
};
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 31).padStart(7, '0');
async function member(ref) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: ref || '' }, su.j.token); ok(reg.s === 200, 'registered', reg.j);
  const a = (await J('GET', '/account', undefined, su.j.token)).j.account; return { tok: su.j.token, uid: su.j.uid, code: a.referralCode, phone: a.phone };
}
const acct = async m => (await J('GET', '/account', undefined, m.tok)).j.account;
const fund = (m, amount) => J('POST', '/admin/deposit', { userId: m.uid, amount, note: 'test' }, null, true);
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const A = await member(''), B = await member(A.code), C = await member(B.code);
  let r = await J('GET', '/account', undefined, A.tok);
  // ---- invitation codes: 6 characters, small letters with one or two digits; the first member needs none, later ones do unless the owner switches it off ----
  for (const m of [A, B, C]) { ok(/^[a-z0-9]{6}$/.test(m.code) && /^[a-z]/.test(m.code) && (m.code.match(/[0-9]/g) || []).length >= 1 && (m.code.match(/[0-9]/g) || []).length <= 2, 'code format: small letters with one or two digits', m.code); }
  eq((await J('GET', '/public/settings')).j.settings.referralRequired, true, 'a code is required once there are members');
  { const su2 = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); r = await J('POST', '/register', { referralCode: '' }, su2.j.token); eq([r.s, r.j.code], [400, 'REFERRAL_REQUIRED'], 'no code: refused');
    ok((await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true)).s === 200, 'the owner switches the rule off');
    eq((await J('GET', '/public/settings')).j.settings.referralRequired, false, 'the app is told');
    r = await J('POST', '/register', { referralCode: '' }, su2.j.token); eq(r.s, 200, 'no code: accepted when the rule is off');
    r = await J('POST', '/admin/settings/update', { settings: { requireReferralCode: true } }, null, true); eq(r.s, 200, 'and back on'); }
  r = await J('GET', '/account', undefined, A.tok);
  // ---- defaults the owner's screenshots show ----
  const sett = (await J('GET', '/public/settings')).j.settings; eq([sett.withdrawFeePct, sett.minWithdraw, sett.minDeposit, sett.dailyCheckin, sett.welcomeBonus], [20, 20000, 10000, 500, 5000], 'default rules');
  eq([sett.commL1, sett.commL2, sett.commL3], [35, 1, 1], 'level 1, 2, 3 rewards');
  // ---- check-in ----
  r = await J('POST', '/checkin', {}); eq(r.s, 401, 'check-in needs a login');
  const w0 = (await acct(A)).walletBalance; r = await J('POST', '/checkin', {}, A.tok); eq([r.s, r.j.reward, r.j.checkinDays, r.j.message], [200, 500, 1, 'Check-in successful!'], 'a check-in pays and counts a day');
  eq((await acct(A)).walletBalance, w0 + 500, 'the wallet got it'); r = await J('POST', '/checkin', {}, A.tok); eq([r.s, r.j.code], [409, 'ALREADY'], 'once a day');
  const ac = await acct(A); eq([ac.checkedToday, ac.checkinDays, ac.checkinTotal], [true, 1, 500], 'the account says so');
  await Promise.all([1, 2, 3, 4].map(() => J('POST', '/checkin', {}, A.tok))); eq((await acct(A)).walletBalance, w0 + 500, 'taps at once pay nothing more');
  let tx = (await J('GET', '/transactions', undefined, A.tok)).j.transactions; ok(tx.some(t => t.type === 'checkin' && t.description === 'Check-in Reward' && t.amount === 500), 'a Check-in Reward row');
  ok(tx.some(t => t.type === 'welcome_bonus'), 'and the registration reward row');
  // ---- gift codes ----
  r = await J('POST', '/redeem', { code: '' }, A.tok); eq([r.s, r.j.message], [400, 'Please enter the gift code'], 'empty');
  r = await J('POST', '/redeem', { code: 'Hsgdgdd' }, A.tok); eq([r.s, r.j.message], [404, 'The gift package does not exist'], 'unknown code');
  eq((await J('POST', '/admin/giftcodes/save', { code: 'WELCOME1', amount: 2000, maxUses: 2 }, A.tok)).s, 401, 'a member cannot make codes');
  eq((await J('POST', '/admin/giftcodes/save', { code: 'WELCOME1', amount: 2000, maxUses: 2 }, null, true)).s, 200, 'the owner makes a code');
  const w1 = (await acct(A)).walletBalance; r = await J('POST', '/redeem', { code: 'welcome1' }, A.tok); eq([r.s, r.j.amount], [200, 2000], 'redeemed (any letter case)'); eq((await acct(A)).walletBalance, w1 + 2000, 'paid');
  // gift codes made by the server like the other apps: min and max reward (a random amount per claim), how many, max uses, expiry in seconds; 12 small letters and numbers
  { const G = b => J('POST', '/admin/giftcodes/generate', b, null, true);
    eq((await J('POST', '/admin/giftcodes/generate', { count: 2, minReward: 1000, maxReward: 2000 }, A.tok)).s, 401, 'only the owner can generate codes'); eq((await G({ count: 0, minReward: 1000, maxReward: 2000 })).s, 400, 'how many: at least 1'); eq((await G({ count: 5, minReward: 0, maxReward: 10 })).s, 400, 'min above 0'); eq((await G({ count: 1, minReward: 2000, maxReward: 1000 })).s, 400, 'max at least min');
    const g = await G({ count: 25, minReward: 1000, maxReward: 1200, maxUses: 1 }); eq(g.s, 200, 'generated', g.j);
    ok(g.j.codes.length === 25 && new Set(g.j.codes).size === 25, 'all different'); ok(g.j.codes.every(c => /^[a-z0-9]{12}$/.test(c) && (c.match(/[0-9]/g) || []).length >= 3 && (c.match(/[a-z]/g) || []).length >= 3), '12 small letters and numbers, both kinds in every code', g.j.codes[0]);
    const listed = (await J('GET', '/admin/giftcodes', undefined, null, true)).j.codes; ok(g.j.codes.every(c => listed.some(x => x.code === c && x.minReward === 1000 && x.maxReward === 1200 && x.maxUses === 1)), 'they are in the list with their range');
    const amounts = new Set(); for (const c of g.j.codes.slice(0, 20)) { const m = await member(A.code); const rr = await J('POST', '/redeem', { code: c.toUpperCase() }, m.tok); eq(rr.s, 200, 'redeems (any letter case)'); ok(rr.j.amount >= 1000 && rr.j.amount <= 1200, 'the reward is inside the range', rr.j.amount); amounts.add(rr.j.amount); }
    ok(amounts.size > 3, 'every claim rolls its own amount (' + amounts.size + ' different amounts in 20)');
    r = await J('POST', '/redeem', { code: g.j.codes[0] }, C.tok); eq(r.s, 409, 'one use means one use');
    const fixed = (await G({ count: 1, minReward: 777, maxReward: 777, maxUses: 2 })).j.codes[0]; r = await J('POST', '/redeem', { code: fixed }, B.tok); eq([r.s, r.j.amount], [200, 777], 'min = max pays that fixed amount');
    const free = (await G({ count: 1, minReward: 500, maxReward: 600 })).j.codes[0]; ok((await J('GET', '/admin/giftcodes', undefined, null, true)).j.codes.find(c => c.code === free).maxUses === 0, 'empty max uses = no limit');
    const flash = (await G({ count: 1, minReward: 500, maxReward: 600, durationSeconds: 1 })).j.codes[0]; await sleep(1300); r = await J('POST', '/redeem', { code: flash }, C.tok); eq(r.s, 410, 'a code expires after its seconds');
    eq((await J('POST', '/admin/giftcodes/deactivate', { code: free }, null, true)).s, 200, 'deactivate'); r = await J('POST', '/redeem', { code: free }, C.tok); eq(r.s, 404, 'a deactivated code is refused');
    const row = (await J('GET', '/admin/giftcodes', undefined, null, true)).j.codes.find(c => c.code === fixed); eq([row.used, row.totalClaimed], [1, 777], 'the list shows uses and the total claimed'); }
  r = await J('POST', '/redeem', { code: 'WELCOME1' }, A.tok); eq(r.s, 409, 'not twice by the same member');
  await Promise.all([1, 2, 3].map(() => J('POST', '/redeem', { code: 'WELCOME1' }, A.tok))); eq((await acct(A)).walletBalance, w1 + 2000, 'taps at once pay nothing more');
  r = await J('POST', '/redeem', { code: 'WELCOME1' }, B.tok); eq(r.s, 200, 'a second member'); r = await J('POST', '/redeem', { code: 'WELCOME1' }, C.tok); eq([r.s, r.j.message], [409, 'The gift code has been used up'], 'the limit of uses');
  // ---- the daily-income product ----
  const prods = (await J('GET', '/public/products')).j.products; const vip1 = prods.find(p => p.key === 'vip1'); ok(vip1 && vip1.cycle === 180 && vip1.dailyPayout > 0 && vip1.expectedReturn === vip1.dailyPayout * 180, 'VIP1: 180 days, total income = daily x 180', vip1);
  await fund(B, 100000); const wb = (await acct(B)).walletBalance; r = await J('POST', '/invest/create', { tierKey: 'vip1' }, B.tok); eq(r.s, 200, 'B buys VIP1', r.j); eq((await acct(B)).walletBalance, wb - vip1.price, 'the price left the wallet');
  const inv = (await J('GET', '/investments', undefined, B.tok)).j.investments[0]; ok(inv && inv.payoutsTotal === 180 && inv.dailyPayout === vip1.dailyPayout && !inv.payoutModel, 'a flat daily schedule: 180 payments, no price back', inv);
  r = await J('POST', '/invest/create', { tierKey: 'vip1' }, B.tok); ok(r.s === 400 && /at most 1/.test(r.j.message), 'purchase limit per user: 1', r.j);
  // ---- Task Center ----
  r = await J('GET', '/tasks', undefined, A.tok); eq(r.s, 200, 'tasks'); const T = r.j.tasks; eq(T.length, 11, 'the eleven starter tasks'); eq(T.filter(t => t.state === 'progress').length, 11, 'all in progress at first');
  const inv3 = T.find(t => t.id === 'inv3'); eq([inv3.target, inv3.current, inv3.reward], [3, 1, 1500], 'invite 3 investors: 1/3 (B bought)');
  r = await J('POST', '/tasks/claim', { id: 'inv3' }, A.tok); eq([r.s, r.j.code], [400, 'NOT_DONE'], 'cannot claim early');
  // A's direct members: B (invested). Two more investors needed for the 3-task: make them
  const D = await member(A.code), E = await member(A.code); for (const m of [D, E]) { await fund(m, 100000); await J('POST', '/invest/create', { tierKey: 'vip1' }, m.tok); }
  const dk = (await J('GET', '/tasks', undefined, A.tok)).j.tasks.find(t => t.id === 'inv3'); eq([dk.current, dk.state], [3, 'claim'], 'three investors: ready to claim');
  const w2 = (await acct(A)).walletBalance; r = await J('POST', '/tasks/claim', { id: 'inv3' }, A.tok); eq([r.s, r.j.reward], [200, 1500], 'claimed'); eq((await acct(A)).walletBalance, w2 + 1500, 'paid'); eq((await J('POST', '/tasks/claim', { id: 'inv3' }, A.tok)).s, 409, 'once only');
  await Promise.all([1, 2, 3].map(() => J('POST', '/tasks/claim', { id: 'inv3' }, A.tok))); eq((await acct(A)).walletBalance, w2 + 1500, 'taps at once pay nothing more');
  eq((await J('GET', '/tasks', undefined, A.tok)).j.tasks.find(t => t.id === 'inv3').state, 'claimed', 'shown as claimed');
  eq((await J('POST', '/admin/tasks/save', { tasks: [{ id: 'x', type: 'invite', target: 0, reward: 5 }] }, null, true)).s, 400, 'a task with no target is refused');
  r = await J('POST', '/admin/tasks/save', { tasks: [{ id: 'inv1', type: 'invite', target: 1, reward: 700 }, { id: 'sal', type: 'teaminvest', target: 50000, reward: 100 }] }, null, true); eq(r.s, 200, 'the owner saves his own tasks');
  const T2 = (await J('GET', '/tasks', undefined, A.tok)).j.tasks; eq(T2.map(t => [t.id, t.state]), [['inv1', 'claim'], ['sal', 'claim']], 'his tasks: invite 1 and a daily salary, both reached');
  const w3 = (await acct(A)).walletBalance; eq((await J('POST', '/tasks/claim', { id: 'sal' }, A.tok)).s, 200, 'the daily salary is claimed'); eq((await J('POST', '/tasks/claim', { id: 'sal' }, A.tok)).s, 409, 'but once a day'); eq((await acct(A)).walletBalance, w3 + 100, 'paid once');
  // ---- bank accounts ----
  r = await J('GET', '/bank/supported-banks', undefined, A.tok); eq([r.j.banks, r.j.mobileMoney], [[], ['MTN Mobile Money', 'Airtel Money']], 'no banks until the owner lists some');
  eq((await J('POST', '/admin/banks/save', { banks: ['Stanbic Bank', 'Centenary Bank', ' Stanbic Bank '] }, null, true)).j.banks, ['Stanbic Bank', 'Centenary Bank'], 'the owner lists banks'); eq((await J('POST', '/admin/banks/save', { banks: ['x'] }, A.tok)).s, 401, 'only the owner');
  eq((await J('GET', '/bank/supported-banks', undefined, A.tok)).j.banks, ['Stanbic Bank', 'Centenary Bank'], 'members see them');
  r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Stanbic Bank', phone: '9030001234567' }, A.tok); eq(r.s, 200, 'a listed bank is saved (no gateway check)', r.j);
  r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'MTN Mobile Money', phone: '0771234567' }, A.tok); eq(r.s, 200, 'and a mobile money number'); r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Stanbic Bank', phone: '9030001234567' }, A.tok); eq(r.s, 409, 'the same card again says it has already been added'); eq(r.j.message, 'This bank card has already been added', 'with that wording'); r = await J('GET', '/bank/list', undefined, A.tok); eq(r.j.accounts.length, 2, 'and is not added twice'); r = await J('POST', '/bank/save', { holder: 'Bea Member', network: 'Stanbic Bank', phone: '9030001234567' }, B.tok); eq(r.s, 409, 'a card saved by another member says the same'); eq((await J('POST', '/bank/save', { holder: 'Bea Member', network: 'Stanbic Bank', phone: '9030007654321' }, B.tok)).s, 200, 'but another account number of the same bank is fine');
  r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Airtel Money', phone: '0701234567' }, A.tok); eq(r.s, 200, 'a third'); r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Centenary Bank', phone: '1234567890' }, A.tok); eq(r.s, 400, 'not a fourth', r.j);
  let list = (await J('GET', '/bank/list', undefined, A.tok)).j.accounts; eq(list.length, 3, 'three saved');
  r = await J('POST', '/bank/delete', { id: list[0].id }, B.tok); eq(r.s, 404, 'not someone else\'s'); r = await J('POST', '/bank/delete', { id: list[0].id }, A.tok); eq(r.s, 200, 'deleted'); eq((await J('GET', '/bank/list', undefined, A.tok)).j.accounts.length, 2, 'two left');
  // ---- withdrawal records ----
  await J('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 2500, withdrawFeePct: 20, withdrawMultiple: 0 } }, null, true);
  list = (await J('GET', '/bank/list', undefined, A.tok)).j.accounts; const mm = list.find(x => x.network === 'MTN Mobile Money') || list[0];
  r = await J('POST', '/withdraw/request', { amount: 5000, network: mm.network, phone: mm.phone }, A.tok); ok(r.s === 200 || r.s === 400, 'withdraw request answered', r.j);
  r = await J('GET', '/withdraw/list', undefined, A.tok); eq(r.s, 200, 'the records page'); if (r.j.withdrawals.length) ok(r.j.withdrawals[0].amount === 5000 && r.j.withdrawals[0].received === 4000 && r.j.withdrawals[0].status === 'Processing' && /^[A-Z0-9]+$/i.test(r.j.withdrawals[0].ref), 'amount, 20% fee taken, received, Processing', r.j.withdrawals[0]);
  if (r.j.withdrawals.length) ok(/^B\d{16}$/.test(r.j.withdrawals[0].ref), 'a new withdrawal reference starts with B (B + date, time and 4 digits)', r.j.withdrawals[0].ref);
  // ---- pictures ----
  r = await J('GET', '/public/ps-images'); eq([r.s, r.j.v.loginbg], [200, null], 'no picture yet'); ok(Object.keys(r.j.v).length >= 25, 'all the slots are listed');
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  eq((await J('POST', '/admin/phonestore-image/set', { slot: 'loginbg', image: png }, null, true)).s, 200, 'the owner uploads the login picture'); await sleep(100);
  r = await J('GET', '/public/ps-images'); ok(/^[0-9a-f]{10}$/.test(r.j.v.loginbg), 'it has a version', r.j.v.loginbg);
  const f = await fetch(base + '/public/ps-img/loginbg?v=' + r.j.v.loginbg); eq([f.status, f.headers.get('content-type')], [200, 'image/png'], 'and is served as a file'); ok(/immutable/.test(f.headers.get('cache-control')), 'cached for good under its version');
  eq((await fetch(base + '/public/ps-img/nope')).status, 404, 'unknown slot');
  // ---- ticker ----
  r = await J('GET', '/public/ticker'); eq([r.s, Array.isArray(r.j.items)], [200, true], 'the ticker answers');
  ok(r.j.items.length >= 30 && r.j.items.every(x => /^\*{6}\d{4}$/.test(x.phone) && x.amount > 0), 'the ticker is never empty: "******2024" style phones (last four figures) and amounts', r.j.items[0]);
  { const prods = ((await J('GET', '/public/products')).j.products || []).filter(p => Number(p.price) > 0).map(p => Number(p.price)), gen = r.j.items.filter(x => x.generated), fromProducts = gen.filter(x => prods.includes(x.amount)).length, kinds = new Set(gen.map(x => x.amount)).size, ends = new Set(gen.map(x => x.phone)).size;
    ok(gen.length >= 30 && fromProducts >= gen.length * 0.3, 'generated ticker amounts use the real product prices (' + fromProducts + ' of ' + gen.length + ')');
    ok(kinds >= 8 && ends === gen.length && gen.every((x, i) => !i || x.amount !== gen[i - 1].amount), 'ticker amounts vary (' + kinds + ' different), never the same twice in a row, every ending different'); }
  { const off = await J('POST', '/admin/settings/update', { settings: { tickerGenerated: false } }, null, true); eq(off.s, 200, 'generated activity switched off'); const r2 = await J('GET', '/public/ticker'); ok(r2.j.items.every(x => !x.generated), 'only real recharges then'); await J('POST', '/admin/settings/update', { settings: { tickerGenerated: true } }, null, true); }
  // ---- live updates: the server says "changed" the moment the database changes ----
  { const http = require('http');
    const stream = (p, tok, adm) => new Promise(res => { const got = { text: '', status: 0, req: null }; const rq = http.get(base + p, { headers: Object.assign({}, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}) }, r2 => { got.status = r2.statusCode; got.type = r2.headers['content-type']; got.enc = r2.headers['content-encoding'] || ''; r2.setEncoding('utf8'); r2.on('data', d => { got.text += d; }); res(got); }); got.req = rq; rq.on('error', () => {}); });
    const sA = await stream('/events', A.tok), sB = await stream('/events', B.tok), sAnon = await stream('/events'), sAdm = await stream('/admin/events', null, true);
    await sleep(300);
    ok([sA, sB, sAnon, sAdm].every(x => x.status === 200 && /text\/event-stream/.test(x.type) && !x.enc), 'the streams open, uncompressed', [sA.status, sA.type, sA.enc]);
    ok((await stream('/events', 'not-a-token')).status === 401, 'a bad token is refused'); ok((await stream('/admin/events')).status === 401, 'the admin stream needs the admin key');
    for (const x of [sA, sB, sAnon, sAdm]) { x.text = ''; }
    await fund(A, 1000); await sleep(400);
    ok(/"u":1/.test(sA.text), 'a recharge reaches the member at once', sA.text); ok(!/\d{3,}/.test(sA.text.replace(/"u":1/g, '')), 'a note carries no data'); ok(!/"u":1/.test(sAnon.text), 'a visitor hears nothing of a member'); ok(/"a":1/.test(sAdm.text), 'and the admin panel', sAdm.text);
    for (const x of [sA, sB, sAnon, sAdm]) { x.text = ''; }
    await J('POST', '/admin/settings/update', { settings: { rulesText: 'live ' + Date.now() } }, null, true); await sleep(400);
    ok([sA, sB, sAnon].every(x => /"g":1/.test(x.text)), 'a changed text reaches every member and visitor', [sA.text, sB.text, sAnon.text]);
    eq((await J('GET', '/public/settings')).j.settings.rulesText.slice(0, 5), 'live ', 'and the very next read already has it (no stale cache)');
    for (const x of [sA, sB, sAnon, sAdm]) { x.text = ''; }
    const D = await member(A.code); for (const x of [sA, sB, sAnon, sAdm]) { x.text = ''; }
    await fund(D, 500); await sleep(400);
    ok(/"u":1/.test(sA.text), 'the member above hears about their team member\'s recharge (team numbers move)', sA.text);
    ok(!/"u":1/.test(sB.text) && !/"u":1/.test(sAnon.text), 'a member who is not above hears nothing of it', sB.text);
    for (const x of [sA, sB, sAnon, sAdm]) x.req.destroy(); }
  // sign-up that registers in the same call, and sign-in / sign-up that bring the account (one trip each)
  { const p1 = ph(); let r2 = await J('POST', '/auth/signup', { phone: p1, password: 'secret12', registerNow: true, referralCode: 'nope99' });
    eq([r2.s, r2.j.code], [400, 'BAD_REFERRAL'], 'a wrong code is refused before anything is created'); r2 = await J('POST', '/auth/signup', { phone: p1, password: 'secret12', registerNow: true, referralCode: '' });
    eq([r2.s, r2.j.code], [400, 'REFERRAL_REQUIRED'], 'no code is refused too'); 
    r2 = await J('POST', '/auth/signup', { phone: p1, password: 'secret12', registerNow: true, referralCode: A.code }); eq([r2.s, r2.j.registered], [200, true], 'signs up and registers in one call', r2.j);
    ok(r2.j.account && r2.j.account.account && r2.j.account.account.registrationDone === true && /^[a-z0-9]{6}$/.test(r2.j.account.account.referralCode) && r2.j.account.account.walletBalance > 0, 'and answers with the account (welcome bonus included)', r2.j.account);
    const same = (await J('GET', '/account', undefined, r2.j.token)).j.account; eq(r2.j.account.account.walletBalance, same.walletBalance, 'the same figures /account gives'); 
    r2 = await J('POST', '/auth/signup', { phone: p1, password: 'secret12', registerNow: true, referralCode: A.code }); eq(r2.s, 409, 'the same number again is refused');
    const l1 = await J('POST', '/auth/login', { phone: p1, password: 'secret12', account: true }); ok(l1.s === 200 && l1.j.account && l1.j.account.account && l1.j.account.account.phone, 'sign-in with account:true brings the account', l1.j);
    const l2 = await J('POST', '/auth/login', { phone: p1, password: 'secret12' }); ok(l2.s === 200 && !('account' in l2.j), 'and without it nothing extra is sent'); }
  // the transaction ID is read out of every kind of payment message (the server read only "ID ..." before and refused "TID 162716585260")
  { const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'), i = src.indexOf('function extractManualTxId'), j = src.indexOf('// A claim on a method the owner named'); const ex = new Function(src.slice(i, j) + ';return extractManualTxId;')();
    eq(ex('SENT UGX 10,000 to MUSA MUWANGA on 256793432985. Fee UGX 500 Bal UGX 45,382. TID 162716585260.'), '162716585260', 'TID 162716585260'); eq(ex('You have sent UGX 30,000 to xxx. New balance: xxx. ID :30266557777.'), '30266557777', 'ID :...');
    eq(ex('162716585260'), '162716585260', 'the ID alone'); eq(ex('Financial Transaction Id: 55123456789'), '55123456789', 'Financial Transaction Id'); eq(ex('words only, no id'), null, 'nothing to read'); eq(ex('Sent 5,000 to 256793432985'), null, 'a phone number is not an ID'); }
  // page addresses: the web server's list and the app's list are the same
  { const { PAGE_PATHS } = require('./app-routes'); const src = fs.readFileSync(path.join(__dirname, 'user-src', 'original_module.js'), 'utf8'); const m = /var ROUTES = \{([^}]*)\}/.exec(src); const inApp = [...m[1].matchAll(/:\s*'([a-z-]+)'/g)].map(x => x[1]);
    eq([...inApp].sort(), [...PAGE_PATHS].sort(), 'app and web server know the same page addresses'); const sw = fs.readFileSync(path.join(__dirname, 'user', 'sw.js'), 'utf8'); ok(PAGE_PATHS.every(p => sw.includes(p)), 'and so does the service worker'); }
  child.kill('SIGKILL');
  console.log(`PASS: Phone Store server additions (${n} checks)`); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
