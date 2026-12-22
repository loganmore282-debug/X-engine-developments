'use strict';
// One small JSON file with atomic saves and a daily backup. No database needed for a VPN panel.
const fs = require('fs'), path = require('path');
function open(dir, backupDir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'vpn.json');
  let data = { users: [], settings: {}, geo: { ranges: [], at: 0, source: '' } };
  if (fs.existsSync(file)) {
    try { data = Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { throw new Error('vpn.json is damaged (' + e.message + '). Restore it from ' + (backupDir || 'the backup folder') + ' - refusing to start empty.'); }
  }
  let timer = null, lastBackup = '';
  function writeNow() {
    clearTimeout(timer); timer = null;
    const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(tmp, file);
    if (backupDir) {
      try {
        const day = new Date().toISOString().slice(0, 10);
        if (day !== lastBackup) {
          fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
          fs.copyFileSync(file, path.join(backupDir, 'vpn-' + day + '.json')); lastBackup = day;
          const old = fs.readdirSync(backupDir).filter(f => /^vpn-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(0, -14);
          for (const f of old) fs.unlinkSync(path.join(backupDir, f));
        } else fs.copyFileSync(file, path.join(backupDir, 'vpn-' + day + '.json'));
      } catch (_) { /* a failed backup must never stop the VPN */ }
    }
  }
  const save = () => { if (!timer) timer = setTimeout(writeNow, 150); };
  process.on('exit', () => { if (timer) { try { writeNow(); } catch (_) {} } });
  return { data, save, flush: writeNow, file };
}
module.exports = { open };
