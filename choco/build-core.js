#!/usr/bin/env node
/*
 * build-core.js — secure the Choco user app.
 *
 * Source (readable, EDIT THIS)    : user-src/index.html (+ user-src/original_module.js after first run)
 * Output (obfuscated, DEPLOYED)   : user/index.html (Render serves this folder as-is)
 *
 * Pipeline (mirrors space8/build-core.js):
 *   - FIRST RUN: extract the big inline app <script> (the one after the
 *     sign-in <script type="module"> glue block) out of user-src/index.html
 *     into user-src/original_module.js, replacing it with placeholder tags.
 *   - guard-src.js -> obfuscate -> inline <script data-nx-guard> in <head>
 *   - original_module.js (logic only) -> obfuscate -> deflate -> base64
 *                        -> DecompressionStream loader IIFE
 *                        -> inlined as <script data-nx-core> in user/index.html
 *     (loaded as a CLASSIC script, not type="module" — top-level function
 *     declarations must land on `window` so every existing onclick="" in
 *     the HTML keeps calling them by name.)
 *
 * Usage:  node build-core.js
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');
const JavaScriptObfuscator = require('javascript-obfuscator');

const ROOT     = __dirname;
const SRC_HTML = path.join(ROOT, 'user-src', 'index.html');
const SRC_MOD  = path.join(ROOT, 'user-src', 'original_module.js');
const GUARD    = path.join(ROOT, 'guard-src.js');
const OUT_DIR  = path.join(ROOT, 'user');
const OUT_HTML = path.join(OUT_DIR, 'index.html');
// Referral links now point here (owner: "l wanted my link to look like
// .../share.html?v=<timestamp>&code=<code>") -- a literal duplicate of
// index.html's own bytes, not a separate landing page. Both static-
// server.js (fs.stat on the exact path) and nginx's `try_files $uri`
// already serve any real file by name with zero extra config, so this
// needed no server-side routing change -- just a second copy of the same
// build output, kept in sync automatically by writing it here instead of
// by hand. captureReferralFromUrl() (user-src/original_module.js) reads
// the `code` param the same way it already reads `ref`/`refCode=`.
const OUT_SHARE_HTML = path.join(OUT_DIR, 'share.html');
const log = (...a) => console.log(...a);

let html = fs.readFileSync(SRC_HTML, 'utf8');
// Choco design: the stylesheet (design/design-system.css + user-src/app.css) and the icon sprite (design/icons.svg) are inlined into the page; the artwork
// and the Inter fonts are copied next to it (user/art, user/fonts) and listed in the service worker's pre-cache.
const DESIGN = path.join(ROOT, 'design');
{
  let css = fs.readFileSync(path.join(DESIGN, 'design-system.css'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'user-src', 'app.css'), 'utf8');
  css = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n');
  const sprite = fs.readFileSync(path.join(DESIGN, 'icons.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace('<!--@CSS-->', () => css).replace('<!--@SPRITE-->', () => sprite);
  if (html.includes('<!--@')) { console.error('unreplaced build marker in user-src/index.html'); process.exit(1); }
}

// ── 1. FIRST RUN: externalize the big inline app <script> ────────────────
if (!fs.existsSync(SRC_MOD)) {
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m, best = null;
  while ((m = re.exec(html))) {
    if (!best || m[1].length > best[1].length) best = m;
  }
  if (!best) { console.error('No plain <script> block found in user-src/index.html'); process.exit(1); }
  const fullMatch = best[0], code = best[1];
  const matchIndex = best.index;

  fs.writeFileSync(SRC_MOD, code.replace(/^\n/, '') + '\n');
  html = html.slice(0, matchIndex) + '<script data-nx-core></script>' + html.slice(matchIndex + fullMatch.length);
  fs.writeFileSync(SRC_HTML, html);
  log('extracted module ->', 'user-src/original_module.js', code.length, 'bytes');
}

// ── 2. Read the module source ─────────────────────────────────────────────
// The view layer is split over user-src/ui/*.js (sorted by name); they are appended to the logic module and obfuscated as ONE bundle.
const UI_DIR = path.join(ROOT, 'user-src', 'ui');
const UI_FILES = fs.existsSync(UI_DIR) ? fs.readdirSync(UI_DIR).filter(f => f.endsWith('.js')).sort() : [];
let source = fs.readFileSync(SRC_MOD, 'utf8') + UI_FILES.map(f => '\n// ──── ui/' + f + ' ────\n' + fs.readFileSync(path.join(UI_DIR, f), 'utf8')).join('\n');
log('logic-only src:', source.length, 'bytes');

// ── 3. Syntax-check the source ────────────────────────────────────────────
fs.writeFileSync('/tmp/_snow_src_check.js', source);
execSync('node --check /tmp/_snow_src_check.js');
log('module source : syntax OK');

// ── 4. Obfuscate the GUARD and inline it in <head> ────────────────────────
const guardSrc = fs.readFileSync(GUARD, 'utf8');
const guardObf = JavaScriptObfuscator.obfuscate(guardSrc, {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  stringArray: true,
  stringArrayThreshold: 0.75,
  stringArrayEncoding: ['base64'],
  selfDefending: false,
  disableConsoleOutput: true,
}).getObfuscatedCode();
const guardTag = `<script data-nx-guard>${guardObf}</script>`;

// ── 5. Obfuscate the logic-only MODULE ────────────────────────────────────
// controlFlowFlattening is deliberately OFF here — space8's build-core.js
// uses it successfully, but verified live (Playwright, mocked backend) that
// turning it on breaks a real runtime call somewhere in THIS module (a
// `window[...]` lookup that resolves to a function name no longer attached
// to window once flattening transforms it — root cause not chased further
// since the fix is simple and safe: don't ship the broken transform).
// stringArray + hexadecimal identifiers alone already make the source
// unreadable, which is the actual goal; flattening was an extra layer, not
// a requirement, and shipping a broken app to get it is not an acceptable
// trade for money-handling software.
const obf = JavaScriptObfuscator.obfuscate(source, {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,            // keep top-level fn names reachable from onclick=""
  stringArray: true,
  stringArrayThreshold: 1,         // encode every string literal — server URL/endpoints never plain
  stringArrayEncoding: ['base64'],
  controlFlowFlattening: false,
  selfDefending: false,
  disableConsoleOutput: true,
}).getObfuscatedCode();
fs.writeFileSync('/tmp/_snow_obf_check.js', obf);
execSync('node --check /tmp/_snow_obf_check.js');
log('obfuscated    :', obf.length, 'bytes — syntax OK');

// ── 6. Deflate -> base64 ───────────────────────────────────────────────────
const b64 = zlib.deflateSync(Buffer.from(obf, 'utf8')).toString('base64');
log('deflate+b64   :', b64.length, 'bytes');

// round-trip verify
const roundTrip = zlib.inflateSync(Buffer.from(b64, 'base64')).toString('utf8');
if (roundTrip !== obf) { console.error('ROUND-TRIP MISMATCH'); process.exit(1); }
log('round-trip    : OK');

// Classic (non-module) script — top-level `function foo(){}` in a script
// inserted this way still becomes `window.foo`, so every onclick="foo()"
// already in the HTML keeps working unchanged.
const loaderIife =
`(function(){
if (typeof DecompressionStream === 'undefined') {
  var show=function(){
    var m=document.createElement('div');
    m.style.cssText='position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;background:#111111;color:#fff;font-family:sans-serif;font-size:15px;line-height:1.5';
    m.textContent='This browser is too old to run Choco. Please update your browser (or open this link in Chrome) and try again.';
    document.body.appendChild(m);
  };
  if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  return;
}
const _d=atob("${b64}");
const _b=new Uint8Array(_d.length);
for(let i=0;i<_d.length;i++)_b[i]=_d.charCodeAt(i);
const _ds=new DecompressionStream('deflate');
const _w=_ds.writable.getWriter();
_w.write(_b);_w.close();
new Response(_ds.readable).text().then(code=>{
const s=document.createElement('script');
s.textContent=code;
document.head.appendChild(s);
});
})();`;

// ── 7. Assemble the deployed user/index.html ──────────────────────────────
let outHtml = html;
outHtml = outHtml.replace('<head>', '<head>\n' + guardTag);
outHtml = outHtml.replace('<script data-nx-core></script>', `<script data-nx-core>${loaderIife}</script>`);

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_HTML, outHtml);
log('user/index.html:', fs.statSync(OUT_HTML).size, 'bytes — deployed artifact written');
fs.writeFileSync(OUT_SHARE_HTML, outHtml);
log('user/share.html:', fs.statSync(OUT_SHARE_HTML).size, 'bytes — deployed artifact written (identical copy, for referral links)');

// Artwork + fonts + app icons beside the page.
{
  const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
  for (const f of fs.readdirSync(path.join(DESIGN, 'art'))) { if ((/\.(svg|webp)$/.test(f) || /^ugp-[a-z-]+\.png$/.test(f)) && !/^app-icon/.test(f)) copy(path.join(DESIGN, 'art', f), path.join(OUT_DIR, 'art', f)); }
  for (const f of fs.readdirSync(path.join(DESIGN, 'fonts'))) copy(path.join(DESIGN, 'fonts', f), path.join(OUT_DIR, 'fonts', f));
  copy(path.join(DESIGN, 'art', 'app-icon-192.png'), path.join(OUT_DIR, 'icon-192.png'));
  copy(path.join(DESIGN, 'art', 'app-icon-512.png'), path.join(OUT_DIR, 'icon-512.png'));
  log('assets        : user/art, user/fonts, icon-192.png, icon-512.png');
  // The service worker pre-caches the shell, the artwork and the fonts, so the app opens offline-first. The list is written from what is on disk.
  const swPath = path.join(OUT_DIR, 'sw.js'); let sw = fs.readFileSync(swPath, 'utf8');
  const list = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png'].concat(fs.readdirSync(path.join(OUT_DIR, 'fonts')).sort().map(f => '/fonts/' + f), fs.readdirSync(path.join(OUT_DIR, 'art')).sort().map(f => '/art/' + f));
  sw = sw.replace(/const SHELL = \[[\s\S]*?\];/, 'const SHELL = ' + JSON.stringify(list, null, 1).replace(/\n\s*/g, ' ') + ';');
  fs.writeFileSync(swPath, sw); log('sw.js         : ' + list.length + ' files pre-cached');
}

log('\nDone. Deploy the generated user/ (git-based, autoDeploy) — commit both user-src/ (readable) and user/ (built).');

// The server's own French (API messages, statement PDF) comes from the same table as the app's: write its French column next to server.js.
try {
  const i18n = require('./i18n-server.js');
  const packed = i18n.fromSource(path.join(__dirname, 'user-src', 'original_module.js'));
  fs.writeFileSync(path.join(__dirname, 'i18n-fr.json'), JSON.stringify(packed));
  log('i18n-fr.json  : ' + Object.keys(packed.exact).length + ' sentences, ' + packed.patterns.length + ' templates');
} catch (e) { console.error('i18n-fr.json NOT written: ' + e.message); process.exit(1); }
