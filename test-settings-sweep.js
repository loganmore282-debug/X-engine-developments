'use strict';
// EVERY ADMIN SETTING on the real server: change each one (a switch flips, a number moves by one, a text gets a word added), then read it back at once from the admin's own list AND from what members get
// (/public/settings) - no waiting, no cache: the new value is there the moment the save answers. A value the server refuses (a time like 18:00, a percentage between 0 and 100, a list of fonts...) must be
// refused WITH a reason, never silently dropped; the few settings that have their own page (Tap Duel, spin wheel) are ignored on this route on purpose and the stored value must not move.
//   node test-settings-sweep.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-sw-')), API = 7300 + Math.floor(Math.random() * 50), KEY = 'sw-admin-key-1234567890', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'production', TAPDUEL_REFERRAL_OPTIONAL: '1', TAPDUEL_HUMAN_CHECK: '0' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const OWN_PAGE = /^(wheel|tapDuel|teamBonuses|bonusIdByTarget|autoApproveEnabledAt)/;   // saved from their own pages, ignored on this route by design
(async () => {
  for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(150); }
  const adm = async () => (await J('GET', '/admin/settings', null, true)).j.settings, pub = async () => (await J('GET', '/public/settings')).j.settings || {};
  const s0 = await adm(); let saved = 0, refused = 0, ignored = 0, inPublic = 0; const wrong = [], silent = [];
  for (const [k, v] of Object.entries(s0)) {
    let nv; if (typeof v === 'boolean') nv = !v; else if (typeof v === 'number') nv = v + 1; else if (typeof v === 'string' && v && !/^https?:|@|\./.test(v)) nv = v + ' x'; else continue;
    const r = await J('POST', '/admin/settings/update', { settings: { [k]: nv } }, true);
    if (r.s === 400) { if (!(r.j && r.j.message)) silent.push(k + ' (refused with no reason)'); refused++; continue; }
    if (r.s !== 200) { wrong.push(k + ' answered ' + r.s); continue; }
    const a = (await adm())[k], p = await pub();
    if (OWN_PAGE.test(k)) { if (JSON.stringify(a) !== JSON.stringify(v)) wrong.push(k + ' moved although it has its own page'); ignored++; continue; }
    if (JSON.stringify(a) !== JSON.stringify(nv)) { wrong.push(k + ' not in the admin list after saving: ' + JSON.stringify(a)); continue; }
    saved++; if (k in p) { inPublic++; if (JSON.stringify(p[k]) !== JSON.stringify(nv)) wrong.push(k + ' not what members get: ' + JSON.stringify(p[k])); }
  }
  assert.deepStrictEqual(wrong, [], 'settings that did not take effect at once'); assert.deepStrictEqual(silent, [], 'refused without a reason');
  assert.ok(saved >= 30, 'a real number of settings were tried (' + saved + ')'); assert.ok(inPublic >= 15, 'and many of them are visible to members (' + inPublic + ')');
  // a save is seen by the next member request at once (no 60-second wait)
  await J('POST', '/admin/settings/update', { settings: { brandName: 'First' } }, true); const t0 = Date.now(); await J('POST', '/admin/settings/update', { settings: { brandName: 'Second' } }, true);
  assert.strictEqual((await pub()).brandName, 'Second', 'the new app name is what members get straight away'); assert.ok(Date.now() - t0 < 3000);
  console.log('PASS: every setting (' + saved + ' saved and read back, ' + inPublic + ' of them seen by members, ' + refused + ' refused with a reason, ' + ignored + ' kept on their own pages)'); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-800)); child.kill('SIGKILL'); process.exit(1); });
