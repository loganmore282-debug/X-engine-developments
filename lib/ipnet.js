'use strict';
// IPv4 helpers: the tunnel address pool and turning address ranges into CIDR blocks.
const toInt = ip => { const p = String(ip).split('.'); if (p.length !== 4) return NaN; let n = 0; for (const x of p) { if (!/^\d{1,3}$/.test(x) || +x > 255) return NaN; n = n * 256 + +x; } return n; };
const toIp = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
function parseCidr(c) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(String(c || '').trim());
  if (!m) return null; const ip = toInt(m[1]); const bits = m[2] === undefined ? 32 : +m[2];
  if (isNaN(ip) || bits > 32) return null;
  const size = Math.pow(2, 32 - bits); const base = Math.floor(ip / size) * size;
  return { base, bits, size, text: toIp(base) + '/' + bits };
}
// a start address and a count (maybe not a power of two) -> list of CIDR strings
function rangeToCidrs(start, count) {
  const out = []; let s = start, left = count;
  while (left > 0) {
    let size = 1; while (size * 2 <= left && s % (size * 2) === 0 && size * 2 <= 4294967296) size *= 2;
    out.push(toIp(s) + '/' + (32 - Math.log2(size))); s += size; left -= size;
  }
  return out;
}
module.exports = { toInt, toIp, parseCidr, rangeToCidrs };
