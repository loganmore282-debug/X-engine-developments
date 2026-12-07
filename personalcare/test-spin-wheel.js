'use strict';
// SPIN WHEEL on the real server (own database, child process): the owner saves ten sections (checked whole), spins are earned by an invited member's first purchase (once)
// and given by the owner (there is no Locking category any more, so a purchase itself earns nothing), a spin pays exactly the section it lands on, five taps at once spend one spin, a spin with no ticket is
// refused, the chances stay private, only the owner can save.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wheel-')), PORT = 5000 + Math.floor(Math.random() * 90), KEY = 'wheel-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined || m === 'GET' ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(ref) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: ref || '' }, su.j.token); ok(reg.s === 200, 'registration', reg);
  const a = (await J('GET', '/account', undefined, su.j.token)).j.account; return { tok: su.j.token, uid: su.j.uid, code: a.referralCode };
}
const wallet = async tok => (await J('GET', '/account', undefined, tok)).j.account.walletBalance;
const slices = (rewards, weights) => rewards.map((reward, i) => ({ reward, weight: weights ? weights[i] : 1 }));
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const A = await member(''), B = await member(A.code), X = await member('');
  // before anything is switched on
  let r = await J('GET', '/wheel/status', undefined, A.tok); eq([r.s, r.j.enabled, r.j.spins], [200, false, 0], 'the wheel is off until the owner switches it on');
  eq((await J('POST', '/wheel/spin', {}, A.tok)).s, 400, 'a spin is refused while it is off'); eq((await J('GET', '/wheel/status')).s, 401, 'the status needs a login');
  // the owner's settings are checked whole, and only the owner can save
  const good = { enabled: true, slices: slices([500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000], [18, 16, 10, 22, 5, 12, 2, 10, 4, 1]), perInvite: 1, perDay: 0 };
  for (const bad of [{ ...good, slices: good.slices.slice(0, 9) }, { ...good, slices: slices([1, 2, 3, 4, 5, 6, 7, 8, 9, -1]) }, { ...good, slices: slices([1, 2, 3, 4, 5, 6, 7, 8, 9, 1.5]) }, { ...good, slices: slices([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }, { ...good, slices: slices([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 1, 1, 1, 1, 1, 1, 1, 1, -2]) }, { ...good, slices: slices(['x', 2, 3, 4, 5, 6, 7, 8, 9, 10]) }, { ...good, perInvite: 99 }, { ...good, perInvite: 1.5 }, { enabled: true }]) {
    r = await J('POST', '/admin/wheel/save', bad, null, true); ok(r.s === 400, 'refused: ' + JSON.stringify(bad).slice(0, 70), r.s);
  }
  eq((await J('POST', '/admin/wheel/save', good, A.tok)).s, 401, 'a member cannot save the wheel');
  r = await J('POST', '/admin/settings/update', { settings: { wheelEnabled: true, wheelSlices: [] } }, null, true);
  eq((await J('GET', '/admin/wheel', undefined, null, true)).j.enabled, false, 'the general settings route cannot switch it on around the checks');
  r = await J('POST', '/admin/wheel/save', good, null, true); eq(r.s, 200, 'the owner saves a wheel'); eq((await J('GET', '/admin/wheel', undefined, null, true)).j.slices.map(x => x.reward), good.slices.map(x => x.reward), 'and reads it back');
  r = await J('GET', '/wheel/status', undefined, A.tok); eq([r.j.enabled, r.j.spins, r.j.slices], [true, 0, good.slices.map(x => x.reward)], 'members see the ten prizes');
  ok(!/weight|chance/i.test(JSON.stringify(r.j)), 'but not the chances');
  ok(!/wheelSlices|wheelEnabled/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not carry the wheel');
  r = await J('POST', '/wheel/spin', {}, A.tok); eq([r.s, r.j.code], [400, 'NO_SPINS'], 'no spin, no prize');
  // spins are earned: an invited member's first purchase
  const pubs = (await J('GET', '/public/products')).j.products.filter(p => p.price > 0).sort((a, b) => a.price - b.price);
  const plain = pubs[1];
  r = await J('POST', '/admin/products/save', { products: pubs.slice(0, 3).map((p, i) => Object.assign({}, p, i === 0 ? { category: 'wage' } : {})) }, null, true); ok(r.s === 200, 'a product saved as Locking is accepted but saved as a normal one', r);
  eq((await J('GET', '/public/products')).j.products.filter(p => p.category === 'wage').length, 0, 'no product is Locking');
  for (const m of [A, B, X]) await J('POST', '/admin/deposit', { userId: m.uid, amount: 200000, note: 'wheel test' }, null, true);
  r = await J('POST', '/invest/create', { tierKey: plain.key }, A.tok); ok(r.s === 200, 'A buys an ordinary product', r); await sleep(300);
  eq((await J('GET', '/wheel/status', undefined, A.tok)).j.spins, 0, 'an ordinary product earns no spin');
  r = await J('POST', '/invest/create', { tierKey: plain.key }, B.tok); ok(r.s === 200, 'B (invited by A) makes a first purchase', r); await sleep(500);
  eq((await J('GET', '/wheel/status', undefined, A.tok)).j.spins, 1, "the invited member's first purchase earns A a spin");
  eq((await J('GET', '/wheel/status', undefined, B.tok)).j.spins, 0, 'and earns B nothing');
  r = await J('POST', '/invest/create', { tierKey: plain.key }, B.tok); ok(r.s === 200, 'B buys again', r); await sleep(400);
  eq((await J('GET', '/wheel/status', undefined, A.tok)).j.spins, 1, "a second purchase by B does not earn A another spin");
  r = await J('POST', '/admin/user/grant-spins', { userId: A.uid, count: 1, requestId: 'req-wheelA0001' }, null, true); eq(r.s, 200, 'the owner gives A one more spin');
  r = await J('POST', '/invest/create', { tierKey: plain.key }, X.tok); await sleep(300); eq((await J('GET', '/wheel/status', undefined, X.tok)).j.spins, 0, 'a member nobody invited earns no one anything');
  // a spin pays exactly what it shows; five taps at once spend one spin
  await J('POST', '/admin/wheel/save', { ...good, slices: slices([0, 0, 0, 0, 7777, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0, 0, 0, 0, 0]) }, null, true);
  const before = await wallet(A.tok);
  const taps = await Promise.all([1, 2, 3, 4, 5].map(() => J('POST', '/wheel/spin', {}, A.tok)));
  const wins = taps.filter(t => t.s === 200); eq(wins.length, 2, 'five taps at once with two spins: exactly two spins are used');
  ok(wins.every(w => w.j.index === 4 && w.j.reward === 7777), 'each lands on the only section with a chance, and pays what it shows', wins.map(w => w.j));
  eq((await wallet(A.tok)) - before, 2 * 7777, 'the wallet got exactly two prizes'); eq((await J('GET', '/wheel/status', undefined, A.tok)).j.spins, 0, 'no spins left');
  r = await J('POST', '/wheel/spin', {}, A.tok); eq([r.s, r.j.code], [400, 'NO_SPINS'], 'a spin with none left is refused');
  const hist = (await J('GET', '/transactions', undefined, A.tok)).j.transactions.filter(t => /Lucky Wheel/.test(t.description)); eq(hist.length, 2, 'two history rows, one per prize');
  // chances: over many spins a section with chance 0 never wins and the shares are about right
  await J('POST', '/admin/wheel/save', { ...good, slices: slices([100, 200, 0, 0, 0, 0, 0, 0, 0, 0], [3, 1, 0, 0, 0, 0, 0, 0, 0, 0]) }, null, true);
  r = await J('POST', '/admin/user/grant-spins', { userId: A.uid, count: 20, requestId: 'req-wheelA0002' }, null, true); eq(r.s, 200, 'the owner gives A twenty spins');
  eq((await J('GET', '/wheel/status', undefined, A.tok)).j.spins, 20, 'twenty spins');
  const res = []; for (let i = 0; i < 20; i++) res.push((await J('POST', '/wheel/spin', {}, A.tok)).j.reward);
  ok(res.every(x => x === 100 || x === 200), 'only sections with a chance ever win', res); ok(res.filter(x => x === 100).length >= 5, 'the more likely section wins most of the time', res);
  // the owner gives spins to ONE member, and can take unused ones back
  r = await J('POST', '/admin/user/grant-spins', { userId: X.uid, count: 3, requestId: 'req-aaaaaaaa1' }, X.tok); eq(r.s, 401, 'a member cannot give spins');
  for (const bad of [{ userId: X.uid, count: 0, requestId: 'req-aaaaaaaa2' }, { userId: X.uid, count: 101, requestId: 'req-aaaaaaaa2' }, { userId: X.uid, count: 1.5, requestId: 'req-aaaaaaaa2' }, { userId: X.uid, count: 2 }, { userId: 'nobody', count: 2, requestId: 'req-aaaaaaaa2' }, { count: 2, requestId: 'req-aaaaaaaa2' }]) {
    r = await J('POST', '/admin/user/grant-spins', bad, null, true); ok(r.s >= 400, 'refused: ' + JSON.stringify(bad), r.s);
  }
  await J('POST', '/admin/wheel/save', { ...good, slices: slices([0, 0, 0, 0, 4242, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0, 0, 0, 0, 0]) }, null, true);
  r = await J('POST', '/admin/user/grant-spins', { userId: X.uid, count: 3, requestId: 'req-aaaaaaaa3' }, null, true); eq([r.s, r.j.spins], [200, 3], 'the owner gives X three spins');
  r = await J('POST', '/admin/user/grant-spins', { userId: X.uid, count: 3, requestId: 'req-aaaaaaaa3' }, null, true); eq([r.s, r.j.spins], [200, 3], 'the same request again gives nothing more (a retry after a lost reply)');
  eq((await J('GET', '/wheel/status', undefined, X.tok)).j.spins, 3, 'X sees three spins');
  const det = await J('POST', '/admin/user/detail', { userId: X.uid }, null, true); eq(det.j.wheelSpins, 3, "the member's panel shows how many spins they have");
  r = await J('POST', '/admin/user/remove-spins', { userId: X.uid, count: 1 }, null, true); eq([r.s, r.j.removed, r.j.spins], [200, 1, 2], 'one unused spin is taken back'); eq((await J('POST', '/admin/user/remove-spins', { userId: X.uid, count: 1 }, X.tok)).s, 401, 'a member cannot take spins back');
  const xb = await wallet(X.tok); r = await J('POST', '/wheel/spin', {}, X.tok); eq([r.s, r.j.reward], [200, 4242], 'X spins a given spin like any other'); eq((await wallet(X.tok)) - xb, 4242, 'and is paid');
  r = await J('POST', '/admin/user/remove-spins', { userId: X.uid, count: 50 }, null, true); eq([r.j.removed, r.j.spins], [1, 0], 'taking back more than they have only takes what is left');
  // the wheel can be switched off again
  await J('POST', '/admin/wheel/save', { ...good, enabled: false }, null, true); eq((await J('POST', '/wheel/spin', {}, A.tok)).s, 400, 'switched off: no spin');
  // the app and the admin
  const mod = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), adm = fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8'), css = fs.readFileSync(path.join(__dirname, 'user-src/index.html'), 'utf8'), srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  ok(/id = 'wheelFab'/.test(mod) && /STATE\.page === 'home'/.test(mod.slice(mod.indexOf('function wheelFabSync'), mod.indexOf('async function loadWheelStatus'))), 'the wheel icon is shown on Home only');
  ok(/\.wh-fab\{position:fixed;right:\d+px;bottom:calc\(var\(--nav-h\) \+ \d+px\)/.test(css) && /\.wh-fab-disc\{[^}]*animation:whSpin/.test(css), 'it floats at the bottom right above the bar and turns');
  ok(/wheelHubImg\(\)[^;]*STATE\.profileLogo/.test(mod) && /class="wh-hub"><img[^>]*wheelHubImg\(\)/.test(mod), "the middle of the wheel shows the owner's profile picture");
  ok(/ckHero\(STATE\.spinHero, 'ck-hero-spin'\)/.test(mod) && /STATE\.spinHero = /.test(mod) && /'spinhero'/.test(srv.slice(srv.indexOf('const PERSONALCARE_IMAGE_SLOTS'), srv.indexOf('const _personalcareImageCache'))), 'the page starts with the banner uploaded in the admin');
  ok(/id="spinHeroFile"/.test(adm) && /wirePersonalCareImageSlot\('spinhero'/.test(adm), 'the admin can upload and remove that banner');
  ok(/id="saveWheel"/.test(adm) && /\/admin\/wheel\/save/.test(adm) && /wh-reward/.test(adm) && /wh-weight/.test(adm), 'the admin edits the ten prizes and chances');
  ok(/post\('\/wheel\/spin'/.test(mod) && /transitionend/.test(mod), 'a tap asks the server, then the wheel turns to the section the server chose');
  ok(/class="wh-rules-btn"[^>]*onclick="openWheelRules\(\)"[\s\S]*?<svg[\s\S]*?<span>Rules<\/span>/.test(mod) && /\.wh-rules-btn\{position:absolute;right:\d+px;top:\d+px/.test(css), 'a Rules button with an SVG icon sits at the top right of the wheel card');
  ok(/function wheelPrompt\(/.test(mod) && /\.ck-prompt \.wh-p-amt\{[^}]*color:#1a80e6/.test(css) && /\.wh-btn\{[^}]*background:#1a80e6/.test(css) && /\.wh-count\{[^}]*color:#888/.test(css), "the Rules and result dialogs are the app's Prompt card, with its text colours (black title, grey words, blue actions)");
  ok(!/Spin wheel|Turntable/.test(mod.slice(mod.indexOf('var _wheelAt'), mod.indexOf('// ── BONUS (Home)'))) && !/Spin wheel/.test(adm.replace(/Spin wheel[^\n]*i18n/g, '')), 'the feature is called Lucky Wheel everywhere a member or the owner reads it');
  ok(!/class="wh-earn"/.test(mod) && /window\.openWheelRules = /.test(mod) && /How to get spins/.test(mod.slice(mod.indexOf('window.openWheelRules')) ), 'how to get spins moved into the Rules dialog, off the page');
  ok(/const flip = c > 180/.test(mod), 'prizes on the left half are turned so none is upside down');
  ok(/ptr\.animate\(/.test(mod) && /requestAnimationFrame\(watch\)/.test(mod), 'the pointer is knocked by each section edge as it passes');
  ok(/id="spinsGiveBtn"/.test(adm) && /\/admin\/user\/grant-spins/.test(adm) && /\/admin\/user\/remove-spins/.test(adm), "the owner can give or take back spins in one member's panel");
  const open = mod.slice(mod.indexOf('window.openWheelSheet = async function'), mod.indexOf("  _wheelAngle = 0;\n  openSheet('Spin wheel'"));
  ok(/else loadWheelStatus\(\)\.catch/.test(open) && !/^  const w = await loadWheelStatus\(\);/m.test(open), 'the page opens at once from what the icon knows; the numbers refresh underneath');
  ok(/api\('\/wheel\/status', \{ quiet: true \}\)/.test(mod) && /opts\.quiet \|\|/.test(mod), 'that refresh never raises the dark loading box');
  ok(/k\.classList\.contains\('wh-wrap'\)/.test(mod) && /\.wh-wrap \.wh-disc\{animation:whDiscIn/.test(css), 'the page rises like the others and the wheel turns in');
  { const rad = sel => { const m = new RegExp('\\n' + sel.replace(/[.]/g, '\\.') + '\\{[^}]*?border-radius:(\\d+)px').exec(css); return m ? +m[1] : null; };
    ok(['.wh-btn', '.wh-rules-btn', '.bn-claim', '.bn-share'].every(c => rad(c) !== null && rad(c) <= 12), 'the buttons are rectangles with small corners like the rest of the app, not round pills'); }
  console.log(`PASS: spin wheel (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-2000)); child.kill('SIGKILL'); process.exit(1); });
