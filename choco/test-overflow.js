'use strict';
// Every member page and every sheet opens without a console error and without sideways scrolling at 320, 390 and 430 px wide, in both countries
// (the French text is longer, so Côte d'Ivoire is the hard case). Real built page in Chromium, API stubbed.
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
const PAGES = [['home'], ['shop'], ['product', "{key:'p1'}"], ['orders'], ['order', "{id:'o1'}"], ['rewards'], ['spin'], ['profile'], ['deposit'], ['depositpay'], ['withdraw'], ['transactions'], ['transaction', "{id:'t1'}"], ['bank'], ['team'], ['vip'], ['checkin'], ['giftcode'], ['points'], ['redeem'],
  ['salary', "{period:'weekly'}"], ['salary', "{period:'monthly'}"], ['salary', "{period:'annual'}"], ['notifications'], ['notification', "{id:'n0'}"], ['help'], ['settings'], ['profileedit'], ['changepw'], ['pinset'], ['about'], ['rules'], ['terms'], ['privacy'], ['appdownload']];
const SHEETS = [['buy sheet', "uiGo('product',{key:'p1'},{fast:true});await new Promise(r=>setTimeout(r,500));openInvestConfirm('p1')"], ['logout dialog', "uiGo('profile',null,{fast:true});await new Promise(r=>setTimeout(r,500));confirmLogout()"],
  ['prize sheet', "uiGo('spin',null,{fast:true});await new Promise(r=>setTimeout(r,500));wheelResultSheet({type:'cash',amount:3000})"], ['pin pad', "uiGo('withdraw',null,{fast:true});await new Promise(r=>setTimeout(r,600));document.getElementById('witAmount').value='20000';wdSync();wdStart()"]];
let checks = 0;
(async () => {
  const bad = [];
  for (const rk of ['ug', 'ci']) {
    const env = await kit.start({ region: rk });
    try {
      for (const width of [320, 390, 430]) {
        const p = await env.open({ signed: true, wait: 3000, ctx: { viewport: { width, height: 800 } } });
        await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
        const scan = async label => {
          checks++; const e0 = env.errors.length + env.consoleErrors.length;
          await p.waitForTimeout(700);
          const r = await p.evaluate(() => { const de = document.documentElement; const wide = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest('.hero-track,.chips,[data-scroll-x],.scroll-x,svg,.wheel-box,#wheelRot') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 3).map(e => e.tagName + '.' + String(e.className).slice(0, 30)); return { over: de.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1, wide }; });
          if (r.over || r.wide.length) bad.push(rk + ' ' + width + ' ' + label + ': content past the right edge ' + r.wide.join(','));
          const errs = env.errors.concat(env.consoleErrors).slice(e0); if (errs.length) bad.push(rk + ' ' + width + ' ' + label + ': ' + errs.join(' | '));
        };
        for (const [name, params] of PAGES) { await p.evaluate(`uiGo('${name}', ${params || 'null'}, {fast:true})`); await scan(name + (params && /period/.test(params) ? ' ' + params.match(/'(\w+)'/)[1] : '')); }
        for (const [label, js] of SHEETS) { try { await p.evaluate(`(async()=>{${js}})()`); } catch (e) { bad.push(rk + ' ' + width + ' ' + label + ': ' + e.message.slice(0, 80)); } await scan(label); await p.evaluate(() => { try { uiCloseSheets(true); } catch (_) {} try { uiDialogClose(false); } catch (_) {} }); }
        await p.context().close();
      }
      // the sign-in screens (not signed in)
      for (const width of [320, 390, 430]) {
        const p = await env.open({ signed: false, wait: 1800, ctx: { viewport: { width, height: 800 } } });
        for (const tab of ['login', 'register', 'forgot']) { checks++; await p.evaluate(t => showAuthTab(t), tab); await p.waitForTimeout(500); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) bad.push(rk + ' ' + width + ' ' + tab + ': sideways scroll'); }
        await p.evaluate(() => openCountryPicker()); await p.waitForTimeout(500); checks++; if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) bad.push(rk + ' ' + width + ' country picker: sideways scroll');
        await p.context().close();
      }
      const e = env.errors.concat(env.consoleErrors); if (e.length) bad.push(rk + ' errors: ' + e.slice(0, 3).join(' | '));
    } finally { await env.close(); }
  }
  assert.deepEqual(bad, [], 'problems:\n' + bad.join('\n'));
  console.log('PASS: ' + checks + ' page views at 320 / 390 / 430 px in both countries: no console errors, no sideways scrolling');
})().catch(e => { console.error(e.message || e); process.exit(1); });
