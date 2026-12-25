'use strict';
// Profile picture (Choco member app, real built page, API stubbed), both countries: the camera button on My opens Edit profile; choosing a photo
// crops it to a square JPEG and saves it with /account/profile; the new picture shows on Edit profile and on My; a file that is not a picture
// is refused with a message and nothing is sent; Remove photo clears it.
const zlib = require('node:zlib'); const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
function crc32(buf) { let c, crc = ~0; for (let i = 0; i < buf.length; i++) { c = (crc ^ buf[i]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(w, h) { // a w x h picture with a colour gradient, deliberately NOT square
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; raw[o] = x * 255 / w; raw[o + 1] = y * 255 / h; raw[o + 2] = 120; raw[o + 3] = 255; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function run(rk) {
  const env = await kit.start({ region: rk });
  try {
    let saved = '';
    env.routes['/account/profile'] = (q) => { if (q.body && q.body.avatar !== undefined) saved = q.body.avatar; return { status: 'success', avatar: saved, name: '' }; };
    const baseAccount = env.fx.R0['/account']; // the real server returns the saved picture with the account, so the stub does too
    env.routes['/account'] = () => ({ ...baseAccount, account: { ...baseAccount.account, avatar: saved } });
    const p = await env.open({ signed: true, wait: 3000 });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} uiGo('profile', null, { fast: true }); }); await p.waitForTimeout(1500);
    ok(await p.locator('.avatar .cam').count() === 1, rk + ': the camera button is on the profile picture');
    await p.locator('.avatar .cam').click(); await p.waitForTimeout(1500);
    eq(await p.evaluate(() => STATE.page), 'profileedit', rk + ': the camera button opens Edit profile');
    ok(await p.locator('#peFile').count() === 1 && await p.locator('#pePhotoBtn').count() === 1, rk + ': Edit profile has the photo picker');
    ok(await p.locator('#peAv img').count() === 0, rk + ': no picture yet: the placeholder shows');
    // a text file is refused, nothing is sent
    env.posts.length = 0;
    await p.locator('#peFile').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }); await p.waitForTimeout(800);
    eq(env.posts.filter(x => x[0] === '/account/profile').length, 0, rk + ': a file that is not a picture is not sent');
    // a wide picture is saved as a square JPEG
    await p.locator('#peFile').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png(600, 300) }); await p.waitForTimeout(1500);
    const sent = env.posts.filter(x => x[0] === '/account/profile');
    eq(sent.length, 1, rk + ': one save request for one photo');
    ok(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(sent[0][1].avatar) && sent[0][1].avatar.length <= 200000, rk + ': it sends a small JPEG that the server accepts (' + sent[0][1].avatar.length + ' characters)');
    const dim = await p.evaluate(async (src) => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = src; }), sent[0][1].avatar);
    eq(dim, [256, 256], rk + ': the picture was cropped to a 256 x 256 square');
    ok(await p.locator('#peAv img').count() === 1, rk + ': the new picture shows at once on Edit profile');
    ok(await p.locator('#peRemoveBtn').isVisible(), rk + ': Remove photo is offered');
    eq(await p.evaluate(() => STATE.account.avatar === document.querySelector('#peAv img').getAttribute('src')), true, rk + ': the account holds the same picture');
    // it shows on My
    await p.evaluate(() => uiGo('profile', null, { fast: true })); await p.waitForTimeout(1200);
    ok(await p.locator('.p-head .avatar img').count() === 1, rk + ': the new picture shows on the My page');
    // remove it
    await p.locator('.avatar .cam').click(); await p.waitForTimeout(1200); env.posts.length = 0;
    await p.locator('#peRemoveBtn').click(); await p.waitForTimeout(900);
    eq(env.posts.filter(x => x[0] === '/account/profile').map(x => x[1].avatar), [''], rk + ': Remove photo sends an empty picture');
    ok(await p.locator('#peAv img').count() === 0 && !(await p.locator('#peRemoveBtn').isVisible()), rk + ': the placeholder is back and Remove photo is hidden');
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors');
  } finally { await env.close(); }
}
(async () => { await run('ug'); await run('ci'); console.log('PASS: profile picture (choose, crop, save, show, remove), both countries (' + n + ' checks)'); })().catch(e => { console.error(e); process.exit(1); });
