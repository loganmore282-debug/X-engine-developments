'use strict';
// Côte d'Ivoire's payout account form: phone number, Wave network, the Wave account owner's name, all in French. Uganda's form is unchanged. Also: no English text left in the member app's pages in French.
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js'); const h = harness('waveacct');
const API = 'https://api.choco.example.com', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
(async () => {
  await h.start({ TZ: 'UTC' }); const ci = await h.signup(h.CI(1), { fund: 60000 }), ug = await h.signup(h.UG(1), { fund: 60000 });
  const srv = http.createServer((q, s) => { let p = path.join(__dirname, 'user', decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(__dirname, 'user/index.html'); s.writeHead(200, { 'content-type': /html$/.test(p) ? 'text/html' : /css$/.test(p) ? 'text/css' : /js$/.test(p) ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(p).pipe(s); });
  await new Promise(f => srv.listen(0, '127.0.0.1', f)); const app = 'http://127.0.0.1:' + srv.address().port, b = await chromium.launch(), errs = [];
  try {
    const open = async (rk, m) => {
      const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
      await ctx.route(API + '/**', async rt => { const q = rt.request(); if (q.method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: cors }); try { const hd = { ...q.headers() }; delete hd.host; delete hd['content-length']; const o = await fetch(h.base + q.url().slice(API.length), { method: q.method(), headers: hd, body: q.postData() || undefined }); await rt.fulfill({ status: o.status, headers: { ...cors, 'content-type': o.headers.get('content-type') || 'application/json' }, body: Buffer.from(await o.arrayBuffer()) }); } catch (_) { await rt.abort().catch(() => {}); } });
      await ctx.addInitScript("try{localStorage.setItem('choco_region','" + rk + "')}catch(e){}"); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message)); await p.goto(app); await p.waitForSelector('#loginPane', { state: 'visible', timeout: 20000 });
      await p.fill('#loginPhone', m.phone); await p.fill('#loginPassword', m.password); await p.click('#loginBtn'); await p.waitForFunction(() => STATE.account && STATE.account.referralCode, null, { timeout: 20000 }); await p.waitForTimeout(700);
      await p.evaluate(() => { uiCloseSheets(true); try { closeAnnouncement(); } catch (_) {} return uiGo('bank'); }); await p.waitForTimeout(900); return p;
    };
    let p = await open('ci', ci); const text = () => p.evaluate(() => document.getElementById('app').innerText); let t = await text();
    for (const w of ['Ajoutez votre compte', 'Numéro de téléphone', 'Réseau mobile Wave', 'Nom du titulaire du compte Wave', 'votre compte Wave.', 'Enregistrer le compte']) h.ok(t.includes(w), 'the page says ' + w, t);
    h.ok(!/Mobile Money|Add your account|account/i.test(t), 'no old or English words', t); h.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits');
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/ci.png' });
    await p.fill('#walPhone', '0748319256'); await p.fill('#walHolder', 'Awa Kone'); await p.click('#walSaveBtn'); await p.waitForFunction(() => (STATE.bankAccounts || []).length === 1, null, { timeout: 8000 });
    h.eq(await p.evaluate(() => { const a = STATE.bankAccounts[0]; return [a.network, a.holder]; }), ['Wave', 'Awa Kone'], 'saved as a Wave account');
    await p.waitForTimeout(700); await p.evaluate(() => uiGo('bank')); await p.waitForTimeout(700); t = await text(); h.ok(/Compte enregistré/.test(t) && /Ajouter un autre compte/.test(t), 'the saved account shows', t); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/ci2.png' });
    // every whole message and heading written in the pages has a French row (a new one without French fails here)
    const src = fs.readdirSync(path.join(__dirname, 'user-src/ui')).filter(f => !/qrcode|ugpay/.test(f)).map(f => fs.readFileSync(path.join(__dirname, 'user-src/ui', f), 'utf8')).join('\n'), set = new Set(); let m;   // the Uganda Pay pages (45-ugpay.js) are Uganda-only: they carry their own English and Kiswahili texts and never meet the French translator
    for (const re of [/notify\((?:[^'()]*\|\| )?'((?:[^'\\]|\\.)+)',/g, /<(?:h[1-4]|p|label|b)(?: [^<>']*)?>([A-Z][^<>'+{}]*[a-z.!?])<\//g, /uiEmpty\([^)]*?'([A-Z][^']+)'/g, /(?:title|text|ok|cancel): '([A-Z][^'\\]+)'/g]) while ((m = re.exec(src))) if (!/ $/.test(m[1])) set.add(m[1].replace(/\\'/g, "'").replace(/&amp;/g, '&'));
    const left = await p.evaluate(l => { const eq = new Set(LANG_ROWS.concat(LANG_PATTERNS).filter(r => r[3] === '=').map(r => r[0])); return l.filter(x => t(x) === x && !eq.has(x)); }, [...set].filter(x => /[a-z]/.test(x) && !/^(Choco|Telegram|WhatsApp|Facebook|SMS|Android|iPhone|Wave|USDT)$/.test(x))); h.eq(left, [], set.size + ' texts, none without French');
    if (process.env.SHOTS) for (const n of ['home', 'orders', 'spin', 'vip', 'profile', 'withdraw', 'terms', 'notifications']) { await p.evaluate(n => { const x = document.getElementById('npop'); if (x) x.style.display = 'none'; return uiGo(n); }, n); await p.waitForTimeout(900); await p.screenshot({ path: process.env.SHOTS + '/fr-' + n + '.png' }); }
    p = await open('ug', ug); t = await text(); h.ok(/Mobile money number/.test(t) && /Account name/.test(t) && !/Wave/.test(t), 'Uganda keeps its own form', t); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/ug.png' });
    h.eq(errs, [], 'no page errors');
  } finally { await b.close(); srv.close(); }
  await h.finish('Wave payout account');
})().catch(h.fail);
