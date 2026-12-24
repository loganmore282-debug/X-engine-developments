'use strict';
// PERFORMANCE CHANGES THAT MUST NOT CHANGE ANSWERS.
//  1. The admin answer cache (server.js ADMIN_ANSWER_CACHE): a kept answer is served only to an admin, only while the collections it was built
//     from are unchanged, never across regions, and the first request after ANY change is rebuilt (never stale).
//  2. GET /transactions?limit=N (optional; no parameter = the old answer).
//  3. localstore $in fast path (long lists of ids are matched through a Set) gives the same answers as the plain comparison, incl. arrays/null/mixed types.
//  4. Reads hand out FAST copies of documents and Dates still have toDate/toMillis/seconds without being enumerable keys.
const { harness } = require('./test-choco-lib');
const h = harness('perf-cache');
(async () => {
  await h.start();
  const hdr = async (path, method = 'GET', body, region = 'ug', token) => {
    const r = await fetch(h.base + path + (path.includes('?') ? '&' : '?') + 'region=' + region, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (token || h.KEY) }, body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, cache: r.headers.get('x-answer-cache'), t: await r.text() };
  };
  // ── 1. admin cache ──
  let a = await hdr('/admin/stats'), b = await hdr('/admin/stats');
  h.ok(a.s === 200 && a.cache === 'miss' && b.cache === 'hit' && a.t === b.t, 'stats: first build, then the kept answer, identical', [a.cache, b.cache]);
  const m1 = await h.signup(h.UG(1), { fund: 250000 });
  let c = await hdr('/admin/stats');
  h.ok(c.cache === 'miss' && c.t !== a.t, 'stats rebuilt after a member signed up and was credited (not stale)', [c.cache]);
  let u1 = await hdr('/admin/users'); let u1b = await hdr('/admin/users');
  h.ok(u1.cache === 'miss' && u1b.cache === 'hit' && u1.t.includes(m1.uid), 'users list: built, then kept, and has the new member', [u1.cache, u1b.cache]);
  const m2 = await h.signup(h.UG(2));
  const u2 = await hdr('/admin/users');
  h.ok(u2.cache === 'miss' && u2.t.includes(m2.uid) && !u1.t.includes(m2.uid), 'users list shows a member who signed up AFTER the kept answer', u2.cache);
  // a different region has its own answer
  const ci = await hdr('/admin/users', 'GET', null, 'ci');
  h.ok(ci.s === 200 && !ci.t.includes(m1.uid), 'the other country never gets the first country\'s kept list', ci.cache);
  // transactions list: new money row appears at once
  let t1 = await hdr('/admin/transactions/list', 'POST', {}); const t1b = await hdr('/admin/transactions/list', 'POST', {});
  h.ok(t1.s === 200 && t1b.cache === 'hit', 'transactions list kept', [t1.cache, t1b.cache]);
  await h.fundAgain(m1, 7000);
  const t2 = await hdr('/admin/transactions/list', 'POST', {});
  h.ok(t2.cache === 'miss' && t2.t !== t1.t, 'transactions list rebuilt after a credit', t2.cache);
  // a different body is a different answer
  const t3 = await hdr('/admin/transactions/list', 'POST', { type: 'deposit' });
  h.ok(t3.cache === 'miss', 'a different request body is not served another body\'s answer', t3.cache);
  // withdrawal list reflects a new request at once
  let r0, w1 = await hdr('/admin/withdrawals/list', 'POST', {}); await hdr('/admin/withdrawals/list', 'POST', {});
  const cheap = (await h.call('GET', '/public/products?region=ug')).j.products.filter(p => p.status === 'active' && p.price > 0).sort((a, b) => a.price - b.price)[0];
  r0 = await h.post(m1, '/invest/create', { tierKey: cheap.key }); h.ok(r0.s === 200, 'plan bought so a withdrawal is allowed', r0.j);
  await h.post(m1, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: m1.phone });
  w1 = await hdr('/admin/withdrawals/list', 'POST', {});
  let r = await h.post(m1, '/withdraw/request', { amount: 50000, network: 'MTN Mobile Money', phone: m1.phone });
  const w2 = await hdr('/admin/withdrawals/list', 'POST', {});
  h.ok(w2.cache === 'miss' && r.s === 200 && w2.t !== w1.t, 'withdrawal list rebuilt after a request', [r.s, r.j, w2.cache]);
  // never to the wrong people
  for (const [label, token] of [['no credential', ''], ['wrong key', 'wrong-key-0123456789'], ['member session', m1.token]]) {
    const x = await fetch(h.base + '/admin/stats?region=ug', { headers: token ? { authorization: 'Bearer ' + token } : {} });
    const t = await x.text();
    h.ok((x.status === 401 || x.status === 403) && !x.headers.get('x-answer-cache') && !t.includes('totalUsers'), 'kept admin answer is not served to: ' + label, x.status);
  }
  // ── 2. /transactions?limit ──
  const all = (await h.get(m1, '/transactions')).j;
  h.ok(all.transactions.length >= 2 && all.truncated === false, 'transactions: default answer unchanged', all.transactions.length);
  const one = (await h.get(m1, '/transactions?limit=1')).j;
  h.ok(one.transactions.length === 1 && one.transactions[0].id === all.transactions[0].id && one.truncated === true, 'transactions?limit=1 returns the newest one', one);
  for (const bad of ['0', '-5', 'abc', '99999']) { const x = (await h.get(m1, '/transactions?limit=' + bad)).j; h.ok(x.status === 'success' && x.transactions.length === all.transactions.length, 'transactions?limit=' + bad + ' falls back to a sane value', x.transactions && x.transactions.length); }

  // ── 3. $in fast path and 4. fast clones, straight on the store ──
  const fs = require('fs'), os = require('os'), path = require('path');
  const { openStore } = require('./localstore');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-cache-')); const st = openStore({ dir, log: { log() {}, warn() {}, error() {} } });
  const c1 = st.collection('t'); await c1.createIndex({ k: 1 });
  const docs = [];
  for (let i = 0; i < 400; i++) { const d = { _id: 'd' + i, k: 'k' + (i % 40), n: i % 25, arr: i % 3 === 0 ? ['x' + (i % 11), 'y'] : undefined, when: new Date(1e12 + i), nested: { a: [{ b: i }] } }; if (i % 50 === 0) d.k = null; if (i % 57 === 0) delete d.k; docs.push(d); await c1.insertOne(d); }
  const naive = (list, f) => docs.filter(d => { const v = f(d); const vs = Array.isArray(v) ? v : [v]; return vs.some(x => list.some(o => o === null ? (x === null || x === undefined) : x === o)); }).map(d => d._id).sort();
  const lists = [
    ['k', Array.from({ length: 12 }, (_, i) => 'k' + i)],
    ['k', ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', null]],
    ['n', Array.from({ length: 10 }, (_, i) => i * 2)],
    ['n', ['1', '2', '3', '4', '5', '6', '7', '8', 9, 10]],
    ['arr', ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9']],
  ];
  const getter = f => d => d[f];
  for (const [f, list] of lists) {
    const got = (await c1.find({ [f]: { $in: list } }).toArray()).map(d => d._id).sort(), want = naive(list, getter(f));
    h.ok(JSON.stringify(got) === JSON.stringify(want), '$in on ' + f + ' with ' + list.length + ' values matches the plain comparison (' + want.length + ' rows)', [got.length, want.length]);
  }
  const nin = (await c1.find({ k: { $nin: lists[0][1] } }).toArray()).length; h.ok(nin === 400 - naive(lists[0][1], getter('k')).length, '$nin unchanged');
  const dd = await c1.findOne({ _id: 'd7' });
  h.ok(dd.when instanceof Date && dd.when.getTime() === 1e12 + 7 && dd.nested.a[0].b === 7 && dd.nested !== (await c1.findOne({ _id: 'd7' })).nested, 'a read returns a deep copy with real Dates');
  dd.nested.a[0].b = 999; dd.when.setFullYear(1999); h.ok((await c1.findOne({ _id: 'd7' })).nested.a[0].b === 7 && (await c1.findOne({ _id: 'd7' })).when.getFullYear() !== 1999, 'changing a returned copy never changes the stored row');
  const { db, connectMongo } = require('./db');
  const before = await c1.find({ _id: 'd9' }).toArray(); h.ok(before.length === 1 && !Object.keys(before[0]).some(k => ['toDate', 'toMillis', 'seconds'].includes(k)), 'no extra keys on documents');
  const dt = new Date(5000); h.ok(typeof dt.toDate === 'function' && dt.toMillis() === 5000 && dt.seconds === 5 && !Object.keys(dt).includes('seconds') && JSON.stringify({ dt }) === '{"dt":"1970-01-01T00:00:05.000Z"}', 'Date helpers exist and never show in JSON/keys', null);
  await st.close(); fs.rmSync(dir, { recursive: true, force: true });
  await h.finish('performance changes keep answers identical');
})().catch(h.fail);
