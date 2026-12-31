// Explains why MT5 accounts do or do not connect. Started by doctor.sh. Reads only: the database rows and what the cloud service (MetaApi) says.
// Prints no password, key, token, name or phone number, and only the last 3 digits of an account number.
'use strict';
const short = (l) => '***' + String(l || '').slice(-3);
const ago = (d) => { if (!d) return 'never'; const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 1 ? 'just now' : m < 120 ? m + ' min ago' : Math.round(m / 60) + ' h ago'; };
const clean = (s, token) => String(s || '').split(token || '\u0000').join('<token>').replace(/\b\d{6,}\b/g, (x) => short(x)).replace(/\s+/g, ' ').slice(0, 260);

// What the service's answer means, in words.
function meaning({ status, state, connection, message = '' } = {}) {
  if (status === 401) return 'MetaApi does not accept the token. Make a new token at app.metaapi.cloud and save it in admin > Settings.';
  if (status === 403 && /top ?up|balance|billing|payment|subscription|quota|limit/i.test(message)) return 'The MetaApi plan or balance does not allow another account. Add funds or change the plan at app.metaapi.cloud.';
  if (status === 403) return 'MetaApi refused: the token may not manage accounts. Make a token with all permissions and save it in admin > Settings.';
  if (status === 429) return 'Too many requests to MetaApi. Wait an hour without pressing Connect.';
  if (status) return 'MetaApi answered with an error. Its words are above.';
  if (connection === 'CONNECTED') return 'Connected. Everything is fine at the broker.';
  if (state === 'DEPLOY_FAILED') return 'The cloud terminal could not start. Disconnect in the app, wait a few minutes and connect again.';
  if (state === 'DEPLOYED' && connection === 'DISCONNECTED_FROM_BROKER') return 'The terminal runs, but the broker does not let it in: check the login, the trading password and the exact server name.';
  if (state === 'DEPLOYED') return 'The terminal runs and has not signed in at the broker yet. The first time can take up to 10 minutes.';
  if (state === 'DEPLOYING' || state === 'CREATED') return 'The cloud terminal is still starting.';
  if (state === 'UNDEPLOYED' || state === 'UNDEPLOYING') return 'The cloud terminal is switched off. Connect again in the app.';
  return 'No clear answer from the service.';
}

async function report({ db, fetchImpl = fetch, out = console.log, own = null, base = 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai' }) {
  const s = (await db.collection('settings').findOne({ _id: 'app' })) || {}; const token = s.metaApiToken || '';
  const rows = await db.collection('brokerAccounts').find({}).sort({ updatedAt: -1 }).limit(5).toArray();
  if (!rows.length) out('No MT5 account has been entered in the app yet.');
  for (const a of rows) {
    out(`Account ${short(a.login)} on ${a.server}: ${a.status}${a.stage ? ' (' + a.stage + ')' : ''}, tries ${a.attempts || 0}, changed ${ago(a.updatedAt)}`);
    if (a.error) out(`   Problem: ${a.error.title} [${a.error.code}]${a.error.detail ? ' | service says: ' + clean(a.error.detail, token) : ''}`);
  }
  const busy = rows[0] && rows[0].status === 'connecting';
  if (own && s.mt5Connector !== 'metaapi') { await reportOwn({ own, newest: rows[0], out }); return; }
  if (!token) { out('RESULT: no MetaApi token is saved. Add it in admin > Settings > Trading.'); return; }
  let list;
  try {
    const r = await fetchImpl(base + '/users/current/accounts?limit=100&offset=0', { headers: { 'auth-token': token, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) { out(`MetaApi answered HTTP ${r.status}: ${clean(body.message || body.error, token)}`); out('RESULT: ' + meaning({ status: r.status, message: String(body.message || '') })); return; }
    list = Array.isArray(body) ? body : body.items || [];
  } catch (e) { out('RESULT: this server could not reach MetaApi (' + clean((e.cause && e.cause.code) || e.name || e.message, token) + '). Check the server\'s internet connection.'); return; }
  out(`MetaApi accepts the token. Accounts there: ${list.length}`);
  for (const c of list.slice(0, 8)) out(`   ${short(c.login)} on ${c.server}: ${c.state} / ${c.connectionStatus} (${c.region || 'no region'}, ${c.type || '-'}, ${c.reliability || '-'})`);
  out(`Reliability chosen in admin: ${s.metaApiReliability === 'high' ? 'high' : 'regular'}`);
  const region = s.metaApiRegion || 'new-york';
  try {
    const r = await fetchImpl(base + '/users/current/regions', { headers: { 'auth-token': token, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) }); const body = await r.json().catch(() => null);
    const ids = r.ok && Array.isArray(body) ? body.map((x) => String((x && (x.id || x.name)) || x)).filter((x) => /^[a-z0-9-]{2,30}$/.test(x)) : [];
    if (ids.length) out(`Region: ${region} is ${ids.includes(region) ? 'available, so the region is not the problem' : 'NOT on this plan (it has: ' + ids.join(', ') + '). The newest version of Pip Pilot uses one of those by itself'}.`);
    else out(`Region: ${region} (MetaApi did not say which regions this plan has).`);
  } catch (_) { out(`Region: ${region} (could not be checked).`); }
  const newest = rows[0]; if (!newest) return;
  const mine = list.find((c) => String(c._id || c.id) === String(newest.connectorAccountId)) || list.find((c) => String(c.login) === String(newest.login));
  if (busy && !mine) { out(`RESULT: account ${short(newest.login)} is still being connected. Wait for it to finish.`); return; }
  if (!mine && newest.error && newest.error.code === 'connector_capacity') { out('RESULT: MetaApi refuses because of the plan or balance. ' + (/top ?up/i.test(newest.error.detail || '') ? 'It asks for money on the MetaApi account (app.metaapi.cloud).' : 'Its words are in the problem line above.')); return; }
  const blocked = newest.error && newest.error.code === 'credentials_blocked';
  if (!mine && blocked) { const at = new Date(new Date(newest.error.at || newest.updatedAt).getTime() + 65 * 60000); const left = Math.ceil((at - Date.now()) / 60000);
    out(`RESULT: MetaApi has paused account ${short(newest.login)} after too many refused checks. ${left > 0 ? `Do not connect it for another ${left} minutes.` : 'The hour is over: it can be tried once more.'} First sign in to the MT5 app with the same login, trading password and server.`); return; }
  out('RESULT: ' + (mine ? meaning({ state: mine.state, connection: mine.connectionStatus }) : `MetaApi has no terminal for account ${short(newest.login)}. The account could not be created, or it was removed after the failed tries. The problem line above says why.`));
}
// MT5 on our own server (mt5/bridge.js).
async function reportOwn({ own, newest, out }) {
  let h; try { h = await own('health', {}, 15000); } catch (e) { out(`RESULT: the MT5 service on this server does not answer (${clean(e.message)}). Section 5 below shows its last messages.`); return; }
  out(`MT5 runs on this server: ${h.accounts.length} of ${h.max} places used, ${h.freeMb} MB of memory free.`);
  for (const a of h.accounts) out(`   ${a.login} on ${a.server}: ${a.state}${a.stage ? ' (' + a.stage + ')' : ''}, ${a.memoryMb} MB${a.error ? ' | ' + clean(a.error.message) : ''}${a.terminal && (!a.terminal.algo || a.terminal.apiOff) ? ' | automated trading is OFF in this terminal' : ''}`);
  if (!newest) { out('RESULT: ready. Connect an MT5 account in the app.'); return; }
  const mine = h.accounts.find((a) => a.id === newest.connectorAccountId);
  if (newest.info && newest.info.leverage) out(`   Leverage as MT5 reports it: 1:${newest.info.leverage}`);
  out('RESULT: ' + (newest.status === 'connected' ? `account ${short(newest.login)} is connected.` : newest.status === 'connecting' || (mine && mine.state === 'starting') ? `account ${short(newest.login)} is still being connected. Wait for it to finish.`
    : newest.error ? `account ${short(newest.login)}: ${newest.error.title}. ${newest.error.message}` : `account ${short(newest.login)} is ${newest.status}. Connect it again in the app.`));
}
module.exports = { report, meaning };

if (require.main === module) (async () => {
  const { MongoClient } = require('mongodb'); const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  try { await client.connect(); await report({ db: client.db(), own: process.env.MT5_SOCKET ? require('./mt5-own-connector').socketCall(process.env.MT5_SOCKET) : null }); } catch (e) { console.log('RESULT: the check could not run: ' + String((e && e.code) || (e && e.name) || 'unknown error')); } finally { await client.close().catch(() => {}); }
})();
