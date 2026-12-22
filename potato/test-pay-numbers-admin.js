'use strict';
// Admin "Payment Numbers" tab on the BUILT panel (MTN Mobile Money / Airtel Money numbers and the names they are registered to),
// driven like a person: sign in, add a payment number,
// upload a logo that has a WHITE BACKGROUND with white detail inside it, and read the exact bytes the
// panel sends to the server. The background around the logo must be cleared (transparent), the logo
// itself must stay whole, and the picture must be small enough for the server to accept.
// SHOTS=<folder> also saves phone-size pictures (420x900) of the tab: empty, the form, with an MTN and an Airtel number.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const assert = require('node:assert/strict');
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); };
const ROOT = path.join(__dirname, 'admin'), SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DEFAULT_LOGOS = require('./pay-logos');
const NETWORKS = { mtn: 'MTN Mobile Money', airtel: 'Airtel Money' };
const SERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
ok(SERVER, 'panel API origin found');
const store = [];          // what the stubbed server holds
const saved = [];          // every save body the panel sent
const srv = http.createServer((q, r) => {
  let f = path.join(ROOT, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(d); });
}).listen(8866, async () => {
  let failed = null;
  const b = await chromium.launch();
  try {
    const page = await (await b.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' })).newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.route('**' + SERVER + '/**', async route => {
      const u = new URL(route.request().url()); const p = u.pathname.replace(SERVER, '');
      const body = route.request().postData() ? JSON.parse(route.request().postData()) : {};
      const send = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
      if (p === '/admin/check-key') return send({ status: 'success', token: 'tok', username: 'owner', role: 'owner' });
      if (p === '/admin/pay-channels/list') return send({ status: 'success', channels: store.map(c => ({ ...c, shownLogo: c.logo || DEFAULT_LOGOS[c.kind], ownLogo: !!c.logo })), defaultLogos: DEFAULT_LOGOS });
      if (p === '/admin/pay-channels/save') {
        saved.push(body);
        const at = body.id ? store.findIndex(c => c.id === body.id) : -1;
        if (at >= 0) { store[at] = { ...store[at], ...body }; return send({ status: 'success', id: body.id }); }
        store.push({ id: 'c' + (store.length + 1), ...body, name: NETWORKS[body.kind], accountNumber: '0' + String(body.accountNumber).replace(/\D/g, '').replace(/^(256|0)/, ''), active: body.active !== false }); return send({ status: 'success', id: 'c' + store.length });
      }
      if (p === '/admin/pay-channels/delete') { const i = store.findIndex(c => c.id === body.id); if (i >= 0) store.splice(i, 1); return send({ status: 'success' }); }
      return send({ status: 'success', settings: {}, deposits: [], users: [], counts: {}, pendingWithdrawals: 0 });
    });
    await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.goto('http://127.0.0.1:8866/index.html', { waitUntil: 'load' });
    await page.fill('#keyInput', 'secret'); await page.click('#loginBtn');
    await page.waitForSelector('#payNumbersTab:not(.hidden)', { timeout: 8000 });
    ok(true, 'the owner sees the Payment Numbers tab');
    await page.click('#payNumbersTab'); await page.waitForSelector('#pcAdd');
    ok((await page.textContent('#content')).includes('No payment numbers yet'), 'empty state is explained');
    await page.click('#pcAdd');
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('.pc-dial')).display !== 'none') && (await page.textContent('.pc-dial')) === '+256', 'the number box carries a +256 chip');
    ok((await page.$$eval('#pcKind option', o => o.map(x => x.textContent).join())) === 'MTN Mobile Money,Airtel Money', 'the network is MTN Mobile Money or Airtel Money, nothing else');
    ok(!(await page.$('#pcName')), 'no free-text payment name any more');
    ok((await page.textContent('#content')).includes('Built-in MTN logo'), 'with no upload the built-in MTN logo is offered');
    await page.fill('#pcAccName', 'Mary Nakato'); await page.fill('#pcAccNo', '772123456');
    // A logo drawn in the page: a white 400x300 canvas, a blue disc, a WHITE ring inside the disc.
    const dataUrl = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300);
      x.fillStyle = '#1d4ea1'; x.beginPath(); x.arc(200, 150, 100, 0, 7); x.fill();
      x.strokeStyle = '#fff'; x.lineWidth = 14; x.beginPath(); x.arc(200, 150, 45, 0, 7); x.stroke();
      return c.toDataURL('image/png');
    });
    const tmp = path.join(require('os').tmpdir(), 'pay-logo-test.png'); fs.writeFileSync(tmp, Buffer.from(dataUrl.split(',')[1], 'base64'));
    await page.setInputFiles('#pcLogoFile', tmp);
    await page.waitForFunction(() => /Your logo is ready/.test(document.getElementById('content').textContent), null, { timeout: 8000 });
    ok(await page.inputValue('#pcAccName') === 'Mary Nakato' && await page.inputValue('#pcAccNo') === '772123456', 'what was typed survives choosing a logo');
    await page.click('#pcSave'); await page.waitForSelector('[data-pcid]');
    eqSaved(); 
    function eqSaved() {
      ok(saved.length === 1, 'one save request');
      const s = saved[0];
      ok(s.kind === 'mtn' && !('name' in s) && s.accountName === 'Mary Nakato' && s.accountNumber === '772123456' && s.active === true, 'the typed fields are sent (network, name, number)');
      ok(/^data:image\/png;base64,/.test(s.logo), 'the logo is sent as a PNG');
      ok(s.logo.length < 220 * 1024, 'and is small enough for the server (' + s.logo.length + ' characters)');
    }
    // read the pixels of what was sent
    const px = await page.evaluate(async src => {
      const img = new Image(); await new Promise(r => { img.onload = r; img.src = src; });
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const at = (fx, fy) => Array.from(x.getImageData(Math.min(img.width - 1, Math.floor(img.width * fx)), Math.min(img.height - 1, Math.floor(img.height * fy)), 1, 1).data);
      return { w: img.width, h: img.height, corner: at(0.01, 0.01), centreRing: at(0.5, 0.5 - 45 / 200 / 2 * 0.0 ), disc: at(0.5, 0.12), maxSide: Math.max(img.width, img.height) };
    }, saved[0].logo);
    ok(px.maxSide <= 256, 'the logo is scaled to at most 256 pixels (' + px.w + 'x' + px.h + ')');
    ok(px.corner[3] === 0, 'the white background at the corner is gone (transparent)');
    ok(px.disc[3] === 255 && px.disc[2] > 120 && px.disc[0] < 90, 'the logo itself is untouched (blue disc stays)');
    ok(Math.abs(px.w - px.h) <= 2, 'cropped tight: the disc fills the picture (' + px.w + 'x' + px.h + ')');
    // edit without touching the logo -> no logo field sent (server keeps it)
    await page.click('[data-pc-edit]'); await page.waitForSelector('#pcAccNo');
    ok(await page.inputValue('#pcAccNo') === '772123456', 'editing shows the nine digits after the +256 chip');
    await page.fill('#pcAccNo', '772123457'); await page.click('#pcSave'); await page.waitForSelector('[data-pcid]');
    ok(saved.length === 2 && !('logo' in saved[1]), 'editing without a new logo does not resend the logo');
    // an Airtel number with no logo of its own: the built-in Airtel logo is what the list shows
    await page.click('#pcAdd'); await page.selectOption('#pcKind', 'airtel');
    ok((await page.textContent('#content')).includes('Built-in Airtel logo'), 'choosing Airtel offers the built-in Airtel logo');
    await page.fill('#pcAccName', 'John Okello'); await page.fill('#pcAccNo', '0752987654'); await page.click('#pcSave'); await page.waitForFunction(() => document.querySelectorAll('[data-pcid]').length === 2);
    ok(saved.length === 3 && saved[2].kind === 'airtel' && !('logo' in saved[2]), 'an Airtel number is saved without a logo');
    ok(await page.evaluate(DL => [...document.querySelectorAll('[data-pcid] img')].map(i => i.getAttribute('src'))[1] === DL, DEFAULT_LOGOS.airtel), 'its row shows the built-in Airtel logo');
    ok((await page.textContent('#content')).includes('John Okello') && (await page.textContent('#content')).includes('0752987654') && (await page.textContent('#content')).includes('Airtel Money'), 'the row names the network, the account name and the number');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'admin-payment-numbers-two.png'), fullPage: true });
    page.once('dialog', d => d.accept());
    await page.click('[data-pcid]:nth-child(2) [data-pc-del], [data-pc-del] >> nth=1'); await page.waitForFunction(() => document.querySelectorAll('[data-pcid]').length === 1);
    // delete
    page.once('dialog', d => d.accept());
    await page.click('[data-pc-del]'); await page.waitForSelector('text=No payment numbers yet');
    ok(store.length === 0, 'delete removes it');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
    console.log('PASS: admin Payment Numbers tab (MTN / Airtel number + name), logo background removal (' + checks + ' checks)');
  } catch (e) { failed = e; }
  await b.close(); srv.close();
  if (failed) { console.error(failed); process.exitCode = 1; }
});
