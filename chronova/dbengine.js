'use strict';
// Which database this server talks to, decided in ONE place.
//
//   'mongo'  (the default, and what every server did before the move): the MongoDB cluster named by MONGODB_URI.
//   'local'  the database that lives on this VPS (localstore.js): in memory, made durable by a journal on the VPS disk, with nightly backups.
//
// The switch is a small file in the data folder, ENGINE.json, written ONLY by deploy/migrate-to-vps-db.sh after every record has been copied
// and checked. Until that file exists a server keeps using MongoDB, so shipping this code changes nothing by itself, and a new empty folder can
// never be mistaken for the real database. To go back: deploy/back-to-mongo.sh (renames the file). Environment overrides, for tests and new
// installs only:  DB_ENGINE=mongo forces MongoDB even if the file exists;  <APP>_DB_FRESH=1 with DB_ENGINE=local starts a brand-new empty local database.
// A NEW install on the VPS uses initFresh() (deploy/init-fresh-db.js, run by first-setup.sh): it writes the same marker, but only into an empty folder.
const fs = require('fs'), path = require('path');
function resolve(app) {
  const key = String(app).toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const dir = process.env[key + '_DATA_DIR'] || '/srv/' + app + '-data';
  const backupDir = process.env[key + '_BACKUP_DIR'] || '/srv/' + app + '-backups';
  const marker = path.join(dir, 'ENGINE.json');
  const out = { engine: 'mongo', dir, backupDir, marker, reason: 'no ENGINE.json yet: still on MongoDB' };
  if (process.env.DB_ENGINE === 'mongo') { out.reason = 'DB_ENGINE=mongo'; return out; }
  let info = null;
  try { info = JSON.parse(fs.readFileSync(marker, 'utf8')); } catch (_) {}
  if (info && info.engine === 'local') { out.engine = 'local'; out.info = info; out.reason = info.fresh ? 'ENGINE.json says local (new database created ' + (info.createdAt || '?') + ')' : 'ENGINE.json says local (migrated ' + (info.migratedAt || '?') + ')'; return out; }
  if (process.env.DB_ENGINE === 'local' && process.env[key + '_DB_FRESH'] === '1') { out.engine = 'local'; out.fresh = true; out.reason = key + '_DB_FRESH=1: a brand-new local database'; return out; }
  return out;
}
function writeMarker(app, info) {
  const e = resolve(app); fs.mkdirSync(e.dir, { recursive: true });
  const tmp = e.marker + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(Object.assign({ engine: 'local' }, info), null, 2) + '\n', { mode: 0o600 });
  const fd = fs.openSync(tmp, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, e.marker); return e.marker;
}
// A NEW install: starts an empty VPS database by writing the marker, but ONLY when it is certain nothing is there to lose. Refuses (and writes
// nothing) when the data folder holds ANY record file, a lock (a server is running there) or anything it does not know, and when backups exist
// for this app but the data folder is empty (that is a lost database, to be restored, not a fresh start). The only files allowed in an
// otherwise empty folder are the push key (vapid.json) and a half-written marker. Returns { ok, ... }; never throws for a refusal.
function initFresh(app, info, opts) {
  opts = opts || {};
  const e = resolve(app);
  if (fs.existsSync(e.marker)) return { ok: true, already: true, marker: e.marker, engine: resolve(app).engine };
  let entries = [];
  try { entries = fs.readdirSync(e.dir); } catch (err) { if (err.code !== 'ENOENT') return { ok: false, reason: 'cannot read ' + e.dir + ': ' + err.message }; }
  const harmless = new Set(['vapid.json', 'vapid.json.tmp', 'ENGINE.json.tmp']);
  const other = entries.filter(f => !harmless.has(f));
  if (other.length) return { ok: false, reason: 'the data folder ' + e.dir + ' is not empty (' + other.slice(0, 5).join(', ') + (other.length > 5 ? ', ...' : '') + '). Nothing was changed. If it holds your records, they are NOT lost: restore or move it with deploy/restore-backup.sh.' };
  let backups = [];
  try { backups = fs.readdirSync(e.backupDir).filter(f => /\.jsonl(\.gz)?$/.test(f)); } catch (_) {}
  if (backups.length && !opts.ignoreBackups) return { ok: false, reason: 'the data folder is empty but ' + e.backupDir + ' holds ' + backups.length + ' backup(s): that looks like a lost database, not a new install. Restore it with deploy/restore-backup.sh, or (only if you are sure) run this with --ignore-backups.' };
  fs.mkdirSync(e.dir, { recursive: true, mode: 0o700 }); fs.mkdirSync(e.backupDir, { recursive: true, mode: 0o700 });
  const marker = writeMarker(app, Object.assign({ fresh: true, createdAt: new Date().toISOString() }, info || {}));
  return { ok: true, created: true, marker };
}
function disableMarker(app) { const e = resolve(app); if (!fs.existsSync(e.marker)) return null; const to = e.marker + '.disabled-' + new Date().toISOString().replace(/[:.]/g, '-'); fs.renameSync(e.marker, to); return to; }
module.exports = { resolve, writeMarker, disableMarker, initFresh };
