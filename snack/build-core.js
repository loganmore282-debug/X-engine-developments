#!/usr/bin/env node
/*
 * build-core.js — secure the Snack user app.
 *
 * Source (readable, EDIT THIS)    : user-src/index.html (+ user-src/original_module.js after first run)
 * Output (obfuscated, DEPLOYED)   : user/index.html (Render serves this folder as-is)
 *
 * Pipeline (mirrors space8/build-core.js):
 *   - FIRST RUN: extract the big inline app <script> (the one after the
 *     Firebase <script type="module"> glue block) out of user-src/index.html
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
let source = fs.readFileSync(SRC_MOD, 'utf8');
// Vendored libraries (kept whole, with their licences, in user-src/vendor-*.js) go in front of the app's own code, so their top-level names exist
// before it runs. The app's own file stays free of them (its tests and its readability).
for (const f of fs.readdirSync(path.join(ROOT, 'user-src')).filter(n => /^vendor-.*\.js$/.test(n)).sort()) {
  source = fs.readFileSync(path.join(ROOT, 'user-src', f), 'utf8') + '\n' + source;
  log('vendored      :', f);
}
log('logic-only src:', source.length, 'bytes');

// ── 2b. The Phone Store payment pages (Uganda): user-src/gp-pay.js, with the English + Luganda translator lifted in ─────────────
// The translator (table + engine) is Phone Store's: user-src/i18n-lg-shared.js. Only the English and Luganda columns are kept, user-src/lang-lg.js is laid
// on top (its rows win), and the result goes between the MEMBER I18N markers of gp-pay.js; gp-pay.js then goes between the GP PAY markers of the module.
{
  const vm = require('vm');
  let gp = fs.readFileSync(path.join(ROOT, 'user-src', 'gp-pay.js'), 'utf8');
  const shared = fs.readFileSync(path.join(ROOT, 'user-src', 'i18n-lg-shared.js'), 'utf8');
  const lift = name => {
    const b = `// ==== I18N ${name}: SHARED WITH THE ADMIN PANEL - BEGIN ====\n`, e = `// ==== I18N ${name}: SHARED WITH THE ADMIN PANEL - END ====\n`;
    const i = shared.indexOf(b), j = shared.indexOf(e);
    if (i < 0 || j < i) { console.error('Cannot lift the i18n ' + name + ' from user-src/i18n-lg-shared.js'); process.exit(1); }
    return shared.slice(i + b.length, j);
  };
  const sb = {}; vm.runInNewContext(lift('TABLE') + '\n;this.R = LANG_ROWS; this.P = LANG_PATTERNS;', sb);
  const keep = r => typeof r[1] === 'string' && r[1] && r[1] !== '=' && r[1] !== r[0];
  const extra = require(path.join(ROOT, 'user-src', 'lang-lg.js'));
  const rows = sb.R.map(r => [r[0], r[1]]).filter(keep).concat(extra.rows.map(r => [r[0], r[1]]).filter(keep));
  const pats = sb.P.map(r => [r[0], r[1]]).filter(keep).concat((extra.patterns || []).map(r => [r[0], r[1]]).filter(keep));
  const text = 'var LANG_ROWS = ' + JSON.stringify(rows) + ';\nvar LANG_PATTERNS = ' + JSON.stringify(pats) + ';\n' + lift('ENGINE');
  const ib = '// ==== MEMBER I18N: REPLACED BY build-core.js - BEGIN ====\n', ie = '// ==== MEMBER I18N: REPLACED BY build-core.js - END ====\n';
  let i = gp.indexOf(ib), j = gp.indexOf(ie);
  if (i < 0 || j < i) { console.error('The MEMBER I18N markers are missing from user-src/gp-pay.js'); process.exit(1); }
  gp = gp.slice(0, i + ib.length) + text + gp.slice(j);
  const mb = '// ==== GP PAY (the Phone Store payment pages): REPLACED BY build-core.js - BEGIN ====\n', me = '// ==== GP PAY (the Phone Store payment pages): REPLACED BY build-core.js - END ====\n';
  i = source.indexOf(mb); j = source.indexOf(me);
  if (i < 0 || j < i) { console.error('The GP PAY markers are missing from user-src/original_module.js'); process.exit(1); }
  source = source.slice(0, i + mb.length) + gp + source.slice(j);
  log('payment pages :', rows.length, 'rows +', pats.length, 'patterns (English + Luganda),', gp.length, 'bytes');
}

// ── 2c. The guided tutorial: user-src/tour.js goes between the TOUR markers of the module ─────────────────────────────────────
{
  const tb = '// ==== TOUR (the guided tutorial): REPLACED BY build-core.js - BEGIN ====\n', te = '// ==== TOUR (the guided tutorial): REPLACED BY build-core.js - END ====\n';
  const i = source.indexOf(tb), j = source.indexOf(te);
  if (i < 0 || j < i) { console.error('The TOUR markers are missing from user-src/original_module.js'); process.exit(1); }
  const tour = fs.readFileSync(path.join(ROOT, 'user-src', 'tour.js'), 'utf8');
  source = source.slice(0, i + tb.length) + tour + source.slice(j);
  log('tutorial      :', tour.length, 'bytes');
}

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
    m.textContent='This browser is too old to run Snack. Please update your browser (or open this link in Chrome) and try again.';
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
// Snack's own text is English; the French dictionary (lang-fr.json) is fetched only when a member picks French (and kept by the service worker).
outHtml = outHtml.replace('<script data-nx-core></script>', `<script data-nx-core>${loaderIife}</script>`);
// The payment pages (user-src/index.html, between the "Uganda payment pages" and "end of the payment pages" comments) are Phone Store's, whose sizes are real phone pixels.
// Snack's viewport is "width=360" (every other page is drawn for 360 and scaled up), so here every px of that block becomes calc(var(--gpk)*N): gp-pay.js sets --gpk to
// (layout width / phone width) px, which makes each size come out as the same real size as on Phone Store, on every phone. Media conditions are left alone; 0px stays 0px.
{
  const a = outHtml.indexOf('/* ==== Uganda payment pages'), b = outHtml.indexOf('/* ==== end of the payment pages ==== */');
  if (a < 0 || b < a) { console.error('The payment-pages CSS markers are missing from user-src/index.html'); process.exit(1); }
  const blk = outHtml.slice(a, b).replace(/(@media[^{]*\{)|(?<![\w.#-])(-?\d*\.?\d+)px\b/g, (m, med, n) => med ? med : (Number(n) === 0 ? m : 'calc(var(--gpk,1px)*' + n + ')'));
  outHtml = outHtml.slice(0, a) + blk + outHtml.slice(b);
  log('payment pages CSS: px sizes scaled by --gpk');
}

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_HTML, outHtml);
log('user/index.html:', fs.statSync(OUT_HTML).size, 'bytes — deployed artifact written');
fs.writeFileSync(OUT_SHARE_HTML, outHtml);
log('user/share.html:', fs.statSync(OUT_SHARE_HTML).size, 'bytes — deployed artifact written (identical copy, for referral links)');

fs.copyFileSync(path.join(ROOT, 'user-src', 'lang-fr.json'), path.join(OUT_DIR, 'lang-fr.json'));
fs.mkdirSync(path.join(OUT_DIR, 'assets'), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'user-src', 'assets'))) fs.copyFileSync(path.join(ROOT, 'user-src', 'assets', f), path.join(OUT_DIR, 'assets', f));
fs.mkdirSync(path.join(OUT_DIR, 'fonts'), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'user-src', 'fonts'))) fs.copyFileSync(path.join(ROOT, 'user-src', 'fonts', f), path.join(OUT_DIR, 'fonts', f));
log('user/lang-fr.json:', fs.statSync(path.join(OUT_DIR, 'lang-fr.json')).size, 'bytes — the French text (loaded only when a member picks French)');

log('\nDone. Deploy the generated user/ (git-based, autoDeploy) — commit both user-src/ (readable) and user/ (built).');
