#!/usr/bin/env node
/*
 * build-core.js — secure the Chronova user app (index.html).
 *
 * Pipeline:
 *   - FIRST RUN: extract the inline <script type="module"> app code into
 *     original_module.js and replace it with a placeholder tag.
 *   - guard-src.js  -> obfuscate -> inline <script data-nx-guard> in <head>
 *   - original_module.js -> obfuscate -> deflate -> base64
 *                        -> DecompressionStream loader IIFE
 *                        -> inlined as <script data-nx-core> in index.html
 *
 * Everything ends up in a single index.html — no separate core.*.js file.
 * Deploy: index.html + manifest.json + sw.js + icon-192.png + icon-512.png
 *
 * Usage:  node build-core.js          the EdgeOne build: index.html + dist/ (talks to the Render server)
 *         node build-core.js --vps    the VPS build: ONLY vps/ is written (talks to the server on the same address, under /k7x2,
 *                                     with the domain lock off because nginx already decides which hosts are served). index.html and
 *                                     dist/ are not touched, so the existing site keeps working unchanged.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');
const JavaScriptObfuscator = require('javascript-obfuscator');

const ROOT  = __dirname;
const HTML  = path.join(ROOT, 'index.html');
const SRC   = path.join(ROOT, 'original_module.js');
const GUARD = path.join(ROOT, 'guard-src.js');
const log = (...a) => console.log(...a);
const VPS = process.argv.includes('--vps');
const VPS_API = '/k7x2';   // must equal API in deploy/make-nginx.js

let html = fs.readFileSync(HTML, 'utf8');

// ── 1. FIRST RUN: externalize the inline app module ──────────────────────
if (!VPS && !fs.existsSync(SRC)) {
  const open = html.indexOf('<script type="module">');
  if (open === -1) { console.error('No <script type="module"> found and no original_module.js'); process.exit(1); }
  const codeStart = open + '<script type="module">'.length;
  const close = html.indexOf('</script>', codeStart);
  if (close === -1) { console.error('Unterminated module script'); process.exit(1); }
  const moduleCode = html.slice(codeStart, close);
  fs.writeFileSync(SRC, moduleCode.replace(/^\n/, '') + '\n');
  html = html.slice(0, open) + '<script data-nx-core></script>' + html.slice(close + '</script>'.length);
  log('extracted module ->', 'original_module.js', moduleCode.length, 'bytes');
}

// ── 2. Read + syntax-check the module source ─────────────────────────────
let source = fs.readFileSync(SRC, 'utf8');
if (VPS) {
  const re = /^const SERVER = '[^']*';/m;
  if (!re.test(source)) { console.error('const SERVER line not found in original_module.js'); process.exit(1); }
  source = source.replace(re, `const SERVER = '${VPS_API}';`);
  // Sign-in on the VPS is Chronova's own (see local-auth-shim-src.js): the Firebase SDK imports, its web config and its app object are replaced by a
  // shim with the same names, so the rest of the app is untouched and nothing is loaded from Google.
  const must = (what, before, after) => { if (before === after) { console.error('VPS build: could not find ' + what + ' in original_module.js'); process.exit(1); } return after; };
  let t = source;
  t = must('the Firebase imports', t, t.replace(/^import \{[^}]*\}\s*from 'https:\/\/www\.gstatic\.com\/firebasejs\/[^']*';\n/gm, ''));
  if (/gstatic\.com\/firebasejs/.test(t)) { console.error('VPS build: a Firebase import is still left'); process.exit(1); }
  t = must('the Firebase web config', t, t.replace(/\/\/ CHRONOVA — Firebase web config[\s\S]*?\n\};\n/, ''));
  t = must('the Firebase app lines', t, t.replace("const app  = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);\nconst auth = getAuth(app);", 'const auth = getAuth();'));
  if (/initializeApp|getApps|firebaseConfig/.test(t)) { console.error('VPS build: Firebase setup is still referenced'); process.exit(1); }
  source = fs.readFileSync(path.join(ROOT, 'local-auth-shim-src.js'), 'utf8') + '\n' + t;
}
fs.writeFileSync('/tmp/_nx_src.mjs', source);   // .mjs => checked as ES module
execSync('node --check /tmp/_nx_src.mjs');
log('module source :', source.length, 'bytes — syntax OK');

// ── 3. Obfuscate the GUARD and inline it in <head> ───────────────────────
let guardSrc = fs.readFileSync(GUARD, 'utf8');
if (VPS) {
  // The domain lock bounces any host that is not on its list. On the VPS nginx only answers the owner's own hosts (and the IP preview), so the
  // lock would only ever lock the owner out. Frame-busting and the other protections stay.
  if (guardSrc.split('if (!hostOk()) {').length !== 2) { console.error('domain-lock line not found in guard-src.js'); process.exit(1); }
  guardSrc = guardSrc.replace('if (!hostOk()) {', 'if (false) {');
}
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
if (/<script data-nx-guard>[\s\S]*?<\/script>/.test(html)) {
  html = html.replace(/<script data-nx-guard>[\s\S]*?<\/script>/, guardTag);
} else {
  html = html.replace('<head>', '<head>\n' + guardTag);
}
log('guard         :', guardObf.length, 'bytes — inlined');

// ── 4. Obfuscate the MODULE ──────────────────────────────────────────────
const obf = JavaScriptObfuscator.obfuscate(source, {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,            // keep window._* handlers reachable from HTML onclick=""
  stringArray: true,
  stringArrayThreshold: 1,         // encode EVERY string literal (guarantees the server URL & all endpoints are never a plain, grep-able string in the shipped file)
  stringArrayEncoding: ['base64'],
  controlFlowFlattening: true,     // raises the bar on static reverse-engineering
  controlFlowFlatteningThreshold: 0.3, // kept low — flattening everything bloats size and slows low-end phones
  selfDefending: false,            // breaks when wrapped/injected
  disableConsoleOutput: true,
}).getObfuscatedCode();
fs.writeFileSync('/tmp/_nx_obf.mjs', obf);
execSync('node --check /tmp/_nx_obf.mjs');
log('obfuscated    :', obf.length, 'bytes — syntax OK');

// ── 5. Deflate -> base64 ─────────────────────────────────────────────────
const b64 = zlib.deflateSync(Buffer.from(obf, 'utf8')).toString('base64');
log('deflate+b64   :', b64.length, 'bytes');

// ── 6. Loader IIFE (native DecompressionStream, injects as module) ───────
const iife =
`(function(){
const _d=atob("${b64}");
const _b=new Uint8Array(_d.length);
for(let i=0;i<_d.length;i++)_b[i]=_d.charCodeAt(i);
const _ds=new DecompressionStream('deflate');
const _w=_ds.writable.getWriter();
_w.write(_b);_w.close();
new Response(_ds.readable).text().then(code=>{
const s=document.createElement('script');
s.type='module';s.textContent=code;
document.head.appendChild(s);
});
})();`;

// round-trip verify
const check = zlib.inflateSync(Buffer.from(b64, 'base64')).toString('utf8');
if (check !== obf) { console.error('ROUND-TRIP MISMATCH'); process.exit(1); }
log('round-trip    : OK');

// ── 7. Inline IIFE into index.html (no separate core.*.js file) ──────────
// Remove any stale core.*.js files from the old approach
if (!VPS) for (const f of fs.readdirSync(ROOT)) {
  if (/^core\.[0-9a-f]{12}\.js$/.test(f)) { fs.unlinkSync(path.join(ROOT, f)); log('removed stale :', f); }
}

const coreTag = `<script data-nx-core>${iife}</script>`;

// Replace existing inline core tag OR old <script src="core.*.js"> loader tag
if (/<script data-nx-core>[\s\S]*?<\/script>/.test(html)) {
  html = html.replace(/<script data-nx-core>[\s\S]*?<\/script>/, coreTag);
} else if (/<script src="core\.(?:__HASH__|[0-9a-f]{12})\.js"[^>]*><\/script>/.test(html)) {
  html = html.replace(/<script src="core\.(?:__HASH__|[0-9a-f]{12})\.js"[^>]*><\/script>/, coreTag);
} else {
  console.error('Could not find loader placeholder in index.html'); process.exit(1);
}

if (VPS) {
  // The VPS build: only vps/ is written. The finished page is checked for the two things that must differ from the EdgeOne build.
  const VDIR = path.join(ROOT, 'vps');
  if (!fs.existsSync(VDIR)) fs.mkdirSync(VDIR);
  fs.writeFileSync(path.join(VDIR, 'index.html'), html);
  ['manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'link-preview.jpg']
    .forEach((f) => fs.copyFileSync(path.join(ROOT, f), path.join(VDIR, f)));
  log('vps/index.html:', fs.statSync(path.join(VDIR, 'index.html')).size, 'bytes — API at ' + VPS_API + ', domain lock off');
  log('\nDone (VPS build). index.html and dist/ were not touched.');
  process.exit(0);
}
fs.writeFileSync(HTML, html);
log('index.html    :', fs.statSync(HTML).size, 'bytes — IIFE inlined');

// ── Sync the clean deploy folder (dist/) — ONLY shippable files land here so
//    EdgeOne's git auto-deploy never exposes source (original_module.js/server.js/etc.)
const DIST = __dirname + '/dist';
if (!fs.existsSync(DIST)) fs.mkdirSync(DIST);
['index.html', 'manifest.json', 'sw.js', 'icon-192.png', 'icon-512.png',
 'icon-maskable-192.png', 'icon-maskable-512.png', 'link-preview.jpg']
  .forEach((f) => fs.copyFileSync(__dirname + '/' + f, DIST + '/' + f));
log('dist/         : synced (index.html, manifest.json, sw.js, icons incl. maskable, link-preview.jpg)');

log('\nDone. EdgeOne auto-deploys the dist/ folder from git — no manual upload needed.');
