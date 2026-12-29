// The same connector interface as metaapi-connector.js, but for MetaTrader terminals running on OUR OWN server (mt5/bridge.js). No MetaApi, no fee per account.
// An account id starts with "own-". The bridge does the waiting; this file asks it how far it is.
'use strict';
const http = require('http'); const crypto = require('crypto');
const { mapOne } = require('./symbol-mapper'); const { identify } = require('./instruments');
const TF_MS = { M1: 60e3, M5: 300e3, M15: 900e3, M30: 1800e3, H1: 3600e3, H4: 14400e3, D1: 86400e3, W1: 604800e3, MN: 2678400e3 };
const SOCKET = process.env.MT5_SOCKET || '/run/pip-mt5/bridge.sock';
const fail = (code, message, extra) => Object.assign(new Error(message), { code }, extra);

function socketCall(socketPath) {
  return (m, args = {}, ms = 75000) => new Promise((ok, no) => {
    const body = JSON.stringify({ ...args, m });
    const req = http.request({ socketPath, method: 'POST', path: '/', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', (c) => (raw += c)); res.on('error', () => no(fail('connector_unavailable', 'the MT5 service stopped answering')));
      res.on('end', () => {
        let r; try { r = JSON.parse(raw); } catch (_) { return no(fail('connector_unavailable', 'the MT5 service gave no clear answer')); }
        if (r.ok) return ok(r.r); const e = r.e || {}; const x = new Error(e.message || 'failed'); if (e.code) x.code = e.code; if (e.retcode) { x.numericCode = e.retcode; } no(x);
      });
    });
    req.setTimeout(ms, () => req.destroy(fail('timeout', 'the MT5 service did not answer in time')));
    req.on('error', (e) => no(e.code === 'timeout' ? e : fail('connector_unavailable', `the MT5 service on this server is not running (${e.code || e.message})`))); req.end(body);
  });
}

function createOwnConnector({ socketPath = SOCKET, call = socketCall(socketPath), connectTimeoutMs = 9 * 60 * 1000, reconnectTimeoutMs = 30000, pollMs = 1500, listTtlMs = 3000, now = () => Date.now() } = {}) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let cache = { at: 0, p: null };
  const list = (force) => { if (force || !cache.p || now() - cache.at > listTtlMs) { const p = call('list'); cache = { at: now(), p }; p.catch(() => { if (cache.p === p) cache.p = null; }); } return cache.p; };
  const ask = (id, cmd, a) => call('call', { id, cmd, a });
  const idFrom = (x) => 'own-' + crypto.createHash('sha1').update(String(x)).digest('hex').slice(0, 24);

  // Everything on the broker's list that we recognise, and whatever could be one of `names`.
  const pickSymbols = (list, names) => (list || []).filter(([s]) => !names || !names.length || identify(s) || names.some((n) => mapOne(n, [s]).status !== 'missing')).slice(0, 1500)
    .map(([symbol, contractSize, mode]) => ({ symbol, contractSize, tradeMode: mode ? 'SYMBOL_TRADE_MODE_' + mode : null }));
  const listSymbols = async (id, names) => pickSymbols((await ask(id, 'ready')).symbols, names);
  async function ready(id, names) {
    const [r, info] = await Promise.all([ask(id, 'ready'), ask(id, 'info')]);
    return { accountId: id, info, symbols: pickSymbols(r.symbols, names) };
  }
  async function waitFor(id, ms, { onProgress, cancelled } = {}) {
    const end = now() + ms; let shown = '';
    for (;;) {
      if (cancelled && cancelled()) throw fail('cancelled', 'cancelled');
      const s = (await list(true))[id];
      if (!s) throw fail('connection_lost', 'the MT5 service restarted during the connection');
      if (s.state === 'connected') return;
      if (s.state === 'failed') throw Object.assign(new Error((s.error && s.error.message) || 'failed'), s.error && s.error.code ? { code: s.error.code } : {});
      if (onProgress && s.stage && s.stage !== shown) { shown = s.stage; try { await onProgress({ stage: shown, accountId: id }); } catch (_) { /* best effort */ } }
      if (now() >= end) throw fail('timeout', 'the terminal is still starting');
      await sleep(pollMs);
    }
  }
  async function connect({ login, password, server, platform = 'mt5', names, transactionId, onProgress, cancelled }) {
    if (platform !== 'mt5') throw fail('invalid_server', 'Only MT5 accounts can be linked');
    const id = idFrom(transactionId || crypto.randomBytes(16).toString('hex'));   // the same attempt continues with the same terminal after a server restart
    try { await call('open', { id, login: String(login), password, server }); await waitFor(id, connectTimeoutMs, { onProgress, cancelled }); return await ready(id, names); }
    catch (e) {
      if (e.code === 'cancelled') { try { await call('remove', { id }); } catch (_) { /* best effort */ } } else e.accountId = id;
      throw e;
    }
  }
  async function isConnected(id) { const s = (await list(false))[id]; return !!s && s.state === 'connected'; }
  // After a restart of the MT5 service it knows no accounts: `creds` starts this one again. An id that came from MetaApi gets a terminal of our own.
  async function reconnect(id, creds, opts = {}) {
    const mine = /^own-/.test(String(id || '')) ? id : idFrom(id || crypto.randomBytes(16));
    const s = (await list(true))[mine];
    if (!s || s.state === 'failed' || s.state === 'lost') { if (!creds) throw fail('connection_lost', 'the saved login is needed to start this account again'); await call('open', { id: mine, login: String(creds.login), password: creds.password, server: creds.server }); }
    await waitFor(mine, reconnectTimeoutMs); return ready(mine, opts.names);
  }
  const remove = async (id) => { if (/^own-/.test(String(id))) await call('remove', { id }); cache.at = 0; };
  async function ping() { const h = await call('health', {}, 15000); return { ok: true, own: true, accounts: h.accounts.length, max: h.max, freeMb: h.freeMb, detail: h.accounts }; }

  async function getCandles(id, symbol, tf, { limit = 500, before } = {}) {
    if (!TF_MS[tf]) throw fail('unknown', 'Unknown timeframe ' + tf);
    const out = (await ask(id, 'candles', { symbol, tf, limit, before: before ? new Date(before).getTime() : undefined })).filter((c) => Number.isFinite(c.time)).sort((a, b) => a.time - b.time);
    if (out.length && out[out.length - 1].time + TF_MS[tf] > now()) out[out.length - 1].forming = true;
    return out;
  }
  async function getDeals(id, fromISO, toISO) {
    const from = new Date(fromISO).getTime(); const to = new Date(toISO).getTime();
    if (Number.isNaN(from) || Number.isNaN(to)) throw fail('unknown', 'read deals: bad time range');
    return ask(id, 'deals', { from, to });
  }
  return { listSymbols,
    connect, isConnected, reconnect, remove, disconnect: remove, ping, getCandles, getDeals,
    getAccountInfo: (id) => ask(id, 'info'), getPositions: (id) => ask(id, 'positions'), pulse: (id, symbols) => ask(id, 'pulse', { symbols }), getSymbolSpec: (id, symbol) => ask(id, 'spec', { symbol }), getPrice: (id, symbol) => ask(id, 'price', { symbol }),
    placeOrder: (id, { symbol, side, volume, stopLoss, takeProfit, clientId, comment }) => ask(id, 'order', { symbol, side, volume, stopLoss, takeProfit, clientId, comment }),
    modifyPosition: (id, positionId, { stopLoss, takeProfit }) => ask(id, 'modify', { positionId, stopLoss, takeProfit }),
    closePartial: (id, positionId, volume) => ask(id, 'close', { positionId, volume }), closePosition: (id, positionId) => ask(id, 'close', { positionId }),
  };
}

// Our own server when it is set up, MetaApi otherwise. An account is always removed at the place where it was made.
function pickConnector({ choice, installed, own, meta }) {
  const useOwn = choice === 'own' || (choice !== 'metaapi' && installed);
  const active = useOwn ? own : meta; if (!active) return null;
  return { ...active, remove: async (id) => { const at = /^own-/.test(String(id)) ? own : meta; if (at) await at.remove(id); } };
}
module.exports = { createOwnConnector, pickConnector, socketCall };
