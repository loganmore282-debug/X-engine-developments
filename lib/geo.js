'use strict';
// Uganda's internet address ranges, from the African regional registry's public list.
const { toInt, rangeToCidrs, parseCidr } = require('./ipnet');
function parseAfrinic(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const f = line.trim().split('|');
    if (f.length < 7 || f[1] !== 'UG' || f[2] !== 'ipv4') continue;
    if (f[6] !== 'allocated' && f[6] !== 'assigned') continue;
    const s = toInt(f[3]), n = +f[4];
    if (isNaN(s) || !(n > 0) || n > 16777216) continue;
    out.push(...rangeToCidrs(s, n));
  }
  return out;
}
function parseZone(text) { const out = []; for (const l of String(text || '').split('\n')) { const c = parseCidr(l); if (c && c.bits >= 8) out.push(c.text); } return out; }
const SOURCES = [
  { name: 'AFRINIC', url: 'https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest', parse: parseAfrinic },
  { name: 'ipdeny', url: 'https://www.ipdeny.com/ipblocks/data/countries/ug.zone', parse: parseZone }
];
async function fetchUganda(fetchFn) {
  const f = fetchFn || fetch; const errs = [];
  for (const s of SOURCES) {
    try {
      const r = await f(s.url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) { errs.push(s.name + ' ' + r.status); continue; }
      const list = s.parse(await r.text());
      if (list.length >= 20) return { ranges: [...new Set(list)], source: s.name };
      errs.push(s.name + ' gave too few ranges (' + list.length + ')');
    } catch (e) { errs.push(s.name + ' ' + (e.code || e.message)); }
  }
  throw new Error('Could not load the Uganda list: ' + errs.join('; '));
}
module.exports = { parseAfrinic, parseZone, fetchUganda };
