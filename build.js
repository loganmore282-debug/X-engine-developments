#!/usr/bin/env node
'use strict';
/*
 * build.js - makes the shipped scripts unreadable, like Snack and Tap Duel.
 *   READABLE sources (edit these): src/app.js, src/alerts.js, src/admin.js
 *   SHIPPED, obfuscated (committed; the server serves these):  public/app.js, public/alerts.js, adminui/admin.js
 * Run after every change to src/:   node build.js      (needs javascript-obfuscator:  npm i --no-save javascript-obfuscator)
 * The VPS never builds: update.sh just pulls the already-built files.
 * Settings are the ones Snack proved safe: every string is encoded (so endpoints and wording are not plain), names become hex,
 * top-level names are kept (renameGlobals false), no control-flow flattening and no self-defending (those break real apps).
 * It is a deterrent, not a lock: anything the browser runs can still be studied. The real protection is on the server (admin key,
 * per-phone limits, MarzPay checks). No right-click / copy blocking is added: members must be able to copy their booking code.
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
let JO; try { JO = require('javascript-obfuscator'); } catch (_) { console.error('Install it first:  npm i --no-save javascript-obfuscator'); process.exit(1); }
const R = __dirname, JOBS = [['src/app.js', 'public/app.js'], ['src/alerts.js', 'public/alerts.js'], ['src/admin.js', 'adminui/admin.js']];
for (const [from, to] of JOBS) {
  const src = fs.readFileSync(path.join(R, from), 'utf8');
  const out = JO.obfuscate(src, { compact: true, identifierNamesGenerator: 'hexadecimal', renameGlobals: false, stringArray: true, stringArrayThreshold: 1, stringArrayEncoding: ['base64'], controlFlowFlattening: false, selfDefending: false, disableConsoleOutput: true }).getObfuscatedCode();
  const tmp = path.join(require('os').tmpdir(), 'kt-obf-check-' + path.basename(to)); fs.writeFileSync(tmp, out); execFileSync(process.execPath, ['--check', tmp]);
  fs.writeFileSync(path.join(R, to), out); console.log(from.padEnd(14), '->', to.padEnd(20), src.length, 'bytes ->', out.length, 'bytes (syntax OK)');
}
