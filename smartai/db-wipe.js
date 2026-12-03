'use strict';
// Delete database (owner only). Works on a MongoDB `Db` object (db.js hands it over as dbHandle()).
//
// What it may delete is decided HERE, by collection name, not by the browser:
//   members : everything that belongs to members or to money that moved (accounts, recharges, withdrawals, purchases, records, chat, gift-code use ...).
//             Any collection this list does not know is counted here too, and is named in the preview so the owner sees it before deleting.
//   setup   : what the owner built in the admin panel (settings, products, pictures, texts, payment methods, chat profiles, staff).
//   system  : NEVER deleted: `meta` (the markers that stop old fixes from running twice), the admin log (it records who deleted), admin sessions, security events.
// Before anything is deleted, every collection about to be deleted is written to a compressed file (one line per document), and the
// delete does not start until every file is finished and its line count matches the collection. No folder to write to = nothing is deleted.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');

const SETUP = ['settings', 'products', 'banners', 'content', 'payChannels', 'chatAgents', 'adminUsers', 'adminPushTokens'];
const SYSTEM = ['meta', 'adminAuditLog', 'adminSessions', 'securityEvents'];
const PHRASE = 'DELETE DATABASE';

function groupOf(name) { return SYSTEM.includes(name) ? 'system' : SETUP.includes(name) ? 'setup' : 'members'; }

async function preview(mdb) {
  const infos = (await mdb.listCollections({}, { nameOnly: true }).toArray()).map(i => i.name).filter(n => !n.startsWith('system.')).sort();
  const rows = [];
  for (const name of infos) rows.push({ name, group: groupOf(name), count: await mdb.collection(name).countDocuments({}) });
  return rows;
}

// A line per document, as extended JSON so dates, numbers and ids can be put back exactly.
function line(doc) {
  let ejson = null;
  try { ejson = require('mongodb').BSON.EJSON; } catch (_) {}
  return (ejson ? ejson.stringify(doc, { relaxed: false }) : JSON.stringify(doc)) + '\n';
}

async function backupCollection(mdb, name, file) {
  const out = fs.createWriteStream(file, { mode: 0o600 });
  const gz = zlib.createGzip(); gz.pipe(out);
  let n = 0;
  for await (const doc of mdb.collection(name).find({})) {
    if (!gz.write(line(doc))) await once(gz, 'drain');
    n++;
  }
  gz.end(); await once(out, 'finish');
  // read it back: the file must hold exactly what was written
  let back = 0;
  await new Promise((resolve, reject) => {
    let tail = '';
    fs.createReadStream(file).pipe(zlib.createGunzip()).on('data', c => { const s = tail + c.toString('utf8'); const parts = s.split('\n'); tail = parts.pop(); back += parts.length; }).on('end', resolve).on('error', reject);
  });
  if (back !== n) throw new Error('backup of ' + name + ' did not read back (' + back + ' of ' + n + ' lines)');
  return n;
}

// groups: which of 'members' / 'setup' to delete. Returns { backupDir, deleted: { name: count } }.
async function backupAndDelete(mdb, groups, baseDir, stamp) {
  const want = new Set(groups);
  const rows = (await preview(mdb)).filter(r => want.has(r.group) && r.group !== 'system');
  const dir = path.join(baseDir, stamp);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const saved = {};
  for (const r of rows) { if (!r.count) { saved[r.name] = 0; continue; } saved[r.name] = await backupCollection(mdb, r.name, path.join(dir, r.name + '.ndjson.gz')); }
  const deleted = {};
  for (const r of rows) { const res = await mdb.collection(r.name).deleteMany({}); deleted[r.name] = res.deletedCount; }
  fs.writeFileSync(path.join(dir, 'README.txt'), 'Smart AI database backup, made just before "Delete database" at ' + stamp + '.\nOne file per collection, one JSON (extended JSON) document per line, gzip compressed.\nCollections saved: ' + JSON.stringify(saved) + '\n');
  return { backupDir: dir, saved, deleted };
}

module.exports = { preview, backupAndDelete, groupOf, SETUP, SYSTEM, PHRASE };
