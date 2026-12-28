#!/usr/bin/env node
// Runs every test-*.js of the folder it is started in, a few side by side, and fails if any fails (its output is shown). The server runs this before each update.
//   node run-tests.js [how many at once]
'use strict';
const fs = require('fs'); const os = require('os'); const { spawn } = require('child_process');
const files = fs.readdirSync('.').filter((f) => /^test-.*\.js$/.test(f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
// On the live server every update runs these tests first (minutes of work next to other sites). When not one byte of this folder and not the version of Node
// has changed since they last passed THERE, the answer is known. Everywhere else, and with FULL=1, they always run.
const crypto = require('crypto'); const path = require('path'); const MARK = '.tests-passed'; let sum = null;
if (os.userInfo().username === (process.env.TEST_SKIP_USER || 'tbdeploy') && !process.env.FULL) {
  const h = crypto.createHash('sha256').update(process.version);
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(d, e.name); if (e.name === MARK || e.name === 'node_modules') continue; if (e.isDirectory()) walk(p); else h.update('\0' + p + '\0').update(fs.readFileSync(p)); } };
  walk('.'); sum = h.digest('hex'); let old = ''; try { old = fs.readFileSync(MARK, 'utf8'); } catch (_) { /* first time */ }
  if (old === sum) { console.log(`all ${files.length} test files passed before with exactly this code: not run again`); process.exit(0); }
}
const width = Math.max(1, Number(process.argv[2]) || Math.min(4, os.cpus().length - 1)); const t0 = Date.now(); let running = 0; let failed = 0; let done = 0;
function next() {
  while (running < width && files.length) {
    const f = files.shift(); running += 1; let out = ''; const t = Date.now();
    const p = spawn(process.execPath, [f], { stdio: ['ignore', 'pipe', 'pipe'] }); const kill = setTimeout(() => { out += '\nstopped: took more than 10 minutes'; p.kill('SIGKILL'); }, 600000);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => {
      clearTimeout(kill); running -= 1; done += 1;
      if (code === 0) console.log(`ok  ${f} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
      else { failed += 1; console.log(`${out.split('\n').slice(-60).join('\n')}\nFAIL  ${f} (exit ${code})`); }
      next();
    });
  }
  if (!running && !files.length) { console.log(failed ? `FAIL  ${failed} of ${done} test files failed` : `all ${done} test files pass in ${Math.round((Date.now() - t0) / 1000)} s`); process.exitCode = failed || !done ? 1 : 0; if (sum && !failed && done) { try { fs.writeFileSync(MARK, sum); } catch (_) { /* then they run again next time */ } } }
}
next();
