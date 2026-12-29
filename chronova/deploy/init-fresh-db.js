'use strict';
// Starts Chronova's own, EMPTY database on this VPS (a new install). It only writes the small marker file ENGINE.json into the data folder, and
// only when that is provably safe: the folder must hold no records at all (see dbengine.initFresh). It can never touch an existing database.
//   node deploy/init-fresh-db.js                 (normal: used by first-setup.sh)
//   node deploy/init-fresh-db.js --ignore-backups   (only after you checked that the backups folder is NOT a lost database)
// Exit code: 0 = ready (created now, or already there), 1 = refused (nothing was changed, the reason is printed).
const path = require('path');
const dbengine = require(path.join(__dirname, '..', 'dbengine'));
const r = dbengine.initFresh('chronova', { note: 'new database, created by first-setup' }, { ignoreBackups: process.argv.includes('--ignore-backups') });
if (!r.ok) { console.error('    NOT created: ' + r.reason); process.exit(1); }
const e = dbengine.resolve('chronova');
if (r.already) console.log('    the database marker is already there (' + e.engine + ') -- nothing changed');
else console.log('    new empty database created in ' + e.dir + ' (backups go to ' + e.backupDir + ')');
if (e.engine !== 'local') { console.error('    The marker exists but does not say "local" (' + e.reason + '). Look at ' + e.marker + '.'); process.exit(1); }
