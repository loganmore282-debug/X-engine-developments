#!/usr/bin/env node
process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
/**
 * One cash-out at a time, and only inside the hours the admin sets.
 *
 * Owner: "no requesting another withdrawal yet another one is on pending, so
 * one should have got his processing one to be paid then requests another,
 * also one withdrawal time should be SETTABLE IN ADMIN, such that when one
 * tries to withdrawal he sees, that withdrawals start from this time to this
 * time, nothing much ie 6pm to 5pm."
 *
 * Both are money rules, so both are tested by RUNNING the real
 * withdrawWindowState() and by driving /withdraw/request itself against a stub
 * database -- not by grepping for the checks. A rule that is present in the
 * source and unreachable at runtime is not a rule.
 *
 * The wrap-past-midnight case is the one that needs real care, and it is his
 * own example: 18:00 to 17:00 is open for 23 of the 24 hours, and the obvious
 * `from <= now && now < to` reads it as never open.
 */
const fs = require('fs');
const crypto = require('node:crypto');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');

let bad = 0;
const ck = (o, l) => { if (!o) bad++; console.log(`${o ? 'PASS' : 'FAIL'}  ${l}`); };

function fnSource(name) {
  let start = src.indexOf(`async function ${name}(`);
  if (start === -1) start = src.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`no such function: ${name}`);
  let depth = 0;
  for (let k = src.indexOf('{', start); k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(start, k + 1); }
  }
  throw new Error(`unbalanced braces in ${name}`);
}
const grab = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b);
  if (i === -1 || j === -1 || j <= i) throw new Error(`bad slice: ${a} .. ${b}`);
  return src.slice(i, j);
};

// ── the window, as a pure function ───────────────────────────────────────
// The offset is a parameter here, not a constant, because a WRONG offset is
// the way this feature actually broke in production: a country saved with its
// clock-offset box left empty stored 0, and 0 is a legal UTC offset that no
// validator can tell from a deliberate one. Uganda then ran three hours
// behind itself and a member was refused at 07:00 on a 06:00-17:00 window.
const winFor = off => new Function(`
  ${fnSource('tsMillis')}
  const tzOffMs = () => (${off}) * 60000;
  ${fnSource('hhmmToMin')}
  ${fnSource('hhmmLabel')}
  ${fnSource('withdrawWindowState')}
  return { hhmmToMin, hhmmLabel, withdrawWindowState };
`)();
const winApi = winFor(180);

// An EAT wall-clock time as an epoch, so "is 3pm inside the window" is asked
// in the zone the server judges in and not in whatever the test box is set to.
const THIS_MONTH_DATE = '01/15/2026';   // dates are stored MM/DD/YYYY; the fake clock is 15 January 2026
const eatAt = (h, m = 0) => Date.UTC(2026, 0, 15, h - 3, m);

console.log('— times are parsed, not guessed —');
ck(winApi.hhmmToMin('18:00') === 1080, '18:00 is 1080 minutes');
ck(winApi.hhmmToMin('09:05') === 545, '09:05 is 545');
// '9:00' is in this list because hhmmToMin requires a two-digit hour -- the
// save endpoint pads a single-digit one BEFORE parsing, so a hand-typed 9:00
// is still accepted there. Here the parser's own contract is what is checked.
for (const junk of ['', 'abc', '25:00', '12:60', '1200', null, undefined, '12', '9:00']) {
  ck(winApi.hhmmToMin(junk) === null, `${JSON.stringify(junk)} is refused, not coerced to midnight`);
}
// REWRITTEN, and the previous version was defending the bug. It required
// 12-hour AM/PM -- "6:00 PM" -- which is what the owner was asking about:
// "withdrawal time has problems, is it in 24hrs or". Three things were wrong
// with it: this app is 24-hour everywhere else (the ledger, the plan
// countdown, the join stamp), the owner TYPES 18:00 into the panel and was
// then shown "6:00 PM", and "AM"/"PM" are English words spliced into a
// sentence the translator had already translated. The old assertion was
// written from his casual phrase "6pm to 5pm", which was a description, not
// a spec. This is the fourth harness in this project found pinning the shape
// of a defect rather than the property behind it.
console.log('\n— labelled 24-hour, the one clock this app uses —');
ck(winApi.hhmmLabel('18:00') === '18:00', `18:00 reads "${winApi.hhmmLabel('18:00')}"`);
ck(winApi.hhmmLabel('17:00') === '17:00', `17:00 reads "${winApi.hhmmLabel('17:00')}"`);
ck(winApi.hhmmLabel('00:30') === '00:30', `00:30 reads "${winApi.hhmmLabel('00:30')}"`);
ck(winApi.hhmmLabel('12:00') === '12:00', `12:00 reads "${winApi.hhmmLabel('12:00')}"`);
ck(!/AM|PM/i.test(winApi.hhmmLabel('18:00') + winApi.hhmmLabel('00:30')),
   'and carries no AM/PM -- two English words no translation can reach');

console.log('\n— a normal window, 09:00 to 17:00 —');
const normal = { withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00' };
for (const [h, want] of [[8, false], [9, true], [12, true], [16, true], [17, false], [23, false], [3, false]]) {
  const st = winApi.withdrawWindowState(normal, eatAt(h));
  ck(st.open === want, `${String(h).padStart(2, '0')}:00 EAT -> ${st.open ? 'open' : 'shut'} (wanted ${want ? 'open' : 'shut'})`);
}

console.log('\n— HIS example, 18:00 to 17:00, which wraps past midnight —');
const wrap = { withdrawWindowEnabled: true, withdrawOpenFrom: '18:00', withdrawOpenTo: '17:00' };
for (const [h, want] of [[18, true], [21, true], [0, true], [3, true], [12, true], [16, true], [17, false], [17.5, false]]) {
  const st = winApi.withdrawWindowState(wrap, eatAt(Math.floor(h), (h % 1) * 60));
  const lbl = `${String(Math.floor(h)).padStart(2, '0')}:${String((h % 1) * 60).padStart(2, '0')}`;
  ck(st.open === want, `${lbl} EAT -> ${st.open ? 'open' : 'shut'} (wanted ${want ? 'open' : 'shut'})`);
}
const wl = winApi.withdrawWindowState(wrap, eatAt(20));
ck(wl.from === '18:00' && wl.to === '17:00',
   `and the member is told "${wl.from} to ${wl.to}" -- the same figures the owner typed`);

// ── the offset is what decides "is it 7am" ───────────────────────────────
console.log('\n— the country\'s clock offset decides whether 07:00 is 07:00 —');
{
  const win = { withdrawWindowEnabled: true, withdrawOpenFrom: '06:00', withdrawOpenTo: '17:00' };
  // 07:00 in Kampala. eatAt() already subtracts Uganda's three hours, so this
  // is the same instant however the offset is then read.
  const sevenAm = eatAt(7);
  ck(winFor(180).withdrawWindowState(win, sevenAm).open === true,
     'on Uganda\'s +180, 07:00 is inside a 06:00-17:00 window');
  // The reported bug, reproduced: the same instant, the same window, a
  // country whose offset was saved as 0.
  ck(winFor(0).withdrawWindowState(win, sevenAm).open === false,
     'and on a clock offset of 0 the SAME instant reads 04:00 and is refused ' +
     '-- which is the production bug, not a rule anybody chose');
  // Somebody typing hours instead of minutes lands in the same place.
  ck(winFor(3).withdrawWindowState(win, sevenAm).open === false,
     'as does 3, i.e. hours typed where minutes were asked for');
  // The hours SHOWN are the admin's own figures either way, which is what
  // made this so hard to see: the dialog said 06:00 to 17:00 in every case.
  for (const off of [180, 0, 3]) {
    const st = winFor(off).withdrawWindowState(win, sevenAm);
    ck(st.from === '06:00' && st.to === '17:00',
       `  offset ${off} still SHOWS "06:00 to 17:00" -- the message cannot reveal a wrong clock`);
  }
}

console.log('\n— off, or set to nonsense, means always open —');
ck(winApi.withdrawWindowState({ withdrawWindowEnabled: false, withdrawOpenFrom: '18:00', withdrawOpenTo: '17:00' }, eatAt(17)).open,
   'the toggle off leaves cash-out open at 17:00');
ck(winApi.withdrawWindowState({ withdrawWindowEnabled: true, withdrawOpenFrom: 'x', withdrawOpenTo: '17:00' }, eatAt(3)).open,
   'an unparseable start time does not lock everyone out');
ck(winApi.withdrawWindowState({ withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '09:00' }, eatAt(3)).open,
   'equal times are treated as unset, not as closed-all-day');
ck(!winApi.withdrawWindowState({ withdrawWindowEnabled: true, withdrawOpenFrom: 'x', withdrawOpenTo: '17:00' }, eatAt(3)).enabled,
   'and report themselves as not enabled, so the app shows no hours');

// ── the real route, on a stub database ───────────────────────────────────
console.log('\n— the route itself: one unresolved cash-out at a time —');

function run(state, body) {
  // Defaults to 200 because the route's SUCCESS path calls res.json() with no
  // res.status() at all -- reading an unset code as 0 made every accepted
  // cash-out look refused.
  let code = 200, replied = null;
  const res = { status(c) { code = c; return res; }, json(j) { replied = j; return res; } };
  const inc = Symbol('inc'), union = Symbol('union');
  const applyInc = (doc, patch) => {
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && v[inc] != null) doc[k] = (Number(doc[k]) || 0) + v[inc];
      else if (v && typeof v === 'object' && v[union] != null) doc[k] = [...new Set([...(doc[k] || []), v[union]])];
      else doc[k] = v;
    }
  };
  const q = (rows, filters) => rows.filter(r => filters.every(([f, op, v]) =>
    op === '==' ? r[f] === v : op === 'in' ? v.includes(r[f]) : true));
  const chain = (rows, filters = []) => ({
    where: (f, op, v) => chain(rows, filters.concat([[f, op, v]])),
    orderBy: () => chain(rows, filters),
    limit: () => chain(rows, filters),
    get: async () => {
      const got = q(rows, filters);
      return { empty: !got.length, size: got.length,
               docs: got.map(r => ({ id: r.id, data: () => ({ ...r }) })) };
    },
  });
  const sandbox = {
    console, crypto,
    verifyAuth: async () => 'u1',
    withLock: (_k, fn) => fn(),
    getSettings: async () => state.settings,
    // (A stand-in kept for the sandbox's shape: there is no Trade Password any more.) Only
    // '123456' is the member's Trade Password, and 'LOCK!' simulates a locked account.
    pinCheck: async (_u, pin) => pin === 'LOCK!' ? { ok: false, code: 'LOCKED', message: 'Too many wrong Trade Password attempts.' }
      : pin === '123456' ? { ok: true }
      : { ok: false, code: /^\d{6}$/.test(String(pin || '')) ? 'WRONG_PIN' : 'INVALID_PIN', message: 'Incorrect Trade Password.' },
    cleanPhone: p => String(p || '').replace(/\D/g, '') || '',
    uniqueRef: async () => 'S1',
    mobileMoneyRefPrefix: async () => 'S',
    textOf: v => typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''),
    nowStr: () => ({ date: THIS_MONTH_DATE, time: '12:00' }),
    fmtMoney: n => 'UGX ' + Number(n).toLocaleString('en-US'),
    // The route stamps the member's region onto the withdrawal document now.
    currentRegionKey: () => 'ug',
    DEFAULT_REGION_KEY: 'ug',
    logSecurityEvent: () => {},
    sendAdminPush: async () => {},
    sendWithdrawalSmsAlert: async () => {},
    logAdminAction: () => {},
    NETWORK_NAMES: new Set(['MTN Mobile Money', 'Airtel Money']),
    cryptoNetworkOf: v => '',   // (USDT payouts are tested in test-usdt-withdrawal.js)
    MAX_MONEY_AMOUNT: 100000000,
    _witRequestInFlight: new Set(),
    _userBeingDeleted: new Set(),
    FieldValue: { increment: n => ({ [inc]: n }), arrayUnion: n => ({ [union]: n }), serverTimestamp: () => 1 },
    withUserRegion: (_u, fn) => fn(),
    // The REAL window function, bound to this case's instant. Overriding
    // Date inside the sandbox was the first attempt and it did nothing: the
    // handler calls Date.now() directly, so every window case was judged
    // against the wall clock of whatever machine ran the test. The logic
    // itself is exercised as a pure function above; here only the clock is
    // pinned.
    withdrawWindowState: sett => winApi.withdrawWindowState(sett, state.now),
    db: { collection: name => {
      if (name === 'users') return { doc: () => ({
        get: async () => ({ exists: true, data: () => ({ ...state.user }) }),
        update: async p => applyInc(state.user, p),
        updateIf: async (condition, patch) => {
          if (state.user.walletBalance < condition.walletBalance.$gte || state.user.status === 'banned' ||
              (state.user.debitedWithdrawalIds || []).includes(condition.debitedWithdrawalIds.$ne)) return false;
          applyInc(state.user, patch); return true;
        },
      }) };
      if (name === 'bankAccounts') return chain(state.banks);
      if (name === 'withdrawals') return {
        ...chain(state.wits),
        doc: id => { id = id || 'w' + (++state.seq); return {
          id, get: async () => { const row = state.wits.find(w => w.id === id); return { exists: !!row, data: () => ({ ...row }) }; },
          set: async d => { state.wits.push({ id, ...d }); },
          updateIf: async (filter, patch) => { const row = state.wits.find(w => w.id === id);
            if (!row || row.status !== filter.status) return false; applyInc(row, patch); return true; },
          delete: async () => { state.wits = state.wits.filter(w => w.id !== id); } }; },
      };
      return { ...chain([]), doc: id => ({ createIfAbsent: async d => {
        if (state.failLedger) throw new Error('ledger unavailable');
        if (!state.tx.some(t => t.id === id)) state.tx.push({ id, ...d });
      } }), add: async d => { state.tx.push(d); return { id: 't1' }; } };
    } },
  };
  const fn = new Function('sandbox', `
    const { console, crypto, verifyAuth, withLock, getSettings, pinCheck, cleanPhone,
            uniqueRef, mobileMoneyRefPrefix, textOf, nowStr, fmtMoney, logSecurityEvent, sendAdminPush,
            sendWithdrawalSmsAlert, NETWORK_NAMES, cryptoNetworkOf, MAX_MONEY_AMOUNT,
            _witRequestInFlight, _userBeingDeleted, FieldValue, db,
            withdrawWindowState, currentRegionKey, DEFAULT_REGION_KEY, withUserRegion } = sandbox;
    let handler;
    const tsMillis = n => Number(n) || 0;
    const tzOffMs = () => 180 * 60000;
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
    ${fnSource('statementStamp')}
    ${fnSource('withdrawFeeFor')}
    ${fnSource('newStatementId')}
    ${fnSource('paymentAmount')}
    ${fnSource('finishWithdrawalCreation')}
    sandbox.recover = id => finishWithdrawalCreation(db.collection('withdrawals').doc(id), 'u1');
    const app = { post: (p, h) => { if (p === '/withdraw/request') handler = h; } };
    ${grab("app.post('/withdraw/request'", '// `refunded` MUST be the real')}
    return handler;
  `)(sandbox);
  state.recover = sandbox.recover;
  return fn({ body, headers: {} }, res).then(() => ({ code, replied }));
}

function fresh(extra = {}) {
  return {
    settings: { minWithdraw: 5000, withdrawFeePct: 15, withdrawMultiple: 5000,
                requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0,
                withdrawWindowEnabled: false, ...(extra.settings || {}) },
    user: { walletBalance: 100000, totalInvested: 50000, status: 'active' },
    banks: [{ id: 'b1', userId: 'u1', network: 'MTN Mobile Money', phone: '0770000001', holder: 'A B' }],
    wits: extra.wits || [], tx: [], seq: 0, now: Date.now(),
  };
}
const REQ = { amount: 10000, network: 'MTN Mobile Money', phone: '0770000001', pin: '123456' };

(async () => {
  let st = fresh();
  let r = await run(st, REQ);
  ck(r.code === 200, `a first cash-out is accepted (${r.code} ${r.replied && r.replied.message})`);
  ck(st.wits.length === 1, `and recorded (${st.wits.length})`);
  ck(st.user.walletBalance === 90000, `wallet debited once (${st.user.walletBalance})`);

  // No Trade Password and no weekend closing: a request needs no pin, and any day of the week is accepted.
  st = fresh();
  r = await run(st, { ...REQ, pin: undefined });
  ck(r.code === 200 && st.wits.length === 1, `a withdrawal needs no pin (${r.code})`);
  const realNow = Date.now;
  for (const day of ['2026-10-17T10:00:00+03:00', '2026-10-18T10:00:00+03:00']) {   // a Saturday and a Sunday
    Date.now = () => Date.parse(day);
    try { st = fresh(); r = await run(st, REQ); } finally { Date.now = realNow; }
    ck(r.code === 200, `a withdrawal on ${day.slice(0, 10)} (a weekend day) is accepted (${r.code})`);
  }
  st = fresh(); st.failLedger = true;
  r = await run(st, REQ);
  ck(r.code === 503 && r.replied.code === 'WITHDRAWAL_RECOVERY_PENDING', 'ledger outage returns a recovery notice');
  ck(st.user.walletBalance === 90000 && st.wits[0].status === 'creating', 'charged request stays non-payable during outage');
  r = await run(st, REQ);
  ck(r.code === 400 && st.user.walletBalance === 90000, 'retry cannot debit while recovery is pending');
  st.failLedger = false;
  await st.recover(st.wits[0].id);
  await st.recover(st.wits[0].id);
  ck(st.wits[0].status === 'pending' && st.tx.length === 1 && st.user.walletBalance === 90000,
     'recovery creates one ledger row without a second debit');
  st = fresh();
  r = await run(st, { ...REQ, amount: '10000garbage' });
  ck(r.code === 400 && st.user.walletBalance === 100000, 'malformed amount cannot reach the wallet');

  for (const status of ['pending', 'sending', 'processing']) {
    st = fresh({ wits: [{ id: 'w0', userId: 'u1', status, amount: 20000 }] });
    r = await run(st, REQ);
    ck(r.code === 400 && r.replied.code === 'WITHDRAW_PENDING',
       `a ${status} withdrawal blocks the next (${r.code} ${r.replied && r.replied.code})`);
    ck(/already have a withdrawal/i.test((r.replied || {}).message || ''),
       `  and says why: ${(r.replied || {}).message}`);
    ck(st.wits.length === 1 && st.user.walletBalance === 100000,
       '  nothing written, nothing debited');
  }

  console.log('\n— a finished one blocks nothing —');
  for (const status of ['processed', 'rejected', 'declined']) {
    st = fresh({ wits: [{ id: 'w0', userId: 'u1', status, amount: 20000 }] });
    r = await run(st, REQ);
    ck(r.code === 200, `a ${status} cash-out lets the next through (${r.code})`);
  }
  // Somebody ELSE's pending cash-out must not block this member.
  st = fresh({ wits: [{ id: 'w0', userId: 'u2', status: 'pending', amount: 20000 }] });
  r = await run(st, REQ);
  ck(r.code === 200, `another member's pending cash-out is irrelevant (${r.code})`);

  console.log('\n— the hours are enforced on the server, not just drawn in the app —');
  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00' } });
  st.now = eatAt(21);
  r = await run(st, REQ);
  ck(r.code === 400 && r.replied.code === 'WINDOW_CLOSED',
     `21:00 EAT is refused (${r.code} ${r.replied && r.replied.code})`);
  ck(/09:00 to 17:00/.test((r.replied || {}).message || ''),
     `  naming the hours, 24-hour: ${(r.replied || {}).message}`);
  ck(st.user.walletBalance === 100000, '  and nothing is debited');

  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00' } });
  st.now = eatAt(12);
  r = await run(st, REQ);
  ck(r.code === 200, `12:00 EAT goes through (${r.code})`);

  // His own wrap window, through the real route.
  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '18:00', withdrawOpenTo: '17:00' } });
  st.now = eatAt(2);
  r = await run(st, REQ);
  ck(r.code === 200, `02:00 EAT goes through on an 18:00-to-17:00 window (${r.code})`);
  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '18:00', withdrawOpenTo: '17:00' } });
  st.now = eatAt(17, 30);
  r = await run(st, REQ);
  ck(r.code === 400 && r.replied.code === 'WINDOW_CLOSED',
     `and 17:30, the one shut hour, is refused (${r.code})`);

  // Owner: a member marked "unrestricted by withdrawal time" is not held to the hours (everything else still applies).
  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00' } });
  st.user.withdrawAnytime = true; st.now = eatAt(21);
  r = await run(st, REQ);
  ck(r.code === 200, `an unrestricted member goes through at 21:00 EAT, outside the hours (${r.code} ${r.replied && r.replied.code})`);
  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00' } });
  st.user.withdrawAnytime = false; st.now = eatAt(21);
  r = await run(st, REQ);
  ck(r.code === 400 && r.replied.code === 'WINDOW_CLOSED', `the flag switched off is held to the hours again (${r.code})`);
  st = fresh({ settings: { withdrawWindowEnabled: true, withdrawOpenFrom: '09:00', withdrawOpenTo: '17:00' } });
  st.user.withdrawAnytime = true; st.now = eatAt(21);
  r = await run(st, { ...REQ, amount: 1000 });
  ck(r.code === 400 && r.replied.code !== 'WINDOW_CLOSED', `an unrestricted member still meets the minimum (${r.code} ${r.replied && r.replied.code})`);

  // The same mark lifts the monthly number of withdrawals.
  st = fresh({ settings: { maxWithdrawalsPerMonth: 1 }, wits: [{ id: 'w0', userId: 'u1', status: 'processed', amount: 20000, date: THIS_MONTH_DATE }] });
  st.user.withdrawAnytime = true;
  r = await run(st, REQ);
  ck(r.code === 200, `an unrestricted member is not held to the monthly number (${r.code} ${r.replied && r.replied.message})`);
  st = fresh({ settings: { maxWithdrawalsPerMonth: 1 }, wits: [{ id: 'w0', userId: 'u1', status: 'processed', amount: 20000, date: THIS_MONTH_DATE }] });
  st.user.withdrawAnytime = false;
  r = await run(st, REQ);
  ck(r.code === 400, `without the mark the same request meets the monthly number (${r.code})`);

  console.log('\n— the monthly limit counts payouts, not refunded failures —');
  st = fresh({ settings: { maxWithdrawalsPerMonth: 1 }, wits: [{ id: 'w0', userId: 'u1', status: 'declined', amount: 20000, date: THIS_MONTH_DATE }] });
  r = await run(st, REQ);
  ck(r.code === 200, `a refunded (declined) request this month does not use the allowance (${r.code} ${r.replied && r.replied.message})`);
  st = fresh({ settings: { maxWithdrawalsPerMonth: 1 }, wits: [{ id: 'w0', userId: 'u1', status: 'processed', amount: 20000, date: THIS_MONTH_DATE }] });
  r = await run(st, REQ);
  ck(r.code === 400 && /limit of 1/.test((r.replied || {}).message || ''), `a paid one this month still does (${r.code})`);

  st = fresh({ settings: { maxWithdrawalsPerMonth: 1 }, wits: [{ id: 'w0', userId: 'u1', status: 'processed', amount: 20000, date: '12/20/2025' }] });
  r = await run(st, REQ);
  ck(r.code === 200, `a paid one LAST month does not count (${r.code} ${r.replied && r.replied.message})`);
  st = fresh({ settings: { maxWithdrawalsPerMonth: 1 }, wits: [{ id: 'w0', userId: 'u1', status: 'processed', amount: 20000, date: '01/02/2026' }] });
  r = await run(st, REQ);
  ck(r.code === 400, `a paid one earlier in the same month still does (${r.code})`);
  st = fresh({ settings: { maxWithdrawalsPerMonth: 0 }, wits: [{ id: 'w0', userId: 'u1', status: 'processed', amount: 20000, date: THIS_MONTH_DATE }] });
  r = await run(st, REQ);
  ck(r.code === 200, `0 means no limit (${r.code} ${r.replied && r.replied.message})`);

  console.log('\n— the app no longer promises hours nobody keeps —');
  const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
  ck(!/Withdrawal time: 06:00:00 - 17:00:00/.test(mod),
     'the hardcoded "Withdrawal time: 06:00:00 - 17:00:00." line is gone');
  ck(!/There is no limit to the number of withdrawals/.test(mod),
     'and so is "There is no limit to the number of withdrawals"');
  ck(/Withdraw is open from \$\{win\.from\} to \$\{win\.to\}/.test(mod), 'the hours message is built from the real setting');
  ck(/One cash-out at a time/.test(mod), 'and the one-at-a-time rule is stated to the member');

  console.log('\n— admin can set it —');
  const adm = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
  ck(/id="sWitWindow"/.test(adm), 'there is a toggle');
  ck(/id="sWitFrom"[^>]*type="time"/.test(adm), 'an opening time input');
  ck(/id="sWitTo"[^>]*type="time"/.test(adm), 'a closing time input');
  ck(/withdrawOpenFrom:\$\('sWitFrom'\)\.value/.test(adm.replace(/\s+/g, '')) ||
     /withdrawOpenFrom:\$\('sWitFrom'\)\.value/.test(adm),
     'and all three are sent on save');
  const boolLine = (/const SETTINGS_BOOLEAN_FIELDS[^\n]*/.exec(src) || [''])[0];
  ck(/withdrawWindowEnabled/.test(boolLine),
     'the toggle is coerced to a real boolean server-side');
  // 400 chars, not 200: the real gap between the loop header and its refusal
  // message is 264, and the first attempt's window was too small to reach it.
  ck(/\['withdrawOpenFrom', 'withdrawOpenTo'\][\s\S]{0,700}must be a 24-hour time/.test(src),
     'and a bad time string is refused rather than quietly repaired');
  ck(/opening and closing times cannot be the same/.test(src),
     'as are two identical times, which would show hours nobody enforces');

  console.log(bad ? `\n${bad} FAILED` : '\nwithdraw rules: all cases pass');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASHED:', e); process.exit(1); });
