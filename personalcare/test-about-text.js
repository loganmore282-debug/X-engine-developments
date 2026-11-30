'use strict';
// About us: the words the owner saves in Admin -> Settings reach the member's app, and the page asks the server for a FRESH copy when it opens (the settings held in
// memory can be older than what was just saved, which showed "Nothing has been written here yet" until the app was restarted).
const fs = require('node:fs'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process');
const KEY = 'abouttext-admin-key-1234567890';
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const app = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const f = app.slice(app.indexOf('window.openAboutText = function(){'), app.indexOf('// "+256 742 730 382"'));
ok(/api\('\/public\/settings'\)/.test(f) && /STATE\.settings = Object\.assign\(\{\}, STATE\.settings \|\| \{\}, r\.settings\)/.test(f), 'opening About us fetches a fresh copy of the settings and paints again');
ok(/openSheet\('About us'/.test(f) && /Nothing has been written here yet\./.test(f), 'the page opens at once and says so plainly when nothing is written');
const rp = app.slice(app.indexOf('window.openRulesPage = function(){'), app.indexOf('window.openAboutText = function(){'));
ok(/id="rulesAboutText"/.test(rp) && /String\(\(STATE\.settings \|\| \{\}\)\.aboutText/.test(rp) && /api\('\/public\/settings'\)/.test(rp), 'the Rules page shows the About us words right under the picture, from a fresh copy of the settings');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-about-')), PORT = 5200 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'test' }), stdio: 'ignore' });
  const url = p => `http://127.0.0.1:${PORT}${p}`, sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(url('/health'))).ok) break; } catch (_) {} await sleep(250); }
    const J = async (m, p, body, adm) => { const r = await fetch(url(p), { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}), body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
    eq((await J('GET', '/public/settings')).j.settings.aboutText, '', 'nothing written: the setting is empty');
    const text = ('PersonalCare is a company & more. "Quotes" <b>bold</b> it\'s 100% real\n\nSecond paragraph. ').repeat(40);
    eq((await J('POST', '/admin/settings/update', { settings: { aboutText: text } }, true)).s, 200, 'the owner saves a long About us text');
    eq((await J('GET', '/public/settings')).j.settings.aboutText, text, 'the app receives it whole, as written');
  } finally { child.kill(); }
  console.log(`PASS: About us text (${checks} checks)`);
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
