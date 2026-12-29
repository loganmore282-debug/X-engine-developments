'use strict';
// Saves ONE secret into the VPS secrets file without it ever appearing on screen, in the shell history or in a chat.
//   node deploy/set-secret.js SOME_SECRET_NAME   (then paste the value, nothing is shown as you type, press Enter)
// Non-interactive form for values that are not secret (none of the scripts needs it now).  Example:  CHRONOVA_SECRET_VALUE=value node deploy/set-secret.js SOME_SECRET_NAME
const fs = require('fs'), readline = require('readline');
const FILE = process.env.CHRONOVA_SECRETS_FILE || '/srv/chronova-secrets/secrets.local.js';
const name = process.argv[2] || '';
const ALLOWED = /^[A-Z][A-Z0-9_]{2,60}$/;
if (!ALLOWED.test(name)) { console.error('Give the secret\'s name in capitals, e.g. SOME_SECRET_NAME'); process.exit(1); }
let cur; try { cur = fs.readFileSync(FILE, 'utf8'); } catch (e) { console.error('Cannot find the secrets file ' + FILE); process.exit(1); }
const save = value => {
  // Chronova signs members in through Firebase: a half-pasted service account (the first line of a multi-line file is just "{") would break every login, so refuse it here.
  if (name === 'FIREBASE_SERVICE_ACCOUNT') {
    let sa = null; try { sa = JSON.parse(value); } catch (e) {}
    if (!sa || !sa.project_id || !sa.client_email || !sa.private_key) { console.error('That is not a complete Firebase service account (it must be ONE line of JSON with project_id, client_email and private_key; copy the value of FIREBASE_SERVICE_ACCOUNT from the old Render settings). NOTHING was changed.'); process.exit(2); }
    console.log('Firebase project: ' + sa.project_id);
  }
  const lineRe = new RegExp('^module\\.exports\\.' + name + '\\s*=.*$\\n?', 'gm');
  fs.copyFileSync(FILE, FILE + '.prev');
  fs.writeFileSync(FILE, cur.replace(lineRe, '').replace(/\n*$/, '\n') + 'module.exports.' + name + ' = ' + JSON.stringify(value) + ';\n', { mode: 0o600 });
  console.log('Saved ' + name + ' (' + value.length + ' characters). The old file is kept as secrets.local.js.prev until you delete it.');
};
if (process.env.CHRONOVA_SECRET_VALUE) { save(String(process.env.CHRONOVA_SECRET_VALUE).replace(/[\r\n]/g, '').trim()); process.exit(0); }
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = s => { if (s.includes('\n') || s.includes(name)) process.stdout.write(s); };
rl.question('Paste the value for ' + name + ' (it will not be shown), then press Enter: ', answer => {
  rl.close(); const value = String(answer).replace(/[\r\n]/g, '').trim();
  console.log('');
  if (!value) { console.log('Nothing entered. NOTHING was changed.'); process.exit(2); }
  save(value);
  process.exit(0);
});
