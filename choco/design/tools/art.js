// Generates all Choco vector art into ../art. Original drawings (no third-party marks).
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'art');
const TP = JSON.parse(fs.readFileSync(path.join(__dirname, 'textpaths.json'), 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
const w = (name, svg) => fs.writeFileSync(path.join(OUT, name), svg);
const f = (n) => +n.toFixed(2);
const svg = (vw, vh, inner, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}" ${extra}>${inner}</svg>\n`;

// ---------- shared defs ----------
const defs = () => `<defs>
<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".45" stop-color="#eebb4a"/><stop offset="1" stop-color="#b5771a"/></linearGradient>
<linearGradient id="goldH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b5771a"/><stop offset=".35" stop-color="#f6d675"/><stop offset=".7" stop-color="#e3a93c"/><stop offset="1" stop-color="#a86a14"/></linearGradient>
<linearGradient id="choco" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4224"/><stop offset=".5" stop-color="#4a2512"/><stop offset="1" stop-color="#2a130a"/></linearGradient>
<linearGradient id="chocoL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a3643a"/><stop offset="1" stop-color="#5e301a"/></linearGradient>
<linearGradient id="milk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c0814f"/><stop offset="1" stop-color="#8a5030"/></linearGradient>
<linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e5303f"/><stop offset="1" stop-color="#9c0c1c"/></linearGradient>
<linearGradient id="cream" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#f3e4bf"/></linearGradient>
<linearGradient id="green" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc77f"/><stop offset="1" stop-color="#3d8f4d"/></linearGradient>
<linearGradient id="pod" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0a13a"/><stop offset=".5" stop-color="#d4702a"/><stop offset="1" stop-color="#8f3a14"/></linearGradient>
<radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff3b8" stop-opacity=".9"/><stop offset="1" stop-color="#fff3b8" stop-opacity="0"/></radialGradient>
<filter id="blur8" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="8"/></filter>
<filter id="blur3" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
</defs>`;

// ---------- primitives ----------
const shadow = (x, y, rx, ry, o = 0.22) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#2a130a" opacity="${o}" filter="url(#blur3)"/>`;
function cMark(R, sw, color = '#8f5a10') {
  const a = 42 * Math.PI / 180, x = f(R * Math.cos(a)), y = f(R * Math.sin(a));
  return `<path d="M${x} ${-y} A${R} ${R} 0 1 0 ${x} ${y}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
}
function coin(x, y, r, tilt = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${tilt})">${shadow(0, r * 0.95, r * 0.85, r * 0.16, .25)}
<circle r="${r}" fill="url(#gold)" stroke="#a06614" stroke-width="${f(r * 0.06)}"/>
<circle r="${f(r * 0.78)}" fill="none" stroke="#fff2b6" stroke-opacity=".75" stroke-width="${f(r * 0.07)}"/>
<circle r="${f(r * 0.7)}" fill="none" stroke="#b9801f" stroke-opacity=".55" stroke-width="${f(r * 0.03)}"/>
${cMark(f(r * 0.34), f(r * 0.17))}
<path d="M${f(-r * 0.7)} ${f(-r * 0.25)} A${f(r * 0.76)} ${f(r * 0.76)} 0 0 1 ${f(r * 0.1)} ${f(-r * 0.75)}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="${f(r * 0.1)}" stroke-linecap="round"/></g>`;
}
function stack(x, y, r, n) { // edge-on stack of coins, bottom at y
  let s = shadow(x, y + 2, r * 1.05, r * 0.25, .28);
  const h = r * 0.3;
  for (let i = 0; i < n; i++) {
    const cy = y - i * h;
    s += `<path d="M${f(x - r)} ${f(cy - h)}v${f(h)}a${r} ${f(r * .32)} 0 0 0 ${2 * r} 0v${f(-h)}z" fill="url(#goldH)" stroke="#a06614" stroke-width=".8"/>`;
    s += `<ellipse cx="${x}" cy="${f(cy - h)}" rx="${r}" ry="${f(r * .32)}" fill="url(#gold)" stroke="#a06614" stroke-width=".8"/>`;
    s += `<ellipse cx="${x}" cy="${f(cy - h)}" rx="${f(r * .7)}" ry="${f(r * .21)}" fill="none" stroke="#fff2b6" stroke-opacity=".6" stroke-width="1"/>`;
  }
  return s;
}
function bar(x, y, wd, ht, cols, rows, rot = 0, fill = 'url(#choco)', hi = 'url(#chocoL)') {
  const gx = wd / cols, gy = ht / rows;
  let s = `<g transform="translate(${x} ${y}) rotate(${rot})">`;
  s += `<rect x="0" y="0" width="${wd}" height="${ht}" rx="${f(Math.min(gx, gy) * .18)}" fill="#1f0e06"/>`;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const px = c * gx, py = r * gy, p = Math.min(gx, gy) * .09;
    s += `<rect x="${f(px + p)}" y="${f(py + p)}" width="${f(gx - 2 * p)}" height="${f(gy - 2 * p)}" rx="${f(Math.min(gx, gy) * .14)}" fill="${fill}"/>`;
    s += `<rect x="${f(px + p * 2.6)}" y="${f(py + p * 2.6)}" width="${f(gx - 5.2 * p)}" height="${f(gy - 5.2 * p)}" rx="${f(Math.min(gx, gy) * .1)}" fill="${hi}" opacity=".55"/>`;
    s += `<path d="M${f(px + p * 1.5)} ${f(py + p * 1.5)}h${f(gx - 3 * p)}" stroke="#fff" stroke-opacity=".18" stroke-width="1"/>`;
  }
  return s + '</g>';
}
function pod(x, y, s = 1, rot = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${shadow(2, 40, 30, 5, .25)}
<path d="M0 -42 C26 -34 34 -6 20 24 C12 40 4 46 0 48 C-4 46 -12 40 -20 24 C-34 -6 -26 -34 0 -42Z" fill="url(#pod)" stroke="#7a3410" stroke-width="1.6"/>
<path d="M0 -42 C-9 -20 -9 20 0 48M0 -42 C9 -20 9 20 0 48M-18 -30C-22 -8 -18 14 -10 32M18 -30C22 -8 18 14 10 32" fill="none" stroke="#7a3410" stroke-opacity=".55" stroke-width="1.6"/>
<path d="M-14 -26 C-22 -10 -20 8 -14 22" fill="none" stroke="#ffe0a0" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/>
<path d="M0 -42 L-3 -49 M0 -42 L4 -48" stroke="#5e2c0c" stroke-width="3" stroke-linecap="round"/></g>`;
}
function bean(x, y, s = 1, rot = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><ellipse rx="9" ry="6" fill="url(#chocoL)" stroke="#2a130a" stroke-width="1"/><path d="M-7 0C-2 -1.6 2 -1.6 7 0" stroke="#2a130a" stroke-opacity=".7" stroke-width="1" fill="none"/><path d="M-5 -3.2C-1 -4.3 3 -4.3 6 -3" stroke="#fff" stroke-opacity=".3" stroke-width="1.2" fill="none"/></g>`;
}
function giftBox(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 46, 38, 6, .25)}
<rect x="-34" y="-8" width="68" height="52" rx="6" fill="url(#red)" stroke="#7c0a17" stroke-width="1.4"/>
<rect x="-39" y="-24" width="78" height="20" rx="6" fill="url(#red)" stroke="#7c0a17" stroke-width="1.4"/>
<rect x="-7" y="-24" width="14" height="68" fill="url(#gold)" stroke="#a06614" stroke-width=".8"/>
<path d="M0 -24 C-6 -48 -30 -50 -28 -36 C-27 -26 -10 -24 0 -24Z" fill="url(#gold)" stroke="#a06614" stroke-width="1"/>
<path d="M0 -24 C6 -48 30 -50 28 -36 C27 -26 10 -24 0 -24Z" fill="url(#gold)" stroke="#a06614" stroke-width="1"/>
<path d="M-30 -2h-2M-26 14h-2" stroke="#fff" stroke-opacity=".3" stroke-width="2" stroke-linecap="round"/></g>`;
}
function trophy(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 42, 28, 5, .3)}
<path d="M-22 -34 C-44 -34 -44 -4 -20 -2 M22 -34 C44 -34 44 -4 20 -2" fill="none" stroke="url(#goldH)" stroke-width="5" stroke-linecap="round"/>
<path d="M-26 -42h52v22c0 16-12 28-26 28s-26-12-26-28z" fill="url(#gold)" stroke="#a06614" stroke-width="1.6"/>
<path d="M-18 -38c-3 16 0 30 8 38" stroke="#fff" stroke-opacity=".5" stroke-width="4" fill="none" stroke-linecap="round"/>
<rect x="-5" y="8" width="10" height="16" fill="url(#goldH)" stroke="#a06614" stroke-width="1.2"/>
<path d="M-18 24h36l4 8h-44z" fill="url(#gold)" stroke="#a06614" stroke-width="1.2"/>
<rect x="-24" y="32" width="48" height="10" rx="3" fill="url(#goldH)" stroke="#a06614" stroke-width="1.2"/>
<g transform="translate(0 -18)">${cMark(9, 4.5, '#8f5a10')}</g></g>`;
}
function calendar(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">${shadow(2, 46, 40, 6, .22)}
<g transform="rotate(-4)"><rect x="-42" y="-36" width="84" height="80" rx="9" fill="#fffaf0" stroke="#c9a14a" stroke-width="1.6"/>
<path d="M-42 -27a9 9 0 0 1 9-9h66a9 9 0 0 1 9 9v10h-84z" fill="url(#red)"/>
<g fill="url(#gold)" stroke="#a06614" stroke-width="1"><rect x="-28" y="-46" width="8" height="18" rx="4"/><rect x="-4" y="-46" width="8" height="18" rx="4"/><rect x="20" y="-46" width="8" height="18" rx="4"/></g>
<path d="M-24 8l16 16L26 -6" fill="none" stroke="#d3182b" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M-24 8l16 16L26 -6" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" transform="translate(-1.5 -2)"/></g></g>`;
}
function wallet(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 40, 44, 6, .25)}
<g transform="rotate(-8 -10 -20)"><rect x="-30" y="-52" width="60" height="30" rx="3" fill="url(#green)" stroke="#2f7a3d" stroke-width="1.2"/><circle cx="0" cy="-37" r="8" fill="none" stroke="#e8f7df" stroke-width="2"/></g>
<g transform="rotate(6 10 -20)"><rect x="-26" y="-56" width="60" height="30" rx="3" fill="url(#green)" stroke="#2f7a3d" stroke-width="1.2"/><circle cx="4" cy="-41" r="8" fill="none" stroke="#e8f7df" stroke-width="2"/></g>
<rect x="-44" y="-30" width="88" height="66" rx="12" fill="url(#red)" stroke="#7c0a17" stroke-width="1.6"/>
<path d="M-44 -14h88" stroke="#7c0a17" stroke-opacity=".35" stroke-width="1.5"/>
<path d="M-38 -26h70" stroke="#fff" stroke-opacity=".28" stroke-width="3" stroke-linecap="round"/>
<rect x="14" y="-6" width="40" height="26" rx="9" fill="url(#red)" stroke="#7c0a17" stroke-width="1.6"/>
<circle cx="30" cy="7" r="5.5" fill="url(#gold)" stroke="#a06614" stroke-width="1"/></g>`;
}
function sparkle(x, y, s, o = .9) { return `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -10 C1 -3 3 -1 10 0 C3 1 1 3 0 10 C-1 3 -3 1 -10 0 C-3 -1 -1 -3 0 -10Z" fill="#fff6c9" opacity="${o}"/>`; }
const wordmark = (x, y, size, fill = '#fff', kind = 'Choco') => `<g transform="translate(${x} ${y}) scale(${size / 100})" fill="${fill}"><path d="${TP[kind].d}"/></g>`;

// ---------- brand ----------
const markInner = (id = '') => `<defs>
<linearGradient id="mbg${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a2512"/><stop offset="1" stop-color="#1c0d05"/></linearGradient>
<linearGradient id="mgold${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".5" stop-color="#e9b445"/><stop offset="1" stop-color="#b5771a"/></linearGradient></defs>`;
// C mark in 96-box: thick gold C with a chocolate square "bite" in the opening
const cGlyph = (id = '') => `<path d="M69.5 31.6 A26 26 0 1 0 69.5 64.4" fill="none" stroke="url(#mgold${id})" stroke-width="13" stroke-linecap="round"/>
<rect x="56" y="40.5" width="15" height="15" rx="4" fill="url(#mgold${id})" transform="rotate(8 63.5 48)"/>
<rect x="59" y="43.5" width="9" height="9" rx="2.4" fill="#4a2512" opacity=".28" transform="rotate(8 63.5 48)"/>`;
w('logo-mark.svg', svg(96, 96, `${markInner()}<rect width="96" height="96" rx="24" fill="url(#mbg)"/><rect x="1.5" y="1.5" width="93" height="93" rx="22.5" fill="none" stroke="#e9b445" stroke-opacity=".35" stroke-width="1.5"/>${cGlyph()}<path d="M14 20 Q48 4 82 20" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="10"/>`));
w('logo-glyph-gold.svg', svg(96, 96, `${markInner()}${cGlyph()}`));
// lockup: mark + wordmark (outlined text)
w('logo-lockup.svg', svg(250, 64, `<g transform="scale(.6667)">${markInner('l')}<rect width="96" height="96" rx="24" fill="url(#mbgl)"/>${cGlyph('l')}</g><g transform="translate(78 47)"><path transform="scale(.46)" d="${TP.Choco.d}" fill="#2b1409"/></g>`));
w('logo-lockup-light.svg', svg(250, 64, `<g transform="scale(.6667)">${markInner('l')}<rect width="96" height="96" rx="24" fill="url(#mbgl)"/>${cGlyph('l')}</g><g transform="translate(78 47)"><path transform="scale(.46)" d="${TP.Choco.d}" fill="#fdf9ee"/></g>`));
// centre nav button art: cream disc, gold ring, mark
w('logo-nav.svg', svg(96, 96, `${markInner('n')}<defs><linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0cf78"/><stop offset=".5" stop-color="#c8952f"/><stop offset="1" stop-color="#e6bf64"/></linearGradient><radialGradient id="disc" cx=".4" cy=".3" r=".9"><stop offset="0" stop-color="#fffdf4"/><stop offset="1" stop-color="#f6e9cb"/></radialGradient></defs>
<circle cx="48" cy="48" r="46" fill="url(#ring)"/><circle cx="48" cy="48" r="42.5" fill="url(#disc)"/>
<g transform="translate(20 20) scale(.5833)"><rect width="96" height="96" rx="24" fill="url(#mbgn)"/>${cGlyph('n')}</g>`));
// app icon (full-bleed, maskable safe: mark inside 80% box)
const appIcon = `${markInner('a')}<defs><radialGradient id="abg" cx=".3" cy=".2" r="1.1"><stop offset="0" stop-color="#5a2e16"/><stop offset=".6" stop-color="#2b130a"/><stop offset="1" stop-color="#150a04"/></radialGradient></defs>
<rect width="512" height="512" fill="url(#abg)"/>
<circle cx="256" cy="256" r="196" fill="none" stroke="#e9b445" stroke-opacity=".28" stroke-width="3"/>
<g transform="translate(84 84) scale(3.6667)">${cGlyph('a')}</g>
<g transform="translate(256 430) scale(.17)" fill="#f6d675" opacity=".0"><path d="${TP.CHOCO.d}"/></g>`;
w('app-icon.svg', svg(512, 512, appIcon));
w('app-icon-rounded.svg', svg(512, 512, `<clipPath id="rc"><rect width="512" height="512" rx="112"/></clipPath><g clip-path="url(#rc)">${appIcon}</g>`));

// ---------- swirl backdrop ----------
w('swirl.svg', svg(390, 520, `<defs>
<linearGradient id="sw1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff7d6" stop-opacity=".95"/><stop offset=".5" stop-color="#ffe9a6" stop-opacity=".55"/><stop offset="1" stop-color="#f2c15a" stop-opacity=".0"/></linearGradient>
<linearGradient id="sw2" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".0"/><stop offset=".5" stop-color="#fff4c9" stop-opacity=".7"/><stop offset="1" stop-color="#e9b445" stop-opacity=".0"/></linearGradient>
<linearGradient id="swd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d9962c" stop-opacity=".0"/><stop offset=".5" stop-color="#d9962c" stop-opacity=".35"/><stop offset="1" stop-color="#d9962c" stop-opacity="0"/></linearGradient>
<filter id="b14"><feGaussianBlur stdDeviation="14"/></filter><filter id="b5"><feGaussianBlur stdDeviation="5"/></filter></defs>
<g filter="url(#b14)">
<path d="M-40 90 C80 20 150 140 260 90 S400 60 450 120 L450 230 C340 170 250 270 130 230 S-20 170 -40 230z" fill="url(#sw1)"/>
<path d="M-40 280 C60 210 160 330 270 270 S380 230 450 290 L450 360 C350 320 250 400 140 360 S10 330 -40 380z" fill="url(#sw2)" opacity=".8"/>
<path d="M200 -20 C250 60 330 40 440 10 L440 -20z" fill="#fff" opacity=".6"/>
<path d="M-60 150 C10 120 40 260 -10 330 L-60 330z" fill="#e8a73e" opacity=".55"/>
<path d="M-30 60 C40 90 60 200 20 270" fill="none" stroke="#f3c15f" stroke-width="26" opacity=".6"/>
<path d="M300 200 C360 160 420 220 450 260 L450 330 C400 280 340 290 300 330z" fill="#f4cf7d" opacity=".6"/>
</g>
<g filter="url(#b5)" fill="none" stroke-linecap="round">
<path d="M-20 130 C70 70 140 190 250 140 S390 110 430 160" stroke="#fff" stroke-opacity=".7" stroke-width="10"/>
<path d="M-20 160 C70 100 140 220 250 170 S390 140 430 190" stroke="#d9962c" stroke-opacity=".28" stroke-width="6"/>
<path d="M-30 310 C70 250 170 360 280 300 S390 280 440 320" stroke="#fff" stroke-opacity=".55" stroke-width="9"/>
<path d="M-30 336 C70 276 170 386 280 326 S390 306 440 346" stroke="#d9962c" stroke-opacity=".2" stroke-width="5"/>
</g>`));

// ---------- hero banners (366x156), text is HTML ----------
function heroBase(c1, c2, inner) { return svg(366, 156, `${defs()}<defs><linearGradient id="hb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="366" height="156" fill="url(#hb)"/>${inner}`); }
w('hero-1.svg', heroBase('#fff1c9', '#f4c868', `
<circle cx="285" cy="70" r="90" fill="url(#glow)"/>
<path d="M150 170 C200 90 260 120 400 40 L400 170z" fill="#fff" opacity=".25"/>
${pod(262, 78, 1.45, -22)}${pod(318, 92, 1.1, 18)}${bean(228, 128, 1.3, 20)}${bean(344, 132, 1.2, -30)}${bean(300, 138, 1, 8)}
${stack(222, 138, 17, 5)}${coin(334, 40, 16, 10)}${sparkle(214, 40, 1)}${sparkle(352, 100, .8)}${sparkle(190, 112, .6)}`));
w('hero-2.svg', heroBase('#3a1c0c', '#1a0b04', `
<circle cx="270" cy="80" r="95" fill="url(#glow)" opacity=".35"/>
<path d="M-10 120 C80 90 160 150 250 120 S350 100 380 118 L380 170 L-10 170z" fill="#e9b445" opacity=".08"/>
<g transform="rotate(-14 270 80)">${bar(206, 30, 116, 84, 4, 3, 0)}</g>
${bar(255, 100, 62, 40, 2, 2, 12)}
${stack(340, 146, 17, 6)}${coin(214, 126, 15, -12)}${coin(246, 142, 13, 8)}${sparkle(334, 30, 1.1)}${sparkle(196, 48, .7)}`));
w('hero-3.svg', heroBase('#d3202f', '#7d0714', `
<circle cx="270" cy="78" r="92" fill="url(#glow)" opacity=".5"/>
<path d="M120 170 C180 100 250 130 400 50 L400 170z" fill="#fff" opacity=".07"/>
${giftBox(268, 84, 1.25)}${coin(334, 120, 17, 12)}${coin(206, 120, 14, -14)}${stack(214, 148, 12, 4)}
${sparkle(206, 40, 1)}${sparkle(340, 36, .9)}${sparkle(318, 66, .6)}`));

// ---------- salary art (118x116) ----------
const salaryW = svg(118, 116, `${defs()}${stack(14, 108, 8, 4)}${stack(106, 104, 8, 5)}${calendar(64, 82, .62)}${coin(88, 100, 10, 6)}${coin(38, 106, 7, -8)}`);
w('salary-weekly.svg', salaryW);
w('salary-monthly.svg', svg(118, 116, `${defs()}${stack(14, 108, 8, 5)}${wallet(60, 86, .62)}${coin(92, 102, 10, -6)}${coin(32, 109, 7, 10)}${stack(106, 108, 7, 3)}`));
w('salary-annual.svg', svg(118, 116, `${defs()}<circle cx="62" cy="68" r="38" fill="url(#glow)" opacity=".45"/>${stack(14, 108, 8, 6)}${stack(106, 106, 8, 6)}${trophy(60, 78, .66)}${coin(82, 102, 10, 8)}${coin(38, 107, 8, -10)}${sparkle(98, 46, .7)}${sparkle(20, 56, .6)}`));

// ---------- promo (dark) ----------
function roll(x, y, len, r, rot) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="0" y="${-r}" width="${len}" height="${2 * r}" rx="${r * .5}" fill="url(#choco)"/>
<ellipse cx="${len}" cy="0" rx="${f(r * .5)}" ry="${r}" fill="url(#chocoL)" stroke="#2a130a" stroke-width="1"/>
<path d="M${f(len)} ${-r * .6}c-${r * .3} ${r * .4} -${r * .3} ${r * .8} 0 ${r * 1.2}" fill="none" stroke="#2a130a" stroke-opacity=".5" stroke-width="1.4"/>
<path d="M6 ${-r * .6}h${len - 14}" stroke="#fff" stroke-opacity=".22" stroke-width="3" stroke-linecap="round"/>
<g stroke="#e9b445" stroke-opacity=".5" stroke-width="1.4"><path d="M${len * .25} ${-r}v${2 * r}M${len * .5} ${-r}v${2 * r}M${len * .75} ${-r}v${2 * r}"/></g></g>`;
}
function shards(list) {
  return list.map(([x, y, s, r]) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><path d="M-8 -5 L7 -7 L9 4 L-5 7Z" fill="url(#chocoL)" stroke="#1f0e06" stroke-width="1"/><path d="M-6 -3 L6 -5" stroke="#fff" stroke-opacity=".3" stroke-width="1.2"/></g>`).join('');
}
w('promo-banner.svg', svg(366, 143, `${defs()}<defs><linearGradient id="pb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1b0c04"/><stop offset=".5" stop-color="#2b1509"/><stop offset="1" stop-color="#4a2410"/></linearGradient></defs>
<rect width="366" height="143" fill="url(#pb)"/>
<circle cx="300" cy="60" r="90" fill="url(#glow)" opacity=".18"/>
${roll(150, 118, 190, 20, -18)}${roll(190, 138, 190, 22, -10)}${roll(120, 150, 210, 18, -24)}
${shards([[290, 24, 1.2, 20], [330, 46, 1, -30], [250, 18, .9, 40], [350, 100, 1.1, 12]])}${coin(332, 120, 15, 8)}${sparkle(300, 30, .9)}${sparkle(240, 60, .6)}`));
w('profile-banner.svg', svg(366, 155, `${defs()}<defs><linearGradient id="pb2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b150a"/><stop offset="1" stop-color="#120804"/></linearGradient></defs>
<rect width="366" height="155" fill="url(#pb2)"/>
<circle cx="290" cy="60" r="100" fill="url(#glow)" opacity=".2"/>
<path d="M-10 128 C80 112 170 140 260 122 S350 112 380 124 L380 160 L-10 160z" fill="#e9b445" opacity=".09"/>
${bar(206, 24, 104, 72, 4, 3, -10)}
${shards([[170, 132, 1.5, 10], [214, 140, 1.1, -20], [262, 128, 1.4, 30], [312, 136, 1.2, -8], [345, 112, 1.1, 22], [192, 112, 1, 50]])}
${coin(334, 38, 15, 10)}${coin(160, 112, 11, -10)}${sparkle(312, 16, 1)}${sparkle(240, 112, .7)}`));

// ---------- lucky draw hero (100x90) ----------
w('lucky-hero.svg', svg(100, 90, `${defs()}<defs><linearGradient id="lh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a2e16"/><stop offset="1" stop-color="#1d0e06"/></linearGradient><clipPath id="lhc"><rect width="100" height="90" rx="14"/></clipPath></defs><g clip-path="url(#lhc)"><rect width="100" height="90" fill="url(#lh)"/>
<circle cx="52" cy="46" r="46" fill="url(#glow)" opacity=".55"/>
<g transform="rotate(-12 50 46)"><rect x="12" y="26" width="64" height="40" rx="7" fill="url(#gold)" stroke="#a06614" stroke-width="1.4"/><path d="M58 26v40" stroke="#a06614" stroke-dasharray="3 3" stroke-width="1.4"/><rect x="18" y="32" width="34" height="28" rx="4" fill="#fff6d6" opacity=".35"/><g transform="translate(35 46)">${cMark(8, 4)}</g><circle cx="68" cy="46" r="4" fill="#fff6d6" opacity=".7"/></g>
${bar(58, 8, 32, 24, 2, 2, 12)}${coin(78, 66, 13, 10)}${coin(24, 72, 9, -10)}${sparkle(18, 20, .9)}${sparkle(90, 50, .6)}</g>`));

// ---------- product art (150x150 rounded tile) ----------
function tile(bg1, bg2, inner) { return svg(150, 150, `${defs()}<defs><linearGradient id="pt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient><clipPath id="pc"><rect width="150" height="150" rx="22"/></clipPath></defs><g clip-path="url(#pc)"><rect width="150" height="150" fill="url(#pt)"/><circle cx="75" cy="70" r="62" fill="url(#glow)" opacity=".4"/>${inner}</g>`); }
w('product-1.svg', tile('#3d1d0d', '#1a0b05', `${pod(60, 70, 1.35, -14)}${pod(104, 84, 1, 20)}${bean(40, 124, 1.3, 20)}${bean(80, 130, 1.2, -20)}${bean(118, 124, 1.1, 10)}${sparkle(30, 30, .9)}${sparkle(122, 34, .7)}`));
w('product-2.svg', tile('#f4c868', '#d38a2c', `<g transform="rotate(-8 75 80)">
<rect x="26" y="48" width="98" height="70" rx="8" fill="url(#red)" stroke="#7c0a17" stroke-width="1.5"/>
<path d="M26 66h98" stroke="url(#gold)" stroke-width="10"/><rect x="40" y="82" width="70" height="22" rx="5" fill="#fff6d6" opacity=".9"/><g transform="translate(75 93)">${cMark(7, 3.5, '#9c0c1c')}</g>
</g>${bar(52, 24, 60, 34, 3, 2, -8)}${coin(124, 36, 13, 10)}${sparkle(24, 30, .9)}`));
w('product-3.svg', tile('#7a1532', '#3a0a1a', `<ellipse cx="75" cy="88" rx="52" ry="34" fill="url(#gold)" stroke="#a06614" stroke-width="2"/><ellipse cx="75" cy="84" rx="44" ry="27" fill="#4a1020"/>
${[[56, 78], [75, 74], [94, 78], [62, 92], [84, 92], [102, 90]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="9.5" fill="url(#${i % 2 ? 'chocoL' : 'choco'})" stroke="#1f0e06" stroke-width="1"/><circle cx="${x - 3}" cy="${y - 3}" r="2.6" fill="#fff" opacity=".3"/>`).join('')}
<g transform="translate(75 40) rotate(-6)"><path d="M0 0C-12 -22 -34 -18 -30 -6 -27 4 -8 2 0 0Z M0 0C12 -22 34 -18 30 -6 27 4 8 2 0 0Z" fill="url(#gold)" stroke="#a06614"/><circle r="5" fill="url(#gold)" stroke="#a06614"/></g>${sparkle(24, 26, .8)}${sparkle(124, 44, .7)}`));
w('product-4.svg', tile('#1f5a45', '#0f2f25', `<ellipse cx="75" cy="104" rx="46" ry="14" fill="#07180f" opacity=".5"/><path d="M30 70h90v32a12 12 0 0 1-12 12H42a12 12 0 0 1-12-12z" fill="url(#goldH)" stroke="#a06614" stroke-width="2"/><ellipse cx="75" cy="70" rx="45" ry="11" fill="url(#gold)" stroke="#a06614" stroke-width="2"/><ellipse cx="75" cy="68" rx="38" ry="8" fill="#2a130a"/>
${[[52, 58], [75, 54], [98, 58]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" fill="url(#choco)" stroke="#1f0e06"/><circle cx="${x - 4}" cy="${y - 4}" r="3.4" fill="#fff" opacity=".3"/><path d="M${x - 9} ${y + 3}q9 5 18 0" stroke="#e9b445" stroke-width="1.4" fill="none"/>`).join('')}
<g transform="translate(75 92)">${cMark(11, 5, '#8f5a10')}</g>${sparkle(26, 34, .8)}${sparkle(124, 28, .9)}`));
w('product-5.svg', tile('#b8641f', '#6e300c', `${bar(30, 46, 90, 62, 3, 2, -6)}
${[[44, 36], [100, 32], [60, 122], [112, 116], [30, 112]].map(([x, y], i) => `<g transform="translate(${x} ${y}) rotate(${i * 40})"><ellipse rx="9" ry="8" fill="#d9a35a" stroke="#6b3a14" stroke-width="1.2"/><path d="M-4 -5q4 -3 8 0" stroke="#fff" stroke-opacity=".5" stroke-width="1.4" fill="none"/></g>`).join('')}${coin(124, 52, 12, 8)}${sparkle(26, 24, .8)}`));
w('product-6.svg', tile('#4a2670', '#1f0d36', `<circle cx="75" cy="70" r="55" fill="url(#glow)" opacity=".5"/>
<path d="M32 40l14 14 14-22 15 22 15-22 14 22 14-14-8 38H40z" fill="url(#gold)" stroke="#a06614" stroke-width="2" transform="translate(0 -10)"/>
${stack(46, 124, 17, 4)}${stack(104, 124, 17, 5)}${coin(75, 106, 18, 4)}${sparkle(26, 30, .9)}${sparkle(124, 50, .8)}${sparkle(100, 22, .6)}`));

// ---------- spot illustrations ----------
w('spot-gift.svg', svg(120, 120, `${defs()}<circle cx="60" cy="60" r="52" fill="url(#glow)" opacity=".5"/>${giftBox(60, 66, 1.05)}${coin(100, 98, 11, 8)}${sparkle(20, 26, .9)}`));
w('spot-trophy.svg', svg(120, 120, `${defs()}<circle cx="60" cy="56" r="50" fill="url(#glow)" opacity=".5"/>${trophy(60, 60, 1.05)}${stack(20, 108, 9, 3)}${stack(100, 108, 9, 4)}${sparkle(98, 26, .9)}`));
w('spot-wallet.svg', svg(120, 120, `${defs()}<circle cx="60" cy="60" r="50" fill="url(#glow)" opacity=".5"/>${wallet(60, 70, 1.05)}${coin(98, 98, 11, 8)}${sparkle(20, 30, .9)}`));
w('spot-calendar.svg', svg(120, 120, `${defs()}<circle cx="60" cy="60" r="50" fill="url(#glow)" opacity=".5"/>${calendar(60, 64, 1.05)}${coin(96, 98, 12, 8)}${sparkle(20, 28, .9)}`));
w('spot-pod.svg', svg(120, 120, `${defs()}<circle cx="60" cy="60" r="50" fill="url(#glow)" opacity=".5"/>${pod(54, 60, 1.25, -16)}${bean(88, 98, 1.3, 20)}${bean(26, 100, 1.1, -10)}${sparkle(94, 30, .9)}`));
w('spot-bar.svg', svg(120, 120, `${defs()}<circle cx="60" cy="60" r="50" fill="url(#glow)" opacity=".5"/>${bar(24, 30, 72, 54, 3, 3, -8)}${coin(92, 92, 12, 8)}${sparkle(22, 24, .9)}`));
w('spot-gears.svg', svg(120, 120, `${defs()}<g fill="url(#gold)" stroke="#a06614" stroke-width="2">
<g transform="translate(46 62)"><path d="${gearPath(34, 28, 10)}"/><circle r="11" fill="#fff6d6" stroke="#a06614"/></g>
<g transform="translate(86 36)"><path d="${gearPath(20, 16, 8)}"/><circle r="6" fill="#fff6d6" stroke="#a06614"/></g></g>${sparkle(98, 88, .9)}`));
function gearPath(ro, ri, n) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a0 = i / n * Math.PI * 2, st = Math.PI * 2 / n; [[a0 - st * .2, ro], [a0 + st * .2, ro], [a0 + st * .32, ri], [a0 + st * .68, ri]].forEach(([a, r]) => pts.push([r * Math.cos(a), r * Math.sin(a)])); }
  return 'M' + pts.map(p => f(p[0]) + ' ' + f(p[1])).join('L') + 'z';
}
w('empty-box.svg', svg(140, 120, `${defs()}<ellipse cx="70" cy="104" rx="46" ry="7" fill="#2a130a" opacity=".12"/>
<path d="M22 48l48-20 48 20-48 22z" fill="#f3e0b0" stroke="#c9a14a" stroke-width="2" stroke-linejoin="round"/>
<path d="M22 48v38l48 20V70z" fill="#e8cf96" stroke="#c9a14a" stroke-width="2" stroke-linejoin="round"/><path d="M118 48v38l-48 20V70z" fill="#d8b977" stroke="#c9a14a" stroke-width="2" stroke-linejoin="round"/>
<path d="M22 48 6 36l46-18 18 10M118 48l16-12-46-18-18 10" fill="#fbefcf" stroke="#c9a14a" stroke-width="2" stroke-linejoin="round"/>
${bean(62, 50, 1.2, 10)}${bean(82, 54, 1.1, -20)}${sparkle(116, 20, .9)}${sparkle(24, 24, .7)}`));
w('empty-ticket.svg', svg(140, 120, `${defs()}<circle cx="70" cy="60" r="48" fill="url(#glow)" opacity=".5"/><g transform="rotate(-10 70 60)"><path d="M26 40a6 6 0 0 1 6-6h76a6 6 0 0 1 6 6v10a8 8 0 0 0 0 16v10a6 6 0 0 1-6 6H32a6 6 0 0 1-6-6V66a8 8 0 0 0 0-16z" fill="#f6e3b4" stroke="#c9a14a" stroke-width="2"/><path d="M88 38v8M88 56v8M88 74v8" stroke="#c9a14a" stroke-width="2.4" stroke-linecap="round"/><g transform="translate(56 60)">${cMark(12, 5.5, '#c9a14a')}</g></g>${sparkle(112, 26, .9)}${sparkle(22, 90, .7)}`));
w('empty-bell.svg', svg(140, 120, `${defs()}<circle cx="70" cy="60" r="48" fill="url(#glow)" opacity=".5"/><path d="M42 82V58a28 28 0 0 1 56 0v24l8 10H34z" fill="url(#gold)" stroke="#a06614" stroke-width="2.4" stroke-linejoin="round"/><path d="M60 98a10 10 0 0 0 20 0z" fill="#e9b445" stroke="#a06614" stroke-width="2"/><path d="M52 52q4-12 16-14" stroke="#fff" stroke-opacity=".6" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="70" cy="24" r="4" fill="url(#gold)" stroke="#a06614" stroke-width="1.6"/>${sparkle(112, 34, .9)}`));
w('empty-team.svg', svg(140, 120, `${defs()}<circle cx="70" cy="60" r="48" fill="url(#glow)" opacity=".5"/><g fill="#f6e3b4" stroke="#c9a14a" stroke-width="2.2"><circle cx="70" cy="48" r="15"/><path d="M40 94c1-18 13-28 30-28s29 10 30 28z"/><circle cx="34" cy="58" r="10" opacity=".85"/><path d="M14 94c1-12 8-20 20-20 5 0 9 1 12 4" opacity=".85"/><circle cx="106" cy="58" r="10" opacity=".85"/><path d="M126 94c-1-12-8-20-20-20-5 0-9 1-12 4" opacity=".85"/></g>${sparkle(116, 24, .9)}`));
w('empty-receipt.svg', svg(140, 120, `${defs()}<circle cx="70" cy="60" r="48" fill="url(#glow)" opacity=".5"/><path d="M38 20h64v82l-8-6-8 6-8-6-8 6-8-6-8 6-8-6-8 6z" fill="#fffaf0" stroke="#c9a14a" stroke-width="2.2" stroke-linejoin="round"/><path d="M50 40h40M50 54h40M50 68h24" stroke="#e3cf9e" stroke-width="4" stroke-linecap="round"/>${coin(98, 88, 13, 8)}${sparkle(24, 30, .8)}`));

// ---------- flags (own simplified drawings) ----------
w('flag-ug.svg', svg(36, 24, `<defs><clipPath id="c"><rect width="36" height="24" rx="3"/></clipPath></defs><g clip-path="url(#c)">${['#111', '#fcdc04', '#d90000', '#111', '#fcdc04', '#d90000'].map((c, i) => `<rect y="${i * 4}" width="36" height="4" fill="${c}"/>`).join('')}<circle cx="18" cy="12" r="6.2" fill="#fff"/><path d="M15 15c1-3 3-5 5-5l2-2.2 .4 2.4-1.6 .6c-.2 2.6-2 4.4-4.4 4.4z" fill="#555"/></g><rect width="36" height="24" rx="3" fill="none" stroke="#000" stroke-opacity=".12"/>`));
w('flag-ci.svg', svg(36, 24, `<defs><clipPath id="c"><rect width="36" height="24" rx="3"/></clipPath></defs><g clip-path="url(#c)"><rect width="12" height="24" fill="#f77f00"/><rect x="12" width="12" height="24" fill="#fff"/><rect x="24" width="12" height="24" fill="#009e60"/></g><rect width="36" height="24" rx="3" fill="none" stroke="#000" stroke-opacity=".12"/>`));

// ---------- QR placeholder (decorative, deterministic) ----------
(function () {
  const n = 25, cell = 4; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let d = '';
  const finder = (x, y) => `<rect x="${x * cell}" y="${y * cell}" width="${7 * cell}" height="${7 * cell}" rx="3" fill="#2b1409"/><rect x="${(x + 1) * cell}" y="${(y + 1) * cell}" width="${5 * cell}" height="${5 * cell}" rx="2" fill="#fff"/><rect x="${(x + 2) * cell}" y="${(y + 2) * cell}" width="${3 * cell}" height="${3 * cell}" rx="1.5" fill="#2b1409"/>`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const inF = (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9);
    if (inF) continue; if (x > 9 && x < 15 && y > 9 && y < 15) continue;
    if (rnd() > .52) d += `<rect x="${x * cell + .3}" y="${y * cell + .3}" width="${cell - .6}" height="${cell - .6}" rx="1" fill="#2b1409"/>`;
  }
  const s = n * cell;
  w('qr-sample.svg', svg(s, s, `<rect width="${s}" height="${s}" fill="#fff"/>${d}${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}<g transform="translate(${s / 2 - 12} ${s / 2 - 12}) scale(.25)"><rect width="96" height="96" rx="24" fill="#2b1409"/>${markInner('q')}${cGlyph('q')}</g>`));
})();
console.log('art written:', fs.readdirSync(OUT).length, 'files');
