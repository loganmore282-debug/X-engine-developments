'use strict';
// The GitHub webhook on the real server, with a real git repository and stand-ins for npm, pm2 and the preview script: signature, branch, order of the steps, a push during a deploy, a long message; and setup-github-webhook.sh prints the values.
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const { harness } = require('./test-choco-lib.js'); const h = harness('githook');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-hook-')), SECRET = 'test-hook-secret', B = 'claude/choco-build', LOG = path.join(T, 'log'), J = (...p) => path.join(T, ...p);
const git = (cwd, ...a) => cp.execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-C', cwd, ...a], { stdio: 'pipe' }).toString();
const put = (f, s, m) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s, { mode: m || 0o644 }); };
const send = (ev, body, sec) => { const b = JSON.stringify(body); return fetch(h.base + '/deploy/webhook', { method: 'POST', body: b, headers: { 'content-type': 'application/json', 'x-github-event': ev, 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', sec || SECRET).update(b).digest('hex') } }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) })); };
const log = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n') : []);
const until = async f => { for (let i = 0; i < 100 && !f(); i++) await h.sleep(100); return f(); };
(async () => {
  cp.execFileSync('git', ['init', '-q', '-b', B, J('work')]); put(J('work/choco/v'), '1'); put(J('work/choco/deploy/refresh-preview.sh'), 'echo preview $(cat ' + J('src/choco/v') + ') >> ' + LOG + '\necho "Preview is ON."\n');
  git(J('work'), 'add', '-A'); git(J('work'), 'commit', '-qm', '1'); cp.execFileSync('git', ['clone', '-q', '--bare', J('work'), J('origin.git')]); cp.execFileSync('git', ['clone', '-q', '-b', B, J('origin.git'), J('src')]);
  const push = v => { put(J('work/choco/v'), v); git(J('work'), 'commit', '-qam', v); git(J('work'), 'push', '-q', J('origin.git'), B); };
  put(J('bin/npm'), '#!/bin/sh\necho npm $(cat ' + J('src/choco/v') + ') >> ' + LOG + '\nsleep 1\n', 0o755); put(J('bin/pm2'), '#!/bin/sh\necho pm2 "$@" >> ' + LOG + '\n', 0o755);
  await h.start({ DEPLOY_WEBHOOK_SECRET: SECRET, DEPLOY_GIT_DIR: J('src'), PATH: J('bin') + ':' + process.env.PATH });
  const P = { ref: 'refs/heads/' + B }; let r;
  r = await send('push', P, 'wrong'); h.eq(r.s, 401, 'a wrong signature is refused'); r = await send('ping', { zen: 'x' }); h.eq([r.s, r.j.message], [200, 'pong'], 'ping');
  r = await send('push', { ref: 'refs/heads/claude/other-app' }); h.eq([r.s, r.j.status], [200, 'ignored'], 'another app\'s push is ignored'); await h.sleep(300); h.eq(log().length, 0, 'nothing ran so far');
  push('2'); r = await send('push', Object.assign({ commits: ['x'.repeat(300000)] }, P)); h.eq(r.s, 200, 'a long message is accepted'); await until(() => log().length >= 3); h.eq(log(), ['npm 2', 'preview 2', 'pm2 reload choco-server'], 'pull, install, refresh the preview, reload only Choco');
  fs.unlinkSync(LOG); push('3'); await send('push', P); await until(() => log().length === 1); push('4'); await send('push', P); await until(() => log().some(l => l.startsWith('pm2'))); h.eq(log(), ['npm 3', 'npm 4', 'preview 4', 'pm2 reload choco-server'], 'a push during a deploy is not lost');
  // the setup script, on the preview address (a stand-in on this machine: the check goes to a small server that knows the secret)
  put(J('sec.js'), 'module.exports.ADMIN_KEY = "x";\n', 0o600); put(J('pv.conf'), '# connect-src http://127.0.0.1:8116\n');
  const seen = []; const web = require('http').createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => { delete require.cache[J('sec.js')]; const k = require(J('sec.js')).DEPLOY_WEBHOOK_SECRET; const good = q.url === '/deploy/webhook' && q.headers['x-hub-signature-256'] === 'sha256=' + crypto.createHmac('sha256', k).update(b).digest('hex'); seen.push(good); s.statusCode = good ? 200 : 401; s.end(); }); });
  if (process.getuid() === 0) {
    await new Promise((ok, no) => web.once('error', no).listen(8117, '127.0.0.1', ok));
    const o = await new Promise(ok => cp.execFile('bash', [path.join(__dirname, 'deploy/setup-github-webhook.sh')], { env: Object.assign({}, process.env, { CHOCO_SECRETS_FILE: J('sec.js'), CHOCO_PREVIEW_CONF: J('pv.conf'), CHOCO_NGINX_CONF: J('none'), PATH: J('bin') + ':' + process.env.PATH }) }, (e, so) => ok({ e, so })));
    web.close(); delete require.cache[J('sec.js')]; const sec = require(J('sec.js')); h.ok(!o.e && seen[0] === true && /answers the webhook: OK/.test(o.so) && o.so.includes('http://127.0.0.1:8117/deploy/webhook') && /^[0-9a-f]{48}$/.test(sec.DEPLOY_WEBHOOK_SECRET) && o.so.includes(sec.DEPLOY_WEBHOOK_SECRET) && sec.ADMIN_KEY === 'x', 'the setup script makes a secret, checks the answer and prints the values', o.so);
  }
  fs.rmSync(T, { recursive: true, force: true }); await h.finish('GitHub webhook');
})().catch(h.fail);
