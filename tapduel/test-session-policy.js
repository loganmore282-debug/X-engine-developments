'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { lastReset, nextReset, RESET_GRACE_MS, setBusyCheck, IDLE_MS, ADMIN_IDLE_MS, MAX_MS, MEMBER_MAX_MS, createMemberSession, checkMemberSession, revokeMemberSession, revokeAllMemberSessions, tokenKey, validSession } = require('./session-policy');
assert.equal(IDLE_MS, 4 * 60 * 60 * 1000, 'member inactivity limit is exactly four hours');
assert.equal(ADMIN_IDLE_MS, 2 * 60 * 60 * 1000, 'admin inactivity is two hours');
assert.equal(MAX_MS, 8 * 60 * 60 * 1000, 'admin absolute lifetime remains eight hours');
assert.equal(MEMBER_MAX_MS, 12 * 60 * 60 * 1000, 'a member login can never last longer than twelve hours: it ends at the next reset (noon or midnight)');
function fakeDb(){
  const rows = new Map();
  const mk = key => ({ id: key, data: () => rows.get(key), ref: { update: async v => { Object.assign(rows.get(key), v); } } });
  return { rows, collection: () => ({
    doc: key => ({
      get: async () => ({ exists: rows.has(key), data: () => rows.get(key) }),
      set: async value => { rows.set(key, value); },
      update: async v => { if (!rows.has(key)) throw new Error('NOT_FOUND'); Object.assign(rows.get(key), v); },
      updateIf: async (filter, value) => {
        const row = rows.get(key);
        if (!row || row.revoked || +row.expiresAt <= +filter.expiresAt.$gt || +row.lastActiveAt <= +filter.lastActiveAt.$gt) return false;
        Object.assign(row, value); return true;
      }
    }),
    where: (f, o, v) => ({ get: async () => ({ docs: [...rows].filter(([, r]) => r[f] === v).map(([k]) => mk(k)) }) }),
  }) };
}
async function serverChecks(){
  const now = Date.UTC(2027, 0, 15, 9, 0, 1);   // 12:00:01 in Kampala (UTC+3): a second after a reset
  let db = fakeDb();
  const { token, authTime, expiresAt } = await createMemberSession(db, 'member-a', '0770000001', now);
  assert(token.length >= 40, 'tokens are long random strings');
  assert.equal(expiresAt, nextReset(now)); assert.equal(expiresAt, Date.UTC(2027, 0, 15, 21, 0, 0), 'a login after noon ends at midnight Kampala time'); assert.equal(authTime, Math.floor(now / 1000));
  assert(!db.rows.has(token) && db.rows.has(tokenKey(token)), 'only a hash of the token is stored, never the token');
  assert.equal(JSON.stringify([...db.rows.values()]).includes(token), false, 'the token appears nowhere in the stored record');
  const ok = await checkMemberSession(db, token, false, now);
  assert.deepEqual([ok.uid, ok.phone, ok.auth_time], ['member-a', '0770000001', Math.floor(now / 1000)]);
  assert(await checkMemberSession(db, token, false, now + 16 * 60 * 1000), 'member remains signed in past the old 15-minute limit');
  assert(await checkMemberSession(db, token, false, now + IDLE_MS - 1));
  assert.equal(+db.rows.get(tokenKey(token)).lastActiveAt, now, 'polling cannot extend idle time');
  assert.equal(await checkMemberSession(db, token, true, now + IDLE_MS), null, 'expired session cannot be revived by a late heartbeat');
  assert.equal(await checkMemberSession(db, token, false, now + IDLE_MS), null);
  // activity renews the idle window, never the absolute lifetime
  db = fakeDb(); const a = await createMemberSession(db, 'active-member', '0770000002', now), touch = now + 45 * 60 * 1000;
  assert(await checkMemberSession(db, a.token, true, touch), 'interaction after 45 minutes renews a member session');
  for (let t = touch; t + 3 * 3600000 < nextReset(now); ) { t += 3 * 3600000; assert(await checkMemberSession(db, a.token, true, t), 'activity every three hours keeps it'); }
  assert(await checkMemberSession(db, a.token, false, nextReset(now) - 1), 'still signed in one millisecond before the reset');
  assert.equal(await checkMemberSession(db, a.token, true, nextReset(now)), null, 'late activity cannot revive an ended session');
  db = fakeDb(); const b = await createMemberSession(db, 'long', '0770000003', now);
  for (let t = now + 60000; t < nextReset(now); t += 60000) assert(await checkMemberSession(db, b.token, true, t));
  assert.equal(await checkMemberSession(db, b.token, true, nextReset(now)), null, 'activity never extends a login past the midnight reset');
  // revocation
  db = fakeDb(); const r = await createMemberSession(db, 'member-b', '0770000004', now), r2 = await createMemberSession(db, 'member-b', '0770000004', now), other = await createMemberSession(db, 'member-c', '0770000005', now);
  await revokeMemberSession(db, r.token);
  assert.equal(await checkMemberSession(db, r.token, true, now + 1000), null, 'a logged-out token stops working at once');
  assert(await checkMemberSession(db, r2.token, false, now + 1000), 'only that session ended');
  await revokeAllMemberSessions(db, 'member-b', tokenKey(r2.token));
  assert(await checkMemberSession(db, r2.token, false, now + 2000), 'the session that made a password change is kept');
  await revokeAllMemberSessions(db, 'member-b');
  assert.equal(await checkMemberSession(db, r2.token, false, now + 3000), null, 'revoke-all ends every session of the member');
  assert(await checkMemberSession(db, other.token, false, now + 3000), 'another member is never affected');
  // junk
  for (const bad of ['', null, undefined, 'short', 'x'.repeat(300), {}, 42, 'a'.repeat(43)])
    assert.equal(await checkMemberSession(db, bad, false, now), null, 'unknown or malformed token is refused: ' + String(bad).slice(0, 10));
  assert.equal(validSession({expiresAt:new Date(now+MAX_MS)},now),false,'old admin sessions without activity metadata expire');
  // ---- the 12:00 / 00:00 resets (Kampala time) ----
  { const at = (h, m, sec) => Date.UTC(2027, 0, 15, h - 3, m, sec || 0);   // wall-clock Kampala time on 15 Jan 2027
    assert.equal(lastReset(at(11, 59, 59)), at(0, 0), 'before noon the last reset was midnight'); assert.equal(nextReset(at(11, 59, 59)), at(12, 0));
    assert.equal(lastReset(at(12, 0, 0)), at(12, 0), 'at exactly noon the reset has just happened'); assert.equal(nextReset(at(12, 0, 0)), at(24, 0));
    assert.equal(lastReset(at(23, 59, 59)), at(12, 0)); assert.equal(nextReset(at(0, 0, 0)), at(12, 0));
    // a login made at 06:00 lasts until noon, and not a second more, however active the member is
    db = fakeDb(); const m = await createMemberSession(db, 'morning', '0770000010', at(6, 0)); assert.equal(m.expiresAt, at(12, 0), 'a morning login ends at noon');
    assert(await checkMemberSession(db, m.token, true, at(9, 30)), 'active at 09:30'); assert(await checkMemberSession(db, m.token, true, at(11, 59, 59)), 'still signed in one second before noon');
    assert.equal(await checkMemberSession(db, m.token, true, at(12, 0, 0)), null, 'at 12:00 the login has ended');
    assert.equal(await checkMemberSession(db, m.token, false, at(12, 0, 1)), null, 'and stays ended');
    // a login made at 11:59:30 ends thirty seconds later; one at 12:01 lasts until midnight
    db = fakeDb(); const e = await createMemberSession(db, 'edge', '0770000011', at(11, 59, 30)); assert.equal(await checkMemberSession(db, e.token, false, at(12, 0, 1)), null, 'an 11:59:30 login is over at noon');
    const n = await createMemberSession(db, 'noon', '0770000012', at(12, 1)); for (const h of [15, 18, 21]) assert(await checkMemberSession(db, n.token, true, at(h, 0)), 'active at ' + h + ':00'); assert(await checkMemberSession(db, n.token, true, at(23, 59, 59)), 'a 12:01 login lasts until midnight'); assert.equal(await checkMemberSession(db, n.token, true, at(24, 0, 0)), null, 'and ends at 00:00');
    // a login that was made BEFORE this rule existed (it has a long expiry of its own) is still ended by the reset
    db = fakeDb(); const old = await createMemberSession(db, 'old', '0770000013', at(10, 0)); db.rows.get(tokenKey(old.token)).expiresAt = new Date(at(14, 0));
    assert.equal(await checkMemberSession(db, old.token, false, at(12, 30)), null, 'an older login with a later expiry is still ended at noon');
    // idle time still ends a login on its own (four hours without a tap)
    db = fakeDb(); const idle = await createMemberSession(db, 'idle', '0770000014', at(12, 1)); assert.equal(await checkMemberSession(db, idle.token, false, at(12, 1) + IDLE_MS), null, 'four idle hours still end a login');
    // a duel in progress carries the login past the reset, a few minutes at a time, and lets go when it is over
    db = fakeDb(); const d = await createMemberSession(db, 'duelist', '0770000015', at(11, 0)); let busy = true; setBusyCheck(async uid => busy && uid === 'duelist');
    assert(await checkMemberSession(db, d.token, false, at(12, 0, 5)), 'a member in a duel stays signed in past noon');
    assert(await checkMemberSession(db, d.token, false, at(12, 0, 5) + RESET_GRACE_MS - 1000), 'the carry-on lasts a few minutes');
    assert(await checkMemberSession(db, d.token, false, at(12, 0, 5) + RESET_GRACE_MS + 5000), 'and is renewed while the duel goes on'); busy = false;
    assert.equal(await checkMemberSession(db, d.token, false, at(12, 0, 5) + 3 * RESET_GRACE_MS), null, 'once the duel is over the reset applies');
    db = fakeDb(); const other = await createMemberSession(db, 'not-in-a-duel', '0770000016', at(11, 0)); setBusyCheck(async uid => uid === 'duelist'); assert.equal(await checkMemberSession(db, other.token, false, at(12, 0, 5)), null, 'a member who is not in a duel is signed out at noon');
    setBusyCheck(null); }
}
function clientChecks(panel, idleMs, maxMs){
  const built = process.argv.includes('--built');
  const html = fs.readFileSync(__dirname+(built?'/user/index.html':'/user-src/index.html'),'utf8');
  if (built) assert.equal(html,fs.readFileSync(__dirname+'/user/share.html','utf8'),'referral entry ships the same member policy');
  const user = html.match(/<script data-tapduel-idle>([\s\S]*?)<\/script>/)[1];
  const admin = fs.readFileSync(__dirname+'/admin-src/index.html','utf8').match(/<script data-tapduel-idle>([\s\S]*?)<\/script>/)[1];
  assert(user.includes('IDLE = 4 * 60 * 60 * 1000, MAX = 4 * 60 * 60 * 1000'));
  assert(admin.includes('IDLE = 2 * 60 * 60 * 1000'));
  let now=1800000000000, expired=0, pulses=0;
  const listeners={},store=new Map();
  const document={hidden:false,addEventListener:(name,fn)=>listeners[name]=fn};
  const window={addEventListener:(name,fn)=>listeners[name]=fn};
  const context={window,document,Date:{now:()=>now},Number,JSON,Promise,setInterval:()=>1,clearInterval:()=>{},sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}};
  vm.runInNewContext(panel === 'user' ? user : admin,context);
  const session=window.createPhoneStoreIdleSession('test',()=>expired++,()=>pulses++);
  assert(session.begin('alice',now,true));assert.equal(pulses,1);
  now+=idleMs-1;assert(session.check());assert.equal(pulses,1,'timer checks do not create activity');
  now++;listeners.pointerdown({isTrusted:true});assert.equal(expired,1,'first tap after sleeping cannot revive the session');
  assert.equal(session.check(),false);
  assert(session.begin('alice-new',now,true));
  now+=60000;document.hidden=true;listeners.keydown({isTrusted:true});document.hidden=false;
  const last=JSON.parse(store.get('test')).last;assert.equal(last,now-60000);
  listeners.keydown({isTrusted:false});assert.equal(JSON.parse(store.get('test')).last,last);
  listeners.keydown({isTrusted:true});assert.equal(JSON.parse(store.get('test')).last,now);
  // A reload keeps the previous last interaction, not the reload time.
  now+=60000;assert(session.begin('alice-new',now-120000,false));assert.equal(JSON.parse(store.get('test')).last,last+60000);
  now+=idleMs;listeners.visibilitychange();assert.equal(expired,2);
  const start=now;assert(session.begin('bob',start,true));
  for(let t=start+60000;t<start+maxMs;t+=60000){now=t;listeners.pointerdown({isTrusted:true});assert(session.check());}
  now=start+maxMs;assert.equal(session.check(),false);assert.equal(expired,3);
  if(panel === 'user') {
    assert(session.begin('skew',now+2000,false),'fresh Firebase login tolerates small clock skew');
    assert.equal(JSON.parse(store.get('test')).started,now,'skew never extends local maximum');
    session.clear();
    assert.equal(session.begin('large-skew',now+61000,false),false,'large clock errors still reject');
  }
  assert.equal(session.begin('legacy',0,false),false);
  store.set('test',JSON.stringify({identity:'corrupt',started:now}));assert.equal(session.begin('corrupt',now,false),false);
}
(async()=>{await serverChecks();clientChecks('user',4*60*60*1000,4*60*60*1000);clientChecks('admin',2*60*60*1000,8*60*60*1000);console.log('PASS: member 4-hour idle and maximum / admin 15-minute idle, 8-hour maximum, activity-only renewal, refresh/hidden tabs, revocation, migration and account isolation');})().catch(e=>{console.error(e);process.exitCode=1;});
// ── remembered sessions (speed): one read serves many requests, but revocation and expiry still bite at once ──
(async () => {
  const rows = new Map(); let reads = 0;
  const db = { collection: () => ({ doc: id => ({
    get: async () => { reads++; return { exists: rows.has(id), data: () => rows.get(id) }; },
    set: async d => { rows.set(id, d); }, update: async d => { rows.set(id, Object.assign({}, rows.get(id), d)); },
    updateIf: async (_c, d) => { rows.set(id, Object.assign({}, rows.get(id), d)); return true; } }),
    where: () => ({ get: async () => ({ docs: [...rows].map(([id, d]) => ({ id, data: () => d, ref: { update: async x => rows.set(id, Object.assign({}, rows.get(id), x)) } })) }) }) }) };
  const sp = require('./session-policy');
  const a = await sp.createMemberSession(db, 'speed-member', '0770000009');
  reads = 0;
  for (let i = 0; i < 20; i++) assert(await sp.checkMemberSession(db, a.token), 'recognised');
  assert.equal(reads, 1, '20 requests with one session cost ONE database read');
  await sp.revokeMemberSession(db, a.token);
  assert.equal(await sp.checkMemberSession(db, a.token), null, 'a revoked session stops working at once, not after the cache');
  const b = await sp.createMemberSession(db, 'speed-member', '0770000009');
  assert(await sp.checkMemberSession(db, b.token));
  await sp.revokeAllMemberSessions(db, 'speed-member');
  assert.equal(await sp.checkMemberSession(db, b.token), null, 'ending all sessions of a member also clears the remembered copies');
  console.log('PASS: remembered sessions read the database once and still end at once when revoked');
})().catch(e => { console.error(e); process.exitCode = 1; });
