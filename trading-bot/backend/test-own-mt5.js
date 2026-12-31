// Our own MT5 service end to end: the real bridge.js and worker.py over the real private socket, against a pretend MetaTrader (mt5/testlib).
// It does not prove that the real MetaTrader behaves the same: that is checked on the server by deploy/mt5/setup-mt5.sh.
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path'); const { spawn, execFileSync } = require('child_process');
const { createOwnConnector, pickConnector, socketCall } = require('./mt5-own-connector'); const { classify } = require('./broker-errors');
let bad = 0; const ck = (ok, what) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) bad += 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ['XAUUSD', 'EURUSD', 'BTCUSD', 'NAS100'];
let py = null; try { execFileSync('python3', ['--version']); py = 'python3'; } catch (_) { /* not here */ }

(async () => {
  // Which service is used (no python needed)
  const own = { remove: async (id) => own.gone.push(id), gone: [], ping: 1 }; const meta = { remove: async (id) => meta.gone.push(id), gone: [], ping: 2 };
  ck(pickConnector({ choice: 'auto', installed: true, own, meta }).ping === 1 && pickConnector({ choice: 'auto', installed: false, own, meta }).ping === 2, 'automatic: our own server when it is set up, MetaApi otherwise');
  ck(pickConnector({ choice: 'metaapi', installed: true, own, meta }).ping === 2 && pickConnector({ choice: 'metaapi', installed: true, own, meta: null }) === null, 'the owner can still choose MetaApi');
  const p0 = pickConnector({ installed: true, own, meta }); await p0.remove('own-aaaaaaaaaaaa'); await p0.remove('8f2c'); ck(own.gone.join() === 'own-aaaaaaaaaaaa' && meta.gone.join() === '8f2c', 'an account is removed at the place where it was made');
  const off = createOwnConnector({ socketPath: '/nonexistent/x.sock' }); const e0 = await off.isConnected('own-1').catch((e) => e); ck(classify(e0).code === 'connector_unavailable', 'service not running: "temporarily unavailable", never a password error');
  if (!py) { console.log('SKIP: no python3 on this computer, the terminal part was not tested'); process.exit(bad ? 1 : 0); }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt5t-')); const sock = path.join(root, 's.sock'); const kids = []; let out = '';
  for (const b of ['default', 'exness']) { fs.mkdirSync(path.join(root, 'brokers', b), { recursive: true }); fs.writeFileSync(path.join(root, 'brokers', b, 'terminal64.exe'), '#!/bin/sh\ntrap "mkdir -p logs; [ -f pending ] && cat pending >> logs/20260102.log; echo compiled > logs/metaeditor.log; exit 0" TERM\nwhile :; do sleep 0.2; done\n', { mode: 0o755 }); fs.writeFileSync(path.join(root, 'brokers', b, 'which'), b); }
  fs.writeFileSync(path.join(root, 'brokers.json'), JSON.stringify([{ prefix: 'Exness-', dir: 'exness' }]));
  const boot = async (more = {}) => { const c = spawn(process.execPath, [path.join(__dirname, 'mt5/bridge.js')], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'cp1252' /* like Windows */, PYTHONPATH: path.join(__dirname, 'mt5/testlib'), MT5_ROOT: root, MT5_SOCKET: sock, MT5_WORKER: JSON.stringify([py, '-u', path.join(__dirname, 'mt5/worker.py')]), MT5_WINROOT: '', MT5_MAX_ACCOUNTS: '2', MT5_MIN_FREE_MB: '0', MT5_HEALTH_MS: '250', MT5_START_MS: '40000', MT5_FIRST_MS: '4000', MT5_PAUSE: '0.12', ...more } });
    kids.push(c); c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); for (let i = 0; i < 100 && !fs.existsSync(sock); i += 1) await wait(50); return c; };
  const end = (c) => new Promise((r) => { c.on('exit', r); c.kill('SIGTERM'); });
  const K = createOwnConnector({ socketPath: sock, pollMs: 60, listTtlMs: 0, reconnectTimeoutMs: 40000 }); const raw = socketCall(sock);
  const go = (o) => K.connect({ login: '12345848', password: 'S3cret-pass', server: 'Exness-MT5Trial10', names: NAMES, ...o, transactionId: `${o.transactionId}-${process.pid}` });       // own names, so two runs on one computer do not stop each other
  try {
    let bridge = await boot({ FAKE_CLOCK_HOURS: '3' }); const stages = [];
    ck((fs.statSync(sock).mode & 0o007) === 0, 'the socket is closed to everybody outside the group');
    const r = await go({ transactionId: 'tx1', onProgress: (p) => { stages.push(p.stage); } }); const id = r.accountId;
    ck(/^own-[a-f0-9]{24}$/.test(id) && r.info.balance === 10000 && r.info.accountType === 'demo' && r.info.server === 'Exness-MT5Trial10', 'connects and reads the balance');
    ck(stages[0] === 'preparing' && stages.includes('starting'), 'reports how far it is: ' + stages.join(' > '));
    ck(r.symbols.map((s) => s.symbol).sort().join() === 'BTCUSDm,EURUSDm,USTECm,XAUUSDm' && r.symbols.every((s) => s.tradeMode === 'SYMBOL_TRADE_MODE_FULL'), 'finds our pairs under the broker\'s own names, and only those');
    ck(fs.readFileSync(path.join(root, 'a', id, 'which'), 'utf8') === 'exness', 'an Exness account gets the Exness terminal'); ck(!fs.existsSync(path.join(root, 'a', id, 'start.ini')), 'the start file is deleted');
    const px = await K.getPrice(id, 'XAUUSDm'); ck(px.bid === 2650 && Math.abs(px.time - Date.now()) < 5000, 'prices, with the broker\'s clock (3 hours ahead) put back to UTC');
    const cs = await K.getCandles(id, 'XAUUSDm', 'M15', { limit: 200 }); ck(cs.length === 200 && cs[199].forming === true && !cs[198].forming && Date.now() - cs[199].time < 900000 && cs[0].time < cs[1].time, 'candles, oldest first, waits while history is still loading');
    const old = await K.getCandles(id, 'XAUUSDm', 'H1', { limit: 50, before: cs[0].time }); ck(old.length === 50 && old[49].time <= cs[0].time && !old[49].forming, 'older candles');
    const sp = await K.getSymbolSpec(id, 'EURUSDm'); ck(sp.contractSize === 100000 && sp.minVolume === 0.01 && sp.digits === 5 && sp.tradeMode === 'SYMBOL_TRADE_MODE_FULL', 'symbol details'); ck((await K.getPrice(id, 'EURUSDm')).marginPerLot === 550.01, 'the margin of one lot comes from the terminal itself');
    const cid = 'pp' + 'ab12'.repeat(5) + 'cd'; const ord = { symbol: 'XAUUSDm', side: 'buy', volume: 0.04, stopLoss: 2600, takeProfit: 2700, clientId: cid, comment: 'PipPilot' };
    const o = await K.placeOrder(id, ord); const o2 = await K.placeOrder(id, ord); let ps = await K.getPositions(id);
    ck(o.positionId && o2.positionId === o.positionId && ps.length === 1, 'the same order sent twice opens ONE trade'); ck(ps[0].clientId === cid && ps[0].side === 'buy' && ps[0].stopLoss === 2600 && ps[0].takeProfit === 2700 && Math.abs(ps[0].time - Date.now()) < 5000, 'the open trade carries its stop, target and our id');
    await K.modifyPosition(id, o.positionId, { stopLoss: 2640 }); ps = await K.getPositions(id); ck(ps[0].stopLoss === 2640 && ps[0].takeProfit === 2700, 'moving the stop keeps the target');
    const same = await K.modifyPosition(id, o.positionId, { stopLoss: 2640 }); ck(same.code === 'TRADE_RETCODE_NO_CHANGES', 'no change is not an error');
    await K.closePartial(id, o.positionId, 0.01); ps = await K.getPositions(id); ck(ps[0].volume === 0.03, 'part of a trade can be closed'); await K.closePosition(id, o.positionId); ck((await K.getPositions(id)).length === 0, 'and the rest');
    const ds = await K.getDeals(id, new Date(Date.now() - 3600e3).toISOString(), new Date(Date.now() + 60e3).toISOString()); const sum = require('./trade-results').summarize(ds, { positionId: o.positionId, lots: 0.04 });
    ck(ds.length === 3 && ds[0].entryType === 'DEAL_ENTRY_IN' && ds[0].clientId === cid && sum && Math.abs(sum.profit - 9.7) < 0.001, 'the closed trade adds up from the deal history');
    { const t0 = Date.now(); const two = [await K.placeOrder(id, { symbol: 'EURUSDm', side: 'buy', volume: 0.01, clientId: 'pp' + 'c1'.repeat(11), comment: 'PipPilot' }), await K.placeOrder(id, { symbol: 'EURUSDm', side: 'sell', volume: 0.01, clientId: 'pp' + 'c2'.repeat(11), comment: 'PipPilot' })]; const pu = await K.pulse(id, ['EURUSDm', 'XAUUSDm', 'NOPE']);
      ck(pu.info.hedging === true && pu.info.accountType === 'demo' && pu.prices.EURUSDm[1] > pu.prices.EURUSDm[0] && pu.prices.XAUUSDm && !pu.prices.NOPE && pu.positions.length === 2 && pu.positions.every((p) => !p.stopLoss && !p.takeProfit && p.clientId), 'one question gives the account, all open trades and the prices; a buy and a sell without stop-loss side by side');
      for (const x of two) await K.closePosition(id, x.positionId); ck((await K.pulse(id, [])).positions.length === 0 && Date.now() - t0 < 3000, `opened and closed quickly (${Date.now() - t0} ms for everything)`); }
    { // Six charts whose history is still loading are asked for first: the prices and the close must not stand behind them.
      const x = await K.placeOrder(id, { symbol: 'EURUSDm', side: 'buy', volume: 0.01, clientId: 'pp' + 'c3'.repeat(11), comment: 'PipPilot' }); await K.pulse(id, []); const order = [];
      const charts = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'].map((tf) => K.getCandles(id, 'USTECm', tf, { limit: 200 }).catch((e) => e).then((r) => { order.push('chart'); return r; })); await wait(100);
      await Promise.all([K.pulse(id, ['EURUSDm']).then(() => order.push('prices')), K.closePosition(id, x.positionId).then(() => order.push('close'))]); const before = order.filter((v) => v === 'chart').length;
      ck(before <= 1 && order.slice(-2).join() === 'close,prices', `trading goes before charts (${before} chart in front)`); const rs = await Promise.all(charts); ck(rs.every((r) => r instanceof Error && classify(r).code === 'timeout'), 'a chart that is not there yet is not waited for while somebody scalps'); }
    const e1 = await K.placeOrder(id, { ...ord, volume: 60, clientId: 'x' }).catch((e) => e); ck(classify(e1).code === 'insufficient_margin', 'no money: "Insufficient margin"');
    const e2 = await K.closePosition(id, '999').catch((e) => e); ck(e2 instanceof Error && classify(e2).stopBot === false, 'closing a trade that is gone is a clear error');
    const e3 = await K.getPrice(id, 'NOPE').catch((e) => e); ck(classify(e3).code === 'symbol_not_found', 'unknown symbol');

    // Limits, wrong details
    const [wp, inv] = await Promise.all([go({ login: '12345001', password: 'wrong', transactionId: 'tx2' }).catch((e) => e), wait(1500).then(() => go({ login: '12345002', password: 'view', transactionId: 'tx3' }).catch((e) => e))]);
    ck(classify(wp).code === 'invalid_credentials' && !/12345001/.test(wp.message), 'wrong password: said so, without the account number'); ck(classify(inv).code === 'investor_password' || classify(inv).code === 'connector_capacity', 'view-only password: ' + classify(inv).code);
    const lc = await go({ login: '12345020', server: 'LogOnClose-Demo', transactionId: 'tx4b' }).catch((e) => e); ck(classify(lc).code === 'invalid_credentials', 'the reason is found in the log that MetaTrader writes when it closes');
    const od = await go({ login: '12345022', password: 'Pä£“1😀', server: 'Odd-Demo', transactionId: 'tx4d' }).catch((e) => e); ck(od.info && od.info.balance === 10000, 'a password with unusual characters arrives unchanged'); if (od.accountId) await K.remove(od.accountId);
    const la = await go({ login: '12345023', server: 'Late-Demo', transactionId: 'tx4e' }).catch((e) => e); ck(la.info && la.info.balance === 10000, 'an account that may trade only a moment after signing in still connects'); if (la.accountId) await K.remove(la.accountId);
    const nv = await go({ login: '12345024', server: 'Never-Demo', transactionId: 'tx4f' }).catch((e) => e); ck(classify(nv).code === 'no_trading_permission', 'an account that may never trade is refused, with the reason');
    const sl = await go({ login: '12345021', server: 'Slow-Demo', transactionId: 'tx4c' }).catch((e) => e); ck(sl.info && sl.info.balance === 10000, 'a new terminal that first refuses a few times still connects'); if (sl.accountId) await K.remove(sl.accountId);
    const [ns, nf] = [await go({ server: 'Nowhere-Real', transactionId: 'tx4' }).catch((e) => e), await go({ login: '12345009', server: 'NoFile-Demo', transactionId: 'tx5' }).catch((e) => e)];
    ck(classify(ns).code === 'broker_refused' && classify(ns).retry === 'never', 'refused without a reason: says so, and does not blame the server name');
    ck(nf.accountId && nf.info && !fs.existsSync(path.join(root, 'a', nf.accountId, 'start.ini')), 'a terminal that stays silent is started the other way, and the start file is gone');
    ck(fs.existsSync(path.join(root, 'file-last')), 'the way that worked is remembered');
    const full = await go({ login: '12345010', transactionId: 'tx6' }).catch((e) => e); ck(classify(full).code === 'connector_capacity', 'the server never takes more accounts than it may');
    await K.remove(nf.accountId); ck(!fs.existsSync(path.join(root, 'a', nf.accountId)) && !(nf.accountId in await raw('list')), 'removing an account deletes its terminal'); { const back = await K.reconnect(nf.accountId, { login: '12345099', password: 'x', server: 'Pretend-Demo' }).catch((e) => e); ck(back instanceof Error && !fs.existsSync(path.join(root, 'a', nf.accountId)) && !(nf.accountId in await raw('list')), 'a late retry cannot bring back an account that was removed'); }
    const inj = await go({ server: 'Exness\nPassword=x', transactionId: 'tx7' }).catch((e) => e); ck(classify(inj).code === 'invalid_server', 'a server name cannot smuggle in other settings');
    const cr = await go({ login: '12345011', password: 'crash', transactionId: 'tx8' }).catch((e) => e); ck(classify(cr).retry === 'backoff', 'a terminal that dies is tried again'); await K.remove(cr.accountId);
    const cx = await go({ transactionId: 'tx9', cancelled: () => true }).catch((e) => e); ck(cx.code === 'cancelled' && !Object.values(await raw('list')).some((x) => x.state === 'starting'), 'cancelling cleans up');

    // Trouble while running
    fs.writeFileSync(path.join(root, 'a', id, 'refused'), ''); const hic = await K.getAccountInfo(id).catch((e) => e); ck(hic instanceof Error && classify(hic).stopBot === false, 'trading refused for a moment does not stop the bot'); await wait(6000); const las = await K.getAccountInfo(id).catch((e) => e); ck(classify(las).code === 'no_trading_permission', 'refused for a long time: says so'); fs.rmSync(path.join(root, 'a', id, 'refused')); ck((await K.getAccountInfo(id)).balance === 10000, 'and it recovers when trading is allowed again');
    fs.writeFileSync(path.join(root, 'a', id, 'offline'), ''); await wait(900); ck(await K.isConnected(id) === false, 'broker unreachable: seen'); const pid = (await raw('health')).accounts[0]; fs.rmSync(path.join(root, 'a', id, 'offline'));
    const back = await K.reconnect(id, { login: '12345848', password: 'S3cret-pass', server: 'Exness-MT5Trial10' }, { names: NAMES }); ck(back.accountId === id && pid && (await K.getPositions(id)).length === 0, 'and it comes back without starting again');
    for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) { try { if (fs.readFileSync(`/proc/${p}/cmdline`, 'latin1').includes(id)) process.kill(Number(p), 'SIGKILL'); } catch (_) { /* gone */ } } await wait(500);
    ck(await K.isConnected(id) === false, 'a terminal that was killed is noticed'); const again = await K.reconnect(id, { login: '12345848', password: 'S3cret-pass', server: 'Exness-MT5Trial10' }, { names: NAMES }); ck(again.info.balance === 10000, 'and started again');
    await end(bridge); ck(!fs.readdirSync('/proc').some((p) => { try { return /^\d+$/.test(p) && fs.readFileSync(`/proc/${p}/cmdline`, 'latin1').includes(id); } catch (_) { return false; } }), 'stopping the service leaves no terminal behind');
    bridge = await boot(); ck(await K.isConnected(id) === false, 'after a restart the service knows nobody'); ck((await K.reconnect(id, null).catch((e) => e)).code === 'connection_lost', 'without the saved login it cannot sign in');
    const r2 = await K.reconnect(id, { login: '12345848', password: 'S3cret-pass', server: 'Exness-MT5Trial10' }, { names: NAMES }); ck(r2.accountId === id, 'and with it the account is back');
    const mv = await K.reconnect('8f2c-metaapi-id', { login: '12345777', password: 'S3cret-pass', server: 'Other-Demo' }, { names: NAMES }); ck(/^own-/.test(mv.accountId) && fs.readFileSync(path.join(root, 'a', mv.accountId, 'which'), 'utf8') === 'default', 'an account that was on MetaApi moves over by itself');
    const h = await K.ping(); ck(h.own && h.accounts === 2 && h.max === 2, 'the admin test sees how full it is');
    const files = execFileSync('grep', ['-rl', 'S3cret', root], { encoding: 'utf8' }).toString; ck(false, 'password found on disk ' + files);
  } catch (e) { if (e && e.status === 1 && String(e.spawnargs || e.path || 'grep').includes('grep')) ck(true, 'the password is nowhere on disk'); else { ck(false, 'unexpected: ' + (e && e.stack)); } }
  ck(/MT5 wrote no log|MT5 log:/.test(out), 'after a silent start the log has MetaTrader\'s own words'); ck(!/S3cret|12345848/.test(out), 'the log has no password and no full account number');
  for (const c of kids) if (c.exitCode === null) await end(c); fs.rmSync(root, { recursive: true, force: true });
  if (bad) console.log(out.slice(-3000)); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
})();
