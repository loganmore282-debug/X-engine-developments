'use strict';
// OFF-SITE BACKUP: a backup is locked with a password and copied away after it is made; the copy opens again with the right password and with nothing else; nothing is ever sent unlocked;
// a failed send is written down (and does not break the backup); a folder target is kept tidy.
//   node test-offsite-backup.js
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), assert = require('node:assert/strict');
const { openStore } = require('./localstore'), off = require('./offsite');
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 200) : '')); };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'td-off-')), quiet = { log() {}, error() {}, warn() {} }, sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = []; const spy = { log: m => logs.push(m), error: m => logs.push('ERR ' + m) };
(async () => {
  // 1) lock / unlock
  const d = tmp(), plain = path.join(d, 'a.gz'), enc = path.join(d, 'a.enc'), back = path.join(d, 'b.gz'), data = Buffer.concat([Buffer.from('{"c":"users","d":{"phone":"+256700000001"}}\n'), require('crypto').randomBytes(200000)]);
  fs.writeFileSync(plain, data); await off.encryptFile(plain, enc, 'correct horse');
  const raw = fs.readFileSync(enc); ok(!raw.includes(Buffer.from('+256700000001')), 'the locked file does not contain the phone number in clear'); eq(raw.subarray(0, 4).toString(), 'TDB1', 'it starts with the format mark');
  await off.decryptFile(enc, back, 'correct horse'); ok(fs.readFileSync(back).equals(data), 'the right password gives back exactly the same bytes');
  await assert.rejects(off.decryptFile(enc, path.join(d, 'c.gz'), 'wrong'), /Wrong password/); n++; ok(!fs.existsSync(path.join(d, 'c.gz')) && !fs.existsSync(path.join(d, 'c.gz.part')), 'a wrong password leaves nothing behind');
  const bad = Buffer.from(raw); bad[100] ^= 1; fs.writeFileSync(path.join(d, 'bad.enc'), bad); await assert.rejects(off.decryptFile(path.join(d, 'bad.enc'), path.join(d, 'd.gz'), 'correct horse'), /Wrong password|damaged/); n++;
  fs.writeFileSync(path.join(d, 'junk.enc'), 'hello'); await assert.rejects(off.decryptFile(path.join(d, 'junk.enc'), path.join(d, 'e.gz'), 'x')); n++;
  eq([off.isRemote('root@1.2.3.4:/backups'), off.isRemote('host.example:/b'), off.isRemote('/mnt/usb/backups'), off.isRemote('C:\\x')], [true, true, false, false], 'a server address and a folder are told apart');
  // 2) a real backup is shipped to a folder by the database itself
  const dest = tmp(), env = { TAPDUEL_OFFSITE_TARGET: dest, TAPDUEL_BACKUP_PASSPHRASE: 'pw-123456', TAPDUEL_OFFSITE_KEEP: '3' };
  const dir = tmp(), st = openStore({ dir, log: quiet, afterBackup: f => off.shipIfConfigured(f, spy, env) });
  await st.collection('users').insertOne({ _id: 'u1', phone: '+256700000009', balance: 5 });
  const r = await st.backup(); for (let i = 0; i < 60 && !fs.readdirSync(dest).length; i++) await sleep(50);
  const sent = fs.readdirSync(dest); eq(sent.length, 1, 'one locked copy arrives in the target folder'); ok(sent[0] === path.basename(r.file) + '.enc', 'named like the backup with .enc', sent);
  ok(!fs.readdirSync(path.dirname(r.file)).some(f => f.startsWith('.offsite-')), 'no temporary file is left next to the backups');
  await off.decryptFile(path.join(dest, sent[0]), path.join(d, 'restored.gz'), 'pw-123456'); ok(/\+256700000009/.test(zlib.gunzipSync(fs.readFileSync(path.join(d, 'restored.gz'))).toString()), 'the copy opens into the real backup');
  const status = JSON.parse(fs.readFileSync(path.join(path.dirname(r.file), 'offsite-status.json'), 'utf8')); ok(status.lastOk && status.lastFile === sent[0] && status.lastError === '', 'the status file says when it was sent', status);
  // 3) the folder is kept tidy
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(dest, 'backup-2020010' + i + '-000000.jsonl.gz.enc'), 'x');
  await off.shipIfConfigured(r.file, spy, env, true); ok(fs.readdirSync(dest).filter(f => f.endsWith('.enc')).length <= 3, 'only the newest 3 copies are kept in a folder target', fs.readdirSync(dest));
  // 4) never unlocked; off when not set up; failures are written down
  const before = fs.readdirSync(dest).length; logs.length = 0;
  eq(await off.shipIfConfigured(r.file, spy, { TAPDUEL_OFFSITE_TARGET: dest }), null, 'no password: nothing is sent'); eq(fs.readdirSync(dest).length, before, 'and nothing arrives'); ok(logs.some(l => /never sent unlocked/.test(l)), 'the reason is logged', logs);
  eq(await off.shipIfConfigured(r.file, spy, {}), null, 'not switched on: nothing happens');
  const t2 = tmp(); fs.writeFileSync(path.join(t2, 'file'), 'x');
  eq(await off.shipIfConfigured(r.file, spy, { TAPDUEL_OFFSITE_TARGET: path.join(t2, 'file', 'sub'), TAPDUEL_BACKUP_PASSPHRASE: 'pw' }, true), null, 'a target that cannot be written does not throw');
  ok(/failed/.test(JSON.parse(fs.readFileSync(path.join(path.dirname(r.file), 'offsite-status.json'), 'utf8')).lastError), 'and the failure is written to the status file');
  await st.close();
  console.log('PASS: off-site backup (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); process.exit(1); });
