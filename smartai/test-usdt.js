'use strict';
// USDT (TRC20 / BEP20): wallet address and hash checks, the on-chain check with a fake blockchain, the admin's receiving addresses, a member's order and claim,
// payout wallets on Payout Account, and a USDT withdrawal that is ALWAYS paid by hand. Real server.js on the in-memory database.
//   node test-usdt.js
const path = require('path'), Module = require('module'), fs = require('fs'), vm = require('vm'), crypto = require('crypto'), assert = require('node:assert/strict');
process.chdir(__dirname);
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { return req === 'mongodb' ? path.join(__dirname, 'test-helpers', 'fake-mongodb.js') : origResolve.call(this, req, ...a); };
const BACK = 4100 + Math.floor(Math.random() * 800), KEY = 'usdt-test-admin-key-123456';
process.env.PORT = String(BACK); process.env.MONGODB_URI = 'mongodb://fake/app'; process.env.ADMIN_KEY = KEY; process.env.NODE_ENV = 'development';
process.env.POTATO_SECRETS_DIR = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sa-usdt-'));
const realLog = console.log; console.log = () => {}; console.warn = () => {}; console.error = () => {};
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');

// ── the helpers on their own ──
const a0 = src.indexOf('// ── USDT (TRC20 and BEP20)'), b0 = src.indexOf('// The QR picture of a wallet address');
ok(a0 > 0 && b0 > a0, 'the USDT block is in the server');
const fakeChain = { calls: [], handler: null };
const fakeProc = { env: {} };
const H = vm.runInNewContext(src.slice(a0, b0) + '\n({ cryptoNetworkOf, tronAddressHex, tronHexToBase58, cleanCryptoAddress, cleanCryptoTxId, findCryptoTxId, checkUsdtTransfer, base58Decode, base58Encode, CRYPTO_NETWORKS })',
  { process: fakeProc, crypto, Buffer, BigInt, Number, String, Object, Array, JSON, Promise, Date, Math, console, setTimeout, AbortSignal, db: null, fetch: (u, o) => fakeChain.handler(u, o) });
const USDT_TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
eq(H.tronAddressHex(USDT_TRON), '41a614f803b6fd780986a42c78ec9c7f77e6ded13c', 'the real USDT contract address decodes to the contract hex the check relies on');
eq(H.tronHexToBase58('41a614f803b6fd780986a42c78ec9c7f77e6ded13c'), USDT_TRON, 'and encodes back to it');
ok(H.CRYPTO_NETWORKS['USDT TRC20'].contract === 'a614f803b6fd780986a42c78ec9c7f77e6ded13c', 'the TRC20 contract in the check is the real USDT contract');
ok(H.CRYPTO_NETWORKS['USDT BEP20'].contract === '55d398326f99059ff775485246999027b3197955' && H.CRYPTO_NETWORKS['USDT BEP20'].decimals === 18, 'the BEP20 contract is the real BSC-USD contract (18 decimals)');
const randTron = () => H.tronHexToBase58('41' + crypto.randomBytes(20).toString('hex'));
const randBsc = () => '0x' + crypto.randomBytes(20).toString('hex');
const T1 = randTron(), T2 = randTron(), B1 = randBsc(), B2 = randBsc();
for (const [n, v, want] of [['USDT TRC20', T1, T1], ['TRC20', USDT_TRON, USDT_TRON], ['USDT TRC20', T1.slice(0, -1) + (T1.slice(-1) === 'a' ? 'b' : 'a'), null], ['USDT TRC20', B1, null], ['USDT TRC20', '', null],
  ['USDT BEP20', B1, B1], ['USDT BEP20', B1.toUpperCase().replace('0X', '0x'), B1], ['USDT BEP20', '0x' + '0'.repeat(40), null], ['USDT BEP20', B1.slice(0, -1), null], ['USDT BEP20', T1, null], ['MTN', B1, null]])
  eq(H.cleanCryptoAddress(n, v), want, `address ${n} ${String(v).slice(0, 12)}…`);
const hex64 = crypto.randomBytes(32).toString('hex');
eq(H.cleanCryptoTxId('USDT TRC20', hex64.toUpperCase()), hex64, 'a TRC20 hash is 64 hex digits, lower-cased'); eq(H.cleanCryptoTxId('USDT TRC20', '0x' + hex64), hex64, 'a stray 0x is dropped for TRC20');
eq(H.cleanCryptoTxId('USDT BEP20', hex64), '0x' + hex64, 'a BEP20 hash gets its 0x'); eq(H.cleanCryptoTxId('USDT BEP20', hex64.slice(1)), null, 'a short hash is refused');
eq(H.findCryptoTxId('USDT TRC20', `https://tronscan.org/#/transaction/${hex64}`), hex64, 'the hash is found inside an explorer link');
eq(H.findCryptoTxId('USDT BEP20', `see 0x${hex64} thanks`), '0x' + hex64, 'and inside a sentence');

// ── the on-chain check, against a fake chain ──
const topic = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad = h => h.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const amt = (v, dec) => (BigInt(Math.round(v * 1e6)) * 10n ** BigInt(dec) / 1000000n).toString(16).padStart(64, '0');
const tronInfo = (to, v, extra) => ({ id: hex64, receipt: { result: 'SUCCESS' }, log: [{ address: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c', topics: [topic, pad(H.tronAddressHex(T2).slice(2)), pad(H.tronAddressHex(to).slice(2))], data: amt(v, 6) }], ...(extra || {}) });
const chk = (network, toAddress, expected) => H.checkUsdtTransfer({ network, txId: network === 'USDT TRC20' ? hex64 : '0x' + hex64, toAddress, expected });


const bscRec = (to, v, extra) => ({ jsonrpc: '2.0', id: 1, result: { status: '0x1', blockNumber: '0x64', logs: [{ address: '0x55d398326f99059ff775485246999027b3197955', topics: ['0x' + topic, '0x' + pad(B2), '0x' + pad(to)], data: '0x' + amt(v, 18) }], ...(extra || {}) } });
const bsc = (rec, blk) => async (u, o) => { const m = JSON.parse(o.body).method; return { ok: true, json: async () => m === 'eth_blockNumber' ? { result: '0x' + (blk).toString(16) } : rec }; };
async function chainTests() {
fakeChain.handler = async u => ({ ok: true, json: async () => tronInfo(T1, 25) }); eq((await chk('USDT TRC20', T1, 25)).state, 'verified', 'TRC20: the exact amount to our address is verified');
{ let seen = null; fakeChain.handler = async (u, o) => { seen = o.headers; return { ok: true, json: async () => tronInfo(T1, 25) }; };
  await chk('USDT TRC20', T1, 25); ok(!('TRON-PRO-API-KEY' in seen), 'no TronGrid key: no key header is sent');
  fakeProc.env.TRONGRID_API_KEY = ' KEY123 '; await chk('USDT TRC20', T1, 25); eq(seen['TRON-PRO-API-KEY'], 'KEY123', 'the TronGrid key is sent as the TRON-PRO-API-KEY header');
  delete fakeProc.env.TRONGRID_API_KEY;
  const urls = []; fakeProc.env.BSC_RPC_URL = 'https://rpc.example/KEYED'; fakeChain.handler = async (u, o) => { urls.push(String(u)); const m = JSON.parse(o.body).method; if (/example/.test(u)) throw new Error('down'); return { ok: true, json: async () => m === 'eth_blockNumber' ? { result: '0x400' } : bscRec(B1, 25) }; };
  eq((await chk('USDT BEP20', B1, 25)).state, 'verified', 'BEP20: the keyed node is used first and the public node is the fallback when it is down'); ok(urls[0] === 'https://rpc.example/KEYED' && urls.some(x => /bsc-dataseed/.test(x)), 'the keyed address was tried first');
  delete fakeProc.env.BSC_RPC_URL; fakeChain.handler = async u => ({ ok: true, json: async () => tronInfo(T1, 25) }); }
fakeChain.handler = async u => ({ ok: true, json: async () => tronInfo(T1, 25.5) }); eq((await chk('USDT TRC20', T1, 25)).amount, 25.5, 'TRC20: more than ordered is verified and the amount is read');
fakeChain.handler = async u => ({ ok: true, json: async () => tronInfo(T1, 20) }); eq((await chk('USDT TRC20', T1, 25)).state, 'short', 'TRC20: less than ordered is "short"');
fakeChain.handler = async u => ({ ok: true, json: async () => tronInfo(T2, 25) }); eq((await chk('USDT TRC20', T1, 25)).state, 'other', 'TRC20: a transfer to someone else is "other"');
fakeChain.handler = async u => ({ ok: true, json: async () => ({}) }); eq((await chk('USDT TRC20', T1, 25)).state, 'pending', 'TRC20: not on the chain yet is "pending"');
fakeChain.handler = async u => ({ ok: true, json: async () => tronInfo(T1, 25, { receipt: { result: 'REVERT' } }) }); eq((await chk('USDT TRC20', T1, 25)).state, 'failed', 'TRC20: a rejected transaction is "failed"');
fakeChain.handler = async u => { throw new Error('offline'); }; eq((await chk('USDT TRC20', T1, 25)).state, 'unreachable', 'TRC20: an unreachable chain service is "unreachable", never a crash');
fakeChain.handler = async u => ({ ok: true, json: async () => ({ id: hex64, receipt: { result: 'SUCCESS' }, log: [{ address: '0000000000000000000000000000000000000000', topics: [topic, pad(T2), pad(H.tronAddressHex(T1).slice(2))], data: amt(25, 6) }] }) }); eq((await chk('USDT TRC20', T1, 25)).state, 'other', 'TRC20: a transfer of some OTHER token to us does not count');
fakeChain.handler = bsc(bscRec(B1, 25), 120); { const r = await chk('USDT BEP20', B1, 25); eq([r.state, r.amount, r.confirmations], ['verified', 25, 21], 'BEP20: deep enough and the right amount is verified'); }
fakeChain.handler = bsc(bscRec(B1, 25), 101); eq((await chk('USDT BEP20', B1, 25)).state, 'confirming', 'BEP20: only 2 blocks deep is "confirming"');
fakeChain.handler = bsc(bscRec(B1, 10), 200); eq((await chk('USDT BEP20', B1, 25)).state, 'short', 'BEP20: a smaller amount is "short"');
fakeChain.handler = bsc(bscRec(B2, 25), 200); eq((await chk('USDT BEP20', B1, 25)).state, 'other', 'BEP20: a transfer to another address is "other"');
fakeChain.handler = bsc({ jsonrpc: '2.0', id: 1, result: null }, 200); eq((await chk('USDT BEP20', B1, 25)).state, 'pending', 'BEP20: no receipt yet is "pending"');
fakeChain.handler = bsc(bscRec(B1, 25, { status: '0x0' }), 200); eq((await chk('USDT BEP20', B1, 25)).state, 'failed', 'BEP20: a reverted transaction is "failed"');
}
// ── the real server ──
const realFetch = globalThis.fetch;
const chainOnServer = { handler: async () => { throw new Error('offline'); } };
globalThis.fetch = (u, o) => /trongrid|bsc-dataseed/.test(String(u)) ? chainOnServer.handler(u, o) : realFetch(u, o);
require(path.join(__dirname, 'server.js'));
const base = 'http://127.0.0.1:' + BACK, sleep = ms => new Promise(r => setTimeout(r, ms));
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
let phoneN = 0; const ph = () => '07' + String(70500000 + (++phoneN) * 41).padStart(8, '0').slice(-8);
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { referralCode: '' }, su.j.token); return { tok: su.j.token, uid: su.j.uid, code: reg.j.referralCode }; }
(async () => {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await chainTests();
  let r = await J('POST', '/admin/settings/update', { settings: { welcomeBonus: 500, minDeposit: 10, minWithdraw: 10, withdrawFeePct: 10, requireInvestToWithdraw: false, withdrawOpenFrom: '00:00', withdrawOpenTo: '23:59', withdrawWindowEnabled: false, maxWithdrawalsPerDay: 0, autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 0, autoApproveMaxSec: 0 } }, null, true);
  eq(r.s, 200, 'settings saved ' + JSON.stringify(r.j).slice(0, 80));
  // admin receiving addresses
  r = await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: 'T123', accountName: 'x' }, null, true); eq(r.s, 400, 'a bad Tron address is refused');
  r = await J('POST', '/admin/pay-channels/save', { network: 'USDT BEP20', accountNumber: T1 }, null, true); eq(r.s, 400, 'a Tron address under BEP20 is refused');
  r = await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: T1 }, null, true); eq(r.s, 200, 'the owner saves a TRC20 receiving address (no name needed)');
  r = await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: T1 }, null, true); eq(r.s, 400, 'the same address twice is refused');
  r = await J('POST', '/admin/pay-channels/save', { network: 'USDT BEP20', accountNumber: B1, accountName: 'Smart AI' }, null, true); eq(r.s, 200, 'and a BEP20 one');
  r = await J('POST', '/admin/pay-channels/save', { network: 'MTN', accountNumber: '0771234567', accountName: 'Smart AI Ltd' }, null, true); eq(r.s, 400, 'a mobile-money number is refused: USDT is the only way to pay');
  r = await J('GET', '/public/pay-channels'); eq([r.j.networks, r.j.crypto.map(c => c.network)], [undefined, ['USDT TRC20', 'USDT BEP20']], 'members are told which USDT networks they can use, never the addresses');
  ok(!JSON.stringify(r.j).includes(T1) && !JSON.stringify(r.j).includes(B1), 'the public list carries no wallet address');
  // a member's order
  const A = await member(), Bm = await member();
  r = await J('POST', '/deposit/manual/order', { amount: 5, network: 'USDT TRC20' }, A.tok); eq(r.s, 400, 'below the minimum is refused');
  r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'USDT TRC20' }, A.tok);
  eq([r.s, r.j.accountNumber, r.j.crypto, r.j.payerPhone], [200, T1, true, undefined], 'a USDT order shows the receiving address, needs no payer number'); const ord = r.j;
  ok(ord.expiresAt - ord.serverNow >= 59 * 60 * 1000, 'a USDT order stays open for an hour');
  ok(ord.qr && ord.qr.n >= 25 && (ord.qr.n - 17) % 4 === 0 && /^(M\d+ \d+h1v1h-1z)+$/.test(ord.qr.d) && ord.qr.d.length > 500, 'the order carries a QR code of the address, made by the server (n x n squares + one SVG path)');
  r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'USDT TRC20', resume: true, depositId: ord.depositId }, A.tok); eq([r.s, r.j.depositId, r.j.accountNumber], [200, ord.depositId, T1], 'coming back picks the same order up');
  // the claim
  r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, txnId: 'not a hash' }, A.tok); eq([r.s, r.j.code], [400, 'BAD_TXN'], 'a made-up hash is refused');
  await sleep(3100);
  chainOnServer.handler = async () => ({ ok: true, json: async () => tronInfo(T1, 25) });
  r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, txnId: hex64 }, A.tok); eq([r.s, r.j.state], [200, 'review'], 'a real-looking hash goes to review');
  await sleep(600);
  let dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.id === ord.depositId);
  eq([dep.status, dep.pastedSmsTxId, dep.chainCheck && dep.chainCheck.state, dep.chainCheck && dep.chainCheck.amount], ['review', hex64, 'verified', 25], 'the admin sees the claim with the chain check: verified, $25 arrived');
  const bOrd = (await J('POST', '/deposit/manual/order', { amount: 25, network: 'USDT TRC20' }, Bm.tok)).j; await sleep(3100);
  r = await J('POST', '/deposit/manual/submit', { depositId: bOrd.depositId, txnId: hex64 }, Bm.tok); eq([r.s, r.j.code], [409, 'USED'], 'the same transfer cannot back a second claim by anybody');
  chainOnServer.handler = async () => ({ ok: true, json: async () => tronInfo(T1, 10) });
  r = await J('POST', '/admin/deposit/chain-check', { depositId: ord.depositId }, null, true); eq([r.s, r.j.chainCheck.state], [200, 'short'], 'the admin re-check reads the chain again');
  const w0 = (await J('GET', '/account', null, A.tok)).j.account.walletBalance;
  r = await J('POST', '/admin/deposit/force-credit', { depositId: ord.depositId }, null, true); eq(r.s, 200, 'only the admin approval credits the wallet');
  eq((await J('GET', '/account', null, A.tok)).j.account.walletBalance, w0 + 25, 'the wallet got the $25');
  // the status, a claim the admin refuses, and the guarantee that a claim alone never moves money
  const C = await member(); const cw0 = (await J('GET', '/account', null, C.tok)).j.account.walletBalance;
  const cOrd = (await J('POST', '/deposit/manual/order', { amount: 12, network: 'USDT BEP20' }, C.tok)).j;
  eq([cOrd.crypto, cOrd.chain], [true, 'BNB Smart Chain (BEP20)'], 'a BEP20 order names its chain');
  const st = async id => (await J('POST', '/deposit/manual/status', { depositId: id }, C.tok)).j;
  eq((await st(cOrd.depositId)).state, 'pending', 'Refresh on an unpaid order reads pending');
  eq((await J('POST', '/deposit/manual/status', { depositId: cOrd.depositId }, A.tok)).s, 404, 'another member cannot read the order');
  await sleep(3100);
  const h2 = 'b'.repeat(64);
  r = await J('POST', '/deposit/manual/submit', { depositId: cOrd.depositId, txnId: '0x' + h2 }, C.tok); eq([r.s, r.j.state], [200, 'review'], 'a BEP20 hash goes to review');
  eq((await st(cOrd.depositId)).state, 'review', 'Refresh reads review');
  eq((await J('GET', '/account', null, C.tok)).j.account.walletBalance, cw0, 'a claim alone never touches the wallet');
  r = await J('POST', '/admin/deposit/reject', { depositId: cOrd.depositId, reason: 'No such payment' }, null, true); eq(r.s, 200, 'the admin rejects the claim');
  { const f = await st(cOrd.depositId); eq([f.state, f.message], ['failed', 'No such payment'], 'the member reads the reason on Refresh'); }
  r = await J('POST', '/admin/deposit/reject', { depositId: cOrd.depositId }, null, true); eq([r.s, r.j.message], [200, 'Already rejected'], 'rejecting twice is harmless');
  r = await J('POST', '/admin/deposit/reject', { depositId: ord.depositId }, null, true); eq(r.s, 400, 'a credited recharge can never be rejected');
  r = await J('POST', '/deposit/manual/submit', { depositId: cOrd.depositId, txnId: hex64.replace(/^./, 'c') }, C.tok); ok(r.s === 400 || r.s === 429, 'a closed order cannot be claimed again');
  // ── automatic credit: only a payment the blockchain confirmed, nothing unclear ──
  let ts = () => Math.floor(Date.now() / 1000);
  const bscServer = (v, secondsAgo) => async (u, o) => { const m = JSON.parse(o.body).method; const r = m === 'eth_blockNumber' ? { result: '0x400' } : m === 'eth_getBlockByNumber' ? { result: { timestamp: '0x' + (ts() - (secondsAgo || 0)).toString(16) } } : bscRec(B1, v); r.id = 1; return { ok: true, json: async () => r }; };
  const bal = async m => (await J('GET', '/account', null, m.tok)).j.account.walletBalance;
  const depOf = async id => (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.id === id);
  const order = async (m, amount) => (await J('POST', '/deposit/manual/order', { amount, network: 'USDT BEP20' }, m.tok)).j;
  const claim = async (m, o, hash) => { await sleep(3100); return J('POST', '/deposit/manual/submit', { depositId: o.depositId, txnId: hash }, m.tok); };
  const E = await member(), e0 = await bal(E); chainOnServer.handler = bscServer(12, 0);
  const eOrd = await order(E, 12); r = await claim(E, eOrd, '0x' + 'd'.repeat(64)); eq(r.s, 200, 'E claims a payment');
  await sleep(900); let ed = await depOf(eOrd.depositId);
  eq([ed.status, ed.autoCredited, ed.chainCheck.state], ['matched', true, 'verified'], 'a payment the blockchain confirmed is credited by itself');
  eq(await bal(E), e0 + 12, 'and the wallet got exactly the ordered $12, once');
  { const q = (await J('POST', '/deposit/manual/status', { depositId: eOrd.depositId }, E.tok)).j; eq([q.state, q.amountPaid], ['matched', 12], 'Refresh reads matched with the amount paid'); }
  await J('POST', '/admin/deposit/force-credit', { depositId: eOrd.depositId }, null, true); eq(await bal(E), e0 + 12, 'an approval on top of it never credits twice');
  // switched off: the claim waits, and Refresh credits it the moment the switch is on again
  await J('POST', '/admin/settings/update', { settings: { usdtAutoCredit: false } }, null, true);
  const Hm = await member(), h0 = await bal(Hm), hOrd = await order(Hm, 12); r = await claim(Hm, hOrd, '0x' + 'e'.repeat(64)); await sleep(900);
  { const d = await depOf(hOrd.depositId); eq([d.status, d.autoCredited], ['review', undefined], 'with the switch off a verified payment still waits for a person'); eq(await bal(Hm), h0, 'and nothing is credited'); }
  await J('POST', '/admin/settings/update', { settings: { usdtAutoCredit: true } }, null, true); await sleep(4200);
  { const q = (await J('POST', '/deposit/manual/status', { depositId: hOrd.depositId, check: true }, Hm.tok)).j; eq([q.state, q.amountPaid], ['matched', 12], 'tapping Refresh checks the blockchain at once and credits it'); eq(await bal(Hm), h0 + 12, 'wallet credited once'); }
  // an unclear payment is never credited by itself
  const G = await member(), F = await member(), g0 = await bal(G), f0 = await bal(F);
  const gOrd = await order(G, 12), fOrd = await order(F, 12); r = await claim(F, fOrd, '0x' + 'f'.repeat(64)); await sleep(900);
  { const d = await depOf(fOrd.depositId); eq(d.status, 'review', 'two open orders of the same size on one address: the claim waits'); ok(/Another open order/.test(d.autoCreditNote || ''), 'with a note for the admin: ' + d.autoCreditNote); eq(await bal(F), f0, 'nothing credited'); }
  { const q = (await J('POST', '/deposit/manual/status', { depositId: fOrd.depositId, check: true }, F.tok)).j; eq([q.state, q.chain], ['review', 'verified'], 'Refresh says the payment was found but a person is confirming it'); ok(/found/.test(q.message), q.message); }
  await J('POST', '/admin/deposit/reject', { depositId: gOrd.depositId, reason: 'x' }, null, true);
  const I = await member(), i0 = await bal(I); chainOnServer.handler = bscServer(12, 7200);
  const iOrd = await order(I, 12); r = await claim(I, iOrd, '0x' + '9'.repeat(64)); await sleep(900);
  { const d = await depOf(iOrd.depositId); eq(d.status, 'review', 'a payment older than the order is never credited by itself'); ok(/older than the order/.test(d.autoCreditNote || ''), 'with its note'); eq(await bal(I), i0, 'nothing credited'); }
  chainOnServer.handler = async () => ({ ok: true, json: async () => tronInfo(T1, 10) });
  // payout wallets
  r = await J('POST', '/bank/save', { network: 'USDT TRC20', phone: 'TXYZ' }, A.tok); eq(r.s, 400, 'a bad payout address is refused');
  r = await J('POST', '/bank/save', { network: 'USDT TRC20', phone: T2 }, A.tok); eq(r.s, 200, 'a Tron wallet address is saved without a holder name');
  r = await J('POST', '/bank/save', { network: 'USDT TRC20', phone: T2 }, A.tok); eq([r.s, r.j.code], [409, 'CARD_EXISTS'], 'the same address twice is refused');
  r = await J('POST', '/bank/save', { network: 'USDT TRC20', phone: T2 }, Bm.tok); eq([r.s, r.j.code], [409, 'WALLET_TAKEN'], 'an address another member holds is refused');
  r = await J('POST', '/bank/save', { network: 'USDT BEP20', phone: B2.toUpperCase().replace('0X', '0x') }, A.tok); eq(r.s, 200, 'a BEP20 address is saved (stored lower-case)');
  const cards = (await J('GET', '/bank/list', null, A.tok)).j.accounts; eq(cards.map(c => [c.network, c.phone, c.kind]), [['USDT TRC20', T2, 'crypto'], ['USDT BEP20', B2, 'crypto']], 'the Payout Account list holds both wallets');
  r = await J('POST', '/bank/save', { holder: 'Jane', network: 'MTN Mobile Money', phone: '0772345678' }, A.tok); eq(r.s, 400, 'a mobile-money card is refused: a payout account is a USDT wallet');
  // a USDT withdrawal
  r = await J('POST', '/withdraw/request', { amount: 20, network: 'USDT TRC20', phone: T1 }, A.tok); eq([r.s, r.j.code], [400, 'UNBOUND_ACCOUNT'], 'a wallet that is not one of the member\'s own cards is refused');
  r = await J('POST', '/withdraw/request', { amount: 20, network: 'USDT TRC20', phone: T2 }, A.tok); eq([r.s, r.j.net], [200, 18], 'a USDT withdrawal is requested: $20, fee 10%, $18 to send');
  await sleep(3000);
  let wd = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(w => w.id === r.j.withdrawalId);
  eq([wd.status, wd.network, wd.phone], ['pending', 'USDT TRC20', T2], 'the admin sees it pending with the wallet address, and automatic sending left it alone');
  r = await J('POST', '/admin/withdraw/process', { withdrawalId: wd.id }, null, true);
  eq([r.s, r.j.manual], [200, true], 'Mark as paid records it (nothing is sent by the server)');
  ok(/to T/.test(r.j.message), 'the message names the wallet');
  wd = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(w => w.id === wd.id); eq(wd.status, 'processed', 'and the withdrawal is finished');
  realLog(`PASS: USDT (${checks} checks)`); process.exit(0);
})().catch(e => { realLog('FAIL', e.stack || e.message); process.exit(1); });
