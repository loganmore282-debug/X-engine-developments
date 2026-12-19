// pm2 process for KickTips. Secrets live OUTSIDE the git checkout in /srv/kicktips-secrets/secrets.local.js (never committed); server.js also reads that file itself.
let secrets = {};
try { secrets = require('/srv/kicktips-secrets/secrets.local.js'); } catch (e) { secrets = {}; }
module.exports = { apps: [{
  name: 'kicktips-server', script: 'server.js', cwd: __dirname + '/..', instances: 1, exec_mode: 'fork', max_memory_restart: '400M', kill_timeout: 5000,
  env: Object.assign({ NODE_ENV: 'production', PORT: 3013, TRUST_PROXY: '1', TIPS_DATA_DIR: '/srv/kicktips-data', TIPS_BACKUP_DIR: '/srv/kicktips-backups' }, secrets)
}] };
