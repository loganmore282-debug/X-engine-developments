// A pretend MetaApi (provisioning + trading + market data in one small HTTP server) that follows the shapes read from MetaApi's SDK.
// It lets the real connector code run over real HTTP in tests. It is NOT MetaApi: behaviour it cannot know (real error wording, timing) is simplified.
'use strict';
const http = require('http');
const crypto = require('crypto');

// Made-up candles (tests only): the same symbol, frame and time always give the same bar.
const GEN_MS = { '1m': 60e3, '5m': 300e3, '15m': 900e3, '30m': 1800e3, '1h': 3600e3, '4h': 14400e3, '1d': 86400e3, '1w': 604800e3 };
const START = Date.now(); const GEN = { rise: false };   // rise: a steady rising market instead of a wave that depends on the hour
function genCandles(symbol, tf, q) {
  const ms = GEN_MS[tf]; const n = Math.min(Number(q.get('limit')) || 300, 1000); const seed = [...symbol].reduce((a, c) => a + c.charCodeAt(0), 0);
  const base = /XAU/.test(symbol) ? 2650 : /BTC/.test(symbol) ? 64000 : /JPY/.test(symbol) ? 156 : /US30|DJ/.test(symbol) ? 42100 : /NAS|USTEC/.test(symbol) ? 19800 : 1.17;
  const at = (t) => { if (GEN.rise) { const m = (t - START) / 60000; return base * Math.exp(0.0004 * m) * (1 + 0.00004 * Math.sin(m / 5)); } const x = t / 3600e3 + seed * 7; return base * (1 + 0.012 * Math.sin(x / 37) + 0.006 * Math.sin(x / 9.3 + seed) + 0.0022 * Math.sin(x * 1.7) + 0.0011 * Math.sin(x * 5.1 + seed)); };
  const end = Math.floor((q.get('startTime') ? Date.parse(q.get('startTime')) : Date.now()) / ms) * ms; const out = [];
  for (let k = n - 1; k >= 0; k -= 1) { const t = end - k * ms; const o = at(t); const c = at(GEN.rise ? Math.min(t + ms, Date.now()) : t + ms); const w = (GEN.rise ? 0.2 : 1) * base * 0.0009 * Math.sqrt(ms / 3600e3) * (1 + Math.sin(t / ms * 2.3 + seed)); out.push({ symbol, timeframe: tf, time: new Date(t).toISOString(), open: o, high: Math.max(o, c) + w, low: Math.min(o, c) - w * 0.8, close: c, tickVolume: 100, spread: 10 }); }
  return out;
}

function startFake(opts = {}) {
  const TOKEN = opts.token || 'T'.repeat(60);
  const st = { accounts: new Map(), requests: [], polls: opts.connectAfterPolls == null ? 2 : opts.connectAfterPolls, listShape: opts.listShape || 'array', slowCreate: !!opts.slowCreate, rateLimitNext: 0, failNext: null,
    info: { platform: 'mt5', broker: 'Pretend Broker', currency: 'USD', server: 'Pretend-Server', balance: 1000, equity: 1005.5, margin: 10, freeMargin: 995.5, leverage: 500, marginLevel: 1000, tradeAllowed: true, investorMode: false, name: 'Demo Person', login: 12345678, credit: 0, type: 'ACCOUNT_TRADE_MODE_DEMO', currencyDigits: 2 },
    symbols: { XAUUSDm: { contractSize: 100, digits: 2, tickSize: 0.01, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL' }, EURUSD: { contractSize: 100000, digits: 5, tickSize: 0.00001, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL' }, EURUSDm: { contractSize: 1000, digits: 5, tickSize: 0.00001, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL' }, BTCUSDT: { contractSize: 1, digits: 2, tickSize: 0.01, minVolume: 0.01, maxVolume: 10, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL' }, GBPJPY: { contractSize: 100000, digits: 3, tickSize: 0.001, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL' } },
    positions: [{ id: '777', type: 'POSITION_TYPE_BUY', symbol: 'XAUUSDm', magic: 20260101, time: '2026-04-01T09:00:00.000Z', openPrice: 2000, currentPrice: 2005, stopLoss: 1990, takeProfit: 2030, volume: 0.01, swap: 0, profit: 5, comment: 'x', clientId: 'sig-1' }],
    tradeResult: { numericCode: 10009, stringCode: 'TRADE_RETCODE_DONE', message: 'Request completed', orderId: '9001', positionId: '9001' },
    candles: [], candlesByTf: null, deals: [], dealsShape: 'object', dealsSynchronizing: false, tickValue: 0.01, price: { bid: 2005.1, ask: 2005.4 }, autoPositions: false, seq: 0, now: () => Date.now() };
  const json = (res, code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const acc = (a) => { if (!a.dropped && (a.state === 'DEPLOYING' || (a.state === 'DEPLOYED' && a.connectionStatus === 'DISCONNECTED' && a.reconnectIn > 0))) { a.pollCount = (a.pollCount || 0) + 1; if (a.pollCount >= st.polls && !a.neverConnect) { a.state = 'DEPLOYED'; a.connectionStatus = 'CONNECTED'; a.reconnectIn = 0; } } return { _id: a.id, id: a.id, state: a.state, connectionStatus: a.connectionStatus, login: a.login, server: a.server, name: a.name, platform: a.platform, type: a.type, region: a.region, magic: a.magic }; };

  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
      const url = new URL(req.url, 'http://x'); const body = raw ? JSON.parse(raw) : null; const m = req.method; const p = url.pathname;
      st.requests.push({ m, p, query: Object.fromEntries(url.searchParams), headers: req.headers, body });
      if (req.headers['auth-token'] !== TOKEN) return json(res, 401, { message: 'Unauthorized: invalid auth-token ' + (req.headers['auth-token'] || '') });
      if (st.rateLimitNext > 0) { st.rateLimitNext -= 1; return json(res, 429, { message: 'Too many requests', metadata: { recommendedRetryTime: new Date(Date.now() + 10).toISOString() } }); }
      if (st.failNext) { const f = st.failNext; st.failNext = null; return json(res, f.status, f.body || { message: 'boom' }); }
      const parts = p.split('/').filter(Boolean); // users current accounts [id] [sub...]
      if (parts[0] !== 'users' || parts[2] !== 'accounts') return json(res, 404, { message: 'not found' });
      const id = parts[3]; const sub = parts.slice(4).join('/');
      if (!id) {
        if (m === 'GET') { const items = [...st.accounts.values()].map(acc); return json(res, 200, st.listShape === 'items' ? { count: items.length, items } : items); }
        if (m === 'POST') {
          if (!req.headers['transaction-id']) return json(res, 400, { message: 'transaction-id header is required' });
          if (st.slowCreate && !st.seenTx) { st.seenTx = req.headers['transaction-id']; return json(res, 202, { message: 'preparing', metadata: { recommendedRetryTime: 1 } }, { 'Retry-After': '1' }); }
          if (st.seenTx && st.seenTx !== req.headers['transaction-id'] && st.slowCreate) return json(res, 400, { message: 'transaction id changed between retries' });
          if (st.blockCreate) return json(res, 429, { message: 'Validation for trading account ' + body.login + ' on server ' + body.server + ' has been rejected too many times recently. Please verify your trading account credentials and retry in 1 hour if account credentials are indeed valid (' + 'abc123' + ')' });
          if (body.password === 'BADPW') return json(res, 400, { message: 'Validation error', details: [{ parameter: 'password', message: 'E_AUTH Authorization failed. Please check login and password. (sent: ' + body.password + ')' }] });
          if (body.password === 'INVESTOR') { /* created fine; investorMode is reported by account-information */ }
          if (body.server === 'NoSuchServer') return json(res, 400, { message: 'Validation error', details: [{ parameter: 'server', message: 'E_SRV_NOT_FOUND Server file not found' }] });
          if (body.server === 'NoSlots') return json(res, 400, { message: 'Validation error', details: [{ message: 'E_RESOURCE_SLOTS Not enough resource slots' }] });
          const a = { id: crypto.randomBytes(12).toString('hex'), state: 'DEPLOYING', connectionStatus: 'DISCONNECTED', login: String(body.login), server: body.server, name: body.name, platform: body.platform, type: body.type, region: body.region, magic: body.magic, password: body.password, neverConnect: body.password === 'NEVER' };
          st.accounts.set(a.id, a); st.lastCreateBody = body; return json(res, 201, { id: a.id, state: 'DEPLOYING' });
        }
      }
      const a = st.accounts.get(id);
      if (!sub) {
        if (!a) return json(res, 404, { message: 'Account not found' });
        if (m === 'GET') return json(res, 200, acc(a));
        if (m === 'PUT') { Object.assign(a, { password: body.password, server: body.server || a.server }); st.lastPut = body; return json(res, 204); }
        if (m === 'DELETE') { st.accounts.delete(id); return json(res, 204); }
      }
      if (!a) return json(res, 404, { message: 'Account not found' });
      if (['deploy', 'redeploy', 'undeploy'].includes(sub) && m === 'POST') { a.state = sub === 'undeploy' ? 'UNDEPLOYED' : 'DEPLOYING'; a.connectionStatus = 'DISCONNECTED'; a.pollCount = 0; a.dropped = false; st.lastAction = sub; return json(res, 204); }
      if (sub === 'account-information') return json(res, 200, { ...st.info, ...(a.password === 'INVESTOR' ? { investorMode: true } : {}), login: Number(a.login) });
      if (sub === 'positions') return json(res, 200, st.positions);
      if (sub === 'symbols') return json(res, 200, Object.keys(st.symbols));
      let mm = sub.match(/^symbols\/([^/]+)\/specification$/); if (mm) { const s = st.symbols[decodeURIComponent(mm[1])]; return s ? json(res, 200, { symbol: decodeURIComponent(mm[1]), ...s }) : json(res, 404, { message: 'symbol not found' }); }
      mm = sub.match(/^symbols\/([^/]+)\/current-price$/); if (mm) { if (st.candleGen) { const g = genCandles(decodeURIComponent(mm[1]), '1m', new URLSearchParams('limit=1'))[0]; st.price = { bid: g.close, ask: g.close * (GEN.rise ? 1.00002 : 1.00008) }; } return json(res, 200, { symbol: decodeURIComponent(mm[1]), bid: st.price.bid, ask: st.price.ask, profitTickValue: st.tickValue, lossTickValue: st.tickValue, time: new Date().toISOString() }); }
      mm = sub.match(/^history-deals\/time\/([^/]+)\/([^/]+)$/); if (mm) {
        const from = Date.parse(decodeURIComponent(mm[1])); const to = Date.parse(decodeURIComponent(mm[2])); st.lastDealsReq = { from: decodeURIComponent(mm[1]), to: decodeURIComponent(mm[2]), query: Object.fromEntries(url.searchParams) };
        const off = Number(url.searchParams.get('offset')) || 0; const lim = Number(url.searchParams.get('limit')) || 1000;
        const all = (st.deals || []).filter((d) => { const t = d && d.time ? Date.parse(d.time) : NaN; return !(t < from) && !(t > to); }).slice(off, off + lim);
        return json(res, 200, st.dealsShape === 'array' ? all : { deals: all, synchronizing: !!st.dealsSynchronizing });
      }
      if (sub === 'trade' && m === 'POST') {
        st.lastTrade = body; st.trades = (st.trades || []).concat([body]);
        const ok = ['ERR_NO_ERROR', 'TRADE_RETCODE_PLACED', 'TRADE_RETCODE_DONE', 'TRADE_RETCODE_DONE_PARTIAL', 'TRADE_RETCODE_NO_CHANGES'].includes(st.tradeResult.stringCode);
        if (st.autoPositions && ok) {   // behave like a broker: orders become positions, modifies and closes change them
          const a0 = body.actionType; const buy = a0 === 'ORDER_TYPE_BUY';
          if (buy || a0 === 'ORDER_TYPE_SELL') { const pid = String(++st.seq + 5000); st.deals.push({ id: 'D' + pid + 'i', positionId: pid, type: buy ? 'DEAL_TYPE_BUY' : 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_IN', symbol: body.symbol, time: new Date().toISOString(), volume: body.volume, price: buy ? st.price.ask : st.price.bid, profit: 0, swap: 0, commission: st.dealCommission || 0, clientId: body.clientId }); st.positions.push({ id: pid, type: buy ? 'POSITION_TYPE_BUY' : 'POSITION_TYPE_SELL', symbol: body.symbol, magic: body.magic, time: new Date().toISOString(), openPrice: buy ? st.price.ask : st.price.bid, currentPrice: buy ? st.price.bid : st.price.ask, stopLoss: body.stopLoss, takeProfit: body.takeProfit, volume: body.volume, swap: 0, profit: 0, comment: body.comment || '', clientId: body.clientId }); return json(res, 200, { ...st.tradeResult, orderId: pid, positionId: pid }); }
          const pos = st.positions.find((x) => x.id === body.positionId);
          if (a0 === 'POSITION_MODIFY' && pos) { pos.stopLoss = body.stopLoss; pos.takeProfit = body.takeProfit; }
          if (a0 === 'POSITION_CLOSE_ID') { if (pos) st.deals.push({ id: 'D' + pos.id + 'o', positionId: pos.id, type: String(pos.type).includes('SELL') ? 'DEAL_TYPE_BUY' : 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', symbol: pos.symbol, time: new Date().toISOString(), volume: pos.volume, price: pos.currentPrice, profit: pos.profit, swap: pos.swap || 0, commission: 0, reason: 'DEAL_REASON_EXPERT', comment: '' }); st.positions = st.positions.filter((x) => x.id !== body.positionId); }
          if (a0 === 'POSITION_PARTIAL' && pos) pos.volume = Number((pos.volume - body.volume).toFixed(2));
        }
        return json(res, 200, st.tradeResult);
      }
      mm = sub.match(/^historical-market-data\/symbols\/([^/]+)\/timeframes\/([^/]+)\/candles$/); if (mm) { st.lastCandleReq = { symbol: mm[1], tf: mm[2], query: Object.fromEntries(url.searchParams) }; if (st.candleGen) return json(res, 200, genCandles(decodeURIComponent(mm[1]), mm[2], url.searchParams)); return json(res, 200, st.candlesByTf ? (st.candlesByTf[mm[2]] || []) : st.candles); }
      return json(res, 404, { message: 'not found: ' + sub });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { const base = 'http://127.0.0.1:' + server.address().port; resolve({ st, base, token: TOKEN, hosts: { provisioning: base, client: base, marketData: base }, close: () => new Promise((r) => server.close(r)) }); }));
}
module.exports = { startFake, GEN };
