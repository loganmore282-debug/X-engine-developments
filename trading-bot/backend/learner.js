// Uses what the nightly study found out (study.js, engine/learning.js), and starts that study.
//   judge()    a new signal against the record of its mode. Any doubt (no record, not proven, an error) means no opinion: the trade goes ahead as before.
//   summary()  the same record in a form for the website.
//   nightly()  once a day, in the quiet hour, and soon after a mode is used for the first time.
'use strict';
const path = require('path'); const { spawn } = require('child_process'); const os = require('os');
const L = require('../engine/learning'); const { modeOf } = require('./modes');
const HOUR = 3600000; const FRESH = 10 * 60000; const OLD = 14 * 24 * HOUR;   // a record that has not been renewed for two weeks says nothing about today

function createLearner({ getDb, getSettings, now = () => Date.now(), log = console, run = null, canStudy = () => true }) {
  const col = () => getDb().collection('botModels'); let cache = { at: -Infinity, by: {} }; let busy = null; const born = now();
  async function models() { if (now() - cache.at > FRESH) { const by = Object.fromEntries((await col().find({}).toArray()).map((m) => [m._id, m])); cache = { at: now(), by }; } return cache.by; }
  const usable = (m) => !!m && m.version === L.VERSION && now() - m.at < OLD;
  async function judge(mode, facts, s) {
    const none = { skip: false, grade: null, expected: null };
    try { if ((s || {}).learningEnabled === false) return none; const m = (await models())[mode]; return usable(m) ? L.judge(m, facts) : none; } catch (e) { try { log.warn('[learning] no opinion: ' + (e && e.message)); } catch (_) { /* ignore */ } return none; }
  }
  // Look after open trades the professional way? Yes, unless the study found that it does clearly worse in this mode.
  async function care(mode, s) { try { if ((s || {}).learningEnabled === false) return true; const m = (await models())[mode]; return !(usable(m) && m.care && m.care.use === 'simple'); } catch (_) { return true; } }
  // The same for the second look at new signals (engine/evidence.js).
  async function look(mode, s) { try { if ((s || {}).learningEnabled === false) return true; const m = (await models())[mode]; return !(usable(m) && m.look && m.look.use === 'off'); } catch (_) { return true; } }
  async function summary(mode, s) {
    if ((s || {}).learningEnabled === false) return null; let m; try { m = (await models())[mode]; } catch (_) { return null; }
    if (!usable(m)) return { state: 'studying', mode };
    const side = (x) => (x && x.trades ? { trades: x.trades, average: x.average, won: x.won } : null);
    return { state: m.trusted ? 'on' : 'watching', mode, at: m.at, days: m.days, trades: m.trades, own: m.own, picked: m.trusted ? side(m.picked) : null, skipped: m.trusted ? side(m.skipped) : null, strategies: L.standouts(m, 's'), pairs: L.standouts(m, 'p') };
  }
  // The study is its own process with the lowest priority, so trading never waits for it. A restart of the server stops it; it simply starts again later.
  const start = run || ((modes) => new Promise((done) => {
    const p = spawn(process.execPath, ['--max-old-space-size=400', path.join(__dirname, 'study.js'), ...modes], { stdio: ['ignore', 'inherit', 'inherit'] }); const kill = setTimeout(() => p.kill('SIGKILL'), 3 * HOUR);
    try { os.setPriority(p.pid, 19); } catch (_) { /* not everywhere allowed */ } p.on('error', () => { clearTimeout(kill); done(); }); p.on('close', () => { clearTimeout(kill); done(); });
  }));
  async function nightly() {
    if (busy) return []; const s = await getSettings(); const t = now(); if (!s.runnerEnabled || s.learningEnabled === false || !canStudy() || t - born < FRESH) return [];
    const inUse = new Set((await getDb().collection('brokerAccounts').find({ botRunning: true, status: 'connected' }).limit(3000).toArray()).map((a) => modeOf(a.botSettings, s))); cache.at = -Infinity; const by = await models(); const h = new Date(t).getUTCHours(); const quiet = h >= 21 && h < 23;
    const due = [...inUse].filter((k) => { const m = by[k]; if (m && t - (m.triedAt || 0) < HOUR) return false; if (!m || !m.at || m.version !== L.VERSION) return true; const age = t - m.at; return age > 30 * HOUR || (quiet && age > 12 * HOUR); });
    if (!due.length) return [];
    for (const k of due) await col().updateOne({ _id: k }, { $set: { triedAt: t } }, { upsert: true });
    busy = Promise.resolve(start(due)).catch(() => {}).then(() => { busy = null; cache.at = -Infinity; }); return due;
  }
  let timer = null; const begin = () => { if (!timer) { timer = setInterval(() => nightly().catch((e) => log.warn('[learning] ' + (e && e.message))), FRESH); if (timer.unref) timer.unref(); } }; const stop = () => { clearInterval(timer); timer = null; };
  return { judge, care, look, summary, nightly, begin, stop, idle: () => busy || Promise.resolve() };
}
module.exports = { createLearner };
