'use strict';
// Copies ONE secret from another app's secrets file into Tap Duel's, without it ever appearing on screen or in the shell history.
//   node deploy/copy-secret.js FIREBASE_SERVICE_ACCOUNT [/srv/personalcare-secrets/secrets.local.js]
// Used to give Tap Duel the same push-notification (Firebase) key Soda and Petro use. Only the name and the length are printed.
const fs = require('fs');
const FILE = process.env.TAPDUEL_SECRETS_FILE || '/srv/tapduel-secrets/secrets.local.js';
const name = process.argv[2] || '';
// No file named: the same push key is looked for in PersonalCare's secrets first, then Soda's, then Petro's (the first one that has it is used).
const CANDIDATES = ['/srv/personalcare-secrets/secrets.local.js', '/srv/soda-secrets/secrets.local.js', '/srv/petro-secrets/secrets.local.js'];
const hasIt = f => { try { const v = require(require('path').resolve(f))[name]; return !!(v && String(typeof v === 'object' ? JSON.stringify(v) : v).trim()); } catch (_) { return false; } };
const from = process.argv[3] || CANDIDATES.find(hasIt) || CANDIDATES[0];
if (!/^[A-Z][A-Z0-9_]{2,60}$/.test(name)) { console.error('Give the secret\'s name in capitals, e.g. FIREBASE_SERVICE_ACCOUNT'); process.exit(1); }
let value;
try { value = require(require('path').resolve(from))[name]; } catch (e) { console.error('Cannot read ' + from + ' (' + e.code + '). Nothing was changed.'); process.exit(1); }
if (value && typeof value === 'object') value = JSON.stringify(value);
value = String(value || '').replace(/[\r\n]/g, '').trim();
if (!value) { console.error(name + ' is not in ' + from + '. NOTHING was changed.'); process.exit(2); }
if (name === 'FIREBASE_SERVICE_ACCOUNT') {
  let sa; try { sa = JSON.parse(value); } catch (e) { console.error('That value is not valid JSON. NOTHING was changed.'); process.exit(2); }
  if (!sa.project_id || !sa.client_email || !sa.private_key) { console.error('That service account is missing project_id, client_email or private_key. NOTHING was changed.'); process.exit(2); }
  console.log('Firebase project: ' + sa.project_id);
}
let cur; try { cur = fs.readFileSync(FILE, 'utf8'); } catch (e) { console.error('Cannot find the secrets file ' + FILE); process.exit(1); }
const lineRe = new RegExp('^module\\.exports\\.' + name + '\\s*=.*$\\n?', 'gm');
fs.copyFileSync(FILE, FILE + '.prev');
fs.writeFileSync(FILE, cur.replace(lineRe, '').replace(/\n*$/, '\n') + 'module.exports.' + name + ' = ' + JSON.stringify(value) + ';\n', { mode: 0o600 });
console.log('Copied ' + name + ' (' + value.length + ' characters) into ' + FILE + '. The old file is kept as secrets.local.js.prev until you delete it.');
