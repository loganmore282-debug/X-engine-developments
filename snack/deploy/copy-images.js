'use strict';
// Copies the admin-uploaded pictures (Admin > Banners, the Home banner, the announcement picture, the app icon and the PRODUCT pictures of
// Admin > Assets) from one Snack to another, e.g. from the Cameroon Snack to the Uganda copy.
//
//   node deploy/copy-images.js            copy what the Uganda Snack does not have yet
//   node deploy/copy-images.js --dry      only list what would be copied
//   node deploy/copy-images.js --overwrite  also replace pictures the Uganda Snack already has
//   node deploy/copy-images.js --no-icon  leave the app icon alone
//   node deploy/copy-images.js --no-products  leave the product pictures alone
//   node deploy/copy-images.js --by-position  match products by their place in the list instead of by their key (vip-1, vip-2 ...)
//
// Product pictures: only the picture of a product is copied -- never its name, price, cycle or anything else, which the Uganda Snack keeps as it is.
// A product is matched by its key (the short name Admin > Assets shows under it, e.g. vip-1).
//
// It talks to both servers on this machine through their own admin routes (so every check the admin panel does still applies) and reads
// the two admin passwords from the two secrets files, so you are never asked for them and they are never printed or saved anywhere.
// Nothing is deleted from either side and nothing is changed on the source.
//
// Settings (all optional):  SNACK_FROM_URL (http://127.0.0.1:3011)  SNACK_TO_URL (http://127.0.0.1:3012)
//   SNACK_FROM_SECRETS (/srv/snack-secrets/secrets.local.js)  SNACK_TO_SECRETS (/srv/snack-ug-secrets/secrets.local.js)
//   SNACK_FROM_KEY / SNACK_TO_KEY  -- the admin passwords themselves, used instead of the secrets files.
const http = require('http'), https = require('https'), path = require('path'), { URL } = require('url');

const args = process.argv.slice(2);
const DRY = args.includes('--dry'), OVERWRITE = args.includes('--overwrite'), NO_ICON = args.includes('--no-icon'), NO_PRODUCTS = args.includes('--no-products'), BY_POS = args.includes('--by-position');
const FROM = (process.env.SNACK_FROM_URL || 'http://127.0.0.1:3011').replace(/\/+$/, '');
const TO = (process.env.SNACK_TO_URL || 'http://127.0.0.1:3012').replace(/\/+$/, '');

function keyOf(envName, file) {
  const direct = String(process.env[envName] || '').trim();
  if (direct) return direct;
  try { return String(require(path.resolve(file)).ADMIN_KEY || '').trim(); }
  catch (e) { return ''; }
}
const FROM_KEY = keyOf('SNACK_FROM_KEY', process.env.SNACK_FROM_SECRETS || '/srv/snack-secrets/secrets.local.js');
const TO_KEY = keyOf('SNACK_TO_KEY', process.env.SNACK_TO_SECRETS || '/srv/snack-ug-secrets/secrets.local.js');

function req(base, key, method, route, body, binary) {
  return new Promise((resolve, reject) => {
    const u = new URL(base + route);
    const lib = u.protocol === 'https:' ? https : http;
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const r = lib.request({
      hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method,
      headers: Object.assign({ Authorization: 'Bearer ' + key }, data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}),
      timeout: 60000,
    }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (binary) return resolve({ status: res.statusCode, buf, type: res.headers['content-type'] || '' });
        let j = null; try { j = JSON.parse(buf.toString('utf8')); } catch (_) {}
        resolve({ status: res.statusCode, json: j });
      });
    });
    r.on('timeout', () => r.destroy(new Error('timed out')));
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
const fail = (msg) => { console.error('\n' + msg + '\nNothing was changed.'); process.exit(1); };
const kb = s => Math.round(String(s || '').length * 0.75 / 1024) + ' KB';

(async () => {
  console.log('Copy pictures:  ' + FROM + '  ->  ' + TO + (DRY ? '   (dry run: nothing will be written)' : '') + (OVERWRITE ? '   (replacing pictures that already exist)' : ''));
  if (!FROM_KEY) fail('Could not read the admin password of the source Snack (set SNACK_FROM_KEY or SNACK_FROM_SECRETS).');
  if (!TO_KEY) fail('Could not read the admin password of the destination Snack (set SNACK_TO_KEY or SNACK_TO_SECRETS).');
  if (FROM === TO) fail('The source and the destination are the same server.');

  // Both must answer, and both passwords must be accepted, BEFORE anything is written.
  let src, dst;
  try { src = await req(FROM, FROM_KEY, 'GET', '/admin/snack-images'); } catch (e) { fail('Cannot reach the source Snack at ' + FROM + ' (' + e.message + '). Is it running? Check with: pm2 list'); }
  try { dst = await req(TO, TO_KEY, 'GET', '/admin/snack-images'); } catch (e) { fail('Cannot reach the destination Snack at ' + TO + ' (' + e.message + '). Is it running? Check with: pm2 list'); }
  const denied = (r, name) => r.status === 401 ? name + ' did not accept its admin password. If it has the admin 6-digit code switched on, the raw password is refused by design: switch that off for a moment, or copy the pictures by hand in the admin panel.' : (r.status !== 200 || !r.json || r.json.status !== 'success') ? name + ' answered with an error (' + r.status + ').' : '';
  const bad = denied(src, 'The source Snack') || denied(dst, 'The destination Snack');
  if (bad) fail(bad);

  const results = [];
  const note = (name, state, extra) => { results.push({ name, state }); console.log('  ' + (state === 'copied' ? '[copied] ' : state === 'would copy' ? '[would copy] ' : state === 'kept' ? '[kept]   ' : state === 'empty' ? '[empty]  ' : '[FAILED] ') + name + (extra ? '   ' + extra : '')); };

  async function copyOne(name, image, existing, set) {
    if (!image) return note(name, 'empty', 'nothing on the source');
    if (existing && !OVERWRITE) return note(name, 'kept', 'the destination already has one');
    if (DRY) return note(name, 'would copy', kb(image));
    try {
      const r = await set(image);
      if (r.status === 200 && r.json && r.json.status === 'success') note(name, 'copied', kb(image));
      else note(name, 'failed', (r.json && r.json.message) || ('error ' + r.status));
    } catch (e) { note(name, 'failed', e.message); }
  }

  console.log('\nPictures (Admin > Banners):');
  const slots = Object.keys(src.json).filter(k => k !== 'status' && k !== 'icons' && k !== 'pay');
  for (const slot of slots) {
    await copyOne(slot, src.json[slot], dst.json[slot], img => req(TO, TO_KEY, 'POST', '/admin/snack-image/set', { slot, image: img }));
  }
  console.log('\nPayment page pictures (Admin > Banners > Payment pages):');
  for (const slot of Object.keys(src.json.pay || {})) {
    await copyOne(slot, src.json.pay[slot], (dst.json.pay || {})[slot], img => req(TO, TO_KEY, 'POST', '/admin/snack-image/set', { slot, image: img }));
  }
  console.log('\nIcons (Admin > Banners > icons):');
  for (const slot of Object.keys(src.json.icons || {})) {
    await copyOne(slot, src.json.icons[slot], (dst.json.icons || {})[slot], img => req(TO, TO_KEY, 'POST', '/admin/snack-image/set', { slot, image: img }));
  }

  console.log('\nHome banner and announcement picture:');
  try {
    const a = await req(FROM, FROM_KEY, 'GET', '/admin/banner'), b = await req(TO, TO_KEY, 'GET', '/admin/banner');
    await copyOne('home banner', a.json && a.json.image, b.json && b.json.image, img => req(TO, TO_KEY, 'POST', '/admin/banner/set', { image: img }));
  } catch (e) { note('home banner', 'failed', e.message); }
  try {
    const a = await req(FROM, FROM_KEY, 'GET', '/admin/announcement-image'), b = await req(TO, TO_KEY, 'GET', '/admin/announcement-image');
    await copyOne('announcement picture', a.json && a.json.image, b.json && b.json.image, img => req(TO, TO_KEY, 'POST', '/admin/announcement-image/set', { image: img }));
  } catch (e) { note('announcement picture', 'failed', e.message); }

  if (!NO_PRODUCTS) {
    console.log('\nProduct pictures (Admin > Assets):' + (BY_POS ? '   (matched by position)' : '   (matched by key)'));
    try {
      const a = await req(FROM, FROM_KEY, 'GET', '/admin/products'), b = await req(TO, TO_KEY, 'GET', '/admin/products');
      const okList = r => r.status === 200 && r.json && r.json.status === 'success' && Array.isArray(r.json.products);
      if (!okList(a) || !okList(b)) note('products', 'failed', 'could not read the product lists');
      else {
        const live = l => l.filter(p => p && !p.deleted);
        const A = live(a.json.products), B = live(b.json.products);
        const toSave = [];
        A.forEach((sp, i) => {
          const label = (sp.name || sp.key) + ' (' + sp.key + ')';
          const dp = BY_POS ? B[i] : B.find(x => x.key === sp.key);
          if (!sp.image) return note('product ' + label, 'empty', 'no picture on the source');
          if (!dp) return note('product ' + label, 'failed', BY_POS ? 'the destination has no product at position ' + (i + 1) : 'the destination has no product with this key (add --by-position to match by place in the list)');
          if (dp.image && !OVERWRITE) return note('product ' + label, 'kept', 'the destination product "' + (dp.name || dp.key) + '" already has a picture');
          if (DRY) return note('product ' + label, 'would copy', kb(sp.image) + '  ->  ' + (dp.name || dp.key));
          toSave.push({ label, sp, dp });
        });
        if (toSave.length) {
          // The destination's own product (its own name, price and the rest) is sent back with ONLY the picture swapped, in one save.
          const body = { products: toSave.map(t => Object.assign({}, t.dp, { image: t.sp.image, oldKey: t.dp.key })) };
          const r = await req(TO, TO_KEY, 'POST', '/admin/products/save', body);
          if (r.status === 200 && r.json && r.json.status === 'success') toSave.forEach(t => note('product ' + t.label, 'copied', kb(t.sp.image) + '  ->  ' + (t.dp.name || t.dp.key)));
          else toSave.forEach(t => note('product ' + t.label, 'failed', (r.json && r.json.message) || ('error ' + r.status)));
        }
      }
    } catch (e) { note('products', 'failed', e.message); }
  }

  if (!NO_ICON) {
    console.log('\nApp icon:');
    try {
      const a = await req(FROM, FROM_KEY, 'GET', '/admin/brand-assets'), b = await req(TO, TO_KEY, 'GET', '/admin/brand-assets');
      if (!(a.json && a.json.appIconCustom)) note('app icon', 'empty', 'the source still has the standard icon');
      else if (b.json && b.json.appIconCustom && !OVERWRITE) note('app icon', 'kept', 'the destination already has its own');
      else if (DRY) note('app icon', 'would copy', '512 and 192');
      else {
        const big = await req(FROM, FROM_KEY, 'GET', '/public/app-icon-512.png', undefined, true);
        const small = await req(FROM, FROM_KEY, 'GET', '/public/app-icon-192.png', undefined, true);
        const url = r => 'data:image/png;base64,' + r.buf.toString('base64');
        if (big.status !== 200 || small.status !== 200 || !/png/.test(big.type + small.type)) note('app icon', 'failed', 'could not read the source icons');
        else {
          const r = await req(TO, TO_KEY, 'POST', '/admin/app-icon/set', { png512: url(big), png192: url(small) });
          if (r.status === 200 && r.json && r.json.status === 'success') note('app icon', 'copied', '512 and 192');
          else note('app icon', 'failed', (r.json && r.json.message) || ('error ' + r.status));
        }
      }
    } catch (e) { note('app icon', 'failed', e.message); }
  }

  const n = s => results.filter(r => r.state === s).length;
  console.log('\nDone: ' + n('copied') + ' copied' + (n('would copy') ? ', ' + n('would copy') + ' would be copied' : '') + ', ' + n('kept') + ' kept, ' + n('empty') + ' empty on the source, ' + n('failed') + ' failed.');
  if (n('kept')) console.log('"kept" means the Uganda Snack already has that picture. Add --overwrite to replace them.');
  if (!DRY && n('copied')) console.log('Now reload the Uganda admin page, and fully close and reopen the Uganda app. The pictures can take up to a minute to show.');
  process.exit(n('failed') ? 2 : 0);
})().catch(e => { console.error('Stopped: ' + e.message); process.exit(1); });
