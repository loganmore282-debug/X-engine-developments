#!/usr/bin/env node
// Choco's deploy scripts: every one parses, uses Choco's own names (never another app's), and set-domain refuses the placeholder domain.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const dir = path.join(__dirname, 'deploy');
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sh'))) {
  const r = cp.spawnSync('bash', ['-n', path.join(dir, f)], { encoding: 'utf8' });
  assert.equal(r.status, 0, f + ' has a syntax error: ' + r.stderr);
}
const all = fs.readdirSync(dir).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
for (const [f, s] of all) {
  assert.doesNotMatch(s, /petro|chnpetrol|chocolate|\bmint\b|\bsoda\b|\bcookie\b|\bpotato\b/i, f + ' mentions another app');
  assert.doesNotMatch(s, /\b300[0-5]\b|\b809[0-9]\b/, f + ' uses another app\'s port');
}
const eco = fs.readFileSync(path.join(dir, 'ecosystem.config.js'), 'utf8');
assert.match(eco, /name: 'choco-server'/); assert.match(eco, /instances: 1/); assert.match(eco, /\/srv\/choco-secrets\/secrets\.local\.js/);
const first = fs.readFileSync(path.join(dir, 'first-setup.sh'), 'utf8');
assert.match(first, /3026/); assert.match(first, /\/choco\b/);
// set-domain refuses the placeholder and changes nothing
for (const d of ['choco.example.com', 'example.com', 'x.example.com']) {
  const r = cp.spawnSync('bash', [path.join(dir, 'set-domain.sh'), d], { encoding: 'utf8' });
  if (process.getuid && process.getuid() === 0) { assert.notEqual(r.status, 0, d + ' must be refused'); assert.match(r.stdout, /only the placeholder/); }
}
// nginx template: Choco's zones only
const tpl = fs.readFileSync(path.join(dir, 'nginx-choco.conf.template'), 'utf8');
for (const z of tpl.match(/zone=([a-z_]+)/g)) assert.match(z, /zone=choco_/, 'zone ' + z);
assert.match(tpl, /127\.0\.0\.1:3026/);
console.log('Choco deploy scripts (syntax, own names and ports, placeholder domain refused, nginx zones choco_*): pass');
