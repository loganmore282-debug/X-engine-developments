'use strict';
process.env.PHONESTORE_REFERRAL_OPTIONAL = '1';   // these tests sign members up without an invitation code
// Each country has its own Group and Customer Service: a signed-in member gets the links of their country (the general ones where the country has none), the login screen the general ones.
//   node test-country-contacts.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cc-')), PORT = 3450 + Math.floor(Math.random() * 90), KEY = 'cc-admin-key-12345678';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
const FX = require('./fx.js');
async function foreign(phone) { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token }; }
(async () => {
  await start();
  try {
    const gen = { telegramGroup: 'https://t.me/general_group', supportTelegram: 'https://t.me/general_service' };
    let r = await J('POST', '/admin/settings/update', { settings: gen }, null, true); eq(r.s, 200, 'the general Group and Customer Service are set');
    const U = await member(), N = await foreign('+2348012345678'), K = await foreign('+254712345678');
    const links = async tok => { const x = (await J('GET', '/public/settings', undefined, tok)).j.settings; return [x.telegramGroup, x.supportTelegram]; };
    eq(await links(U.tok), ['https://t.me/general_group', 'https://t.me/general_service'], 'a Ugandan gets the links from Settings');
    eq(await links(N.tok), ['', ''], 'a Nigerian, whose country has none yet, gets NO link (not Uganda\'s)'); eq(await links(K.tok), ['', ''], 'nor does a Kenyan');
    r = await J('POST', '/admin/countries/save', { contacts: { ng: { group: 'https://t.me/ng_group', service: 'https://wa.me/2348000000000' }, ke: { group: 'https://t.me/ke_group', service: '' } } }, null, true);
    eq([r.s, Object.keys(r.j.contacts).sort()], [200, ['ke', 'ng']], 'the owner gives Nigeria and Kenya their own');
    eq(await links(N.tok), ['https://t.me/ng_group', 'https://wa.me/2348000000000'], 'a Nigerian gets the Nigerian Group and Customer Service');
    eq(await links(K.tok), ['https://t.me/ke_group', ''], 'a Kenyan gets the Kenyan Group, and NO Customer Service (Kenya has none, and Uganda\'s is never borrowed)');
    eq(await links(U.tok), ['https://t.me/general_group', 'https://t.me/general_service'], 'Uganda keeps the links from Settings');
    eq(await links(undefined), ['https://t.me/general_group', 'https://t.me/general_service'], 'someone not signed in (the login screen) gets the general ones');
    r = await J('POST', '/admin/countries/save', { contacts: { ug: { group: 'https://t.me/ug_group', service: 'https://t.me/ug_service' } } }, null, true); eq(r.s, 200, 'Uganda can have its own too');
    eq(await links(U.tok), ['https://t.me/ug_group', 'https://t.me/ug_service'], 'and a Ugandan then gets those');
    eq(await links(N.tok), ['https://t.me/ng_group', 'https://wa.me/2348000000000'], 'saving one country leaves the others alone');
    r = await J('POST', '/admin/countries/save', { contacts: { ng: { group: 'javascript:alert(1)', service: '' } } }, null, true); eq(r.s, 400, 'a link that is not a web address is refused: ' + r.j.message);
    r = await J('POST', '/admin/countries/save', { contacts: { ng: { group: 'https://t.me/' + 'x'.repeat(400), service: '' } } }, null, true); eq(r.s, 400, 'and a very long one');
    const adm = (await J('GET', '/admin/countries', undefined, null, true)).j;
    eq([adm.countries.find(c => c.key === 'ng').group, adm.countries.find(c => c.key === 'ke').service, adm.generalGroup], ['https://t.me/ng_group', '', 'https://t.me/general_group'], 'the admin list shows each country\'s links and the general one');
    ok(!/countryContacts/.test(JSON.stringify((await J('GET', '/public/settings', undefined, N.tok)).j)), 'the table of all countries\' links is never sent to a member');
    r = await J('POST', '/admin/settings/update', { settings: { countryContacts: { ng: { group: 'https://evil.example', service: '' } } } }, null, true);
    eq((await links(N.tok))[0], 'https://t.me/ng_group', 'the general settings route cannot change them');
    r = await J('POST', '/admin/countries/save', { contacts: { ng: { group: '', service: '' } } }, null, true); eq(await links(N.tok), ['', ''], 'clearing a country\'s links leaves it with none (still not Uganda\'s)');
    console.log('PASS: each country has its own Group and Customer Service (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
