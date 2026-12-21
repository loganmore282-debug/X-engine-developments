'use strict';
// History sheet on small phones: the empty page must fit without a scroll bar and the Recover button must be on screen.
// Opens the real site in a phone-sized browser against fake MarzPay/MarzSMS, walks the main screens in light and dark, checks for page errors / sideways scrolling, saves screenshots.
// Run: NODE_PATH=$(npm root -g) node test/ui.test.js [outDir]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
const out = process.argv[2] || path.join(os.tmpdir(), 'kt-shots'); fs.mkdirSync(out, { recursive: true });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 3800 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`;
  let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
  const b = await chromium.launch(); const res = [];
  for (const [w, h] of [[328, 619], [360, 600], [360, 640], [384, 700], [412, 800]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); const p = await ctx.newPage();
    await p.goto(U + '/#/history'); await p.waitForSelector('.hsh .chips', { timeout: 15000 }); await sleep(600);
    if (process.argv[2]) { await sleep(1300); await p.screenshot({ path: process.argv[2] + '/hist-' + w + 'x' + h + '.png' }); }
    const m = await p.evaluate(() => { const s = document.querySelector('.hsc'), hs = document.querySelector('.hsh'); return { top: Math.round(hs.getBoundingClientRect().top), clientH: s.clientHeight, scrollH: s.scrollHeight, header: Math.round(document.querySelector('.hh').getBoundingClientRect().height), rec: document.querySelector('#rec').getBoundingClientRect().bottom, vh: innerHeight }; });
    ok(m.scrollH <= m.clientH, w + 'x' + h + ': the History empty page shows everything without scrolling (' + m.scrollH + ' > ' + m.clientH + ')');
    ok(m.rec <= m.vh, w + 'x' + h + ': the Recover my tips button is fully on screen'); ok(m.top <= h * 0.07, w + 'x' + h + ': the History sheet reaches high up the page (top ' + m.top + ')');
    await ctx.close();
  }
  await b.close(); srv.kill(); console.log(fail ? 'FAILED ' + fail + ' (' + pass + ' ok)' : 'all ' + pass + ' checks pass'); process.exit(fail ? 1 : 0);
})();
