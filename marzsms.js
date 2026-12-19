'use strict';
// MarzSMS (sms.wearemarz.com): a separate MarzPay product with its own key (MARZSMS_KEY = base64 of "api_key:api_secret").
// One transient failure (network error, timeout, 5xx) is retried once; a 4xx is a definite answer (bad key, bad number, no credit) and never retried.
const BASE = () => process.env.MARZSMS_BASE || 'https://sms.wearemarz.com/api/v1';
const ready = () => !!String(process.env.MARZSMS_KEY || '').trim();
async function send(recipient, message) {
  const attempt = async () => {
    let resp;
    try {
      resp = await fetch(BASE() + '/sms/send', { method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Basic ' + String(process.env.MARZSMS_KEY || '').trim(), 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient, message }) });
    } catch (e) { e.transient = true; throw e; }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.success === false) { const err = new Error(String(data.message || data.error || ('MarzSMS HTTP ' + resp.status)).slice(0, 160)); err.transient = resp.status >= 500; throw err; }
    return data;
  };
  try { return await attempt(); } catch (e) { if (!e.transient) throw e; await new Promise(r => setTimeout(r, 400)); return attempt(); }
}
module.exports = { send, ready };
