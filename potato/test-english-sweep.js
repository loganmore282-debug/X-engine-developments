'use strict';
// ENGLISH ONLY. Part 1 scans every source the owner can see (the app, the admin panel, the server's messages) for French letters and French words. Part 2 signs a real member in
// to the real server and opens EVERY page and sheet, the empty-submit errors, the manual MTN / Airtel payment pages (choose, pay, bad message, expired) and a confirm dialog, and collects every visible word, placeholder, title and label. Part 3 does the
// same for every tab of the admin panel. Anything French fails the test. Needs playwright (NODE_PATH=$(npm root -g)).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), assert = require('node:assert/strict');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'potato-en-')), BACK = 6400 + Math.floor(Math.random() * 90), FRONT = 6500 + Math.floor(Math.random() * 90), KEY = 'en-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 600) : '')); };
// French letters (accents, cedilla, oe ligature, guillemets) and common French words. Short English-looking words that are also French (a, as, on, son, ou, pour...) are NOT in the word list.
const ACCENTS = /[àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒ«»]/;
const WORDS = /\b(le|la|les|des|une|du|de la|pour|votre|vos|notre|nos|merci|bienvenue|erreur|connexion|chargement|solde|retrait|dépôt|depot|recharge rapide|veuillez|vérifiez|verifiez|réessayez|reessayez|mot de passe|numéro|numero|compte|envoyer|annuler|fermer|enregistrer|supprimer|modifier|confirmer|valider|accueil|langue|français|francais|aujourd'hui|demain|hier|jours|jour|semaine|mois|gagner|gagné|montant|frais|parrainage|équipe|equipe|cadeau|téléphone|telephone|réseau|reseau|paiement|actualiser|terminé|termine|échoué|echoue|réussi|reussi|attente|en cours)\b/i;
const frWords = t => { const m = String(t).match(WORDS); return m ? m[0] : ''; };
const bad = (label, t) => ACCENTS.test(t) ? 'accent in ' + label + ': ' + t.slice(0, 120) : (frWords(t) ? 'French word "' + frWords(t) + '" in ' + label + ': ' + t.slice(0, 120) : '');
(async () => {
  // ---- Part 1: the sources
  const files = ['server.js', 'captcha.js', 'user-src/original_module.js', 'user-src/index.html', 'user-src/share.html', 'admin-src/index.html', 'brand.config.json'].filter(f => fs.existsSync(path.join(ROOT, f)));
  for (const f of files) {
    let txt = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, '');
    // the CODE COMMENTS may name a French word when they explain history; strings and markup may not. Only quoted strings and markup text are scanned for the word list, but accents are refused anywhere.
    const lines = txt.split('\n'); const accentHits = [];
    lines.forEach((l, i) => { if (ACCENTS.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)) accentHits.push((i + 1) + ': ' + l.trim().slice(0, 120)); });
    ok(!accentHits.length, f + ' has no French letters in its code or text', accentHits.slice(0, 5));
    const code = txt.replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
    const strs = (code.match(/'(?:[^'\\\n]|\\.){4,}'|"(?:[^"\\\n]|\\.){4,}"|`(?:[^`\\]|\\.){4,}`/g) || []).filter(s => /\s/.test(s));
    const hits = strs.map(s => frWords(s) && s.slice(0, 120)).filter(Boolean);
    ok(!hits.length, f + ' has no French words in its strings', hits.slice(0, 5));
  }
  for (const f of ['user/index.html', 'user/share.html', 'admin/index.html', 'user/manifest.json'].filter(f => fs.existsSync(path.join(ROOT, f)))) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); ok(!/<html[^>]*lang="fr"/i.test(t) && !/translate="no"/i.test(t.slice(0, 3000)), f + ' is <html lang="en">, no translate="no"');
  }
  ok(!fs.existsSync(path.join(ROOT, 'user-src/lang-en.json')) && !fs.existsSync(path.join(ROOT, 'user-src/lang-fr.json')), 'no language files are left');
  // ---- the real server
  const child = spawn(process.execPath, ['-r', './test-helpers/captcha-0000.js', 'server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', POTATO_DATA_DIR: dir, POTATO_DB_FRESH: '1', POTATO_BACKUP_DIR: dir + '/bk', MONGODB_URI: '', MARZPAY_KEY: Buffer.from('a:b').toString('base64'), MARZPAY_BASE: 'http://127.0.0.1:9', PUBLIC_API_URL: base }), stdio: 'ignore' });
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
  const front = http.createServer((req, res) => {
    if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
    const adm = req.url.startsWith('/admin/'); let f = req.url.split('?')[0].replace(/^\/admin/, ''); if (f === '/' || f === '') f = '/index.html'; const fp = path.join(ROOT, adm ? 'admin' : 'user', f);
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp));
  });
  const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b || {}) }).then(r => r.json());
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const br = await chromium.launch();
  const found = new Map(), errs = [];
  const SWEEP = `()=>{const out=[],seen=new Set();
    const vis=el=>{for(let n=el;n&&n.nodeType===1;n=n.parentElement){const st=getComputedStyle(n);if(st.display==='none'||st.visibility==='hidden')return false;}return true;};
    const push=(t,k)=>{t=String(t||'').replace(/\\s+/g,' ').trim();if(!t)return;const key=k+t;if(seen.has(key))return;seen.add(key);out.push({t,k});};
    const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    for(let n=w.nextNode();n;n=w.nextNode()){const p=n.parentElement;if(!p||['SCRIPT','STYLE','TEXTAREA'].includes(p.tagName))continue;push(n.nodeValue,'text');}
    for(const el of document.querySelectorAll('[placeholder],[aria-label],[title],[alt]')){for(const a of ['placeholder','aria-label','title','alt'])if(el.hasAttribute(a))push(el.getAttribute(a),a);}
    return out;}`;
  const collect = async (page, label) => { let rows = []; try { rows = await page.evaluate('(' + SWEEP + ')()'); } catch (e) { errs.push(label + ': ' + String(e.message).slice(0, 120)); return; } for (const r of rows) { const k = r.k + '|' + r.t; if (!found.has(k)) found.set(k, new Set()); found.get(k).add(label); } };
  try {
    // ---- a real member with something in every list
    const cp = await J('GET', '/auth/captcha'); const su = await J('POST', '/auth/signup', { phone: '772123456', password: 'secret12', captchaId: cp.j.id, captchaCode: '0000' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); const T = su.j.token;
    await A('/admin/credit', { userId: (await J('GET', '/account', null, T)).j.account.userId, amount: 200000, note: 'test' }).catch(() => {});
    await A('/admin/messages/send', { title: 'Welcome', body: 'Thank you for joining.' }).catch(() => {});
    await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: 'MTN Mobile Money', phone: '773555666' }, T);
    // the owner's two payment numbers (Admin > Payment Numbers): without one, Recharge is closed
    const pc1 = await A('/admin/pay-channels/save', { kind: 'mtn', accountName: 'Mary Nakato', accountNumber: '0772123456' }), pc2 = await A('/admin/pay-channels/save', { kind: 'airtel', accountName: 'John Okello', accountNumber: '0752987654' });
    ok(pc1.status === 'success' && pc2.status === 'success', 'the sweep added an MTN and an Airtel payment number', [pc1, pc2]);
    // ---- Part 2: the member app
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push('app: ' + String(e).slice(0, 160) + ' @' + (page.__step || '')));
    await page.goto('http://127.0.0.1:' + FRONT + '/index.html'); await page.waitForSelector('#loginPhone', { state: 'visible', timeout: 20000 }); await sleep(2500);
    ok(await page.evaluate(() => document.documentElement.lang === 'en'), 'the app is <html lang="en">');
    await collect(page, 'login'); await page.evaluate(() => showAuthTab('register')); await sleep(500); await collect(page, 'register');
    await page.click('#regBtn').catch(() => {}); await sleep(600); await collect(page, 'register-empty');
    await page.evaluate(() => showAuthTab('login')); await sleep(400); await page.click('#loginBtn').catch(() => {}); await sleep(600); await collect(page, 'login-empty');
    await page.fill('#loginPhone', '772123456'); await page.fill('#loginPassword', 'wrongpass1'); await page.click('#loginBtn'); await sleep(2500); await collect(page, 'login-wrong');
    await page.fill('#loginPassword', 'secret12'); await page.click('#loginBtn'); await sleep(4500); await collect(page, 'announcement'); try { await page.evaluate(() => closeAnnouncement()); } catch (_) {} await sleep(500);
    const W = 'await new Promise(r=>setTimeout(r,450));';
    const STEPS = [['home', "showPage('home')"], ['assets', "showPage('assets')"], ['network', "showPage('network')"], ['promo', "showPage('promo')"], ['account', "showPage('account')"],
      ['deposit', 'openDepositSheet()'], ['withdraw', 'openWithdrawSheet()'], ['wallet', 'openWalletSheet()'], ['balance-record', 'openBalanceRecordSheet()'], ['messages', 'openMessagesSheet()'],
      ['msg-detail', 'openMessagesSheet();' + W + "const row=document.querySelector('.msg-row,.msg-item,[onclick*=openMessageDetail]');if(row)row.click();"],
      ['login-pw', 'openChangeLoginPasswordSheet()'], ['trade-pw', 'openChangeTradePasswordSheet()'], ['about', 'openAboutPage()'], ['authenticator', 'openAuthenticatorSheet()'], ['chest', 'openChestSheet()'],
      ['order-gifts', 'openOrderGiftsPage()'], ['download', 'openDownloadPage()'], ['statement', 'openTransactionStatement()'],
      ['act-deposit', 'openDepositSheet();' + W + 'await submitDeposit();'], ['act-withdraw', 'openWithdrawSheet();' + W + 'await submitWithdraw();'], ['act-wallet', 'openWalletSheet();' + W + 'await submitWallet();'],
      ['act-loginpw', 'openChangeLoginPasswordSheet();' + W + 'await submitLoginPasswordChange();'], ['act-tradepw', 'openChangeTradePasswordSheet();' + W + 'await submitTradePasswordChange();'], ['act-chest', 'openChestSheet();' + W + 'await submitChestKey();'],
      ['act-statement-tab', 'openTransactionStatement();' + W + "switchStatementCategory('withdraw')"], ['invest-confirm', "openInvestConfirm('p1')"],
      ['pay-choose', 'openDepositSheet();' + W + "document.getElementById('depAmount').value='50000';submitDeposit();await new Promise(r=>setTimeout(r,1500))"],
      ['pay-page', "await window.openManualPayFlow(50000);await new Promise(r=>setTimeout(r,800));await window.mpPick(0);await new Promise(r=>setTimeout(r,900))"],
      ['pay-page-airtel', "await window.openManualPayFlow(50000);await new Promise(r=>setTimeout(r,800));await window.mpPick(1);await new Promise(r=>setTimeout(r,900))"],
      ['pay-empty-submit', "await window.openManualPayFlow(50000);await new Promise(r=>setTimeout(r,800));await window.mpPick(0);await new Promise(r=>setTimeout(r,900));await window.mpSubmit();await new Promise(r=>setTimeout(r,300))"],
      ['pay-bad-sms', "await window.openManualPayFlow(50000);await new Promise(r=>setTimeout(r,800));await window.mpPick(0);await new Promise(r=>setTimeout(r,900));document.getElementById('mpSms').value='I paid';await window.mpSubmit();await new Promise(r=>setTimeout(r,900))"],
      ['pay-submitted', "await window.openManualPayFlow(50000);await new Promise(r=>setTimeout(r,800));await window.mpPick(0);await new Promise(r=>setTimeout(r,900));document.getElementById('mpSms').value='Financial Transaction Id: 71234567890';await window.mpSubmit();await new Promise(r=>setTimeout(r,1200))"],
      ['pay-expired', "await window.openManualPayFlow(50000);await new Promise(r=>setTimeout(r,800));await window.mpPick(0);await new Promise(r=>setTimeout(r,900));_mp.order.expiresAt=Date.now()-1000;mpTick();await new Promise(r=>setTimeout(r,500))"],
      ['notify', "notify('Could not reach the server. Check your connection and try again.')"]];
    for (const [label, code] of STEPS) {
      page.__step = label;
      try { await page.evaluate('(async()=>{try{if(typeof window.mpClose==="function"){window.mpClose();await new Promise(r=>setTimeout(r,450));}}catch(e){};try{closeNotify();}catch(e){};try{closeSheet();}catch(e){};try{closeConfirm();}catch(e){};' + code + '})()'); } catch (e) { errs.push(label + ': ' + String(e.message).slice(0, 120)); }
      await sleep(900); await collect(page, label);
    }
    ok(!errs.filter(e => /^app:/.test(e)).length, 'no page errors while opening every page', errs);
    // ---- Part 3: the admin panel
    const actx = await br.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' }); const ap = await actx.newPage(); ap.on('pageerror', e => errs.push('admin: ' + String(e).slice(0, 160))); ap.on('dialog', d => d.dismiss());
    await ap.goto('http://127.0.0.1:' + FRONT + '/admin/index.html'); await sleep(1500); ok(await ap.evaluate(() => document.documentElement.lang === 'en'), 'the admin panel is <html lang="en">');
    await collect(ap, 'admin-login'); await ap.fill('#keyInput', KEY); await ap.click('#loginBtn'); await ap.waitForSelector('#shell:not(.hidden)'); await sleep(2500);
    const tabs = await ap.evaluate(() => [...document.querySelectorAll('[data-tab]')].map(e => e.dataset.tab));
    ok(tabs.length >= 12, 'the admin panel has its tabs', tabs);
    for (const t of tabs) { try { await ap.evaluate(tb => document.querySelector('[data-tab="' + tb + '"]').click(), t); } catch (_) { continue; } await sleep(1800); await collect(ap, 'admin-' + t);
      if (t === 'users') { try { await ap.evaluate(() => { const r = document.querySelector('#userRows tr[data-uid]'); if (r) r.click(); }); await sleep(1500); await collect(ap, 'admin-user-modal'); await ap.evaluate(() => { const m = document.getElementById('modalRoot'); if (m) m.innerHTML = ''; }); } catch (_) {} } }
    // the Payment Numbers tab with the add form open, and with a built-in logo chosen
    try { await ap.evaluate(() => document.querySelector('[data-tab="paynumbers"]').click()); await sleep(1500); await collect(ap, 'admin-paynumbers-list'); await ap.evaluate(() => document.getElementById('pcAdd').click()); await sleep(600); await collect(ap, 'admin-paynumbers-form'); } catch (e) { errs.push('admin-paynumbers: ' + String(e.message).slice(0, 120)); }
    ok(!errs.filter(e => /^admin-paynumbers/.test(e)).length, 'the Payment Numbers tab and its form opened', errs);
    ok(!errs.filter(e => /^admin:/.test(e)).length, 'no page errors in the admin panel', errs);
    // ---- the verdict on everything that was visible
    const problems = []; for (const [k, where] of found) { const i = k.indexOf('|'); const kind = k.slice(0, i), t = k.slice(i + 1); const b = bad(kind, t); if (b) problems.push(b + '   [' + [...where].join(',') + ']'); }
    const seenText = [...found.keys()].join('\n');
    // nothing of the older periods may be visible anywhere (Ethiopia, Cote d'Ivoire, a gateway): money is UGX, numbers are MTN / Airtel
    const OLD = /\b(Telebirr|ETB|Birr|FCFA|XOF|Wave|Commercial Bank|Ethiopia|MarzPay|PesaJet|Orange Money|Approve payment on your phone)\b|\bBr\s?\d|\bBr\b\s*$/;
    const oldHits = [...found.keys()].filter(k => OLD.test(k.slice(k.indexOf('|') + 1))); ok(!oldHits.length, 'no Ethiopian / Ivorian / gateway word is visible anywhere', oldHits.slice(0, 6));
    for (const must of ['Payment numbers', 'Network', 'Please choose payment', 'Copy account for payment', 'Order Remaining', 'Please enter the correct payment SMS or Transaction ID.', 'Submitted. Our team is checking your payment.', 'This order has expired. Please start again.', 'MTN Mobile Money', 'Airtel Money', 'Withdraw', 'Loading', 'Create Account']) ok(seenText.includes(must), 'the sweep really reached: ' + must);
    ok(found.size > 400, 'a real sweep: ' + found.size + ' visible strings were collected');
    ok(!problems.length, 'no French on any page: ' + problems.length + ' problem(s)', problems.slice(0, 8));
    console.log('english sweep: ' + n + ' checks passed, ' + found.size + ' visible strings read from ' + STEPS.length + ' app screens and ' + tabs.length + ' admin tabs');
  } finally { await br.close(); child.kill(); front.close(); }
})().catch(e => { console.error(e); process.exit(1); });
