#!/usr/bin/env node
'use strict';
// Adds the two "A" records pawaTips needs (the bare domain and www) at HOSTINGER, only when the domain is on the Hostinger account whose API token is on this server.
//   node deploy/hostinger-a.js check <domain>          is the token there and is the domain on this account?
//   node deploy/hostinger-a.js set   <domain> <ip>     @  A <ip>   and   www  A <ip>   (replaces ONLY those two names, never the rest of the zone)
// The token (Hostinger hPanel -> API) is read from HOSTINGER_API_TOKEN or the file Snack already uses; it is never printed.
const fs = require('fs');
const API = process.env.HOSTINGER_API || 'https://developers.hostinger.com';
const FILES = (process.env.HOSTINGER_TOKEN_FILES || '/srv/kicktips-secrets/hostinger.token:/srv/snack-secrets/hostinger.token').split(':');
const token = () => { if (process.env.HOSTINGER_API_TOKEN) return process.env.HOSTINGER_API_TOKEN.replace(/\s+/g, ''); for (const f of FILES) { try { const t = fs.readFileSync(f, 'utf8').replace(/\s+/g, ''); if (t) return t; } catch (_) {} } return ''; };
async function call(method, domain, body) {
  const t = token(); if (!t) throw new Error('no Hostinger token on this server');
  const r = await fetch(API + '/api/dns/v1/zones/' + encodeURIComponent(domain), { method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const text = await r.text(); if (!r.ok) throw new Error('Hostinger said ' + r.status + ': ' + text.replace(t, '***').slice(0, 200));
  return text;
}
(async () => {
  const [cmd, domain, ip] = process.argv.slice(2);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain || '')) { console.error('Give the domain, e.g. pawatips.site'); process.exit(2); }
  if (cmd === 'check') { await call('GET', domain); console.log('ok'); return; }
  if (cmd === 'set') {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || '')) { console.error('Give the server address'); process.exit(2); }
    await call('PUT', domain, { overwrite: true, zone: ['@', 'www'].map(name => ({ name, type: 'A', ttl: 300, records: [{ content: ip }] })) });
    console.log('records set'); return;
  }
  console.error('Use: check <domain> | set <domain> <ip>'); process.exit(2);
})().catch(e => { console.error(e.message); process.exit(1); });
