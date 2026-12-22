'use strict';
// Talks to the WireGuard and nftables command-line tools. Everything is an argument list (no shell), so nothing a user types can run as a command.
const { execFile } = require('child_process');
function run(cmd, args, input, timeout) {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, { timeout: timeout || 15000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { const e = new Error((stderr || err.message || '').trim().slice(0, 300) || ('command failed: ' + cmd)); e.code = err.code; return reject(e); }
      resolve(String(stdout));
    });
    if (input !== undefined) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}
const BIN = { wg: process.env.VPN_WG || 'wg', nft: process.env.VPN_NFT || 'nft' };
module.exports = {
  serverPublicKey: iface => run(BIN.wg, ['show', iface, 'public-key']).then(s => s.trim()),
  // lines of `wg show <iface> dump` after the first (the interface itself)
  dump: iface => run(BIN.wg, ['show', iface, 'dump']).then(s => s.trim().split('\n').slice(1).filter(Boolean).map(l => {
    const f = l.split('\t'); return { pub: f[0], endpoint: f[2] === '(none)' ? '' : f[2], allowed: f[3], handshake: +f[4] * 1000 || 0, rx: +f[5] || 0, tx: +f[6] || 0 };
  })),
  // `wg` must read the preshared key from a FILE (Node's stdin is a socket, and opening /dev/stdin on a socket fails with "No such device or address")
  addPeer: async (iface, pub, ip, psk) => {
    const fs = require('fs'), os = require('os'), path = require('path');
    const base = fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir();
    const dir = fs.mkdtempSync(path.join(base, 'ugvpn-')); const f = path.join(dir, 'psk');
    try { fs.writeFileSync(f, psk + '\n', { mode: 0o600 }); return await run(BIN.wg, ['set', iface, 'peer', pub, 'preshared-key', f, 'allowed-ips', ip + '/32']); }
    finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
  },
  removePeer: (iface, pub) => run(BIN.wg, ['set', iface, 'peer', pub, 'remove']),
  // nft refuses to read a pipe, so the ruleset goes through a real file
  applyNft: (text, file) => { require('fs').writeFileSync(file, text, { mode: 0o600 }); return run(BIN.nft, ['-f', file], undefined, 20000); },
  run
};
