// The MetaApi connector: the one place that talks to MetaApi (https://metaapi.cloud, a cloud MT4/MT5 bridge), over plain REST (no SDK, no
// dependencies). It implements the connector interface that broker-link.js expects (connect / isConnected / reconnect / remove / disconnect)
// plus what the strategy runner will need later (account information, positions, symbol specs, prices, candles, orders).
//
// SOURCE OF THE API SHAPES: read from MetaApi's own official SDK source (npm `metaapi.cloud-sdk` 29.3.4) on the day this was written:
//   provisioning  https://mt-provisioning-api-v1.<domain>/users/current/accounts            (header `auth-token`; create also sends `transaction-id`;
//                 a 202 answer means "retry after Retry-After seconds"), deploy / undeploy / redeploy sub-paths, DELETE, PUT.
//   trading       https://mt-client-api-v1.<region>.<domain>/users/current/accounts/<id>/...   (the documented REST twin of the SDK's websocket calls)
//   candles       https://mt-market-data-client-api-v1.<region>.<domain>/users/current/accounts/<id>/historical-market-data/symbols/<s>/timeframes/<tf>/candles
//   account states: CREATED DEPLOYING DEPLOYED DEPLOY_FAILED UNDEPLOYING UNDEPLOYED ... ; connectionStatus: CONNECTED | DISCONNECTED | DISCONNECTED_FROM_BROKER.
//   a trade answer succeeds only with stringCode ERR_NO_ERROR / TRADE_RETCODE_PLACED / _DONE / _DONE_PARTIAL / _NO_CHANGES.
// NOT VERIFIED LIVE: this sandbox cannot reach MetaApi and has no token. The REST paths for account-information / positions / symbols / trade
// are the documented ones; the exact wording of failures at account creation (E_AUTH ...) is matched by phrases. Use the admin panel's
// "Test the connector" button and one demo account before anything else.
//
// SAFETY: the API token and every MT5 password are kept out of errors and logs (redact()). Nothing here is called by the subscription sweep or by
// the link's reconnect logic to close trades: `closePosition` exists for the runner and is never used by broker-link.
'use strict';
const crypto = require('crypto');
const { classify } = require('./broker-errors');
const { mapOne } = require('./symbol-mapper'); const { identify } = require('./instruments');

const TF = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d', W1: '1w', MN: '1mn' };
const TF_MS = { M1: 60e3, M5: 300e3, M15: 900e3, M30: 1800e3, H1: 3600e3, H4: 14400e3, D1: 86400e3, W1: 604800e3, MN: 2592000e3 };
const OK_TRADE = new Set(['ERR_NO_ERROR', 'TRADE_RETCODE_PLACED', 'TRADE_RETCODE_DONE', 'TRADE_RETCODE_DONE_PARTIAL', 'TRADE_RETCODE_NO_CHANGES']);
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

function createMetaApiConnector({
  token, region = 'new-york', domain = 'agiliumtrade.agiliumtrade.ai', reliability = 'regular', magic = 20260101, accountNamePrefix = 'PipPilot',
  hosts = {}, fetchImpl = fetch, sleep = sleepReal, now = () => Date.now(), log = console,
  requestTimeoutMs = 20000, createTimeoutMs = 70000, connectTimeoutMs = 10 * 60000, pollMs = 5000, maxRetryWaitMs = 60000, statusTtlMs = 15000, redeployCooldownMs = 10 * 60000,
} = {}) {
  if (!token || /\s/.test(token) || token.length < 40) throw Object.assign(new Error('The MetaApi token is missing or malformed'), { code: 'connector_unavailable' });
  if (!/^[a-z0-9-]{2,30}$/.test(region)) throw Object.assign(new Error('Bad MetaApi region'), { code: 'connector_unavailable' });
  const H = {
    provisioning: hosts.provisioning || `https://mt-provisioning-api-v1.${domain}`,
    client: hosts.client || `https://mt-client-api-v1.${region}.${domain}`,
    marketData: hosts.marketData || `https://mt-market-data-client-api-v1.${region}.${domain}`,
  };
  const secrets = new Set([token]);
  const redact = (text) => { let t = String(text == null ? '' : text); for (const s of secrets) if (s && s.length >= 4) t = t.split(s).join('***'); return t; };

  // ── HTTP ────────────────────────────────────────────────────────────────
  // Errors: HTTP-level problems that are OURS (token rejected, MetaApi down) get explicit codes so a user is never told "invalid MT5 password" for them.
  // MetaApi's own wording when it has paused a login because the broker refused it too often (HTTP 429 but NOT a plain rate limit: retrying makes it worse).
  const CREDENTIALS_BLOCKED = /rejected too many times|verify your trading account credentials/i;
  function httpError(status, body, where) {
    const msg = redact((body && (body.message || body.error)) || `HTTP ${status}`).slice(0, 300);
    const detailText = redact(body && body.details ? JSON.stringify(body.details) : '').slice(0, 400);
    const e = new Error(`${where}: ${msg}`);
    e.status = status; e.stringCode = body && body.stringCode; e.numericCode = body && body.numericCode; e.details = body && body.details ? JSON.parse(redact(JSON.stringify(body.details)).slice(0, 2000) || 'null') : undefined; e.classifyText = `${msg} ${detailText}`;
    if (status === 403 && /top ?up|balance|billing|payment|subscription|quota|limit/i.test(msg)) { e.code = 'connector_capacity'; log.error(`[metaapi] ${where}: the MetaApi plan or balance does not allow this (HTTP 403): ${msg}`); }
    else if (status === 401 || status === 403) { e.code = 'connector_unavailable'; log.error(`[metaapi] ${where}: the service refused our token (HTTP ${status}): ${msg}. Check the token in admin > Settings.`); }
    else if (status === 404) e.notFound = true;
    else if (status === 429) e.code = CREDENTIALS_BLOCKED.test(msg) ? 'credentials_blocked' : 'too_many_requests';
    else if (status >= 500) e.code = 'connector_unavailable';
    return e;
  }
  async function http(method, base, path, { query, body, headers = {}, where = path, retryOn202 = false, maxWaitMs = maxRetryWaitMs, timeoutMs = requestTimeoutMs, cancelled } = {}) {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const started = now(); let attempt = 0;
    for (;;) {
      attempt += 1; let res;
      try { res = await fetchImpl(url, { method, headers: { 'auth-token': token, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) }); }
      catch (e) {
        // Making the account can take longer than one request. Asking again with the SAME transaction id continues it (it never makes a second one).
        if (retryOn202 && !(cancelled && cancelled()) && now() - started + 5000 < maxWaitMs) { await sleep(5000); continue; }
        throw Object.assign(new Error(`${where}: ${redact(e && e.name === 'TimeoutError' ? 'request timed out' : e && e.message)}`), { code: e && e.name === 'TimeoutError' ? 'timeout' : 'connection_lost' });
      }
      let data = null; const text = await res.text().catch(() => ''); if (text) { try { data = JSON.parse(text); } catch (_) { data = { message: text.slice(0, 200) }; } }
      if (res.status === 202 && retryOn202) {
        const ra = Number(res.headers.get('retry-after')) || Number(data && data.metadata && data.metadata.recommendedRetryTime) || 3;
        if (cancelled && cancelled()) throw Object.assign(new Error(`${where}: cancelled`), { code: 'cancelled' });
        if (now() - started + ra * 1000 > maxWaitMs) throw Object.assign(new Error(`${where}: still being prepared, try again`), { code: 'timeout' });
        await sleep(ra * 1000); continue;
      }
      if (res.status === 429 && attempt <= 3 && !CREDENTIALS_BLOCKED.test(String((data && (data.message || data.error)) || ''))) {
        const t = data && data.metadata && data.metadata.recommendedRetryTime ? new Date(data.metadata.recommendedRetryTime).getTime() - now() : (Number(res.headers.get('retry-after')) || 2) * 1000;
        const wait = Math.min(Math.max(t, 500), 15000);
        coolUntil = Math.max(coolUntil, now() + Math.max(wait, 20000));   // after a 429, leave MetaApi alone for a while
        if (now() - started + wait <= maxWaitMs) { await sleep(wait); continue; }
      }
      if (res.status < 200 || res.status >= 300) throw httpError(res.status, data, where);
      return data;
    }
  }
  const prov = (method, path, o) => http(method, H.provisioning, '/users/current/accounts' + path, o);
  // MetaApi answers for an account only at the region where that account was made, which can differ from the region saved in the settings now
  // (that one is for NEW accounts). So the account's own region decides the address.
  const regionOf = new Map(); const REGION = /^[a-z0-9-]{2,30}$/;
  const remember = (a) => { const id = a && (a.id || a._id); if (id && REGION.test(String(a.region || ''))) regionOf.set(String(id), a.region); };
  async function hostFor(kind, id) {
    if (hosts[kind]) return hosts[kind];
    if (!regionOf.has(String(id))) { try { await getAccount(id); } catch (_) { /* use the saved region */ } }
    const r = regionOf.get(String(id)) || region;
    return `https://${kind === 'client' ? 'mt-client-api-v1' : 'mt-market-data-client-api-v1'}.${r}.${domain}`;
  }
  const client = async (id, path, o) => http(method0(o), await hostFor('client', id), `/users/current/accounts/${encodeURIComponent(id)}${path}`, o);
  const method0 = (o) => (o && o.method) || 'GET';

  // ── accounts ────────────────────────────────────────────────────────────
  const accountId = (a) => a && (a.id || a._id);
  const listAll = async () => { const r = await prov('GET', '', { query: { limit: 1000, offset: 0 }, where: 'list accounts' }); return Array.isArray(r) ? r : (r && r.items) || []; };
  let statusCache = { at: 0, map: new Map() }; let statusInflight = null; let coolUntil = 0;   // coolUntil: MetaApi told us to slow down until then
  // ONE list request answers every "is this user connected?" question for a few seconds (the link asks about every user every few seconds).
  async function statuses(force) {
    if (!force && now() - statusCache.at < statusTtlMs) return statusCache.map;
    if (now() < coolUntil && statusCache.map.size) return statusCache.map;   // being rate-limited: keep using the last list instead of asking again
    if (statusInflight) return statusInflight;
    statusInflight = (async () => {
      const list = await listAll(); const map = new Map();
      list.forEach(remember);
      for (const a of list) map.set(String(accountId(a)), { state: a.state, connectionStatus: a.connectionStatus, login: String(a.login || ''), server: a.server, name: a.name });
      statusCache = { at: now(), map }; return map;
    })().finally(() => { statusInflight = null; });
    return statusInflight;
  }
  // The regions this MetaApi plan may use (null when the service does not say). A new account asked for in a region the plan lacks just hangs until it times out,
  // so such a request goes to one the plan has instead: a normal region first, a "backup-..." one last.
  let regionsCache = null;
  async function planRegions(force) {
    if (!force && regionsCache && now() - regionsCache.at < 3600000) return regionsCache.list;
    try {
      const r = await http('GET', H.provisioning, '/users/current/regions', { where: 'list regions' });
      const list = (Array.isArray(r) ? r : []).map((x) => String((x && (x.id || x.name)) || x)).filter((x) => REGION.test(x));
      if (list.length) regionsCache = { at: now(), list };
      return list.length ? list : null;
    } catch (_) { return null; }
  }
  const pickRegion = (list) => (!list || list.includes(region) ? region : list.find((x) => !x.startsWith('backup')) || list[0]);

  const getAccount = async (id) => { const a = await prov('GET', '/' + encodeURIComponent(id), { where: 'read account' }); remember(a); return a; };

  // Waits until the cloud terminal is started AND signed in at the broker. A first start is slow (MetaApi's own SDK allows 5 minutes for each half),
  // so one failed or refused status question in between is not the end. `onStage('starting' | 'signing_in')` tells the user where it is.
  async function waitConnected(id, timeoutMs, { onStage, cancelled, first } = {}) {
    const end = now() + timeoutMs; let last = null; let stage = '';
    for (;;) {
      if (cancelled && cancelled()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
      let a = null;
      try { a = await getAccount(id); last = a; }
      catch (e) { if (!first || e.notFound || !['timeout', 'connection_lost', 'too_many_requests', 'connector_unavailable'].includes(e.code) || e.status === 401 || e.status === 403) throw e; }
      if (a && a.state === 'DEPLOY_FAILED') throw Object.assign(new Error('The trading terminal failed to start'), { code: 'connector_unavailable' });
      if (a && a.state === 'DEPLOYED' && a.connectionStatus === 'CONNECTED') return a;
      const at = a && a.state === 'DEPLOYED' ? 'signing_in' : 'starting';
      if (a && onStage && at !== stage) { stage = at; await onStage(at); }
      if (now() >= end) break;
      await sleep(pollMs);
    }
    const refused = last && last.connectionStatus === 'DISCONNECTED_FROM_BROKER';
    throw Object.assign(new Error(refused ? 'The broker did not accept the connection in time' : `The connection was not ready in time (state ${last && last.state}, ${last && last.connectionStatus})`), { code: refused ? (first ? 'broker_refused' : 'connection_lost') : 'timeout' });
  }

  const normSymbolSpec = (s, name) => ({ symbol: name, contractSize: s && s.contractSize != null ? Number(s.contractSize) : null, tradeMode: s && s.tradeMode || null, digits: s && s.digits, tickSize: s && s.tickSize, minVolume: s && s.minVolume, maxVolume: s && s.maxVolume, volumeStep: s && s.volumeStep, point: s && s.point, stopsLevel: s && s.stopsLevel != null ? Number(s.stopsLevel) : null });
  // The broker's symbols that could be one of OUR instruments, with their contract size (so the mapper can tell standard from micro).
  async function symbolsFor(id, names) {
    const all = await client(id, '/symbols', { where: 'read symbols' }); const list = (Array.isArray(all) ? all : []).map(String);
    const wanted = names && names.length ? list.filter((sym) => names.some((n) => mapOne(n, [sym]).status !== 'missing')) : list.slice(0, 300);
    const out = [];
    for (const sym of wanted.slice(0, 60)) {
      try { out.push(normSymbolSpec(await client(id, `/symbols/${encodeURIComponent(sym)}/specification`, { where: 'read symbol' }), sym)); }
      catch (e) { if (e.code === 'connector_unavailable') throw e; out.push({ symbol: sym, contractSize: null, tradeMode: null }); }
    }
    // The other instruments on the list: their details are read when they are used, not hundreds of requests now.
    if (names && names.length) for (const sym of list) if (identify(sym) && !wanted.includes(sym)) out.push({ symbol: sym, contractSize: null, tradeMode: null });
    return out;
  }
  async function accountInfo(id) {
    const a = await client(id, '/account-information', { where: 'read account information' });
    if (a && a.investorMode) throw Object.assign(new Error('investor password'), { code: 'investor_password' });
    if (a && a.tradeAllowed === false) throw Object.assign(new Error('trading not allowed on this account'), { code: 'no_trading_permission' });
    const t = String(a && a.type || '').toUpperCase();
    return { balance: a.balance, equity: a.equity, margin: a.margin, freeMargin: a.freeMargin, currency: a.currency, leverage: a.leverage, accountType: t.includes('DEMO') ? 'demo' : t.includes('REAL') ? 'real' : t.includes('CONTEST') ? 'contest' : null, name: a.name || null, server: a.server || null, broker: a.broker || null, login: a.login != null ? String(a.login) : null, tradeAllowed: a.tradeAllowed !== false };
  }
  const ready = async (id, names) => ({ accountId: String(id), info: await accountInfo(id), symbols: await symbolsFor(id, names) });

  async function deployIfNeeded(a) {
    if (a.state === 'DEPLOYED' || a.state === 'DEPLOYING' || a.state === 'CREATED') return a;
    await prov('POST', `/${encodeURIComponent(accountId(a))}/${a.state === 'DEPLOY_FAILED' || a.state === 'REDEPLOY_FAILED' ? 'redeploy' : 'deploy'}`, { where: 'start account' });
    return a;
  }

  // First connection. Re-uses an account we already created for this login+server (no duplicate cloud accounts: they are billed), else creates one.
  // It may take several minutes. `transactionId` is the caller's (saved) id, so a later call continues the same creation instead of starting over;
  // `onProgress({ stage, accountId })` reports preparing -> starting -> signing_in; `cancelled()` ends the wait early.
  // A definite "no" (wrong password, investor password, trading not allowed) removes the cloud account again. A slow start does NOT: the next try goes on
  // with the same account (error.accountId), and the caller removes it if it gives up.
  async function connect({ login, password, server, platform = 'mt5', names, transactionId, onProgress, cancelled }) {
    secrets.add(String(password || ''));
    const report = async (p) => { if (onProgress) { try { await onProgress(p); } catch (_) { /* progress is best effort */ } } };
    let id; let created = false;
    try {
      await report({ stage: 'preparing' });
      const existing = [...(await statuses(true)).entries()].find(([, v]) => v.login === String(login) && String(v.server).toLowerCase() === String(server).toLowerCase());
      if (existing) {
        id = existing[0];
        await report({ stage: 'starting', accountId: id });
        await prov('PUT', '/' + encodeURIComponent(id), { body: { password, server, name: `${accountNamePrefix}-${login}` }, where: 'update account' });   // the user may have a NEW password
        await deployIfNeeded(await getAccount(id));
      } else {
        const where = pickRegion(await planRegions());
        if (where !== region) (log.warn || log.log).call(log, `[metaapi] region ${region} is not on this plan: using ${where}`);
        const tx = transactionId || crypto.randomBytes(16).toString('hex');
        const make = (type, level, txId) => prov('POST', '', { retryOn202: true, maxWaitMs: connectTimeoutMs, timeoutMs: createTimeoutMs, cancelled, where: 'create account', headers: { 'transaction-id': txId },
          body: { name: `${accountNamePrefix}-${login}`, login: String(login), password, server, platform: platform === 'mt4' ? 'mt4' : 'mt5', type, magic, ...(type === 'cloud-g2' ? { manualTrades: false } : {}), reliability: level, region: where, tags: ['pip-pilot'] } });
        let r;
        try { r = await make('cloud-g2', reliability, tx); }
        catch (e) {
          // MetaApi has no "regular" level for the newer terminal type (cloud-g2): it treats every such request as high, also when we ask for regular. Without money
          // on the MetaApi account it answers "To allow high reliability please top up your account". Only the older type (cloud-g1) has the regular level, so that
          // one is asked for then. It is a different request, so it gets its own id, made from the first so that a restart continues the same one.
          if (e.status !== 403 || !/high reliability/i.test(e.message)) throw e;
          log.warn('[metaapi] no money for a cloud-g2 terminal: asking for cloud-g1 with regular reliability');
          r = await make('cloud-g1', 'regular', crypto.createHash('md5').update(tx + ':regular').digest('hex'));
        }
        id = accountId(r) ? String(accountId(r)) : null; created = true;
        if (!id) throw Object.assign(new Error('create account: no account id returned'), { code: 'connector_unavailable' });
        await report({ stage: 'starting', accountId: id });
        if (r.state && r.state !== 'DEPLOYED' && r.state !== 'DEPLOYING') await deployIfNeeded({ id, state: r.state });
      }
      await waitConnected(id, connectTimeoutMs, { first: true, cancelled, onStage: (stage) => report({ stage, accountId: id }) });
      statusCache.at = 0;   // the list we read before creating the account is out of date now
      return await ready(id, names);
    } catch (e) {
      if (e.classifyText && !e.code) { const c = classify({ message: e.classifyText, stringCode: e.stringCode }); e.code = c.code === 'unknown' ? undefined : c.code; }
      if (created && id && (e.code === 'cancelled' || classify(e).retry === 'never')) { try { await prov('DELETE', '/' + encodeURIComponent(id), { where: 'clean up' }); } catch (_) { /* best effort */ } }
      else if (id) e.accountId = id;
      // MetaApi suggests the right names when the server name is unknown: pass them on (they are public broker server names).
      const by = e.details && e.details.serversByBrokers; if (by && typeof by === 'object') e.suggestions = [...new Set(Object.values(by).flat().map(String))].filter((x) => /^[\w .-]{3,60}$/.test(x)).slice(0, 6);
      throw e;
    }
  }

  async function isConnected(id) { let s = (await statuses(false)).get(String(id)); if (!s) s = (await statuses(true)).get(String(id)); return !!s && s.state === 'DEPLOYED' && s.connectionStatus === 'CONNECTED'; }

  const lastRedeploy = new Map();
  // The link dropped: bring it back. `creds` (login/server/password) is passed only so an account that MetaApi no longer has can be created again.
  async function reconnect(id, creds, opts = {}) {
    let a;
    try { a = await getAccount(id); }
    catch (e) { if (e.notFound && creds && creds.password) return connect({ ...creds, names: opts.names }); if (e.notFound) throw Object.assign(new Error('the cloud account is gone'), { code: 'connection_lost' }); throw e; }
    statusCache.at = 0;
    if (a.state !== 'DEPLOYED' && a.state !== 'DEPLOYING') { await deployIfNeeded(a); }
    else if (a.connectionStatus === 'DISCONNECTED' && now() - (lastRedeploy.get(String(id)) || 0) > redeployCooldownMs) { lastRedeploy.set(String(id), now()); await prov('POST', `/${encodeURIComponent(id)}/redeploy`, { where: 'restart account' }); }
    await waitConnected(id, Math.min(connectTimeoutMs, 30000));
    return ready(id, opts.names);
  }
  async function remove(id) { try { await prov('DELETE', '/' + encodeURIComponent(id), { where: 'remove account' }); } catch (e) { if (!e.notFound) throw e; } statusCache.at = 0; }
  async function disconnect(id) { await prov('POST', `/${encodeURIComponent(id)}/undeploy`, { where: 'stop account' }); statusCache.at = 0; }

  // For the admin "Test the connector" button: proves the token works without creating anything.
  // `regions`: where this MetaApi plan may run terminals (null when the service does not say).
  async function ping() {
    const list = await listAll(); const regions = await planRegions(true);
    return { ok: true, accounts: list.length, region, regions, using: pickRegion(regions) };
  }

  // ── for the strategy runner (not wired yet) ─────────────────────────────
  const getPositions = async (id) => ((await client(id, '/positions', { where: 'read positions' })) || []).map((p) => ({ id: String(p.id), symbol: p.symbol, side: String(p.type).includes('SELL') ? 'sell' : 'buy', volume: p.volume, openPrice: p.openPrice, currentPrice: p.currentPrice, stopLoss: p.stopLoss || null, takeProfit: p.takeProfit || null, profit: p.profit, swap: p.swap, time: p.time ? Date.parse(p.time) : null, comment: p.comment || '', clientId: p.clientId || null, magic: p.magic }));
  const getSymbolSpec = async (id, symbol) => normSymbolSpec(await client(id, `/symbols/${encodeURIComponent(symbol)}/specification`, { where: 'read symbol' }), symbol);
  const getPrice = async (id, symbol) => { const p = await client(id, `/symbols/${encodeURIComponent(symbol)}/current-price`, { where: 'read price' }); return { symbol, bid: p.bid, ask: p.ask, spread: p.ask - p.bid, time: p.time ? Date.parse(p.time) : now(), profitTickValue: p.profitTickValue, lossTickValue: p.lossTickValue }; };
  // Candles oldest -> newest. The newest one is flagged `forming` while its period is still open (the engine ignores forming candles).
  async function getCandles(id, symbol, tf, { limit = 500, before } = {}) {
    const frame = TF[tf]; if (!frame) throw Object.assign(new Error('Unknown timeframe ' + tf), { code: 'unknown' });
    const r = await http('GET', await hostFor('marketData', id), `/users/current/accounts/${encodeURIComponent(id)}/historical-market-data/symbols/${encodeURIComponent(symbol)}/timeframes/${frame}/candles`, { query: { startTime: before ? new Date(before).toISOString() : undefined, limit: Math.min(Math.max(1, limit), 1000) }, where: 'read candles' });
    const list = (Array.isArray(r) ? r : []).map((c) => ({ time: Date.parse(c.time), open: c.open, high: c.high, low: c.low, close: c.close, volume: c.tickVolume != null ? c.tickVolume : c.volume || 0, spread: c.spread })).filter((c) => Number.isFinite(c.time)).sort((a, b) => a.time - b.time);
    if (list.length && list[list.length - 1].time + TF_MS[tf] > now()) list[list.length - 1].forming = true;
    return list;
  }
  // Deal history (closed trades) between two times, from MetaApi's REST history-deals endpoint:
  //   GET <client host>/users/current/accounts/{id}/history-deals/time/{startISO}/{endISO}?offset=&limit=   -> { deals: [...], synchronizing } (or a bare array)
  // NOT VERIFIED against the real service (shape taken from MetaApi's documentation). Parsed defensively: a missing or odd field becomes null and
  // never throws; a deal with neither an id nor a position id is dropped. Newest page limit 1000, at most 5 pages. Returns an array of normalised deals:
  //   { id, positionId, orderId, type, entryType, symbol, time (ms|null), volume, price, profit, swap, commission, comment, clientId, reason }
  const numOrNull = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
  const normDeal = (d) => {
    if (!d || typeof d !== 'object') return null;
    const t = d.time ? Date.parse(d.time) : NaN;
    const out = { id: d.id != null ? String(d.id) : null, positionId: d.positionId != null && d.positionId !== '' ? String(d.positionId) : null, orderId: d.orderId != null ? String(d.orderId) : null,
      type: d.type ? String(d.type) : null, entryType: d.entryType ? String(d.entryType) : null, symbol: d.symbol ? String(d.symbol) : null, time: Number.isFinite(t) ? t : null,
      volume: numOrNull(d.volume), price: numOrNull(d.price), profit: numOrNull(d.profit), swap: numOrNull(d.swap), commission: numOrNull(d.commission),
      comment: String(d.comment || d.brokerComment || '').slice(0, 120), clientId: d.clientId ? String(d.clientId) : null, reason: d.reason ? String(d.reason) : null };
    return out.id === null && out.positionId === null ? null : out;
  };
  async function getDeals(id, fromISO, toISO) {
    const from = new Date(fromISO); const to = new Date(toISO);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw Object.assign(new Error('read deals: bad time range'), { code: 'unknown' });
    const out = [];
    for (let page = 0; page < 5; page += 1) {
      const r = await client(id, `/history-deals/time/${encodeURIComponent(from.toISOString())}/${encodeURIComponent(to.toISOString())}`, { query: { offset: page * 1000, limit: 1000 }, where: 'read deals' });
      const list = Array.isArray(r) ? r : (r && Array.isArray(r.deals) ? r.deals : []);
      for (const d of list) { const n = normDeal(d); if (n) out.push(n); }
      if (list.length < 1000) break;
    }
    return out;
  }
  async function trade(id, body, where) {
    const r = await client(id, '/trade', { method: 'POST', body, where });
    const code = (r && (r.stringCode || r.description)) || '';
    if (!OK_TRADE.has(code)) throw Object.assign(new Error(redact(`${where}: ${r && r.message || code}`)), { stringCode: code, numericCode: r && r.numericCode, orderId: r && r.orderId });
    return { orderId: r.orderId || null, positionId: r.positionId || null, code, message: r.message || '' };
  }
  // clientId makes a retried order idempotent on our side (the runner builds it from the signal id).
  const placeOrder = (id, { symbol, side, volume, stopLoss, takeProfit, clientId, comment }) => trade(id, { actionType: side === 'sell' ? 'ORDER_TYPE_SELL' : 'ORDER_TYPE_BUY', symbol, volume, stopLoss, takeProfit, clientId, comment, magic }, 'place order');
  const modifyPosition = (id, positionId, { stopLoss, takeProfit }) => trade(id, { actionType: 'POSITION_MODIFY', positionId: String(positionId), stopLoss, takeProfit }, 'change stop');
  // Closes PART of one position (the runner's optional partial take-profit). volume = lots to close.
  const closePartial = (id, positionId, volume) => trade(id, { actionType: 'POSITION_PARTIAL', positionId: String(positionId), volume }, 'close part of position');
  // Closes ONE position. Exists for the runner's own exit logic; the link, the sweep and the subscription expiry NEVER call it.
  const closePosition = (id, positionId) => trade(id, { actionType: 'POSITION_CLOSE_ID', positionId: String(positionId) }, 'close position');

  return { connect, listSymbols: symbolsFor, isConnected, reconnect, remove, disconnect, ping, getAccountInfo: accountInfo, getPositions, getSymbolSpec, getPrice, getCandles, getDeals, placeOrder, modifyPosition, closePartial, closePosition, _hosts: H, _redact: redact };
}
module.exports = { createMetaApiConnector, TF, OK_TRADE };
