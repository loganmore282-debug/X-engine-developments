'use strict';
// A new Ship install starts its OWN empty database on the VPS (deploy/init-fresh-db.js, run by first-setup.sh). It must only ever do that
// into an empty folder: never over records, never when backups say a database was lost.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const ok = (c, m) => { assert.ok(c, m); console.log('PASS ' + m); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-fresh-'));
const run = (d, b) => spawnSync('node', [path.join(__dirname, 'deploy', 'init-fresh-db.js')], { env: Object.assign({}, process.env, { SHIP_DATA_DIR: d, SHIP_BACKUP_DIR: b }), encoding: 'utf8' });
const d1 = path.join(root, 'd1'), b1 = path.join(root, 'b1');
let r = run(d1, b1);
ok(r.status === 0 && /new empty database created/.test(r.stdout), 'an empty folder gets a new local database');
ok(JSON.parse(fs.readFileSync(path.join(d1, 'ENGINE.json'), 'utf8')).engine === 'local', 'the marker says local');
r = run(d1, b1); ok(r.status === 0 && /already there/.test(r.stdout), 'running it again changes nothing');
const d2 = path.join(root, 'd2'); fs.mkdirSync(d2); fs.writeFileSync(path.join(d2, 'users.jsonl'), '{"a":1}\n');
r = run(d2, path.join(root, 'b2')); ok(r.status === 1 && !fs.existsSync(path.join(d2, 'ENGINE.json')), 'a folder that holds records is refused and left alone');
const d3 = path.join(root, 'd3'), b3 = path.join(root, 'b3'); fs.mkdirSync(b3, { recursive: true }); fs.writeFileSync(path.join(b3, 'ship-2026-01-01.jsonl.gz'), 'x');
r = run(d3, b3); ok(r.status === 1 && /lost database/.test(r.stderr) && !fs.existsSync(path.join(d3, 'ENGINE.json')), 'an empty folder with backups beside it is treated as a lost database and refused');
fs.rmSync(root, { recursive: true, force: true });
console.log('PASS: Ship fresh database');
