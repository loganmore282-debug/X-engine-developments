'use strict';
// Reset database (owner only). Works on the local database (localstore.js, handed over by db.js as dbHandle()).
//
// What it may delete is decided HERE, by collection name, not by the browser:
//   members : everything that belongs to members or to money that moved (accounts, recharges, withdrawals, purchases, records, chat, gift-code use ...).
//             Any collection this list does not know is counted here too, and is named in the preview so the owner sees it before deleting.
//   setup   : what the owner built in the admin panel (settings, products, pictures, texts, payment methods, banners, staff).
//   system  : NEVER deleted: `meta` (the markers that stop old fixes from running twice), the admin log (it records who deleted), admin sessions, security events.
// Before anything is deleted, a backup of the WHOLE database is written (one compressed file, the same kind as the nightly backups) and read back; the delete
// does not start unless the file is complete and holds every document. No folder to write to = nothing is deleted.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SETUP = ['settings', 'products', 'banners', 'content', 'payChannels', 'adminUsers', 'adminPushTokens'];
const SYSTEM = ['meta', 'adminAuditLog', 'adminSessions', 'securityEvents'];
const PHRASE = 'RESET DATABASE';

function groupOf(name) { return SYSTEM.includes(name) ? 'system' : SETUP.includes(name) ? 'setup' : 'members'; }

// Every collection that exists, with its number of documents and its group.
function preview(store) {
  const per = store.stats().collections || {};
  return Object.keys(per).filter(n => !n.startsWith('system.')).sort().map(name => ({ name, group: groupOf(name), count: per[name] }));
}

// Counts the lines of a finished backup file without loading it whole.
function countLines(file) {
  return new Promise((resolve, reject) => {
    let n = 0, tail = '';
    fs.createReadStream(file).pipe(zlib.createGunzip())
      .on('data', c => { const parts = (tail + c.toString('utf8')).split('\n'); tail = parts.pop(); n += parts.length; })
      .on('end', () => resolve(n + (tail ? 1 : 0))).on('error', reject);
  });
}

// groups: which of 'members' / 'setup' to delete. Returns { backupDir, backupFile, deleted: { name: count } }.
async function backupAndDelete(store, groups, baseDir, stamp) {
  const want = new Set(groups);
  const rows = preview(store).filter(r => want.has(r.group) && r.group !== 'system');
  const dir = path.join(baseDir, 'before-reset', stamp);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const total = Object.values(store.stats().collections || {}).reduce((a, n) => a + n, 0);
  const b = await store.backup(dir);
  // the file must exist, be readable, and hold every document plus the closing line
  const lines = await countLines(b.file);
  if (!(b.docs === total && lines === total + 1)) throw new Error('the backup did not read back (' + lines + ' lines for ' + total + ' documents)');
  fs.writeFileSync(path.join(dir, 'README.txt'), 'PersonalCare database backup, made just before "Reset database" at ' + stamp + '.\nOne compressed file holding the WHOLE database (' + total + ' documents), the same kind as the nightly backups.\nTo put it back: bash deploy/restore-backup.sh ' + b.file + '\nDeleted afterwards: ' + JSON.stringify(rows.filter(r => r.count).map(r => r.name + ' (' + r.count + ')')) + '\n', { mode: 0o600 });
  const deleted = {};
  for (const r of rows) { const res = await store.collection(r.name).deleteMany({}); deleted[r.name] = res.deletedCount; }
  return { backupDir: dir, backupFile: b.file, deleted };
}

module.exports = { preview, backupAndDelete, groupOf, SETUP, SYSTEM, PHRASE };
