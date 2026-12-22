'use strict';
// Runs every test file in turn. Usage: NODE_PATH=$(npm root -g) node test/run-all.js
const { spawnSync } = require('child_process'); let bad = 0;
for (const t of ['parse.test.js', 'server.test.js', 'late.test.js', 'ui.test.js', 'layout.test.js', 'hist.test.js', 'push.test.js', 'alerts.test.js', 'pics.test.js', 'link.test.js', 'marzid.test.js', 'livedate.test.js', 'gamedate.test.js', 'livelib.test.js', 'backup.test.js', 'fd.test.js', 'live.test.js', 'stale.test.js', 'liveui.test.js', 'fixes.test.js', 'realtime.test.js', 'help.test.js', 'days.test.js', 'adminfix.test.js', 'users.test.js', 'early.test.js', 'flash.test.js', 'loader.test.js', 'errview.test.js', 'maint.test.js', 'sweep.test.js']) { const r = spawnSync('node', ['test/' + t], { encoding: 'utf8', timeout: 240000 }); const last = (r.stdout || '').trim().split('\n').pop(); console.log(t + ': ' + last); if (r.status !== 0) { bad++; console.log((r.stdout || '').slice(-500)); } }
process.exit(bad ? 1 : 0);
