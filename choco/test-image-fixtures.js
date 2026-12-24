'use strict';
// Test pictures made in memory (no files): a PNG of any size, with or without transparency and with an optional text note.
const zlib = require('zlib'), art = require('./art');
const crc = art.crc32;
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(4), c = Buffer.alloc(4); o.writeUInt32BE(d.length); c.writeUInt32BE(crc(b, 0, b.length) >>> 0); return Buffer.concat([o, b, c]); };
function png(w, hh, { alpha = false, text = '', flat = null } = {}) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hh, 4); ihdr[8] = 8; ihdr[9] = alpha ? 6 : 2;
  const bpp = alpha ? 4 : 3, raw = Buffer.alloc(hh * (1 + w * bpp));
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const o = y * (1 + w * bpp) + 1 + x * bpp; if (flat) { raw[o] = flat[0]; raw[o + 1] = flat[1]; raw[o + 2] = flat[2]; if (alpha) raw[o + 3] = 255; continue; } raw[o] = x * 255 / w; raw[o + 1] = y * 255 / hh; raw[o + 2] = 90; if (alpha) raw[o + 3] = (x + y) % 2 ? 255 : 128; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), text ? chunk('tEXt', Buffer.from('Comment\0' + text)) : Buffer.alloc(0), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
module.exports = { png, chunk };
