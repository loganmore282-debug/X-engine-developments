'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL: ' + m); } };
const done = () => { console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0); };
function env() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ugvpn-'));
  Object.assign(process.env, { VPN_DATA_DIR: dir + '/data', VPN_BACKUP_DIR: dir + '/bak', VPN_WG: path.join(__dirname, 'fakebin/wg'), VPN_NFT: path.join(__dirname, 'fakebin/nft'),
    VPN_FAKE_STATE: dir + '/wg.json', VPN_FAKE_NFT: dir + '/nft.txt', ADMIN_KEY: 'test-admin-key-123', ADMIN_PATH: 'adm', VPN_NO_BOOT_GEO: '1', VPN_SECRETS: dir + '/none.js' });
  return dir;
}
const wgState = () => { try { return JSON.parse(fs.readFileSync(process.env.VPN_FAKE_STATE, 'utf8')); } catch (_) { return { peers: {}, log: [] }; } };
module.exports = { ok, done, env, wgState, get pass() { return pass; } };
