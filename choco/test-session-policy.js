'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { IDLE_MS, ADMIN_IDLE_MS, MAX_MS, ADMIN_MAX_MS, validSession, tokenKey, looksLikeToken, createMemberSession, checkMemberSession, revokeMemberSession, revokeAllMemberSessions } = require('./session-policy');
assert.equal(IDLE_MS, 7 * 86400000, 'a member stays signed in until 7 days without use');
assert.equal(MAX_MS, 30 * 86400000, 'and 30 days at most');
assert.equal(ADMIN_MAX_MS, 8 * 60 * 60 * 1000, 'an admin login still ends after 8 hours');
assert.equal(ADMIN_IDLE_MS, 15 * 60 * 1000, 'admin inactivity remains fifteen minutes');
// A tiny stand-in for the database: documents by id, `where('uid','==',x).get()`, set / update / updateIf.
function fakeDb(){
  const rows = new Map();
  const ref = key => ({
    id: key,
    get: async () => ({ exists: rows.has(key), data: () => rows.get(key) }),
    set: async value => { rows.set(key, Object.assign({}, value)); },
    update: async value => { Object.assign(rows.get(key), value); },
    updateIf: async (filter, value) => {
      const row = rows.get(key);
      if (!row || row.revoked !== filter.revoked || +row.expiresAt <= +filter.expiresAt.$gt || +row.lastActiveAt <= +filter.lastActiveAt.$gt) return false;
      Object.assign(row, value); return true;
    },
  });
  return { rows, collection: () => ({
    doc: ref,
    where: (field, op, value) => ({ get: async () => ({ docs: [...rows.entries()].filter(([, r]) => r[field] === value).map(([k, r]) => ({ id: k, data: () => r, ref: ref(k) })) }) }),
  }) };
}
async function serverChecks(){
  const db = fakeDb(), now = 1800000000000;
  const mk = async (uid, at = now) => (await createMemberSession(db, uid, '0770000001', 'ug', at)).token;
  // the token is random, only its hash is stored
  const token = await mk('member-a');
  assert(looksLikeToken(token));
  assert(db.rows.has(tokenKey(token)) && ![...db.rows.keys()].includes(token), 'only the SHA-256 of the token is stored');
  assert(await checkMemberSession(db, token, false, now));
  assert(await checkMemberSession(db, token, false, now + 16 * 60 * 1000), 'member remains signed in past the old limit');
  assert(await checkMemberSession(db, token, false, now + IDLE_MS - 1));
  assert.equal(+db.rows.get(tokenKey(token)).lastActiveAt, now, 'polling cannot extend idle time');
  assert.ok(!(await checkMemberSession(db, token, true, now + IDLE_MS)), 'expired session cannot be revived by a late heartbeat');
  assert.ok(!(await checkMemberSession(db, token, false, now + IDLE_MS)));
  const active = await mk('active-member'), touch = now + 45 * 60 * 1000;
  assert(await checkMemberSession(db, active, false, now));
  assert(await checkMemberSession(db, active, true, touch), 'interaction after 45 minutes renews a member session');
  assert(await checkMemberSession(db, active, false, touch + IDLE_MS - 1));
  assert.ok(!(await checkMemberSession(db, active, true, touch + IDLE_MS)), 'late activity cannot revive the renewed session');
  const login = now + IDLE_MS + 1000, fresh = await mk('fresh-member', login);
  assert(await checkMemberSession(db, fresh, true, login));
  for(let t=login+60000;t<login+MAX_MS;t+=60000) assert(await checkMemberSession(db,fresh,true,t));
  assert.ok(!(await checkMemberSession(db,fresh,true,login+MAX_MS)),'activity never extends absolute lifetime');
  const revoked = await mk('member-b'); assert(await checkMemberSession(db,revoked,false,now));
  await revokeMemberSession(db, revoked);
  assert.ok(!(await checkMemberSession(db,revoked,true,now+1000)),'logging out ends the session at once');
  // a password change ends every session of the member except the one that made it
  const d1 = await mk('member-c'), d2 = await mk('member-c');
  await revokeAllMemberSessions(db, 'member-c', tokenKey(d1));
  assert(await checkMemberSession(db,d1,false,now+1000), 'the session that changed the password stays'); assert.ok(!(await checkMemberSession(db,d2,false,now+1000)),'the other device is signed out');
  assert.ok(!(await checkMemberSession(db,'x'.repeat(43),false,now)),'a token this server never issued is refused');
  assert.ok(!(await checkMemberSession(db,'bad',false,now))); assert.ok(!(await checkMemberSession(db,'',false,now)));
  assert.equal(validSession({expiresAt:new Date(now+MAX_MS)},now),false,'sessions without activity metadata do not count as live');
  assert.equal(tokenKey(token)===tokenKey(active),false);
}
function clientChecks(panel, idleMs, MAX_MS){
  const built = process.argv.includes('--built');
  const html = fs.readFileSync(__dirname+(built?'/user/index.html':'/user-src/index.html'),'utf8');
  if (built) assert.equal(html,fs.readFileSync(__dirname+'/user/share.html','utf8'),'referral entry ships the same member policy');
  const user = html.match(/<script data-choco-idle>([\s\S]*?)<\/script>/)[1];
  const admin = fs.readFileSync(__dirname+'/admin-src/index.html','utf8').match(/<script data-choco-idle>([\s\S]*?)<\/script>/)[1];
  assert(user.includes('IDLE = 7 * 24 * 60 * 60 * 1000, MAX = 30 * 24 * 60 * 60 * 1000'));
  assert(admin.includes('IDLE = 15 * 60 * 1000'));
  let now=1800000000000, expired=0, pulses=0;
  const listeners={},store=new Map();
  const document={hidden:false,addEventListener:(name,fn)=>listeners[name]=fn};
  const window={addEventListener:(name,fn)=>listeners[name]=fn};
  const storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const context={window,document,Date:{now:()=>now},Number,JSON,Promise,setInterval:()=>1,clearInterval:()=>{},[panel === 'user' ? 'localStorage' : 'sessionStorage']:storage};
  vm.runInNewContext(panel === 'user' ? user : admin,context);
  const session=window.createChocoIdleSession('test',()=>expired++,()=>pulses++);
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
  for(let t=start+60000;t<start+MAX_MS;t+=60000){now=t;listeners.pointerdown({isTrusted:true});assert(session.check());}
  now=start+MAX_MS;assert.equal(session.check(),false);assert.equal(expired,3);
  if(panel === 'user') {
    assert(session.begin('skew',now+2000,false),'fresh Firebase login tolerates small clock skew');
    assert.equal(JSON.parse(store.get('test')).started,now,'skew never extends local maximum');
    session.clear();
    assert.equal(session.begin('large-skew',now+61000,false),false,'large clock errors still reject');
  }
  assert.equal(session.begin('legacy',0,false),false);
  store.set('test',JSON.stringify({identity:'corrupt',started:now}));assert.equal(session.begin('corrupt',now,false),false);
}
(async()=>{await serverChecks();clientChecks('user',IDLE_MS,MAX_MS);clientChecks('admin',ADMIN_IDLE_MS,ADMIN_MAX_MS);console.log('PASS: member 7-day/admin 15-minute idle limits, 30-day/8-hour maximum, activity-only renewal, refresh/hidden tabs, revocation, migration and account isolation');})().catch(e=>{console.error(e);process.exitCode=1;});
