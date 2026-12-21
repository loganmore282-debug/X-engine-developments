'use strict';
// The whole database: documents kept in memory, made durable by a journal on the VPS disk (every change is written and flushed before it is
// answered), a snapshot written at start-up and every 5,000 changes, and a daily copy of the snapshot kept for 14 days. One server process only,
// so money paths use withLock() (in-process single-writer locks) exactly as the other apps do.
const fs = require('fs'), path = require('path');
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);   // ids come from the web: '__proto__' or 'constructor' must never find anything
const clone = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
function open(dir, backupDir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const snapF = path.join(dir, 'snapshot.json'), jrnF = path.join(dir, 'journal.jsonl');
  let data = {};
  if (fs.existsSync(snapF)) {
    try { data = JSON.parse(fs.readFileSync(snapF, 'utf8')); }
    catch (e) { try { fs.renameSync(snapF, snapF + '.corrupt-' + Date.now()); } catch (_) {} throw new Error('snapshot.json is damaged and was kept as .corrupt: restore a copy from the backup folder. (' + e.message + ')'); }   // never start empty over real data
  }
  try {
    for (const l of fs.readFileSync(jrnF, 'utf8').split('\n')) {
      if (!l) continue; let r; try { r = JSON.parse(l); } catch (_) { continue; }   // a half-written last line is ignored
      const c = (data[r.c] = data[r.c] || {}); if (r.d === null) delete c[r.i]; else c[r.i] = r.d;
    }
  } catch (_) {}
  let fd = null, lines = 0, lastBackup = '';
  function compact() {
    const tmp = snapF + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    const f = fs.openSync(tmp, 'r'); try { fs.fsyncSync(f); } finally { fs.closeSync(f); }
    fs.renameSync(tmp, snapF);
    if (fd !== null) fs.closeSync(fd);
    fs.writeFileSync(jrnF, '', { mode: 0o600 }); fd = fs.openSync(jrnF, 'a', 0o600); lines = 0;
  }
  function backupKeys() { try { const vf = path.join(dir, 'vapid.json'), vb = path.join(backupDir, 'vapid.json'); if (!fs.existsSync(vf)) return; const cur = fs.readFileSync(vf, 'utf8'); if (fs.existsSync(vb) && fs.readFileSync(vb, 'utf8') === cur) return; fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 }); fs.writeFileSync(vb, cur, { mode: 0o600 }); } catch (_) {} }   // the phones' push subscriptions only work with these same keys
  function backup() {
    if (!backupDir) return; backupKeys(); const day = new Date().toISOString().slice(0, 10); if (day === lastBackup) return; lastBackup = day;
    try {
      fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 }); compact();   // the copy must contain everything written so far, not only the last snapshot
      const bf = path.join(backupDir, 'snapshot-' + day + '.json'); fs.copyFileSync(snapF, bf);
      const old = fs.readdirSync(backupDir).filter(n => /^snapshot-/.test(n)).sort(); while (old.length > 14) fs.unlinkSync(path.join(backupDir, old.shift()));
    } catch (e) { console.error('backup failed: ' + e.message); }
  }
  compact(); backup(); setInterval(backup, 3600000).unref();
  const listeners = [];
  const write = (c, i, d) => { fs.writeSync(fd, JSON.stringify({ c, i, d }) + '\n'); fs.fsyncSync(fd); if (++lines > 5000) compact(); for (const f of listeners) { try { f(c); } catch (_) {} } };
  const col = name => ({
    get: id => { const c = data[name] || {}; return own(c, id) ? clone(c[id]) : null; },
    all: () => Object.values(data[name] || {}).map(clone),
    set: (id, doc) => { (data[name] = data[name] || {})[id] = clone(doc); write(name, id, doc); return clone(doc); },
    update: (id, patch) => { const c = data[name] || {}; if (!own(c, id)) return null; const cur = c[id]; const nx = Object.assign({}, cur, clone(patch)); data[name][id] = nx; write(name, id, nx); return clone(nx); },
    del: id => { if (!own(data[name] || {}, id)) return false; delete data[name][id]; write(name, id, null); return true; }
  });
  return { col, onChange: f => { listeners.push(f); }, close: () => { try { compact(); fs.closeSync(fd); } catch (_) {} } };
}
const locks = new Map();
// Runs fn alone for this key: calls with the same key wait for each other (so two requests can never both credit one payment).
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {}); locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}
module.exports = { open, withLock };
