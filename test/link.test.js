'use strict';
// Link preview: the title, text and banner that WhatsApp / Telegram / Facebook show for the site's link. The server puts them into the page it sends,
// so a crawler that never runs scripts still sees them. Run: NODE_PATH=$(npm root -g) node test/link.test.js [screenshot-folder]
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms)), out = process.argv[2] || path.join(os.tmpdir(), 'kt-link'); fs.mkdirSync(out, { recursive: true });
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const get = (port, p, host) => new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port, path: p, headers: host ? { Host: host } : {} }, x => { const c = []; x.on('data', d => c.push(d)); x.on('end', () => res({ status: x.statusCode, type: x.headers['content-type'] || '', body: Buffer.concat(c) })); }); r.on('error', rej); r.end(); });
(async () => {
  const f = fakes(), fp = await f.start(), port = 4700 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js', TRUST_PROXY: '1' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b, key) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: Object.assign({ 'Content-Type': 'application/json' }, key === false ? {} : { 'x-admin-key': 'adminkey123' }), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { status: r.status, j }; };
  const meta = (h, k) => { const m = new RegExp('<meta (?:property|name)="' + k + '" content="([^"]*)"').exec(h); return m ? m[1] : null; };
  const b = await chromium.launch();
  try {
    // ---------- 1. before anything is set: sensible wording, no banner ----------
    let r = await get(port, '/'), h = r.body.toString();
    ok(r.status === 200 && /<title>pawaTips<\/title>/.test(h), 'the page keeps its title (' + h.slice(h.indexOf('<title>'), h.indexOf('<title>') + 40) + ')');
    ok(meta(h, 'og:title') === 'pawaTips' && /Football tips/.test(meta(h, 'og:description') || '') && meta(h, 'description') === meta(h, 'og:description'), 'default title and text are in the page');
    ok(meta(h, 'og:image') === null && meta(h, 'twitter:card') === 'summary', 'no banner yet -> a small card, no image tag');
    ok((await get(port, '/link-image')).status === 404, 'no banner -> /link-image is 404');
    ok((h.match(/<title>/g) || []).length === 1, 'exactly one <title>');
    // ---------- 2. only the admin can change it ----------
    ok((await A('/link', 'PUT', { title: 'x', text: 'y' }, false)).status === 401, 'no admin key -> refused');
    // ---------- 3. title and text, with hostile characters ----------
    r = await A('/link', 'PUT', { title: 'Win big "today" <script>alert(1)</script> & more', text: 'Tips for <b>every</b> match' });
    ok(r.status === 200 && r.j.ok && r.j.link.title.indexOf('<') < 0, 'saved, angle brackets removed (' + (r.j && r.j.link && r.j.link.title) + ')');
    h = (await get(port, '/')).body.toString();
    ok(!/<script>alert/.test(h) && /&quot;today&quot;/.test(h) && /&amp; more/.test(h), 'quotes and & are escaped in the page, no script injected');
    ok(/<title>Win big/.test(h) && (h.match(/<title>/g) || []).length === 1, 'the title follows what the admin set');
    r = await A('/link', 'PUT', { title: 'A'.repeat(300), text: 'B'.repeat(900) });
    ok(r.j.link.title.length === 70 && r.j.link.text.length === 200, 'title is cut to 70 and text to 200 characters');
    r = await A('/link', 'PUT', { title: '', text: '' }); h = (await get(port, '/')).body.toString();
    ok(meta(h, 'og:title') === 'pawaTips', 'empty boxes -> the standard wording again');
    // ---------- 4. a banner ----------
    r = await A('/link', 'PUT', { title: 'pawaTips', text: 'Fresh tips', image: 'data:image/png;base64,' + PNG });
    ok(r.status === 200 && r.j.link.hasImage, 'banner saved');
    h = (await get(port, '/', 'pawatips.site')).body.toString();
    ok(/^http:\/\/pawatips\.site\/link-image\?v=\d+$/.test(meta(h, 'og:image') || ''), 'og:image is a full address on the host the link was opened on (' + meta(h, 'og:image') + ')');
    ok(meta(h, 'twitter:card') === 'summary_large_image' && meta(h, 'twitter:image') === meta(h, 'og:image'), 'big card with the same image for Twitter-style apps');
    const img = await get(port, '/link-image'); ok(img.status === 200 && /image\/png/.test(img.type) && img.body.length > 50, 'the banner itself is served as a PNG');
    r = await A('/link', 'PUT', { image: 'data:image/png;base64,' + Buffer.alloc(420 * 1024, 1).toString('base64') }); ok(r.status === 400, 'a picture over 400 KB is refused');
    r = await A('/link', 'PUT', { image: 'data:image/png;base64,AAAA' }); ok(r.status === 400, 'a file that is not a real picture is refused');
    ok((await get(port, '/link-image')).status === 200, 'a refused upload keeps the old banner');
    // ---------- 5. a fake host cannot put markup in the page ----------
    h = (await get(port, '/', 'evil"><script>alert(1)</script>')).body.toString();
    ok(!/evil/.test(h) && !/<script>alert/.test(h) && meta(h, 'og:image') === null && meta(h, 'og:url') === null, 'a hostile Host header adds nothing to the page');
    r = await get(port, '/some/unknown/page'); ok(r.status === 404 && /og:title/.test(r.body.toString()), 'the app fallback page carries the preview too');
    // ---------- 6. saving the other settings does not wipe it ----------
    const before = (await A('/settings')).j.link; await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true });
    const after = (await A('/settings')).j.link; ok(after.hasImage && after.title === before.title && after.imgAt === before.imgAt, 'saving the main settings keeps the link preview');
    await A('/maintenance', 'PUT', { on: false, title: '', text: '' }); ok((await A('/settings')).j.link.hasImage, 'maintenance changes keep it too');
    // ---------- 7. the admin card ----------
    const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('.nav'); await p.click('.nav [data-tab=set]').catch(() => {}); await sleep(900);
    ok(await p.locator('#lkt').count() === 1 && await p.locator('#lksv').count() === 1, 'Settings has the Link preview card');
    await p.locator('#lkt').scrollIntoViewIfNeeded(); await p.fill('#lkt', 'Typed title'); ok((await p.textContent('#lkpt')) === 'Typed title', 'the preview updates while typing');
    await p.fill('#lkx', 'Typed text'); await p.click('#lksv'); await sleep(900);
    h = (await get(port, '/')).body.toString(); ok(meta(h, 'og:title') === 'Typed title' && meta(h, 'og:description') === 'Typed text', 'Save link preview -> the page changes');
    await p.locator('#lkt').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(out, 'admin-link.png') });
    await p.click('#lkrm'); await sleep(300); await p.click('.dlg .go, .dlg .btn:not(.cancel), #ok, #dyes').catch(() => {}); await sleep(900);
    ok(errs.length === 0, 'no page errors (' + errs.join(' | ').slice(0, 120) + ')');
    r = await A('/link', 'PUT', { title: 'T', text: 'X', removeImage: true }); h = (await get(port, '/')).body.toString();
    ok(meta(h, 'og:image') === null && (await get(port, '/link-image')).status === 404 && meta(h, 'twitter:card') === 'summary', 'removing the banner -> no image tag, /link-image is 404');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  await b.close(); srv.kill(); await f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();
