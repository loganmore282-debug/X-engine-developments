#!/usr/bin/env node
// The verification SMS follows the member's country: French for Cote d'Ivoire, English for Uganda; the Web OTP tail ("@host #code") is kept.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
function source(name) { const start = server.indexOf(`function ${name}(`); assert.ok(start >= 0, 'missing ' + name); let d = 0;
  for (let i = server.indexOf('{', start); i < server.length; i++) { if (server[i] === '{') d++; if (server[i] === '}' && --d === 0) return server.slice(start, i + 1); } throw new Error('unbalanced'); }
const i18nServer = require('./i18n-server');
let region = { defaultLang: 'en' };
const otpSmsText = new Function('i18nServer', 'currentRegion', 'otpOriginHost', `${source('otpSmsText')}; return otpSmsText;`)(i18nServer, () => region, () => 'app.example.test');
const en = otpSmsText('123456', { brandName: 'Choco' }, {});
assert.equal(en, '123456 is your Choco verification code. It expires in 10 minutes. Never share it with anyone.\n\n@app.example.test #123456');
region = { defaultLang: 'fr' };
const fr = otpSmsText('123456', { brandName: 'Choco' }, {});
assert.match(fr, /^123456 est votre code de vérification Choco\. Il expire dans 10 minutes\./);
assert.doesNotMatch(fr, /verification code|Never share/);
assert.ok(fr.endsWith('\n\n@app.example.test #123456'), 'the Web OTP tail is unchanged');
console.log('SMS verification text follows the country (English / French): pass');
