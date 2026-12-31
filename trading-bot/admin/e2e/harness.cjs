// Shared test harness for the admin panel e2e files: the REAL backend (in-memory database, pretend blockchain) and the admin page
// served from ONE port (4175), so a test can also cut the live stream, slow the API down or scale the text size.
//   const h = await start();  h.dropLive();  h.state.delay = 800;  page.goto(h.url + '/?ts=1.3')  (ts = system text size simulation)
// "?ts=1.3" multiplies every font-size in the page by 1.3 (the way Android's larger-text setting does), layout widths stay as they are.
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = '1000';
process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:4175';
const fs = require('fs'); const http = require('http'); const path = require('path'); const nodeCrypto = require('crypto');
const backend = path.join(__dirname, '..', '..', 'backend');
const { makeDb, stubDb } = require(path.join(backend, 'fake-mongo.testlib'));
const db = makeDb(); stubDb(db);
const { app, setReadersForTests } = require(path.join(backend, 'server'));
const cryptoPay = require(path.join(backend, 'crypto-pay'));
setReadersForTests(cryptoPay.makeReaders({ fetchImpl: async () => ({ status: 200, json: async () => ({}), text: async () => '' }) }));
const KEY = process.env.ADMIN_KEY; const PORT = 4175; const URL_ = 'http://127.0.0.1:' + PORT;

function page(ts) {
  let h = fs.readFileSync(process.env.ADMIN_PAGE || path.join(__dirname, '..', 'index.html'), 'utf8').split('http://localhost:4100').join(URL_);
  if (ts && ts !== 1) h = h.replace(/font-size:(\d+(?:\.\d+)?)px/g, (m, n) => 'font-size:calc(' + n + 'px * ' + ts + ')').replace(/font:400 14px\/1\.5/, 'font:400 calc(14px * ' + ts + ')/1.5');
  return h;
}
const liveRes = new Set(); const calls = [];
const state = { cut: false, delay: 0, fail: null };   // fail: (path) => 'status:500' | 'drop' | null
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  // every test browser gets its own pretend address (cookie "tbip"), because the real backend limits each address to 200 admin calls a minute and 20 sign-ins per 15 minutes
  const ck = /(?:^|;\s*)tbip=(\d+)/.exec(req.headers.cookie || ''); if (ck) req.headers['x-forwarded-for'] = '10.20.' + Math.floor(ck[1] / 250) + '.' + (ck[1] % 250);
  if (req.method === 'GET' && u.pathname === '/') { res.setHeader('Content-Type', 'text/html'); return res.end(page(parseFloat(u.searchParams.get('ts')) || 1)); }
  if (u.pathname === '/admin/live') { if (state.cut) { req.socket.destroy(); return; } liveRes.add(res); res.on('close', () => liveRes.delete(res)); }
  else if (req.method === 'POST') calls.push(u.pathname);
  const f = state.fail && state.fail(u.pathname);
  if (f === 'drop') { req.socket.destroy(); return; }
  if (f && f.startsWith('status:')) { res.statusCode = Number(f.slice(7)); res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ status: 'error', message: 'Server problem ' + f.slice(7) })); }
  const go = () => app(req, res);
  state.delay && u.pathname !== '/admin/live' ? setTimeout(go, state.delay) : go();
});
const post = (url, body, token) => fetch(URL_ + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) }).then((r) => r.json());
async function start() {
  await new Promise((r) => server.listen(PORT, r));
  const { ObjectId } = require(path.join(backend, 'node_modules', 'mongodb'));
  const admin = (await post('/admin/login', { key: KEY })).token;
  return { db, post, admin, KEY, url: URL_, state, calls, ObjectId,
    dropLive() { for (const r of liveRes) r.socket && r.socket.destroy(); },
    close() { for (const r of liveRes) r.socket && r.socket.destroy(); server.close(); } };
}

// ---- sample data (people, payments in every state, long names and ids on purpose) ----
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + buf.toString('hex')); let o = ''; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o; };
const tronAddr = (hex) => { const p = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex, 'hex')]); const s = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58(Buffer.concat([p, s])); };
async function seed(h, { many = false, worst = false } = {}) {
  const { post, admin, db: d } = h;
  await post('/admin/settings/save', { brandName: 'Pip Pilot', supportPhone: '+256 700 000 000', supportEmail: 'help@example.com', supportHours: 'Mon to Sat, 8am to 6pm', cryptoEnabled: true, wallets: { tron: tronAddr('aa'.repeat(20)), bsc: '0x' + 'bb'.repeat(20), btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' } }, admin);
  const mk = (name, phone) => post('/auth/register', { name, phone, password: 'secret1', acceptRisk: true });
  const long = 'Maximilian-Bartholomew Wolfeschlegelsteinhausenbergerdorff the Third of Kampala and Entebbe Region ' + 'x'.repeat(30);
  const names = [['Jon Okello', '0701000001'], ['Amina Nakato', '0701000002'], [long, '0701000003'], ['Grace Atim', '0701000004'], ['Brian Mugisha', '0701000005'], ['Zed Live', '0701000006'], ['\u0645\u0631\u064a\u0645 \u0627\u0644\u0639\u0644\u064a \u202eevil\u202c', '0701000007']];
  const regs = []; for (const [n, p] of names) regs.push(await mk(n, p));
  const startPay = async (reg, coin, network) => { const s = await post('/crypto/start', { planId: 'year', coin, network }, reg.token); if (s.status !== 'success') throw new Error('start failed ' + JSON.stringify(s)); return s.payment.id; };
  const txOf = (c) => c.repeat(64);
  const longNote = 'The amount in this transaction (119.00 USDT) is not the amount asked for (120.37 USDT). Contact support with this transaction ID. ' + 'Extra detail from the chain reader that goes on and on. '.repeat(4);
  { const id = await startPay(regs[0], 'USDT', 'TRC20'); await post(`/crypto/${id}/txid`, { txid: txOf('f') }, regs[0].token); await d.collection('payments').updateOne({ txid: txOf('f') }, { $set: { verifyNote: 'The amount in this transaction (119.00 USDT) is not the amount asked for (120.37 USDT). Contact support with this transaction ID.', needsReview: true } }); }
  { const id = await startPay(regs[1], 'USDC', 'BEP20'); await post(`/crypto/${id}/txid`, { txid: '0x' + txOf('a') }, regs[1].token); await post('/admin/payments/approve', { id }, admin); }
  { const id = await startPay(regs[2], 'USDC', 'TRC20'); await post(`/crypto/${id}/txid`, { txid: txOf('c') }, regs[2].token); await d.collection('payments').updateOne({ txid: txOf('c') }, { $set: { verifyNote: longNote, needsReview: true } }); }
  await startPay(regs[3], 'USDT', 'BEP20');
  { const list = await post('/admin/users/list', { q: '0701000005', pageSize: 5 }, admin); await post('/admin/users/status', { id: list.users[0].id, status: 'banned' }, admin); }
  { const id = await startPay(regs[6], 'USDT', 'TRC20'); await post(`/crypto/${id}/txid`, { txid: txOf('d') }, regs[6].token); await d.collection('payments').updateOne({ txid: txOf('d') }, { $set: { verifyNote: 'We could not find this transaction yet.', needsReview: true } }); }
  if (many) {
    const users = d.collection('users'); const pays = d.collection('payments'); const base = Date.now();
    for (let i = 0; i < 200; i++) {
      const nm = i % 17 === 0 ? 'Very Long Name Number ' + i + ' ' + 'abcdefghij '.repeat(8) : 'User ' + String(i).padStart(3, '0') + ' Test';
      const r = await users.insertOne({ name: nm, phone: i % 11 === 0 ? '+2567' + String(10000000 + i) + '00000000000' : '07' + String(20000000 + i), status: 'active', createdAt: new Date(base - i * 3600e3), subscriptionUntil: i % 3 === 0 ? new Date(base + 86400e3 * (i + 1)) : null });
      const st = ['pending', 'confirming', 'paid', 'failed', 'expired'][i % 5];
      const tx = i % 2 ? ('0x' + (i.toString(16).padStart(2, '0')).repeat(32)).slice(0, 66) : '';
      await pays.insertOne({ userId: String(r.insertedId), planId: 'year', planName: 'Annual activation', method: 'crypto', currency: 'USD', amount: 120 + i / 100, asset: i % 3 ? 'USDT TRC20' : 'USDC BEP20', txid: tx, verifyNote: st === 'pending' && tx ? 'Waiting for the transaction to appear on the network (' + i + ')' : '', status: st, needsReview: st === 'pending' && !!tx, granted: st === 'paid', createdAt: new Date(base - i * 1800e3), phone: '07' + String(20000000 + i), reference: 'r' + i });
    }
  }
  if (worst) {   // the worst case on purpose: names, phone numbers, transaction ids, notes and amounts with no spaces to break at
    const ru = await d.collection('users').insertOne({ name: 'W'.repeat(90), phone: '+'.padEnd(70, '2'), status: 'active', createdAt: new Date(Date.now() + 5000), subscriptionUntil: new Date(Date.now() + 9e8) });
    await d.collection('payments').insertOne({ userId: String(ru.insertedId), planId: 'year', planName: 'Annual activation plan with a very very long name '.repeat(2), method: 'crypto', currency: 'USD', amount: 123456789.12, asset: 'USDT TRC20', txid: 'T'.repeat(80), verifyNote: 'N'.repeat(220), status: 'pending', needsReview: true, createdAt: new Date(Date.now() + 5000), reference: 'worst1', failureReason: 'F'.repeat(150) });
  }
  return { regs, tronAddr, txOf };
}
// Open a section by name. On a phone the bar holds five sections and the rest live in the "More" sheet, so this opens the sheet when the button is hidden.
async function goTab(page, t) {
  const b = page.locator(`.side .tab[data-tab=${t}]`);
  const inSheet = await b.evaluate((e) => getComputedStyle(e).display === 'none');   // (not "isVisible": the whole bar steps aside while a field is being typed in)
  if (!inSheet) return b.click();
  await page.click('#moreBtn'); await page.waitForSelector('.dlg .mitem'); await page.click(`.dlg .mitem[data-go=${t}]`);
}
let nextIp = 1;
const newAddress = () => nextIp++;   // value for the "tbip" cookie
module.exports = { start, seed, KEY, URL: URL_, tronAddr, newAddress, goTab };
