'use strict';
// Opens an encrypted off-site backup again:   node deploy/decrypt-backup.js backup-20261201-033000.jsonl.gz.enc backup.jsonl.gz
// It asks for the password (what TAPDUEL_BACKUP_PASSPHRASE was when the copy was made; nothing is shown as you type). The result is the normal backup file for deploy/restore-backup.sh.
const { decryptFile } = require('../offsite'), readline = require('readline'), { Writable } = require('stream');
const [src, dest] = process.argv.slice(2); if (!src || !dest) { console.error('Use:  node deploy/decrypt-backup.js <file.enc> <out.jsonl.gz>'); process.exit(1); }
const done = pass => decryptFile(src, dest, pass).then(() => { console.log('Opened: ' + dest); process.exit(0); }, e => { console.error(e.message); process.exit(1); });
if (process.env.TAPDUEL_BACKUP_PASSPHRASE) done(process.env.TAPDUEL_BACKUP_PASSPHRASE);
else { let muted = false; const quiet = new Writable({ write(c, e, cb) { if (!muted) process.stdout.write(c, e); cb(); } }), rl = readline.createInterface({ input: process.stdin, output: quiet, terminal: true });
  process.stdout.write('Password for this backup (not shown): '); muted = true; rl.question('', a => { rl.close(); console.log(''); done(a.replace(/[\r\n]/g, '')); }); }
