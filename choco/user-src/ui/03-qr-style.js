// ═══════════════════════════════════════════════════════════════════════════
// STYLED QR CODE: the design's own QR (design/art/qr-sample.svg, design/pages/app-download.html), but real and scannable.
// Same look as the design: dark chocolate (#2b1409) on white, soft rounded square dots (85% of a cell, corner = a quarter of a cell), the three
// finder eyes as rounded rings (7 / 5 / 3 cells, corners 0.75 / 0.5 / 0.375 cell), and the gold "C" on a dark rounded plate in the middle.
// Error correction is level H (30% of the code can be lost), the plate covers about 6% of the area, and the code is vector (SVG): sharp at any
// pixel density. Uses the qrcode generator in ui/01-qrcode.js only for the dot matrix.
// ═══════════════════════════════════════════════════════════════════════════
var _qrSeq = 0;
function qrMatrix(text){
  const q = qrcode(0, 'H'); q.addData(String(text)); q.make();
  const n = q.getModuleCount(), m = []; for (let r = 0; r < n; r++) { m.push([]); for (let c = 0; c < n; c++) m[r].push(q.isDark(r, c)); }
  return m;
}
// opt: { logo: true, quiet: 2 (empty cells around, inside the picture), label }
// (the same address gives the same picture: it is worked out once, a cheap phone needs 60 ms for it)
var _qrMemo = {};
function uiQrSvg(text, opt){ const k = JSON.stringify([text, opt || null]); return _qrMemo[k] || (_qrMemo[k] = uiQrDraw(text, opt)); }
function uiQrDraw(text, opt){
  opt = opt || {}; const m = qrMatrix(text), n = m.length, quiet = opt.quiet == null ? 2 : opt.quiet, size = n + 2 * quiet, DARK = '#2b1409';
  const logo = opt.logo !== false;
  // the plate: about 22% of the width, an odd number of cells so it sits on the middle cell
  let L = Math.max(5, Math.round(n * 0.22)); if (L % 2 === 0) L += 1;
  const c0 = quiet + n / 2, p0 = c0 - L / 2, p1 = c0 + L / 2, mg = 0.6;
  const inEye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const hidden = (r, c) => logo && (quiet + c + 1 > p0 - mg && quiet + c < p1 + mg && quiet + r + 1 > p0 - mg && quiet + r < p1 + mg);
  const rr = (x, y, s, rad) => 'M' + (x + rad) + ' ' + y + 'h' + (s - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 ' + rad + ' ' + rad + 'v' + (s - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 -' + rad + ' ' + rad + 'h-' + (s - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 -' + rad + ' -' + rad + 'v-' + (s - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 ' + rad + ' -' + rad + 'z';
  const f = v => Math.round(v * 1000) / 1000;
  let dots = ''; const d = 0.85, off = 0.075, rad = 0.2125;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c] && !inEye(r, c) && !hidden(r, c)) dots += rr(f(quiet + c + off), f(quiet + r + off), d, rad);
  const eye = (r, c) => { const x = quiet + c, y = quiet + r; return rr(x, y, 7, 0.75) + rr(x + 1, y + 1, 5, 0.5) + rr(x + 2, y + 2, 3, 0.375); };
  // ring = outer minus middle (evenodd), the 3x3 core is its own subpath
  const eyes = [[0, 0], [0, n - 7], [n - 7, 0]].map(p => { const x = quiet + p[1], y = quiet + p[0]; return rr(x, y, 7, 0.75) + rr(x + 1, y + 1, 5, 0.5) + rr(x + 2, y + 2, 3, 0.375); }).join('');
  const id = 'qg' + (++_qrSeq);
  const plate = !logo ? '' : '<g transform="translate(' + f(p0) + ' ' + f(p0) + ') scale(' + f(L / 96) + ')"><rect width="96" height="96" rx="24" fill="' + DARK + '"/>' +
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".5" stop-color="#e9b445"/><stop offset="1" stop-color="#b5771a"/></linearGradient></defs>' +
    '<path d="M69.5 31.6A26 26 0 1 0 69.5 64.4" fill="none" stroke="url(#' + id + ')" stroke-width="13" stroke-linecap="round"/>' +
    '<rect x="56" y="40.5" width="15" height="15" rx="4" fill="url(#' + id + ')" transform="rotate(8 63.5 48)"/><rect x="59" y="43.5" width="9" height="9" rx="2.4" fill="#4a2512" opacity=".28" transform="rotate(8 63.5 48)"/></g>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' + uiEscAttr(opt.label || 'QR code') + '" style="display:block;width:100%;height:100%">' +
    '<rect width="' + size + '" height="' + size + '" fill="#fff"/><path fill="' + DARK + '" fill-rule="evenodd" d="' + eyes + '"/><path fill="' + DARK + '" d="' + dots + '"/>' + plate + '</svg>';
}
// Put the QR into a box (the box keeps its own size, padding and rounded white card)
function uiQrInto(box, text, label){
  try { if (box && text) box.innerHTML = uiQrSvg(text, { label }); else if (box) box.innerHTML = ''; } catch (_) { if (box) box.innerHTML = ''; }
}
// A PNG of the QR (a sharp, big picture to save or share): the SVG drawn on a canvas at `px` pixels, with a white margin.
function uiQrPng(text, px, cb){
  px = px || 1024;
  const svg = uiQrSvg(text, { quiet: 4 }).replace('<svg ', '<svg width="' + px + '" height="' + px + '" ');
  const img = new Image(); img.onload = () => { try { const cv = document.createElement('canvas'); cv.width = cv.height = px; const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, px, px); x.drawImage(img, 0, 0, px, px); cv.toBlob(b => cb(b), 'image/png'); } catch (_) { cb(null); } };
  img.onerror = () => cb(null); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
