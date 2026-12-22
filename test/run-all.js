'use strict';
const { spawnSync } = require('child_process'); let bad = 0;
for (const t of ['server.test.js', 'ui.test.js', 'firewall.test.js']) {
  const r = spawnSync('node', [require('path').join(__dirname, t)], { encoding: 'utf8', timeout: 240000, env: process.env });
  const last = (r.stdout || '').trim().split('\n').pop(); console.log((r.status === 0 ? 'PASS ' : 'FAIL ') + t + ' - ' + last); if (r.status) { bad++; console.log(r.stdout.slice(-800), r.stderr.slice(-400)); }
}
process.exit(bad ? 1 : 0);
