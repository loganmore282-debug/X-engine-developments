'use strict';
// The Delete database box in the REAL admin panel (jsdom): shown to the owner on Settings, opens a window with the numbers, the Delete button stays off until
// the key is typed and the words match, and it sends exactly what was chosen.
const fs = require('node:fs'), assert = require('node:assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const html = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
const errors = [], posted = [];
const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
const dom = new JSDOM(html, { url: 'https://smartai-platform.com/admin/', runScripts: 'dangerously', virtualConsole: vc, pretendToBeVisual: true, beforeParse(w) {
  w.fetch = async (url, o) => {
    const u = String(url); let b = { status: 'success' };
    if (/\/admin\/check-key|\/admin\/login/.test(u)) b = { status: 'success', token: 't', username: 'owner', role: 'owner' };
    else if (/\/admin\/settings$/.test(u)) b = { status: 'success', settings: {} };
    else if (/\/admin\/database\/preview/.test(u)) b = { status: 'success', phrase: 'DELETE DATABASE', needsCode: true, collections: [{ name: 'users', group: 'members', count: 12 }, { name: 'transactions', group: 'members', count: 40 }, { name: 'settings', group: 'setup', count: 1 }, { name: 'meta', group: 'system', count: 6 }] };
    else if (/\/admin\/database\/delete/.test(u)) { posted.push(JSON.parse(o.body)); b = { status: 'success', backupDir: '/srv/smartai-backups/T', deleted: { users: 12, transactions: 40 }, restarting: true }; }
    else if (/\/admin\/(products|users|stats)/.test(u)) b = { status: 'success', products: [], users: [], stats: {} };
    return { status: 200, ok: true, json: async () => b, text: async () => JSON.stringify(b) };
  };
  w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} }); w.Notification = { permission: 'denied' };
} });
const w = dom.window, d = w.document, $ = id => d.getElementById(id), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await wait(300); $('keyInput').value = 'k'; $('loginBtn').click(); await wait(300);
  d.querySelector('[data-tab="settings"]').click(); await wait(500);
  ok($('dbWipeOpen'), 'the owner sees Delete database on Settings'); ok(/Delete database/.test($('content').textContent), 'with its own heading');
  $('dbWipeOpen').click(); await wait(300);
  ok($('dwGo') && $('dwGo').disabled, 'the Delete button is off at first');
  ok(/52 records/.test($('modalRoot').textContent) && /users \(12\)/.test($('modalRoot').textContent), 'the numbers are shown (members: 12 + 40)');
  ok($('dwMembers').checked && !$('dwSetup').checked, 'members ticked, setup not');
  ok($('dwCode'), 'the code box shows when the server asks for it');
  $('dwPhrase').value = 'delete database'; $('dwPhrase').dispatchEvent(new w.Event('input')); ok($('dwGo').disabled, 'small letters do not unlock it');
  $('dwPhrase').value = 'DELETE DATABASE'; $('dwPhrase').dispatchEvent(new w.Event('input')); ok($('dwGo').disabled, 'the words alone do not unlock it: the key is empty');
  $('dwKey').value = 'KEY'; $('dwKey').dispatchEvent(new w.Event('input')); ok(!$('dwGo').disabled, 'key + words unlock it');
  $('dwCode').value = '123456'; $('dwGo').click(); await wait(300);
  ok(posted.length === 1 && posted[0].key === 'KEY' && posted[0].phrase === 'DELETE DATABASE' && posted[0].totp === '123456' && JSON.stringify(posted[0].groups) === '["members"]', 'it sends the key, the code, the words and only what was ticked: ' + JSON.stringify(posted));
  ok(/Deleted 52 records/.test($('modalRoot').textContent) && /smartai-backups/.test($('modalRoot').textContent), 'it shows how many were deleted and where the backup is');
  ok(errors.length === 0, 'no script errors: ' + errors.join('|'));
  console.log('test-db-wipe-ui: ' + n + ' checks passed'); w.close();
})().catch(e => { console.error(e); process.exit(1); });
