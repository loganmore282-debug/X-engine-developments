'use strict';
// ABOUT US pictures: the owner uploads tall full-page pictures in Admin > Banners > About us page. They must be saved EXACTLY as chosen (no background removal,
// no trimming, no cropping) and the member's About us page must stack them full width with no gap, so the page scrolls as one long picture.
// Also: they are not part of the pictures every member downloads at start-up, and a too-large picture is only scaled down (same shape), never cropped.
const assert = require('node:assert/strict');
const h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  const h = await h0.start({ env: {} });
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(h.front + '/admin/'); await pg.fill('#keyInput', h.key); await pg.click('#loginBtn');
    await pg.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 }); await pg.waitForTimeout(1000);
    await pg.evaluate(() => document.querySelector('.tab[data-tab="banners"]').click()); await pg.waitForTimeout(1200);
    ok(/About us page/.test(await pg.$eval('#content', e => e.innerText)), 'Banners has an "About us page" box');
    // pictures made in the browser: a WHITE page with a little content (a background remover or a trimmer would change it), tall like a phone page
    const make = (w, h2, kind, noise) => pg.evaluate(async ([w, h2, kind, noise]) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h2; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h2);
      if (noise) { const id = x.createImageData(w, h2); for (let i = 0; i < id.data.length; i += 4) { id.data[i] = Math.random() * 255; id.data[i + 1] = Math.random() * 255; id.data[i + 2] = Math.random() * 255; id.data[i + 3] = 255; } x.putImageData(id, 0, 0); }
      else { x.fillStyle = '#e33'; x.fillRect(w / 2 - 20, h2 / 2 - 20, 40, 40); x.fillStyle = '#36c'; x.fillRect(0, 0, w, 6); x.fillRect(0, h2 - 6, w, 6); }
      const blob = await new Promise(r => c.toBlob(r, kind, 0.9)); const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
      return btoa(s);
    }, [w, h2, kind, noise]);
    const up = async (k, b64, mime, name) => { await pg.setInputFiles('#aboutFile_' + k, { name, mimeType: mime, buffer: Buffer.from(b64, 'base64') }); await pg.waitForTimeout(1800); };
    const p1 = await make(600, 1800, 'image/png', false), p2 = await make(600, 2400, 'image/jpeg', false), p3 = await make(600, 1500, 'image/png', false);
    await up('about1', p1, 'image/png', 'a.png'); await up('about2', p2, 'image/jpeg', 'b.jpg'); await up('about3', p3, 'image/png', 'c.png');
    const pub = await (await fetch(h.base + '/public/about-images')).json();
    ok(pub.status === 'success' && pub.images.length === 3, 'the public About list has the three pictures', pub.images && pub.images.length);
    ok(pub.images[0] === 'data:image/png;base64,' + p1 && pub.images[1] === 'data:image/jpeg;base64,' + p2 && pub.images[2] === 'data:image/png;base64,' + p3, 'all three were saved byte for byte as chosen (white background kept, nothing trimmed or cropped)');
    const si = await (await fetch(h.base + '/public/ship-images')).json();
    ok(!JSON.stringify(si).includes(p1.slice(0, 200)) && !('about1' in (si.icons || {})), 'the About pictures are not in the start-up pictures every member downloads');
    // the admin panel shows them
    const prev = await pg.$$eval('#content img.img-thumb[src^="data:image"]', els => els.length); ok(prev >= 3, 'the admin box shows the saved pictures', prev);
    // a picture far too large is scaled down in the SAME shape, never cropped
    const big = await make(1500, 3000, 'image/png', true);
    ok(big.length > 6500000, 'the oversize test picture really is over the limit', big.length);
    await up('about3', big, 'image/png', 'big.png'); await pg.waitForTimeout(3000);
    const pub2 = await (await fetch(h.base + '/public/about-images')).json();
    ok(pub2.images.length === 3 && pub2.images[2].startsWith('data:image/jpeg'), 'an oversize picture is saved (re-encoded smaller)');
    const dims = await pg.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = src; }), pub2.images[2]);
    ok(dims[0] <= 1080 && Math.abs(dims[1] / dims[0] - 2) < 0.01, 'same shape after scaling (1:2), nothing cropped', dims);
    await up('about3', p3, 'image/png', 'c.png');
    // the member's About us page: full width, stacked with no gap, in order
    const mp = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    await mp.goto(h.front + '/'); await mp.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 }); await mp.waitForTimeout(1500);
    await mp.evaluate(() => openAboutPage()); await mp.waitForFunction(() => document.querySelectorAll('.sp-about img').length === 3, null, { timeout: 15000 });
    await mp.waitForFunction(() => [...document.querySelectorAll('.sp-about img')].every(i => i.complete && i.naturalWidth), null, { timeout: 15000 });
    const g = await mp.evaluate(() => {
      const box = document.querySelector('.sp-about').getBoundingClientRect();
      return { boxW: box.width, boxH: box.height, imgs: [...document.querySelectorAll('.sp-about img')].map(i => { const r = i.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width, h: r.height, nw: i.naturalWidth, nh: i.naturalHeight }; }) };
    });
    ok(g.imgs.length === 3, 'About us shows the three pictures');
    ok(g.imgs.every(i => Math.abs(i.w - g.boxW) < 0.6) && g.boxW >= 359, 'each picture is the full page width', g);
    ok(g.imgs.every(i => Math.abs(i.h - i.w * i.nh / i.nw) < 1.2), 'each picture keeps its own shape (nothing cut off, nothing stretched)', g.imgs);
    ok(Math.abs(g.imgs[1].top - g.imgs[0].bottom) < 0.6 && Math.abs(g.imgs[2].top - g.imgs[1].bottom) < 0.6, 'the pictures are joined with no gap', g.imgs.map(i => [i.top, i.bottom]));
    ok(Math.abs(g.boxH - g.imgs.reduce((a, i) => a + i.h, 0)) < 1.5, 'the page is exactly the three pictures stacked (one uniform scroll)', [g.boxH, g.imgs.map(i => i.h)]);
    ok(g.imgs[0].nh > g.imgs[0].nw && g.imgs[1].nh / g.imgs[1].nw === 4 && g.imgs[2].nh === 1500, 'the pictures are the ones uploaded, in order');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
    console.log('PASS: About us pictures (' + n + ' checks)');
  } finally { await br.close(); await h.stop(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
