// Runs MetaTrader 5 on OUR OWN server (no MetaApi): one terminal + one worker.py per linked account, under Wine, as its own user without rights elsewhere.
// The backend talks to it over a private unix socket (only its group may open it): POST {"m": "open", ...} -> {"ok": true, "r": ...} | {"ok": false, "e": {code, retcode, message}}.
//   health {}                              open { id, login, password, server }   (returns at once; the start goes on in the background)
//   list {}  -> { id: { state, stage, error } }     call { id, cmd, a }           remove { id }
// Passwords live in memory only while an account is being started, are never logged and never stored here. After a restart of this service the backend
// opens every account again (broker-link.js does that by itself). Uses nothing but Node.
'use strict';
const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const { spawn, execFile } = require('child_process'); const readline = require('readline');

const env = process.env;
const ROOT = env.MT5_ROOT;                                             // .../drive_c/mt5 : brokers/<name>/ = clean terminals, a/<id>/ = one copy per account
const SOCKET = env.MT5_SOCKET || '/run/pip-mt5/bridge.sock';
const WORKER = JSON.parse(env.MT5_WORKER);                             // command that starts worker.py; the account's folder is added at the end
const WIN = env.MT5_WINROOT || 'C:\\mt5';
const MAX = Number(env.MT5_MAX_ACCOUNTS) || 3; const MIN_FREE_MB = env.MT5_MIN_FREE_MB == null ? 700 : Number(env.MT5_MIN_FREE_MB);
const START_MS = Number(env.MT5_START_MS) || 325000; const FIRST_MS = Number(env.MT5_FIRST_MS) || 200000; const HEALTH_MS = Number(env.MT5_HEALTH_MS) || 10000; const PARALLEL = 2;
const LOST_MS = env.MT5_LOST_MS == null ? 180000 : Number(env.MT5_LOST_MS);
const DEFINITE = new Set(['invalid_credentials', 'investor_password', 'invalid_server', 'broker_refused', 'account_disabled', 'no_trading_permission', 'autotrading_off_server']);
const ID = /^own-[a-f0-9]{12,40}$/;
const log = (...a) => console.log('[mt5]', ...a); const tail = (l) => '***' + String(l).slice(-3);
const err = (code, message, retcode) => Object.assign(new Error(message), { code, retcode });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const accounts = new Map(); const queue = []; let busy = 0;

const freeMb = () => { try { return Math.round(Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]) / 1024); } catch (_) { return Math.round(os.freemem() / 1048576); } };
const dirOf = (id) => path.join(ROOT, 'a', id);
// Every process of one account (its folder name is on their command lines).
function pidsOf(id) {
  const out = [];
  for (const p of fs.readdirSync('/proc')) if (/^\d+$/.test(p) && Number(p) !== process.pid) { try { if (fs.readFileSync(`/proc/${p}/cmdline`, 'latin1').includes(id)) out.push(Number(p)); } catch (_) { /* gone, or not ours */ } }
  return out;
}
// Real share of the memory (Pss: what several programs use together is counted once).
const memoryMb = (id) => Math.round(pidsOf(id).reduce((n, p) => { try { return n + Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'))[1]); } catch (_) { return n; } }, 0) / 1024);
const mask = (t) => t.replace(/\d{5,}/g, (x) => '***' + x.slice(-3)).replace(/\s+/g, ' ').trim().slice(0, 260);
// After a failed start: the last lines of MetaTrader's own log and the titles of its windows, for doctor.sh. Long numbers are shortened.
function explain(a) {
  try {
    const d = path.join(dirOf(a.id), 'logs'); const f = fs.readdirSync(d).filter((x) => /^\d{8}\.log$/i.test(x)).sort().pop(); if (!f) throw new Error('none');
    for (const l of fs.readFileSync(path.join(d, f)).toString('utf16le').split(/\r?\n/).filter((x) => x.trim()).slice(-7)) log(tail(a.login), 'MT5 log:', mask(l));
  } catch (_) { log(tail(a.login), 'MT5 wrote no log'); }
  return new Promise((r) => execFile('xwininfo', ['-root', '-tree'], { timeout: 4000 }, (_, out) => { const t = [...new Set(String(out || '').match(/"[^"]+"/g) || [])].filter((x) => !/IME|explorer/.test(x)).slice(0, 8); log(tail(a.login), 'windows:', mask(t.join(' ')) || 'none'); r(); }));
}

// Which clean terminal knows this broker's servers? brokers.json: [{ "prefix": "Exness-", "dir": "exness" }]; anything else gets "default".
function baseFor(server) {
  let list = []; try { list = JSON.parse(fs.readFileSync(path.join(ROOT, 'brokers.json'), 'utf8')); } catch (_) { /* only the default one */ }
  const hit = list.find((b) => String(server).toLowerCase().startsWith(String(b.prefix).toLowerCase()));
  for (const d of [hit && hit.dir, 'default', ...list.map((b) => b.dir)]) if (d && fs.existsSync(path.join(ROOT, 'brokers', d, 'terminal64.exe'))) return path.join(ROOT, 'brokers', d);
  throw err('connector_unavailable', 'No MetaTrader terminal is installed on this server');
}
async function prepare(id, server) {
  const to = dirOf(id); if (fs.existsSync(path.join(to, 'ready'))) return;
  const from = baseFor(server); await fs.promises.rm(to, { recursive: true, force: true });
  await fs.promises.cp(from, to, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
  fs.writeFileSync(path.join(to, 'ready'), '');
}

// Python on Windows reads its input as cp1252, which scrambles a password with £ or é in it: plain ASCII with \u codes arrives the same everywhere.
const ascii = (o) => JSON.stringify(o).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
function send(a, cmd, args, ms) {
  return new Promise((ok, no) => {
    if (!a.child) return no(err('connection_lost', 'the terminal is not running'));
    const i = ++a.seq; const t = setTimeout(() => { a.pending.delete(i); no(err('timeout', `${cmd}: no answer from the terminal`)); }, ms);
    a.pending.set(i, { ok, no, t }); a.child.stdin.write(ascii({ i, cmd, a: args }) + '\n');
  });
}
// The terminal answers one question at a time, and a chart can take seconds. So the questions stand in line here and trading goes first: a close never waits
// behind ten charts. A question whose time is up while it still stands in line is never asked (an old order must not be sent late).
const RANK = { close: 0, modify: 0, pulse: 1, order: 1, info: 2, positions: 2, price: 2, spec: 2, deals: 3, candles: 4 };
function ask(a, cmd, args, ms) {
  return new Promise((ok, no) => {
    if (!a.child) return no(err('connection_lost', 'the terminal is not running'));
    const job = { cmd, args, ok, no, end: Date.now() + ms }; job.t = setTimeout(() => { a.line = a.line.filter((x) => x !== job); no(err('timeout', `${cmd}: the terminal is too busy`)); }, ms);
    a.line.push(job); next(a);
  });
}
function next(a) {
  if (a.flying || !a.child || !a.line.length) return;
  const job = a.line.reduce((x, y) => (RANK[y.cmd] < RANK[x.cmd] ? y : x)); a.line = a.line.filter((x) => x !== job); clearTimeout(job.t);
  a.flying = a.seq + 1; send(a, job.cmd, job.args, Math.max(1000, job.end - Date.now())).then(job.ok, job.no);   // the next one goes when the worker has really answered, also after a timeout
}
const clearLine = (a, e) => { for (const x of a.line || []) { clearTimeout(x.t); x.no(e); } a.line = []; a.flying = 0; };
function startWorker(a) {
  const child = spawn(WORKER[0], [...WORKER.slice(1), env.MT5_WINROOT === '' ? dirOf(a.id) : `${WIN}\\a\\${a.id}`], { stdio: ['pipe', 'pipe', 'pipe'], cwd: dirOf(a.id) }); let last = '';
  child.stderr.on('data', (d) => { last = (last + d).slice(-400); });
  a.child = child; a.pending = new Map(); a.seq = 0; a.line = []; a.flying = 0; child.stdin.on('error', () => {});
  readline.createInterface({ input: child.stdout }).on('line', (l) => {
    let m; try { m = JSON.parse(l); } catch (_) { return; }
    if (m.note) { log(tail(a.login), mask(String(m.note))); return; }
    if (m.stage) { if (a.child === child) a.stage = m.stage; return; }
    const p = a.pending.get(m.i); a.pending.delete(m.i);
    if (p) { clearTimeout(p.t); if (m.ok) p.ok(m.r); else p.no(err((m.e && m.e.code) || undefined, (m.e && m.e.message) || 'failed', (m.e && m.e.retcode) || undefined)); }
    if (a.child === child && m.i === a.flying) { a.flying = 0; next(a); }
  });
  const gone = () => { if (a.child !== child) return; a.child = null; for (const p of a.pending.values()) { clearTimeout(p.t); p.no(err('connection_lost', 'the terminal stopped')); } a.pending.clear(); clearLine(a, err('connection_lost', 'the terminal stopped')); if (last.trim()) log(tail(a.login), 'last words:', last.replace(/\s+/g, ' ')); if (a.state === 'connected' || a.state === 'lost') { a.state = 'lost'; log(tail(a.login), 'the terminal stopped'); } };
  child.on('exit', gone); child.on('error', gone);
}
async function stop(a) {
  const c = a.child; a.child = null; clearLine(a, err('connection_lost', 'stopped'));
  if (c) { for (const p of a.pending.values()) { clearTimeout(p.t); p.no(err('connection_lost', 'stopped')); } a.pending.clear(); try { c.stdin.end(JSON.stringify({ cmd: 'stop' }) + '\n'); } catch (_) { /* gone */ } }
  for (let k = 0; k < (c ? 12 : 0) && pidsOf(a.id).length; k += 1) await wait(500);
  for (const p of pidsOf(a.id)) { try { process.kill(p, 'SIGKILL'); } catch (_) { /* gone */ } }
  fs.rmSync(path.join(dirOf(a.id), 'start.ini'), { force: true });   // it may hold the password, and a killed worker cannot tidy up
}

// Starting a terminal is heavy, so only two at a time.
function pump() { while (busy < PARALLEL && queue.length) { const job = queue.shift(); busy += 1; job().catch((e) => log('start failed:', e.message)).finally(() => { busy -= 1; pump(); }); } }
function open({ id, login, password, server }) {
  if (!ID.test(id) || !/^\d{4,12}$/.test(String(login)) || !/^[\w .()&-]{2,80}$/.test(String(server)) || /[\r\n]/.test(String(password || ''))) throw err('invalid_server', 'That server name or login cannot be used');
  if (removed.has(id)) throw err('connection_lost', 'this account was removed');      // a retry that was already on its way must not bring back an account the user disconnected (ids are never used again)
  let a = accounts.get(id);
  if (a && (a.state === 'connected' || a.state === 'starting')) return { id, state: a.state };
  if (a && a.state === 'lost' && a.child && Date.now() - a.lostAt < LOST_MS) return { id, state: a.state };   // MetaTrader reconnects to its broker by itself: give it time before starting it again
  if (!a || !a.child) {
    const used = [...accounts.values()].filter((x) => x !== a && (x.child || x.state === 'starting')).length;
    if (used >= MAX) throw err('connector_capacity', `This server is set to hold ${MAX} MT5 accounts and all are in use`);
    if (freeMb() < MIN_FREE_MB) throw err('connector_capacity', `Only ${freeMb()} MB of memory is free on the server`);
  }
  if (!a) { a = { id, child: null, pending: new Map(), seq: 0 }; accounts.set(id, a); }
  Object.assign(a, { login: String(login), server: String(server), state: 'starting', stage: 'preparing', error: null, bad: 0, since: Date.now(), ready: null });
  const mine = a; const run = (a.run = (a.run || 0) + 1); const current = () => accounts.get(id) === mine && mine.run === run;
  queue.push(async () => {
    if (!current()) return;
    try {
      await stop(mine); await prepare(id, server); if (!current()) return;
      mine.stage = 'starting'; startWorker(mine);
      // Two ways to start: with a file that holds the login (a terminal without an account does not answer Python at all), or signing in through the running terminal.
      // The one that worked last goes first.
      const ways = password ? (fs.existsSync(path.join(ROOT, 'file-last')) ? [false, true] : [true, false]) : [false]; let r;
      for (const withFile of ways) {
        const lastWay = withFile === ways[ways.length - 1]; const ms = lastWay ? START_MS : FIRST_MS;
        try {
          r = await send(mine, 'start', { login: String(login), password: password || null, server: String(server), withFile, timeoutMs: Math.round(ms * 0.95) }, ms);
          if (password) { if (withFile) fs.rmSync(path.join(ROOT, 'file-last'), { force: true }); else fs.writeFileSync(path.join(ROOT, 'file-last'), ''); } break;
        } catch (e) { if (lastWay || e.code !== 'timeout' || !current()) throw e; log(tail(login), 'the terminal stays silent: starting it the other way'); await explain(mine); await stop(mine); if (!current()) return; startWorker(mine); }
      }
      password = null; if (!current()) return;
      Object.assign(mine, { state: 'connected', stage: null, ready: r, bad: 0 });
      log(tail(login), 'connected to', server, `in ${Math.round((Date.now() - mine.since) / 1000)} s, ${memoryMb(id)} MB, build ${r.terminal && r.terminal.build}`);
      if (r.terminal && (!r.terminal.algo || r.terminal.apiOff)) log(tail(login), 'NOTE: algo trading is switched off in this terminal, so orders will be refused');
    } catch (e) {
      password = null; if (!current()) return;
      Object.assign(mine, { state: 'failed', error: { code: e.code || null, message: String(e.message).slice(0, 300) } }); log(tail(login), 'did not connect:', e.code || '-', '|', e.message); if (!DEFINITE.has(e.code)) await explain(mine);      // for the definite ones the worker has already told what it saw
      await stop(mine); if (DEFINITE.has(e.code)) await fs.promises.rm(dirOf(id), { recursive: true, force: true });
    }
  });
  pump(); return { id, state: 'starting' };
}
const removed = new Set();
async function remove({ id }) {
  if (!ID.test(id)) throw err('unknown', 'bad id');
  removed.add(id); if (removed.size > 5000) removed.delete(removed.values().next().value);
  const a = accounts.get(id) || { id, child: null, pending: new Map() }; accounts.delete(id);
  await stop(a); await fs.promises.rm(dirOf(id), { recursive: true, force: true }); return true;
}
const SLOW = { order: 60000, close: 60000, modify: 45000 };
async function call({ id, cmd, a: args }) {
  const a = accounts.get(id); if (!a || a.state === 'starting' || !a.child) throw err('connection_lost', 'this account is not connected right now');
  if (cmd === 'ready') return a.ready;
  if (!['info', 'positions', 'pulse', 'spec', 'price', 'candles', 'deals', 'order', 'modify', 'close'].includes(cmd)) throw err('unknown', 'unknown command');
  if (cmd === 'pulse') a.pulseAt = Date.now();
  return ask(a, cmd, cmd === 'candles' && Date.now() - (a.pulseAt || 0) < 15000 ? { ...args, hurry: true } : args || {}, SLOW[cmd] || 30000);   // while somebody scalps, a chart whose history is not there yet is not waited for
}
const list = () => Object.fromEntries([...accounts.values()].map((a) => [a.id, { state: a.state, stage: a.stage, error: a.error }]));
const health = () => ({ ok: true, max: MAX, freeMb: freeMb(), uptimeS: Math.round(process.uptime()), accounts: [...accounts.values()].map((a) => ({ id: a.id, login: tail(a.login), server: a.server, state: a.state, stage: a.stage, error: a.error, memoryMb: a.child ? memoryMb(a.id) : 0, terminal: a.terminal || (a.ready && a.ready.terminal) || null })) });

// Is every terminal still alive and signed in? The terminal reconnects to its broker by itself; one that does not answer three times is stopped, and the backend then opens it again.
async function check() {
  await Promise.all([...accounts.values()].filter((a) => a.child && (a.state === 'connected' || a.state === 'lost')).map(async (a) => {
    const child = a.child;
    try { const r = await send(a, 'ping', {}, Math.max(40000, HEALTH_MS * 2)); if (a.child !== child) return; a.bad = 0; a.terminal = r.terminal; const next = r.connected ? 'connected' : 'lost'; if (next !== a.state) { log(tail(a.login), next); if (next === 'lost') a.lostAt = Date.now(); } a.state = next; }
    catch (_) { if (a.child !== child) return; a.bad += 1; if (a.bad >= 3) { log(tail(a.login), 'does not answer: stopping it'); a.state = 'lost'; await stop(a); } }
  }));
}
(function loop() { setTimeout(() => check().catch(() => {}).finally(loop), HEALTH_MS); })();
// Folders nobody has used for a week belong to accounts that were removed while this service was down.
function sweep() {
  for (const a of accounts.values()) if (a.state === 'failed' && !a.child && Date.now() - a.since > 3600000) accounts.delete(a.id);
  try { for (const d of fs.readdirSync(path.join(ROOT, 'a'))) if (ID.test(d) && !accounts.has(d) && Date.now() - fs.statSync(path.join(ROOT, 'a', d)).mtimeMs > 7 * 86400000) fs.rmSync(path.join(ROOT, 'a', d), { recursive: true, force: true }); } catch (_) { /* next time */ } }
setInterval(sweep, 6 * 3600000).unref();

const METHODS = { health, list, open, call, remove };
const server = http.createServer((req, res) => {
  let raw = ''; req.setEncoding('utf8'); req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
  req.on('end', async () => {
    let out;
    try { const q = JSON.parse(raw); if (!Object.hasOwn(METHODS, q.m)) throw err('unknown', 'unknown method'); out = { ok: true, r: await METHODS[q.m](q) }; }
    catch (e) { out = { ok: false, e: { code: e.code || null, retcode: e.retcode || null, message: String(e.message).slice(0, 300) } }; }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
  });
});
fs.mkdirSync(path.join(ROOT, 'a'), { recursive: true }); fs.rmSync(SOCKET, { force: true });
server.listen(SOCKET, () => { fs.chmodSync(SOCKET, 0o660); log(`ready: room for ${MAX} accounts, ${freeMb()} MB free`); });
let ending = false;
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { if (ending) return; ending = true; server.close(); await Promise.race([Promise.all([...accounts.values()].map(stop)), wait(15000)]); fs.rmSync(SOCKET, { force: true }); process.exit(0); });
