'use strict';
// READ-ONLY. Lists the latest PesaJet payments (money in and money OUT) so a payout nobody here asked for stands out.
//   node /srv/personalcare-src/personalcare/deploy/pesajet-audit.js [days]      (default 7)
// Reads the PesaJet key from PersonalCare's secrets file and never prints it. Nothing is changed anywhere.
const fs = require('fs');
const FILE = process.env.PERSONALCARE_SECRETS_FILE || '/srv/personalcare-secrets/secrets.local.js';
let key = '', base = 'https://payments.pesajet.com/api/v1';
try { const s = require(require('path').resolve(FILE)); key = String(s.PESAJET_API_KEY || '').trim(); if (s.PESAJET_BASE_URL) base = String(s.PESAJET_BASE_URL).replace(/\/+$/, ''); } catch (e) { console.error('Cannot read ' + FILE + ' (' + e.code + ')'); process.exit(1); }
if (!key) { console.error('PESAJET_API_KEY is not set in ' + FILE); process.exit(1); }
const days = Math.max(1, Math.min(60, Number(process.argv[2]) || 7));
const since = new Date(Date.now() - days * 86400000).toISOString();
(async () => {
  const rows = [];
  for (let page = 1; page <= 40; page++) {
    const qs = new URLSearchParams({ page: String(page), limit: '100', startDate: since });
    let r; try { r = await fetch(base + '/payments?' + qs, { headers: { 'X-API-Key': key }, signal: AbortSignal.timeout(20000) }); } catch (e) { console.error('Could not reach PesaJet: ' + e.message); process.exit(1); }
    const text = await r.text(); let j; try { j = JSON.parse(text); } catch (_) { j = null; }
    if (!r.ok) { console.error('PesaJet answered HTTP ' + r.status + ' (the key may be wrong or already replaced): ' + text.slice(0, 160)); process.exit(1); }
    const list = Array.isArray(j) ? j : (j && (j.data || j.transactions || j.payments)) || [];
    if (!Array.isArray(list) || !list.length) break;
    rows.push(...list); if (list.length < 100 && page > 1) break;
  }
  console.log('PesaJet payments in the last ' + days + ' days: ' + rows.length + '\n');
  const out = rows.filter(t => /DISBURSE/i.test(String(t.type || ''))), inn = rows.filter(t => !/DISBURSE/i.test(String(t.type || '')));
  const sum = a => a.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  console.log('MONEY OUT (disbursements): ' + out.length + ' payment(s), total ' + sum(out).toLocaleString('en-US') + '   |   MONEY IN: ' + inn.length + ', total ' + sum(inn).toLocaleString('en-US') + '\n');
  console.log('time (UTC)           amount      status       phone            reference');
  out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).forEach(t => {
    console.log(String(t.createdAt || t.created_at || '').slice(0, 19).replace('T', ' ').padEnd(20) + ' ' + String(t.amount).padStart(10) + '  ' + String(t.status || '').padEnd(11) + '  ' + String(t.phoneNumber || t.phone || '').padEnd(15) + '  ' + String(t.reference || '(none)'));
  });
  console.log('\nA payout made by this app has a long reference (the withdrawal id). A payout with NO reference, or one you do not recognise, did not come from the app.');
})();
