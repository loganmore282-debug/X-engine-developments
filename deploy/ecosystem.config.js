// pm2 process for the LOCAL VPN panel. Secrets live OUTSIDE the git checkout in /srv/ugvpn-secrets/secrets.local.js (never committed); server.js also reads that file itself.
// It runs as root because it must run `wg` and `nft`.
let secrets = {}; try { secrets = require('/srv/ugvpn-secrets/secrets.local.js'); } catch (e) { secrets = {}; }
module.exports = { apps: [{
  name: 'ugvpn-server', script: 'server.js', cwd: __dirname + '/..', instances: 1, exec_mode: 'fork', max_memory_restart: '300M', kill_timeout: 5000,
  env: Object.assign({ NODE_ENV: 'production', PORT: 3014, TRUST_PROXY: '1', VPN_DATA_DIR: '/srv/ugvpn-data', VPN_BACKUP_DIR: '/srv/ugvpn-backups', VPN_IFACE: 'ugwg0' }, secrets)
}] };
