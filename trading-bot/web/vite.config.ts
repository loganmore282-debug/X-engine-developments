import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JavaScriptObfuscator from 'javascript-obfuscator';
import { COIN_LOGOS } from './src/core/coins';

// __BUILD__ identifies this build: saved translations are keyed to it, so a new build (new or changed English strings) starts from a clean cache.
const BUILD = Date.now().toString(36);

// Content-Security-Policy as a <meta> tag, so the rules also apply where the web server does not send the header (and are exercised by the browser tests).
// nginx sends the same policy plus frame-ancestors (a meta tag cannot carry that one). The API address comes from VITE_API_BASE, the same value the build already uses.
function cspMeta(apiBase: string): Plugin {
  let origin = ''; try { origin = apiBase ? new URL(apiBase).origin : ''; } catch { /* a bad value just means "same site only" */ }
  const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", `connect-src 'self'${origin ? ' ' + origin : ''}`, "manifest-src 'self'", "worker-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
  return { name: 'tb-csp-meta', apply: 'build', transformIndexHtml: { order: 'post', handler: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`) } };
}

// Obfuscation of OUR code only (not React or other libraries): identifier names become hexadecimal and the code is compacted.
// MEASURED (see the architecture report): the fuller profile asked for first (base64 string table, rotated, threshold 0.5) made the JavaScript
// 52% bigger (gzip 120 KB -> 183 KB), above the agreed 30% limit, so the string table is OFF by default. Set OBF_STRINGS=1 to turn it on anyway.
// Never used: control-flow flattening, dead code, self-defending, debugger traps (they slow the page and break easily). NO_OBFUSCATE=1 switches everything off.
function obfuscate(): Plugin {
  const strings = process.env.OBF_STRINGS === '1';
  return {
    name: 'tb-obfuscate', apply: 'build', enforce: 'post',
    generateBundle(_o, bundle) {
      if (process.env.NO_OBFUSCATE === '1') return;
      for (const f of Object.values(bundle)) {
        if (f.type !== 'chunk') continue;
        const ours = Object.keys(f.modules).some((id) => !id.includes('node_modules') && !id.startsWith('\0'));
        if (!ours) continue;
        f.code = JavaScriptObfuscator.obfuscate(f.code, {
          target: 'browser', sourceType: 'module', compact: true, simplify: true, seed: 20261228, sourceMap: false,
          identifierNamesGenerator: 'hexadecimal', renameGlobals: false,
          stringArray: strings, stringArrayEncoding: ['base64'], stringArrayRotate: true, stringArrayShuffle: true, stringArrayThreshold: 0.5, stringArrayWrappersCount: 1,
          controlFlowFlattening: false, deadCodeInjection: false, selfDefending: false, debugProtection: false, disableConsoleOutput: false,
          transformObjectKeys: false, splitStrings: false, numbersToExpressions: false, unicodeEscapeSequence: false,
        }).getObfuscatedCode();
      }
    },
  };
}

// The service worker names its caches after the build, so each deploy starts from a clean shell cache.
function swVersion(): Plugin {
  return { name: 'tb-sw-version', apply: 'build', closeBundle() { const p = join(process.cwd(), 'dist', 'sw.js'); if (existsSync(p)) writeFileSync(p, readFileSync(p, 'utf8').replace(/__SW_VERSION__/g, BUILD)); } };
}

// Country flags (MIT, country-flag-icons) as separate small files under /flags/, so a phone downloads only the ones it shows.
function flags(): Plugin {
  const from = join(process.cwd(), 'node_modules', 'country-flag-icons', '3x2');
  return {
    name: 'tb-flags',
    configureServer(server) { server.middlewares.use('/flags', (req, res, next) => { const f = join(from, (req.url || '').replace(/[^A-Z.a-z]/g, '')); if (!/[A-Z]{2}\.svg$/.test(f) || !existsSync(f)) return next(); res.setHeader('Content-Type', 'image/svg+xml'); res.end(readFileSync(f)); }); },
    closeBundle() { const to = join(process.cwd(), 'dist', 'flags'); mkdirSync(to, { recursive: true }); for (const f of readdirSync(from)) if (/^[A-Z]{2}\.svg$/.test(f)) copyFileSync(join(from, f), join(to, f)); },
  };
}

// Coin logos (CC0, cryptocurrency-icons), the same way, under /coins/.
function coins(): Plugin {
  const from = join(process.cwd(), 'node_modules', 'cryptocurrency-icons', 'svg', 'color');
  return {
    name: 'tb-coins',
    configureServer(server) { server.middlewares.use('/coins', (req, res, next) => { const k = (req.url || '').replace(/^\/|\.svg.*$/g, ''); if (!COIN_LOGOS.includes(k)) return next(); res.setHeader('Content-Type', 'image/svg+xml'); res.end(readFileSync(join(from, k + '.svg'))); }); },
    closeBundle() { const to = join(process.cwd(), 'dist', 'coins'); mkdirSync(to, { recursive: true }); for (const k of COIN_LOGOS) copyFileSync(join(from, k + '.svg'), join(to, k + '.svg')); },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), cspMeta(env.VITE_API_BASE || ''), obfuscate(), swVersion(), flags(), coins()],
    define: { __BUILD__: JSON.stringify(BUILD) },
    esbuild: mode === 'production' ? { drop: ['console', 'debugger'], legalComments: 'none' } : {},
    build: {
      target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 900, minify: 'esbuild',
      rollupOptions: { output: { manualChunks: { vendor: ['react', 'react-dom'], candles: ['lightweight-charts'] } } },
    },
  };
});
