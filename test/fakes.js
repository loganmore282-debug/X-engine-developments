'use strict';
// Fake MarzPay + MarzSMS for tests: payments stay "processing" until the test calls /fake/approve/:ref.
const http = require('http');
module.exports = function fakes() {
  const st = { collects: {}, sms: [], smsFail: false, collectFail: false, n: 0 };
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) {}
      if (req.method === 'POST' && req.url === '/collect-money') { if (st.collectFail) return send(200, { status: 'error', message: 'Insufficient funds' }); const uuid = 'a1b2c3d4-' + String(++st.n).padStart(4, '0') + '-4aaa-8bbb-' + 'c'.repeat(12); st.collects[j.reference] = { status: 'processing', amount: j.amount, phone: j.phone_number, reference: j.reference, uuid, callback: j.callback_url || null }; return send(200, { status: 'success', data: { transaction: { uuid, reference: j.reference, status: 'processing' } } }); }
      let m = /^\/collect-money\/([^/?]+)/.exec(req.url); if (m) { const t = Object.values(st.collects).find(x => x.uuid === decodeURIComponent(m[1])); if (!t) return send(404, { status: 'error' }); return send(200, { status: 'success', data: { transaction: { uuid: t.uuid, reference: t.reference, status: t.status, amount: { raw: t.amount }, message: t.message } } }); }
      if (req.method === 'POST' && req.url === '/sms/send') { if (st.smsFail) return send(500, { success: false, message: 'down' }); st.sms.push(j); return send(200, { success: true }); }
      m = /^\/fake\/(approve|fail)\/(.+)$/.exec(req.url); if (m) { const t = st.collects[m[2]]; if (t) { t.status = m[1] === 'approve' ? 'successful' : 'failed'; if (m[1] === 'fail' && st.failReason) t.message = st.failReason; } return send(200, { ok: true }); }
      m = /^\/fake\/notify\/(.+)$/.exec(req.url); if (m) { const t = st.collects[m[1]]; if (t && t.callback) { const body = JSON.stringify({ event_type: 'collection.completed', transaction: { uuid: st.noticeUuid || t.uuid, reference: t.reference, status: 'completed' } }); const u = new URL(t.callback); const r2 = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json' } }, () => {}); r2.on('error', () => {}); r2.end(body); } return send(200, { ok: !!(t && t.callback) }); }
      if (req.url.startsWith('/fake/amount/')) { const [, , , ref, amt] = req.url.split('/'); if (st.collects[ref]) st.collects[ref].amount = Number(amt); return send(200, { ok: true }); }
      send(404, {});
    });
  });
  return { st, start: () => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port))), stop: () => srv.close() };
};
