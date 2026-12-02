'use strict';
// Every number in every answer a member can ask for is either money (converted for a member of another country) or not. A new field that is neither fails here.
//   node test-fx-shapes.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fxshape-')), PORT = 3120 + Math.floor(Math.random() * 40), KEY = 'fxshape-admin-key-123456', base = 'http://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child;
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const seen = {};
function walk(o, p, route) { if (o === null || o === undefined) return; if (typeof o === 'number') { const k = route + ' :: ' + p; (seen[k] = seen[k] || new Set()).add(o); return; } if (typeof o === 'string') { if (/UGX/.test(o)) { const k = route + ' :: ' + p + ' (string w/ UGX)'; (seen[k] = seen[k] || new Set()).add(o.slice(0, 90)); } return; } if (Array.isArray(o)) { o.slice(0, 3).forEach(x => walk(x, p + '[]', route)); return; } if (typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], p ? p + '.' + k : k, route); }
(async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const mk = async (ph, code) => { const su = await J('POST', '/auth/signup', { phone: ph, password: 'secret12' }); await J('POST', '/register', { referralCode: code || '', pin: '123456' }, su.j.token); return su.j; };
  const A = await mk('0771111111'); const accA = (await J('GET', '/account', null, A.token)).j;
  const code = accA.account && accA.account.referralCode; const B = await mk('0772222222', code);
  await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'X' }, null, true);
  await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, usdtRate: 3700, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawMultiple: 0, minWithdraw: 10000 } }, null, true);
  for (const M of [A, B]) { const o = await J('POST', '/deposit/manual/order', { amount: 200000, network: 'MTN', phone: '0772345678' }, M.token); await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'ID :30' + Math.floor(Math.random() * 1e9) + '.' }, M.token); await J('POST', '/admin/deposit/force-credit', { depositId: o.j.depositId }, null, true); }
  const prods = (await J('GET', '/public/products')).j; walk(prods, '', 'GET /public/products');
  const tiers = (prods.products || prods.tiers || []); const tier = tiers[0];
  const inv = await J('POST', '/invest/create', { productKey: tier && (tier.key || tier.id), tierKey: tier && (tier.key || tier.id), assetKey: tier && (tier.key || tier.id) }, B.token); walk(inv.j, '', 'POST /invest/create');
  await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map((x, i) => ({ reward: x, weight: [18, 16, 10, 22, 5, 12, 2, 10, 4, 1][i] })), perLocked: 1, perInvite: 1, perDay: 1 }, null, true);
  await J('POST', '/admin/bonuses/save', { bonuses: [{ id: '', target: 100000, reward: 5000 }] }, null, true);
  const sp = await J('POST', '/wheel/spin', {}, A.token); walk(sp.j, '', 'POST /wheel/spin');
  const bl = await J('GET', '/bonus/list', null, A.token); const bid = bl.j.bonuses && bl.j.bonuses[0] && bl.j.bonuses[0].id; const bc = await J('POST', '/bonus/claim', { id: bid, bonusId: bid }, A.token); walk(bc.j, '', 'POST /bonus/claim');
  for (const p of ['/turntable/status']) { const r = await J('GET', p, null, A.token); walk(r.j, '', 'GET ' + p); }
  const ts = await J('POST', '/turntable/spin', {}, A.token); walk(ts.j, '', 'POST /turntable/spin');
  const calls = [['GET', '/account'], ['GET', '/investments'], ['GET', '/team/stats'], ['GET', '/team/members'], ['GET', '/transactions'], ['GET', '/bank/list'], ['GET', '/bonus/list'], ['GET', '/wheel/status'], ['GET', '/bonus/list'], ['GET', '/messages'], ['GET', '/public/settings'], ['GET', '/public/pay-channels']];
  await J('POST', '/bank/save', { holder: 'Ann Member', network: 'MTN Mobile Money', phone: '0772345678' }, A.token);
  for (const [m, p] of calls) for (const T of [A, B]) { const r = await J(m, p, null, T.token); walk(r.j, '', m + ' ' + p); }
  const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: '0772345678' }, A.token); walk(w.j, '', 'POST /withdraw/request');
  const w2 = await J('POST', '/withdraw/request', { amount: 100, network: 'MTN Mobile Money', phone: '0772345678' }, A.token); walk(w2.j, '', 'POST /withdraw/request (err)');
  const o = await J('POST', '/deposit/manual/order', { amount: 40000, network: 'MTN', phone: '0772345678' }, A.token); walk(o.j, '', 'POST /deposit/manual/order');
  const st = await J('POST', '/deposit/manual/status', { depositId: o.j.depositId }, A.token); walk(st.j, '', 'POST /deposit/manual/status');
  const ow = await J('POST', '/deposit/order/create', { amount: 40000 }, A.token); walk(ow.j, '', 'POST /deposit/order/create');
  await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000], seconds: [10, 20], feePct: 10, maxTps: 12, needsPurchase: false }, null, true);
  const dc = await J('GET', '/duel/config', null, A.token); walk(dc.j, '', 'GET /duel/config');
  const dj = await J('POST', '/duel/join', { tier: 0, seconds: 10, v: dc.j.v }, A.token); walk(dj.j, '', 'POST /duel/join');
  const dsy = await J('POST', '/duel/sync', { seat: dj.j.seat, taps: 0 }, A.token); walk(dsy.j, '', 'POST /duel/sync');
  const dca = await J('POST', '/duel/cancel', { seat: dj.j.seat }, A.token); walk(dca.j, '', 'POST /duel/cancel');
  const FXm = require(__dirname + '/fx.js'); const known = new Set([...FXm.MONEY_KEYS, ...FXm.NOT_MONEY_KEYS]);
  const unk = Object.keys(seen).filter(k => { const leaf = k.split(' :: ')[1].replace(/ \(string.*/, '').split('.').pop().replace(/\[\]/g, ''); return !known.has(leaf) && !/string w\/ UGX/.test(k); });
  const moneyNames = [...new Set(Object.keys(seen).map(k => k.split(' :: ')[1].replace(/ \(string.*/, '').split('.').pop().replace(/\[\]/g, '')).filter(n => FXm.MONEY_KEYS.has(n)))];
  const seenCount = Object.keys(seen).length;
  child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true });
  if (unk.length) { console.log('FAIL: these numbers in member answers are neither listed as money nor as not-money in fx.js (decide which, so a foreign member never sees a mixed currency):\n  ' + unk.join('\n  ')); process.exit(1); }
  if (seenCount < 100 || moneyNames.length < 25) { console.log('FAIL: the capture saw too little (' + seenCount + ' paths, ' + moneyNames.length + ' money names)'); process.exit(1); }
  console.log('PASS: every number in every member answer is classified as money or not money (' + seenCount + ' paths, ' + moneyNames.length + ' money fields)'); process.exit(0);
})().catch(e => { console.log('ERR', e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
