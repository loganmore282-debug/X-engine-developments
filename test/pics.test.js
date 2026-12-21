'use strict';
// News pictures: the card keeps one size (16:9); the whole picture sits inside it over a blurred copy, so nothing is cut; the admin shrinks big pictures without cropping them.
// Run: NODE_PATH=$(npm root -g) node test/pics.test.js [screenshot-folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms)), out = process.argv[2] || path.join(os.tmpdir(), 'kt-pics'); fs.mkdirSync(out, { recursive: true });
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
// a PNG of the given size: a green picture with a lighter "face" circle near the top, so a cut head would be easy to see
const png = (W, H) => { const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3, d = Math.hypot(x - W / 2, y - H * 0.18), face = d < Math.min(W, H) * 0.12; raw[o] = face ? 250 : 20 + (x * 90 / W | 0); raw[o + 1] = face ? 220 : 110 + (y * 60 / H | 0); raw[o + 2] = face ? 190 : 50; } }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const du = (mime, buf) => 'data:' + mime + ';base64,' + (Buffer.isBuffer(buf) ? buf.toString('base64') : buf);
const JPG1 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDBooorzD5QKKKKACiiigAooooAKKKKACiiigD/2Q==';
const WEBP1 = 'UklGRkwAAABXRUJQVlA4IEAAAABwAwCdASoyABQAPm02l0ikIyIhJAgAgA2JZwB2AABB0RX0SAAA/uy9j/7oAFP2f//5gn6/fPnsNAxJlPUcAAAA';   // 50 x 20, lossy
const WEBPL = 'UklGRh4AAABXRUJQVlA4TBEAAAAvF8AIAAdQxnqUp/+BiOh/AAA=';   // 24 x 36, lossless
(async () => {
  const f = fakes(), fp = await f.start(), port = 4300 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json() }; };
  const post = async (t, image) => { const r = await A('/news', 'POST', { title: t, body: 'Text of ' + t + '.', image, notify: false }); return r.j.id; };
  const b = await chromium.launch();
  try {
    // ---------- 1. every picture shape gets the same card size, and is shown whole ----------
    const ids = {}; ids.port = await post('Portrait', du('image/png', png(600, 800))); ids.land = await post('Landscape', du('image/png', png(640, 360))); ids.jpg = await post('Jpeg small', du('image/jpeg', JPG1)); ids.webp = await post('Lossy wide', du('image/webp', WEBP1)); ids.webpl = await post('Lossless tall', du('image/webp', WEBPL)); ids.tall = await post('Very tall', du('image/png', png(200, 900))); ids.wide = await post('Very wide', du('image/png', png(900, 200)));
    const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(U + '/#/news'); await p.waitForSelector('.nw:not(.nwk) .np img'); await p.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0)); await sleep(1500);
    const near = (a, b2, tol) => Math.abs(a - b2) <= tol;
    const cards = await p.evaluate(() => [...document.querySelectorAll('.nw:not(.nwk)')].map(c => { const np = c.querySelector('.np'), r = np.getBoundingClientRect(), f = np.querySelector('img.fgi'), g = np.querySelector('img.bgi'); return { t: c.querySelector('.nb').textContent, w: r.width, h: r.height, fit: getComputedStyle(f).objectFit, bg: !!g, bf: g ? getComputedStyle(g).filter : '', al: g ? g.getAttribute('aria-hidden') : '', nat: f.naturalWidth / f.naturalHeight }; }));
    ok(cards.length === 7, 'all 7 articles are listed (' + cards.length + ')');
    ok(cards.every(c => near(c.w / c.h, 16 / 9, 0.02)), 'every card picture is 16:9, whatever the picture\'s own shape: ' + cards.map(c => (c.w / c.h).toFixed(2)).join(' '));
    ok(new Set(cards.map(c => Math.round(c.h))).size === 1, 'every card picture has the same height: ' + cards.map(c => Math.round(c.h)).join(' '));
    ok(cards.every(c => c.fit === 'contain' && c.bg && /blur/.test(c.bf) && c.al === 'true'), 'each shows the whole picture (contain) over a blurred copy that screen readers skip');
    // proof that nothing is cut: the light "face" circle near the top of a tall picture is visible in the card
    const faceIn = async sel => { const el = p.locator(sel).first(); await el.evaluate(n => { const sc = n.closest('.sc'); if (sc) sc.scrollTop += n.getBoundingClientRect().top - 190; }); await sleep(450); const buf = await el.screenshot(); const pg = await b.newPage(); const n = await pg.evaluate(src => new Promise(ok => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let j = 0; j < d.length; j += 4) if (Math.abs(d[j] - 250) < 8 && Math.abs(d[j + 1] - 220) < 8 && Math.abs(d[j + 2] - 190) < 8) k++; ok(k); }; i.src = src; }), 'data:image/png;base64,' + buf.toString('base64')); await pg.close(); return n; };
    const cardOf = k => `.nw:has(.nb:has-text("${k}")) .np`;
    ok((await faceIn(cardOf('Portrait'))) > 300, 'a tall 3:4 picture shows its face (the top of the picture) in the card'); ok((await faceIn(cardOf('Very tall'))) > 100, 'a very tall picture also shows the whole picture');
    ok((await faceIn(cardOf('Landscape'))) > 300, 'a 16:9 picture shows its face too'); await p.screenshot({ path: out + '/news-list.png' });
    await p.click('.nw >> text=Portrait'); await p.waitForSelector('.ap img.fgi'); await p.waitForFunction(() => [...document.querySelectorAll('.ap img')].every(i => i.complete && i.naturalWidth > 0)); await sleep(1500);
    const ap = await p.evaluate(() => { const a = document.querySelector('.ap').getBoundingClientRect(); return { r: a.width / a.height, fit: getComputedStyle(document.querySelector('.ap img.fgi')).objectFit, two: document.querySelectorAll('.ap img').length }; });
    ok(near(ap.r, 16 / 9, 0.02) && ap.fit === 'contain' && ap.two === 2, 'the article picture is the same 16:9 size, whole, over the blurred copy'); ok((await faceIn('.ap')) > 300, 'and the top of the tall picture is visible in the article too'); await p.screenshot({ path: out + '/news-article.png' });
    ok(errs.length === 0, 'no page errors: ' + errs.join('|')); await ctx.close();
    // ---------- 3. the admin shrinks a big tall picture without cutting it, and previews it like a member sees it ----------
    const cx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2 }), q = await cx.newPage(); const qe = []; q.on('pageerror', e => qe.push(e.message));
    await q.goto(U + '/sec9/'); await q.fill('#k', 'adminkey123'); await q.click('#go'); await q.waitForSelector('.nav'); await q.click('.nav [data-tab="news"]'); await sleep(500); await q.click('#add'); await q.waitForSelector('#nf', { state: 'attached' });
    ok(/1200 x 675/.test(await q.locator('#frm').innerText()), 'the form says the best size: 1200 x 675');
    await q.setInputFiles('#nf', { name: 'tall.png', mimeType: 'image/png', buffer: png(900, 2400) }); await q.waitForSelector('#npv .th img'); await sleep(500);
    const pr = await q.evaluate(() => new Promise(ok => { const i = document.querySelector('#npv .th img.fgi'), go = () => { const t = document.querySelector('#npv .th').getBoundingClientRect(); ok({ w: i.naturalWidth, h: i.naturalHeight, r: t.width / t.height, two: document.querySelectorAll('#npv .th img').length }); }; if (i.complete) go(); else i.onload = go; }));
    ok(pr.w <= 1200 && pr.h <= 1600 && pr.w > 0 && near(pr.w / pr.h, 900 / 2400, 0.01), 'a 900 x 2400 picture is shrunk to ' + pr.w + ' x ' + pr.h + ' with the same shape (not cut)');
    ok(near(pr.r, 16 / 9, 0.03) && pr.two === 2, 'the preview is the 16:9 card a member sees, whole picture over the blurred copy (' + pr.r + ')'); await q.screenshot({ path: out + '/admin-news-pic.png' });
    await q.fill('#nt', 'Tall photo'); await q.fill('#nb', 'Body'); await q.click('#nsv'); await sleep(1200);
    const lst = (await (await fetch(U + '/api/news')).json()).news.find(n => n.title === 'Tall photo'); const sz = lst ? await q.evaluate(src => new Promise(ok => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => ok({ w: 0, h: 0 }); i.src = src; }), '/n/' + lst.id + '?v=' + lst.img) : { w: 0, h: 0 };
    ok(sz.w > 0 && sz.w <= 1200 && sz.h <= 1600 && near(sz.w / sz.h, 900 / 2400, 0.01), 'the saved picture is the shrunk one, ' + sz.w + ' x ' + sz.h + ', same shape (not cut)');
    ok(qe.length === 0, 'no admin page errors: ' + qe.join('|')); await cx.close();
  } catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); }
  await b.close(); srv.kill(); f.stop && f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();
