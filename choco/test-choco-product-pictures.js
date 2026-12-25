'use strict';
// Product pictures: the twelve default pictures are twelve DIFFERENT drawings (one per product, no repeating), each has its own admin slot, and on the
// Shop page the twelve cards show twelve different pictures and keep every money figure on ONE line (no "5,400,00 / 0"), in both countries,
// even for the largest Uganda figures (UGX 1,440,000,000).
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'); const kit = require('./ui-kit.js'); const art = require('./art.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
const slots = art.SLOTS.filter(s => /^product\d+$/.test(s.key)); eq(slots.map(s => s.key), Array.from({ length: 12 }, (_, i) => 'product' + (i + 1)), 'one admin slot for each of the twelve products');
const sums = new Set(); for (let i = 1; i <= 12; i++) {
  const d = path.join(__dirname, 'design/art/product-' + i + '.svg'), u = path.join(__dirname, 'user/art/product-' + i + '.svg');
  ok(fs.existsSync(d) && fs.existsSync(u), 'picture ' + i + ' exists in design/art and in the built app'); const b = fs.readFileSync(d);
  ok(b.equals(fs.readFileSync(u)), 'the built copy of picture ' + i + ' is the current drawing'); ok(/<svg[^>]+viewBox="0 0 150 150"/.test(b.toString()) && !/<script|href=|onload/i.test(b.toString()), 'picture ' + i + ' is a safe 150 x 150 drawing');
  sums.add(crypto.createHash('sha1').update(b).digest('hex'));
}
eq(sums.size, 12, 'twelve different drawings (none repeats another)');
(async () => {
  for (const rk of ['ug', 'ci']) {
    const env = await kit.start({ region: rk });
    try {
      const names = Array.from({ length: 12 }, (_, i) => 'Product-' + (i + 1));
      const big = names.map((nm, i) => ({ key: 'product-' + (i + 1), name: nm, image: '', price: 30000 * Math.pow(2.4, i) | 0, durationDays: 150, days: 150, totalReturn: 1440000000, dailyProfit: 9600000, cashback: 0, points: 10, inviteBonus: 0, status: 'active', active: true }));
      env.routes['/public/products'] = { status: 'success', products: big };
      const p = await env.open({ signed: true, wait: 3000 });
      await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} uiGo('shop', null, { fast: true }); }); await p.waitForTimeout(2200);
      const info = await p.evaluate(() => ({ srcs: [...document.querySelectorAll('img')].map(i => i.getAttribute('src') || '').filter(s => /product-\d+\.svg/.test(s)), figs: [...document.querySelectorAll('.figs')].map(g => ({ over: g.scrollWidth - g.clientWidth, wrapped: [...g.querySelectorAll('b,small')].some(b => b.getBoundingClientRect().height > 20) })), flow: document.documentElement.scrollWidth - innerWidth }));
      eq(info.figs.length, 12, rk + ': twelve product cards');
      eq(new Set(info.srcs.map(s => s.replace(/\?.*/, ''))).size, 12, rk + ': the twelve cards show twelve different pictures');
      eq(info.figs.filter(g => g.wrapped || g.over > 1).length, 0, rk + ': no money figure or label breaks over two lines, nothing overflows the card');
      ok(info.flow <= 1, rk + ': no sideways scrolling');
      eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors');
    } finally { await env.close(); }
  }
  console.log('PASS: product pictures (12 different drawings, 12 slots, one-line figures), both countries (' + n + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });
