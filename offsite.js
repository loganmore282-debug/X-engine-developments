'use strict';
// OFF-SITE BACKUPS. A backup on the same disk does not survive the disk, so after every backup the server can send an ENCRYPTED copy somewhere else.
// It is switched on by three secrets (deploy/set-secret.sh):
//   TAPDUEL_OFFSITE_TARGET     where to send it:  user@host:/folder  (sent with scp over ssh)   or   a folder on this machine (a second disk or a mounted drive)
//   TAPDUEL_BACKUP_PASSPHRASE  the password the copy is locked with (without it nothing is sent: a copy is NEVER sent unlocked)
//   TAPDUEL_OFFSITE_KEY        (ssh targets) the private key file to log in with, e.g. /srv/tapduel-secrets/offsite_key
// The file is AES-256-GCM encrypted (key from the password with scrypt), named like the backup with .enc added. Open it again with  node deploy/decrypt-backup.js <file.enc> <out.jsonl.gz>.
// Every try (done or failed) is written to offsite-status.json next to the backups, so deploy/db-status.sh can say when the last copy left this server.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFile } = require('child_process'), { pipeline } = require('stream/promises');
const MAGIC = Buffer.from('TDB1');
const keyOf = (pass, salt) => crypto.scryptSync(String(pass), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

// file layout: TDB1 | salt(16) | iv(12) | ciphertext... | tag(16)
async function encryptFile(src, dest, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(pass, salt), iv);
  const out = fs.createWriteStream(dest, { mode: 0o600 }); out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(fs.createReadStream(src), c, out, { end: false }); out.write(c.getAuthTag()); await new Promise((res, rej) => out.end(e => e ? rej(e) : res()));
}
async function decryptFile(src, dest, pass) {
  const st = fs.statSync(src); if (st.size < 4 + 16 + 12 + 16) throw new Error('This file is too short to be a Tap Duel backup.');
  const fd = fs.openSync(src, 'r'), head = Buffer.alloc(32), tag = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 32, 0); fs.readSync(fd, tag, 0, 16, st.size - 16); fs.closeSync(fd);
  if (!head.subarray(0, 4).equals(MAGIC)) throw new Error('This is not an encrypted Tap Duel backup.');
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(pass, head.subarray(4, 20)), head.subarray(20, 32)); d.setAuthTag(tag);
  const tmp = dest + '.part';
  try { await pipeline(fs.createReadStream(src, { start: 32, end: st.size - 17 }), d, fs.createWriteStream(tmp, { mode: 0o600 })); fs.renameSync(tmp, dest); }
  catch (e) { try { fs.unlinkSync(tmp); } catch (_) {} throw new Error(/auth/i.test(e.message) ? 'Wrong password, or the file is damaged.' : e.message); }
}
const run = (cmd, args, ms) => new Promise((res, rej) => execFile(cmd, args, { timeout: ms || 15 * 60 * 1000 }, (e, so, se) => e ? rej(new Error(String(se || e.message).trim().split('\n').pop())) : res(so)));
const isRemote = t => /^[^\s/\\]{2,}:/.test(t);   // user@host:/dir  or  host:/dir  (a folder on this machine starts with a slash, a drive letter is one character)

function settings(env) {
  env = env || process.env;
  return { target: String(env.TAPDUEL_OFFSITE_TARGET || '').trim(), pass: String(env.TAPDUEL_BACKUP_PASSPHRASE || ''), key: String(env.TAPDUEL_OFFSITE_KEY || '').trim(), keep: Math.max(3, Number(env.TAPDUEL_OFFSITE_KEEP) || 30) };
}
async function send(file, st) {
  const tmp = path.join(path.dirname(file), '.offsite-' + path.basename(file) + '.enc'), name = path.basename(file) + '.enc';
  await encryptFile(file, tmp, st.pass);
  try {
    if (isRemote(st.target)) {
      const args = ['-B', '-q', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20'];
      if (st.key) args.push('-i', st.key);
      args.push(tmp, st.target.replace(/\/*$/, '/') + name); await run('scp', args);
    } else {
      fs.mkdirSync(st.target, { recursive: true }); fs.copyFileSync(tmp, path.join(st.target, name));
      const old = fs.readdirSync(st.target).filter(f => /^backup-.*\.jsonl\.gz\.enc$/.test(f)).sort();   // a folder on this machine is kept tidy; a remote one is the owner's to tidy
      for (const f of old.slice(0, Math.max(0, old.length - st.keep))) { try { fs.unlinkSync(path.join(st.target, f)); } catch (_) {} }
    }
  } finally { try { fs.unlinkSync(tmp); } catch (_) {} }
  return name;
}
function note(dir, obj) { try { const f = path.join(dir, 'offsite-status.json'); let o = {}; try { o = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {} fs.writeFileSync(f, JSON.stringify(Object.assign(o, obj), null, 1)); } catch (_) {} }
const RETRY_MS = [2 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000];
// Called after every backup. Does nothing unless the owner switched it on. Never throws and never holds up the database.
function shipIfConfigured(file, log, env, wait) {
  const st = settings(env); log = log || console;
  if (!st.target) return Promise.resolve(null);
  const dir = path.dirname(file);
  if (!st.pass) { const m = 'Off-site backup is NOT sent: TAPDUEL_OFFSITE_TARGET is set but TAPDUEL_BACKUP_PASSPHRASE is not (a copy is never sent unlocked).'; log.error(m); note(dir, { lastError: m, lastErrorAt: new Date().toISOString() }); return Promise.resolve(null); }
  const attempt = async n => {
    try { const name = await send(file, st); log.log('Off-site backup sent: ' + name); note(dir, { lastOk: new Date().toISOString(), lastFile: name, lastError: '', target: st.target.replace(/^[^@]*@/, '') }); return name; }
    catch (e) {
      const m = 'Off-site backup failed (try ' + (n + 1) + '): ' + e.message; log.error(m); note(dir, { lastError: m, lastErrorAt: new Date().toISOString() });
      if (n < RETRY_MS.length && !wait) { const t = setTimeout(() => { attempt(n + 1); }, RETRY_MS[n]); t.unref && t.unref(); }
      return null;
    }
  };
  return attempt(0);
}
module.exports = { encryptFile, decryptFile, shipIfConfigured, settings, isRemote };

// node offsite.js [backup-file]   sends the newest backup (or the one named) right now and says what happened
if (require.main === module) (async () => {
  const dir = process.env.TAPDUEL_BACKUP_DIR || '/srv/tapduel-backups'; let f = process.argv[2];
  if (!f) { const all = fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => /^backup-.*\.jsonl\.gz$/.test(x)).sort() : []; if (!all.length) { console.error('No backup in ' + dir + ' yet. Take one first:  bash deploy/backup-now.sh'); process.exit(1); } f = path.join(dir, all[all.length - 1]); }
  if (!settings().target) { console.error('Off-site backup is not switched on (TAPDUEL_OFFSITE_TARGET is not set).'); process.exit(1); }
  const r = await shipIfConfigured(f, console, process.env, true); process.exit(r ? 0 : 1);
})();
