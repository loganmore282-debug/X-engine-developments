// See copy-keys.sh. Prints only whether each key was found, works and was saved: never the key itself.
'use strict';
const works = {
  tron: async (key, f) => { const r = await f('https://api.trongrid.io/wallet/getnowblock', { method: 'POST', headers: { 'TRON-PRO-API-KEY': key, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => null); return !!(r.ok && j && j.blockID); },
  bsc: async (url, f) => { const r = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }), signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => null); return !!(r.ok && j && Number(j.result) === 56); },
};
async function copyKeys({ secrets, save, fetchImpl = fetch, out = console.log }) {
  let saved = 0;
  for (const [name, label, field, test] of [['TRONGRID_API_KEY', 'TronGrid key', 'tronApiKey', works.tron], ['BSC_RPC_URL', 'BNB node address', 'bscRpcUrl', works.bsc]]) {
    const v = String((secrets && secrets[name]) || '').trim();
    if (!v) { out(`${label}: Smart AI has none saved. Nothing changed.`); continue; }
    let ok = false; try { ok = await test(v, fetchImpl); } catch (_) { ok = false; }
    if (!ok) { out(`${label}: found, but it did not work when tried. Not saved.`); continue; }
    const r = await save({ [field]: v });
    if (r && r.ok === false) { out(`${label}: works, but Pip Pilot refused it (${r.message}).`); continue; }
    saved += 1; out(`${label}: works. Copied to Pip Pilot.`);
  }
  return saved;
}
module.exports = { copyKeys };

if (require.main === module) (async () => {
  let secrets = null;
  try { secrets = require(process.env.SMARTAI_SECRETS_FILE || '/srv/smartai-secrets/secrets.local.js'); } catch (e) { console.log('Smart AI\'s keys file was not found on this server (/srv/smartai-secrets). Nothing changed.'); process.exit(1); }
  const db = require('./db');
  try { await db.connect(); const n = await copyKeys({ secrets, save: (x) => require('./settings').saveSettings(x) }); if (n) console.log('Done. Open admin > Settings > Payments: it says "Set".'); }
  catch (e) { console.log('Could not finish: ' + String((e && e.code) || (e && e.name) || 'unknown error')); } finally { await db.client.close().catch(() => {}); }
})();
