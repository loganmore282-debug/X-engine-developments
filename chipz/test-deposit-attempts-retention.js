#!/usr/bin/env node
/**
 * depositAttempts must not grow without limit. apiLimiter allows 60 requests/min
 * per member, so one member could add ~86,000 rows/day to the free-tier database.
 * Runs the REAL recordDepositRejection(), sweepEphemeralState() and
 * purgeOldDepositAttempts() against stubs: throttle, sweep, retention, wiring.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
let bad = 0;
const ck = (o, l) => { if (!o) bad++; console.log((o ? 'PASS  ' : 'FAIL  ') + l); };

function fnSource(text, name, kw = 'function') {
  const start = text.indexOf(`${kw} ${name}(`);
  if (start === -1) throw new Error('no such function: ' + name);
  const bodyAt = text.indexOf('{', text.indexOf(')', start));
  let depth = 0;
  for (let k = bodyAt; k < text.length; k++) {
    if (text[k] === '{') depth++;
    else if (text[k] === '}') { depth--; if (depth === 0) return text.slice(start, k + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const PRELUDE = src.split('\n').filter(l => /^const (DEP_REJECT_THROTTLE_MS|DEP_REJECT_MAP_MAX|DEP_ATTEMPT_RETENTION_DAYS|_depRejectSeen) /.test(l)).join('\n');

(async () => {
  // ── throttle ──
  let clock = 1_000_000, writes = 0;
  const FakeDate = { now: () => clock };
  const db = { collection: () => ({ add: async () => { writes++; return {}; } }) };
  const FieldValue = { serverTimestamp: () => 'TS' };
  const mod = new Function('db', 'FieldValue', 'Date', `
    ${PRELUDE}
    ${fnSource(src, 'recordDepositRejection')}
    return { rec: recordDepositRejection, seen: _depRejectSeen, MAX: DEP_REJECT_MAP_MAX, MS: DEP_REJECT_THROTTLE_MS };
  `)(db, FieldValue, FakeDate);
  const flush = () => new Promise(r => setImmediate(r));

  for (let i = 0; i < 50; i++) mod.rec('u1', 'marzpay', null, {}, 'Minimum amount');
  await flush();
  ck(writes === 1, '50 identical refusals in a burst write exactly ONE row');
  mod.rec('u1', 'marzpay', null, {}, 'Other reason'); await flush();
  ck(writes === 2, 'a different reason from the same member still records');
  mod.rec('u1', 'manual', null, {}, 'Minimum amount'); await flush();
  ck(writes === 3, 'a different route still records');
  mod.rec('u2', 'marzpay', null, {}, 'Minimum amount'); await flush();
  ck(writes === 4, 'a different member still records');
  clock += mod.MS - 1; mod.rec('u1', 'marzpay', null, {}, 'Minimum amount'); await flush();
  ck(writes === 4, 'still throttled just inside the window');
  clock += 2; mod.rec('u1', 'marzpay', null, {}, 'Minimum amount'); await flush();
  ck(writes === 5, 'records again once the window has passed');
  for (let i = 0; i < mod.MAX + 5; i++) mod.seen.set('k' + i, clock);
  mod.rec('uX', 'marzpay', null, {}, 'r'); await flush();
  ck(mod.seen.size <= mod.MAX, 'the throttle map is hard-capped');

  // ── sweep drops stale throttle keys ──
  const sweepSrc = fnSource(src, 'sweepEphemeralState');
  ck(/dropStale\(_depRejectSeen,/.test(sweepSrc), 'sweepEphemeralState() sweeps the throttle map');
  {
    const m = new Map([['old', 0], ['new', 5000]]);
    const sweep = new Function('_depRejectSeen', 'Date', `
      const _depCreateDebounce=new Map(),_adminCreditDebounce=new Map(),_adminDebitDebounce=new Map(),_loginFails=new Map(),_forwarderUnlockAttempts=new Map(),_verifyNumberAttempts=new Map();
      const DEP_REJECT_THROTTLE_MS = 30000;
      ${sweepSrc}
      return sweepEphemeralState;`)(m, { now: () => 31000 + 1000 });
    sweep();
    ck(!m.has('old') && m.has('new'), 'a stale throttle key is removed by the sweep');
  }

  // ── retention ──
  const NOW = Date.now();
  const DAY = 86400000;
  let rows = [];
  let batchesCommitted = 0, lastCutoff = null;
  const fdb = {
    collection: (n) => ({
      where: (f, op, v) => ({ limit: (lim) => ({ get: async () => {
        if (n !== 'depositAttempts' || f !== 'createdAt' || op !== '<') throw new Error('unexpected query');
        lastCutoff = v;
        const docs = rows.filter(r => r.createdAt < v).slice(0, lim).map(r => ({ id: r.id, ref: { id: r.id } }));
        return { docs };
      } }) }),
    }),
    batch: () => { const ids = []; return { delete: (ref) => ids.push(ref.id), commit: async () => { batchesCommitted++; rows = rows.filter(r => !ids.includes(r.id)); } }; },
  };
  const purge2 = new Function('db', `
    ${PRELUDE}
    ${fnSource(src, 'purgeOldDepositAttempts', 'async function')}
    return purgeOldDepositAttempts;`)(fdb);
  for (let i = 0; i < 1000; i++) rows.push({ id: 'old' + i, createdAt: new Date(NOW - 20 * DAY) });
  rows.push({ id: 'fresh1', createdAt: new Date(NOW - 1 * DAY) });
  rows.push({ id: 'edge', createdAt: new Date(NOW - 13 * DAY) });
  const n = await purge2();
  ck(n === 1000 && rows.length === 2, 'rows older than 14 days are all deleted (1000 across several batches)');
  ck(rows.every(r => r.id === 'fresh1' || r.id === 'edge'), 'recent rows (1 and 13 days old) survive');
  ck(batchesCommitted === 3, 'deletes go through batches of at most 400');
  ck(Math.abs((NOW - lastCutoff.getTime()) - 14 * DAY) < 60000, 'the cutoff is about 14 days ago');
  const failing = new Function('db', `
    ${PRELUDE}
    ${fnSource(src, 'purgeOldDepositAttempts', 'async function')}
    return purgeOldDepositAttempts;`)({ collection: () => { throw new Error('down'); } });
  let threw = false; try { await failing(); } catch (e) { threw = true; }
  ck(!threw, 'a database failure during the purge is swallowed, never thrown');

  // ── wiring ──
  ck(/setInterval\(purgeOldDepositAttempts, 60 \* 60 \* 1000\)/.test(src), 'the purge is scheduled hourly');
  const db_js = fs.readFileSync(path.join(__dirname, 'db.js'), 'utf8');
  ck(/\['depositAttempts', \{ createdAt: -1 \}\]/.test(db_js), 'depositAttempts.createdAt has an index (list + purge)');
  ck(!/the new live function|`recordDepositRejection\(\)`,\s*\n\/\/ `undoDepositAttempt/.test(src) && /`banUserAutomatically\(\)`, `recordDepositAttempt\(\)`/.test(src),
     'the "deleted with auto-ban" comment names the OLD function, not the live one');
  ck(!/a disabled gateway, a banned account/.test(src), 'the log comment no longer claims banned-account / disabled-gateway refusals are recorded');

  console.log(bad ? `\n${bad} FAILED` : '\nall passed');
  process.exit(bad ? 1 : 0);
})();
