'use strict';
// Choco pictures: the list of places in the member app that show art the owner can replace (SLOTS), and everything needed to accept an upload safely
// without a graphics library: recognise the file by its first bytes (never by its name or declared type), read its size from the header, throw away
// metadata (camera, GPS, text, XMP) WITHOUT re-encoding, so the picture the owner chose is stored byte-for-byte as sharp as it was sent.
//
// SVG is never accepted: an SVG is a program (scripts, external loads) and would be an XSS door the moment it is served from the API host.
// GIF is not accepted for new uploads either (old uploads that are already stored as GIF keep working).
// A photo's orientation tag is the one piece of metadata that changes how the picture looks, so it is kept (rewritten as a tiny clean EXIF block).
//
// Every slot lists what the app does with it, so IMAGE-SLOTS.md, the admin "Pictures" tab and the validation limits all come from this one table.
//   w, h        CSS pixels the app shows it at (the largest place)         rw, rh   recommended upload size in pixels (about 3x, the phone's density)
//   alpha       true = a cut-out (icon, illustration): upload a PNG or WebP WITH transparency        max   longest side accepted (never upscale; the admin tab downsizes to this)
//   file        the built-in picture that shows until something is uploaded (design/art/<file>, also in user/art)
//   legacy      older storage this slot used to have (read once and moved into the new store)
const SLOTS = [
  // key, group, label, where, w, h, rw, rh, alpha, built-in file, max
  ['logo', 'Brand', 'Logo', 'Top bar (next to the name), sign-in pages, loading ring, centre button of the bottom bar, wheel hub, About page, App Download', 53, 53, 512, 512, true, 'logo-mark.svg', 1024],
  ['authhero', 'Brand', 'Sign-in background', 'Band at the top of Log In, Sign Up and Forgot Password', 390, 250, 1170, 750, false, '', 2000],
  ['home', 'Home', 'Home banner 1', 'First slide of the Home carousel', 366, 156, 1098, 468, false, 'hero-1.webp', 2400],
  ['banner2', 'Home', 'Home banner 2', 'Second slide of the Home carousel', 366, 156, 1098, 468, false, 'hero-2.webp', 2400],
  ['banner3', 'Home', 'Home banner 3', 'Third slide of the Home carousel', 366, 156, 1098, 468, false, 'hero-3.webp', 2400],
  ['salaryweekly', 'Home', 'Weekly Salary icon', 'Weekly Salary card on Home', 91, 70, 273, 210, true, 'salary-weekly.webp', 900],
  ['salarymonthly', 'Home', 'Monthly Salary icon', 'Monthly Salary card on Home', 91, 70, 273, 210, true, 'salary-monthly.webp', 900],
  ['salaryannual', 'Home', 'Annual Salary icon', 'Annual Salary card on Home', 91, 70, 273, 210, true, 'salary-annual.webp', 900],
  ['promo', 'Home', 'Promo banner', 'Wide banner under the Salary cards on Home', 366, 143, 1098, 429, false, 'promo-banner.webp', 2400],
  ['checkinbanner', 'Rewards', 'Daily Check-in banner', 'Top of the Daily Check-in page', 366, 150, 1098, 450, false, '', 2400],
  ['luckyhero', 'Rewards', 'Lucky Draw picture', 'Top card of the Lucky Draw page', 100, 90, 300, 270, true, 'lucky-hero.svg', 900],
  ['giftcode', 'Rewards', 'Gift Code picture', 'Top card of the Gift Code page', 104, 104, 312, 312, true, 'spot-gift.webp', 900],
  ['redeemtoken', 'Rewards', 'Redeem Points: token item', 'Redeem Points items that give Lucky Draw tokens (when the item has no picture)', 76, 76, 240, 240, true, 'empty-ticket.svg', 900],
  ['redeemcash', 'Rewards', 'Redeem Points: cash item', 'Redeem Points items that give cash (when the item has no picture)', 76, 76, 240, 240, true, 'spot-wallet.svg', 900],
  ['salarypageweekly', 'Salary pages', 'Weekly Salary page picture', 'Top card of the Weekly Salary page', 104, 104, 312, 312, true, 'salary-page-weekly.webp', 900],
  ['salarypagemonthly', 'Salary pages', 'Monthly Salary page picture', 'Top card of the Monthly Salary page', 104, 104, 312, 312, true, 'salary-page-monthly.webp', 900],
  ['salarypageannual', 'Salary pages', 'Annual Salary page picture', 'Top card of the Annual Salary page', 104, 104, 312, 312, true, 'salary-page-annual.webp', 900],
  ['profilebanner', 'Profile', 'Profile banner', 'Banner on the Profile page', 362, 155, 1086, 465, false, 'profile-banner.webp', 2400],
  ['announcement', 'Profile', 'Announcement picture', 'Top of the announcement sheet', 390, 128, 1170, 384, false, 'profile-banner.webp', 2400],
  ['helpbanner', 'Profile', 'Help Center banner', 'Top of the Help Center page', 366, 140, 1098, 420, false, '', 2400],
  ['appdownload', 'Profile', 'App Download picture', 'Right side of the App Download card (replaces the phone drawing)', 132, 200, 396, 600, true, '', 1200],
  ['product1', 'Shop', 'Product picture 1 (default)', 'Product 1 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-1.svg', 1200],
  ['product2', 'Shop', 'Product picture 2 (default)', 'Product 2 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-2.svg', 1200],
  ['product3', 'Shop', 'Product picture 3 (default)', 'Product 3 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-3.svg', 1200],
  ['product4', 'Shop', 'Product picture 4 (default)', 'Product 4 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-4.svg', 1200],
  ['product5', 'Shop', 'Product picture 5 (default)', 'Product 5 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-5.svg', 1200],
  ['product6', 'Shop', 'Product picture 6 (default)', 'Product 6 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-6.svg', 1200],
  ['product7', 'Shop', 'Product picture 7 (default)', 'Product 7 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-7.svg', 1200],
  ['product8', 'Shop', 'Product picture 8 (default)', 'Product 8 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-8.svg', 1200],
  ['product9', 'Shop', 'Product picture 9 (default)', 'Product 9 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-9.svg', 1200],
  ['product10', 'Shop', 'Product picture 10 (default)', 'Product 10 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-10.svg', 1200],
  ['product11', 'Shop', 'Product picture 11 (default)', 'Product 11 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-11.svg', 1200],
  ['product12', 'Shop', 'Product picture 12 (default)', 'Product 12 when the product has no picture of its own', 75, 75, 450, 450, false, 'product-12.svg', 1200],
  ['linkpreview', 'Link preview', 'Link preview picture', 'The card shown when a link to the app is pasted into WhatsApp, Telegram, Facebook or X (the wide picture under the title and text)', 400, 210, 1200, 630, false, '', 2400],
  ['emptybox', 'Empty states', 'Empty: box', 'Nothing here yet (shop, orders, errors)', 140, 120, 420, 360, true, 'empty-box.webp', 900],
  ['emptybell', 'Empty states', 'Empty: bell', 'No notifications', 140, 120, 420, 360, true, 'empty-bell.svg', 900],
  ['emptyreceipt', 'Empty states', 'Empty: receipt', 'No transactions or claims yet', 140, 120, 420, 360, true, 'empty-receipt.svg', 900],
  ['emptyteam', 'Empty states', 'Empty: team', 'No team members yet', 140, 120, 420, 360, true, 'empty-team.webp', 900],
  ['emptyticket', 'Empty states', 'Empty: ticket', 'Lucky Draw paused, no tokens', 140, 120, 420, 360, true, 'empty-ticket.svg', 900],
].map(r => ({ key: r[0], group: r[1], label: r[2], where: r[3], w: r[4], h: r[5], rw: r[6], rh: r[7], alpha: r[8], builtin: r[9], max: r[10] }));
const SLOT_KEYS = SLOTS.map(s => s.key);
const SLOT_BY_KEY = Object.fromEntries(SLOTS.map(s => [s.key, s]));
// Slots that used to live in other places (before the Pictures tab). Value = how the old document is addressed (see server.js: migrateLegacyArt).
const LEGACY = { logo: 'choco-logo', authhero: 'choco-authhero', banner2: 'choco-banner2', banner3: 'choco-banner3', checkinbanner: 'choco-checkinbanner', promo: 'choco-promo', home: 'home', announcement: 'announcement', helpbanner: 'help' };

const MAX_BYTES = 6 * 1024 * 1024;      // one upload
const MIN_SIDE = 16, MAX_SIDE = 6000;   // a picture outside these is a mistake, whatever the slot
const MAX_PIXELS = 36e6;

// ── CRC-32 (PNG chunks) ──
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf, start, end) { let c = 0xffffffff; for (let i = start; i < end; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return '';
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG' && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(buf.toString('latin1', 0, 6))) return 'gif';
  return '';
}
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif' };
const fail = (why) => { const e = new Error(why); e.art = true; throw e; };

// ── PNG ──  keeps the chunks that change how it looks (colour, transparency, gamma, profile), drops text / time / EXIF / animation
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT']);
function cleanPng(buf) {
  let p = 8, w = 0, h = 0, ctype = -1, trns = false, idat = false, end = false; const out = [buf.subarray(0, 8)];
  while (p + 12 <= buf.length && !end) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8);
    if (len > buf.length - p - 12) fail('The PNG file is damaged (a section runs past the end).');
    if (crc32(buf, p + 4, p + 8 + len) !== buf.readUInt32BE(p + 8 + len)) fail('The PNG file is damaged (checksum).');
    if (p === 8) { if (type !== 'IHDR' || len !== 13) fail('The PNG file is damaged (no header).'); w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); ctype = buf[p + 17]; }
    if (type === 'tRNS') trns = true; if (type === 'IDAT') idat = true; if (type === 'IEND') end = true;
    if (PNG_KEEP.has(type)) out.push(buf.subarray(p, p + 12 + len));
    p += 12 + len;
  }
  if (!end || !idat) fail('The PNG file is damaged (no picture data).');
  return { buf: Buffer.concat(out), w, h, alpha: ctype === 4 || ctype === 6 || trns };
}

// ── JPEG ──  keeps everything the decoder needs (JFIF, ICC profile, Adobe colour flag, tables) and the picture; drops EXIF/XMP/Photoshop/comments.
// The EXIF orientation number is kept as a minimal clean EXIF block, or a phone photo would show on its side.
function exifOrientation(seg) {   // seg = payload after "Exif\0\0"
  try {
    if (seg.length < 14) return 1; const le = seg.toString('latin1', 0, 2) === 'II';
    const u16 = o => le ? seg.readUInt16LE(o) : seg.readUInt16BE(o), u32 = o => le ? seg.readUInt32LE(o) : seg.readUInt32BE(o);
    if (u16(2) !== 42) return 1; const ifd = u32(4); if (ifd + 2 > seg.length) return 1; const n = u16(ifd);
    for (let i = 0; i < n && ifd + 2 + i * 12 + 12 <= seg.length; i++) { const o = ifd + 2 + i * 12; if (u16(o) === 0x0112) { const v = u16(o + 8); return v >= 1 && v <= 8 ? v : 1; } }
  } catch (_) {}
  return 1;
}
function cleanJpeg(buf) {
  let p = 2, w = 0, h = 0, orient = 1, sof = false; const out = [buf.subarray(0, 2)]; const keepApp = [];
  while (p < buf.length) {
    if (buf[p] !== 0xff) fail('The JPEG file is damaged.');
    while (buf[p] === 0xff && p < buf.length) p++;           // fill bytes
    const m = buf[p++];
    if (m === 0xd9) break;                                     // EOI
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue;      // standalone markers
    if (p + 2 > buf.length) fail('The JPEG file is damaged.');
    const len = buf.readUInt16BE(p); if (len < 2 || p + len > buf.length) fail('The JPEG file is damaged.');
    const seg = buf.subarray(p + 2, p + len), whole = buf.subarray(p - 2, p + len);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (len < 8) fail('The JPEG file is damaged.'); h = seg.readUInt16BE(1); w = seg.readUInt16BE(3); sof = true; out.push(whole);
    } else if (m === 0xda) {                                    // start of scan: the rest is picture data, copied as it is
      if (!sof) fail('The JPEG file is damaged (no size).');
      out.push(buf.subarray(p - 2)); p = buf.length; break;
    } else if (m === 0xe1 && seg.toString('latin1', 0, 6) === 'Exif\0\0') { orient = exifOrientation(seg.subarray(6)); }
    else if (m === 0xe0 || (m === 0xe2 && seg.toString('latin1', 0, 11) === 'ICC_PROFILE') || m === 0xee || (m >= 0xdb && m <= 0xdf && m !== 0xde) || m === 0xc4 || m === 0xdd) out.push(whole);
    // everything else (APP1 XMP, APP13 Photoshop, COM, other APPn) is dropped
    p += len;
  }
  if (!sof || !w || !h) fail('The JPEG file is damaged (no size).');
  let body = Buffer.concat(out);
  if (orient > 1) {
    // a minimal EXIF block holding only the orientation: "Exif\0\0" + TIFF header (big endian) + one IFD entry (tag 0x0112, SHORT, 1 value)
    const ex = Buffer.alloc(36); ex.writeUInt16BE(0xffe1, 0); ex.writeUInt16BE(34, 2); ex.write('Exif\0\0', 4, 'latin1');
    ex.write('MM', 10, 'latin1'); ex.writeUInt16BE(42, 12); ex.writeUInt32BE(8, 14);
    ex.writeUInt16BE(1, 18); ex.writeUInt16BE(0x0112, 20); ex.writeUInt16BE(3, 22); ex.writeUInt32BE(1, 24); ex.writeUInt16BE(orient, 28);
    body = Buffer.concat([body.subarray(0, 2), ex, body.subarray(2)]);
  }
  return { buf: body, w, h, alpha: false, orient };
}

// ── WebP ──  keeps the picture, colour profile and transparency, drops EXIF / XMP, refuses animation
function cleanWebp(buf) {
  if (buf.readUInt32LE(4) + 8 > buf.length) fail('The WebP file is damaged.');
  const chunks = []; let p = 12, w = 0, h = 0, alpha = false, hasVp8x = false, vp8 = false;
  const total = Math.min(buf.length, buf.readUInt32LE(4) + 8);
  while (p + 8 <= total) {
    const id = buf.toString('latin1', p, p + 4), len = buf.readUInt32LE(p + 4), pad = len & 1;
    if (p + 8 + len > total) fail('The WebP file is damaged.');
    const data = buf.subarray(p + 8, p + 8 + len);
    if (id === 'ANIM' || id === 'ANMF') fail('Animated pictures are not accepted. Use a still picture.');
    if (id === 'VP8X') { if (len < 10) fail('The WebP file is damaged.'); hasVp8x = true; if (data[0] & 0x02) fail('Animated pictures are not accepted. Use a still picture.'); alpha = !!(data[0] & 0x10); w = 1 + (data[4] | data[5] << 8 | data[6] << 16); h = 1 + (data[7] | data[8] << 8 | data[9] << 16); }
    else if (id === 'VP8 ') { vp8 = true; if (len < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) fail('The WebP file is damaged.'); if (!w) { w = data.readUInt16LE(6) & 0x3fff; h = data.readUInt16LE(8) & 0x3fff; } }
    else if (id === 'VP8L') { vp8 = true; if (len < 5 || data[0] !== 0x2f) fail('The WebP file is damaged.'); if (!w) { const b = data.readUInt32LE(1); w = (b & 0x3fff) + 1; h = ((b >> 14) & 0x3fff) + 1; alpha = !!((b >> 28) & 1); } }
    else if (id === 'ALPH') alpha = true;
    if (id !== 'EXIF' && id !== 'XMP ') chunks.push(buf.subarray(p, p + 8 + len + pad));
    p += 8 + len + pad;
  }
  if (!vp8 || !w || !h) fail('The WebP file is damaged (no picture).');
  const body = Buffer.concat(chunks);
  if (hasVp8x) { for (const c of chunks) if (c.toString('latin1', 0, 4) === 'VP8X') c[8] &= ~(0x08 | 0x04); }   // no EXIF / XMP any more
  const head = Buffer.alloc(12); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length + 4, 4); head.write('WEBP', 8, 'latin1');
  return { buf: Buffer.concat([head, Buffer.from(body)]), w, h, alpha };
}

function gifSize(buf) { return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) }; }

// inspect(buf, slotKey?) -> { type, mime, ext, w, h, alpha, buf (cleaned), bytes, warnings:[] }  or throws an Error with .art = true and a message for the owner
function inspect(raw, slotKey, opts) {
  opts = opts || {};
  if (!Buffer.isBuffer(raw) || !raw.length) fail('No picture was sent.');
  if (raw.length > (opts.maxBytes || MAX_BYTES)) fail('That file is too big (' + (raw.length / 1048576).toFixed(1) + ' MB). The most accepted is ' + ((opts.maxBytes || MAX_BYTES) / 1048576).toFixed(0) + ' MB.');
  const head = raw.toString('latin1', 0, 400).toLowerCase();
  if (/<svg|<\?xml|<!doctype|<html|<script/.test(head)) fail('SVG and web files are not accepted. Use a PNG, JPEG or WebP picture.');
  const type = sniff(raw);
  if (!type || (type === 'gif' && !opts.allowGif)) fail('That is not a PNG, JPEG or WebP picture.');
  let r;
  if (type === 'png') r = cleanPng(raw); else if (type === 'jpeg') r = cleanJpeg(raw); else if (type === 'webp') r = cleanWebp(raw);
  else { const g = gifSize(raw); r = { buf: raw, w: g.w, h: g.h, alpha: true }; }
  if (r.w < MIN_SIDE || r.h < MIN_SIDE) fail('The picture is too small (' + r.w + ' x ' + r.h + ' pixels).');
  if (r.w > MAX_SIDE || r.h > MAX_SIDE || r.w * r.h > MAX_PIXELS) fail('The picture is too large (' + r.w + ' x ' + r.h + ' pixels). Make it smaller than ' + MAX_SIDE + ' pixels on each side.');
  if (Math.max(r.w / r.h, r.h / r.w) > 8) fail('The picture is too long and thin (' + r.w + ' x ' + r.h + ').');
  const warnings = []; const s = slotKey && SLOT_BY_KEY[slotKey];
  if (s) {
    if (Math.max(r.w, r.h) > s.max) fail('The picture is bigger than needed (' + r.w + ' x ' + r.h + '). The most this place can use is ' + s.max + ' pixels on the long side; the admin Pictures tab shrinks it for you.');
    if (r.w < s.rw * 0.66 && r.h < s.rh * 0.66) warnings.push('Small for this place (' + r.w + ' x ' + r.h + '; about ' + s.rw + ' x ' + s.rh + ' looks sharp on phones).');
    if (s.alpha && !r.alpha && type !== 'gif') warnings.push('This place looks best with a transparent PNG or WebP.');
  }
  return { type, mime: MIME[type], ext: EXT[type], w: r.w, h: r.h, alpha: !!r.alpha, buf: r.buf, bytes: r.buf.length, warnings };
}

// "data:image/png;base64,...." -> Buffer (null when it is not one)
function dataUrlToBuffer(s) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(s || '')); if (!m) return null;
  try { return Buffer.from(m[2], 'base64'); } catch (_) { return null; }
}

// The files made from the uploaded LOGO (the admin panel draws them in the browser with a canvas, from the same upload, and sends them with it; the server
// checks each one is a PNG of exactly this size). One logo upload replaces the built-in C in the app, the installed-app icons (manifest), the favicon,
// the Apple home-screen icon, the push-notification icon and the link-preview picture.
//   key        name in the upload             file       address /public/brand/<file> (also the built-in fallback name in user/)
//   maskable   Android may crop it to a circle or squircle: the picture sits inside the middle 80% on a solid colour
const BRAND_FILES = [
  { key: 'icon192', file: 'icon-192.png', w: 192, h: 192, max: 120 * 1024, fallback: 'icon-192.png', use: 'Installed-app icon, push notification icon' },
  { key: 'icon512', file: 'icon-512.png', w: 512, h: 512, max: 400 * 1024, fallback: 'icon-512.png', use: 'Installed-app icon (large), splash' },
  { key: 'maskable512', file: 'icon-maskable-512.png', w: 512, h: 512, max: 400 * 1024, fallback: 'icon-512.png', use: 'Android adaptive (round / rounded) icon, padded' },
  { key: 'apple180', file: 'apple-touch-icon.png', w: 180, h: 180, max: 120 * 1024, fallback: 'icon-192.png', use: 'iPhone / iPad home-screen icon (opaque)' },
  { key: 'favicon64', file: 'favicon.png', w: 64, h: 64, max: 60 * 1024, fallback: 'icon-192.png', use: 'Browser tab icon' },
  { key: 'og1200', file: 'og-image.png', w: 1200, h: 630, max: 500 * 1024, fallback: 'link-preview.jpg', use: 'Link-preview picture' },
];
module.exports = { BRAND_FILES, SLOTS, SLOT_KEYS, SLOT_BY_KEY, LEGACY, MAX_BYTES, MIME, EXT, sniff, inspect, dataUrlToBuffer, crc32 };
