'use strict';
// PHONE STORE additions to the shared server: daily check-in, gift codes, the Task Center, the member's withdrawal records, deleting a saved bank account, the
// admin-uploaded pictures (served one by one, cached) and the live recharge ticker.
//
// MONEY: every credit here is keyed. The key is written in the SAME single-document update as the balance (users.<keysField>), so a retry, a crash or a double tap
// can never pay twice. Locks: 'bal:<uid>' for anything that moves a wallet (the same lock the rest of the server uses).
const crypto = require('node:crypto');

const IMAGE_SLOTS = {
  // key: [label shown in the admin, hint about the shape]
  loginbg: ['Login page background', 'full screen picture; it fades into black at the bottom (about 720 x 860)'],
  registerbg: ['Register page top picture (logo)', 'black background logo picture, about 480 wide'],
  welcomebanner: ['Welcome dialog banner', 'wide 5:2 (for example 1000 x 400)'],
  toplogo: ['Home top bar logo', 'small logo, about 36 px high'],
  homecs: ['Home: Customer Service card picture', 'the whole card, wide (about 690 x 250): the phones on the left, the text sits on top of the right side'],
  tilerecharge: ['Home tile: Recharge', 'fills the whole tile, 338 x 300'],
  tilewithdraw: ['Home tile: Withdraw', 'fills the whole tile, 338 x 300 (the words sit on top of it)'],
  tiletask: ['Home tile: Task Center', 'light picture, about 338 x 300'],
  tilecheckin: ['Home tile: Check in', 'fills the whole tile, 338 x 300 (the words sit on top of it)'],
  balance1: ['Home card: My Balance picture', 'bottom of the card, about 300 x 120'],
  balance2: ['Home card: Cumulative income picture', 'bottom of the card, about 300 x 120'],
  cshero: ['Customer Service page picture', 'full width, 8:5 (for example 1000 x 625)'],
  rechargebanner: ['Recharge page banner', 'full width, about 3:1 (for example 1000 x 330)'],
  withdrawbanner: ['Withdraw page banner', 'full width, about 3:1'],
  taskbanner: ['Task Center banner', 'rounded corners, 1.8:1'],
  checkinbanner: ['Check-in page banner', 'full width, about 2.3:1'],
  redeembanner: ['Redeem Gift page banner', 'full width, 2.5:1'],
  bindpromo: ['Bind Bank Card: picture under Confirm', 'about 660 wide'],
  myproducticon: ['Product pages: "My product" picture', 'about 116 x 100'],
  myincomeicon: ['Product pages: "My income" picture', 'about 116 x 100'],
  badge: ['Round badge, top right of Product and Team pages', 'square, about 180 x 180'],
  teamshare: ['Team page: share card picture', 'top of the card, 478 x 377'],
  avatar: ['Mine page: member picture', 'square, about 128 x 128'],
  minecheckin: ['Mine page: black check-in banner icon', 'about 120 x 120'],
  minetask: ['Mine page: Task Center strip picture', 'right side, about 290 x 220'],
  paylogo: ['Payment pages: logo', 'the logo at the top of both payment pages, about 200 x 200; the background is removed automatically (the app icon if empty)'],
  payhead: ['Payment page 2: top picture', 'the dark picture behind the clock at the top of the second payment page, about 1080 x 480 (the built-in one if empty)'],
  paymtn: ['Payment page 1: MTN picture', 'the MTN card, a square logo about 120 x 120 (the built-in one if empty)'],
  payairtel: ['Payment page 1: Airtel picture', 'the Airtel card, a square logo about 120 x 120 (the built-in one if empty)'],
  rulesbanner: ['Regulation page banner', 'full width, 3:2 (for example 1080 x 720); the text is written in Settings'],
  aboutbanner: ['About us page banner', 'full width, 3:2 (for example 1080 x 720); the text is written in Settings'],
};

const TASK_DEFAULTS = [
  { id: 'inv3', type: 'invite', target: 3, reward: 1500 },
  { id: 'inv10', type: 'invite', target: 10, reward: 4000 },
  { id: 'inv30', type: 'invite', target: 30, reward: 10000 },
  { id: 'buy5', type: 'purchase', productKey: 'vip5', reward: 1500 },
  { id: 'buy6', type: 'purchase', productKey: 'vip6', reward: 3000 },
  { id: 'buy7', type: 'purchase', productKey: 'vip7', reward: 7500 },
  { id: 'buy8', type: 'purchase', productKey: 'vip8', reward: 15000 },
  { id: 'buy9', type: 'purchase', productKey: 'vip9', reward: 30000 },
  { id: 'team1', type: 'teaminvest', target: 500000, reward: 600 },
  { id: 'team2', type: 'teaminvest', target: 1500000, reward: 2500 },
  { id: 'team3', type: 'teaminvest', target: 5000000, reward: 6500 },
];
const TASK_TYPES = ['invite', 'purchase', 'teaminvest'];
function normalizeTasks(list, maxMoney) {
  if (!Array.isArray(list) || list.length > 60) return null;
  const out = [], seen = new Set();
  for (const t of list) {
    const id = String(t && t.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id) || seen.has(id)) return null;
    const type = String(t.type || '');
    if (!TASK_TYPES.includes(type)) return null;
    const reward = Number(t.reward);
    if (!Number.isInteger(reward) || reward < 1 || reward > (maxMoney || 1e9)) return null;
    const row = { id, type, reward };
    if (type === 'purchase') {
      const key = String(t.productKey || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(key)) return null;
      row.productKey = key;
    } else {
      const target = Number(t.target);
      if (!Number.isInteger(target) || target < 1 || target > (maxMoney || 1e9) * 100) return null;
      row.target = target;
    }
    seen.add(id); out.push(row);
  }
  return out;
}
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

module.exports = function mountPhoneStore(ctx) {
  const { app, db, FieldValue, verifyAuth, verifyOwner, verifyAdmin, withLock, getSettings, bustSettings, nowStr, newStatementId, fmtMoney, round2, textOf, logAdminAction, getProducts,
    getPhoneStoreImage, maxMoney, maskPhone } = ctx;
  const err = (res, code, message, extra) => res.status(code).json(Object.assign({ status: 'error', message }, extra || {}));
  const dayOf = () => nowStr().date.replace(/\//g, '-');   // the Uganda day (MM-DD-YYYY), changes at 00:00 there

  // ---- one keyed money movement (key and balance change in ONE document update) ----
  async function credit(uid, keysField, key, amount, fields, tx, keep) {
    return withLock('bal:' + uid, async () => {
      const uRef = db.collection('users').doc(uid), snap = await uRef.get();
      if (!snap.exists) return 'nouser';
      const u = snap.data();
      if (u.status === 'banned') return 'banned';
      const keys = Array.isArray(u[keysField]) ? u[keysField] : [];
      if (keys.includes(key)) return 'dup';
      const next = (keep ? keys.filter(keep) : keys).concat(key);
      const upd = Object.assign({ walletBalance: FieldValue.increment(amount), [keysField]: next }, fields || {});
      const ok = await uRef.updateIf({ [keysField]: { $ne: key }, status: { $ne: 'banned' } }, upd);
      if (!ok) return 'refused';
      if (tx) {
        const { date, time } = nowStr();
        await db.collection('transactions').doc(tx.id).createIfAbsent({ userId: uid, statementId: newStatementId(), type: tx.type, description: tx.description, amount, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
      }
      return 'ok';
    });
  }
  async function balanceOf(uid) { try { const s = await db.collection('users').doc(uid).get(); return s.exists ? round2(s.data().walletBalance) : 0; } catch (_) { return 0; } }
  async function member(req, res) {
    const uid = await verifyAuth(req);
    if (!uid) { err(res, 401, 'Please sign in again'); return null; }
    return uid;
  }

  // ---- daily check-in ----
  app.post('/checkin', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const sett = await getSettings(), reward = Math.round(Number(sett.dailyCheckin) || 0);
      if (reward <= 0) return err(res, 400, 'Check-in is not available right now.');
      const day = dayOf();
      const out = await withLock('bal:' + uid, async () => {
        const uRef = db.collection('users').doc(uid), snap = await uRef.get();
        if (!snap.exists) return [404, 'User not found'];
        const u = snap.data();
        if (u.status === 'banned') return [403, 'Account suspended. Contact customer service.'];
        if (u.registrationDone === false) return [403, 'Finish signing up first.'];
        if (u.lastCheckinDay === day) return [409, 'You have already checked in today.', { code: 'ALREADY' }];
        const ok = await uRef.updateIf({ lastCheckinDay: { $ne: day }, status: { $ne: 'banned' } }, {
          walletBalance: FieldValue.increment(reward), totalEarned: FieldValue.increment(reward), checkinDays: FieldValue.increment(1), checkinTotal: FieldValue.increment(reward),
          checkinStreak: FieldValue.increment(1), lastCheckinDay: day, lastCheckinAt: Date.now() });
        if (!ok) return [409, 'You have already checked in today.', { code: 'ALREADY' }];
        const { date, time } = nowStr();
        await db.collection('transactions').doc('checkin:' + uid + ':' + day).createIfAbsent({ userId: uid, statementId: newStatementId(), type: 'checkin', description: 'Check-in Reward', amount: reward, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
        return [200];
      });
      if (out[0] !== 200) return err(res, out[0], out[1], out[2]);
      const u = (await db.collection('users').doc(uid).get()).data() || {};
      res.json({ status: 'success', reward, checkinDays: u.checkinDays || 0, checkinTotal: round2(u.checkinTotal), walletBalance: round2(u.walletBalance), message: 'Check-in successful!' });
    } catch (e) { console.error('checkin:', e.message); err(res, 500, 'Could not check in. Please try again.'); }
  });

  // ---- the member's recharge attempts, for the Recharge Records page: order number, amount, time and where it stands ----
  app.get('/deposit/records', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const snap = await db.collection('pendingDeposits').where('userId', '==', uid).get();
      const ms = v => v && v.toMillis ? v.toMillis() : v && v.seconds ? v.seconds * 1000 : new Date(v || 0).getTime() || 0;
      const rows = snap.docs.map(d => { const x = d.data(), exp = ms(x.expiresAt), at = ms(x.createdAt);
        const state = x.status === 'matched' && !x.needsManualCredit ? 'success' : x.status === 'failed' ? 'failed' : (x.status === 'pending' && exp && Date.now() > exp + 60000) ? 'failed' : 'progress';
        return { no: String(x.ref || d.id), amount: Number(x.amount) || 0, at, state }; })
        .sort((a, b) => b.at - a.at).slice(0, 100);
      res.json({ status: 'success', records: rows });
    } catch (e) { console.error('deposit records:', e.message); err(res, 500, 'Could not load the recharge records'); }
  });

  // ---- gift codes ----
  const codeKey = c => String(c || '').trim().toLowerCase();
  app.post('/redeem', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    const raw = textOf(req.body && req.body.code).trim();
    if (!raw) return err(res, 400, 'Please enter the gift code');
    const key = codeKey(raw);
    if (!/^[a-z0-9_-]{1,40}$/.test(key)) return err(res, 404, 'The gift package does not exist');
    try {
      const out = await withLock('gift:' + key, async () => {
        const cRef = db.collection('giftCodes').doc(key), cSnap = await cRef.get();
        if (!cSnap.exists || cSnap.data().active === false) return [404, 'The gift package does not exist'];
        const c = cSnap.data(), max = Number(c.maxUses) || 0;
        // a code carries a range: every claim rolls its own amount between the minimum and the maximum (a code from before ranges has one fixed amount)
        const lo = Math.round(Number(c.minReward !== undefined ? c.minReward : c.amount) || 0), hi = Math.round(Number(c.maxReward !== undefined ? c.maxReward : c.amount) || 0);
        if (c.expiresAt && Number(c.expiresAt) < Date.now()) return [410, 'The gift code has expired'];
        if (lo <= 0 || hi < lo) return [404, 'The gift package does not exist'];
        if (max > 0 && (Number(c.used) || 0) >= max) return [409, 'The gift code has been used up'];
        const amount = lo === hi ? lo : crypto.randomInt(lo, hi + 1);
        const done = await credit(uid, 'creditedGiftKeys', 'gift:' + key, amount, {}, { id: 'gift:' + key + ':' + uid, type: 'promocode', description: 'Gift Code Reward' });
        if (done === 'dup') return [409, 'You have already redeemed this gift code'];
        if (done === 'banned') return [403, 'Account suspended. Contact customer service.'];
        if (done !== 'ok') return [500, 'Could not redeem the gift code'];
        await cRef.update({ used: FieldValue.increment(1), claimedTotal: FieldValue.increment(amount) }).catch(() => {});
        return [200, amount];
      });
      if (out[0] !== 200) return err(res, out[0], out[1]);
      res.json({ status: 'success', amount: out[1], walletBalance: await balanceOf(uid), message: `${fmtMoney(out[1])} added to your wallet` });
    } catch (e) { console.error('redeem:', e.message); err(res, 500, 'Could not redeem the gift code. Please try again.'); }
  });
  app.get('/admin/giftcodes', async (req, res) => {
    if (!verifyAdmin(req)) return err(res, 401, 'Unauthorized');
    const snap = await db.collection('giftCodes').get();
    const rows = snap.docs.map(d => { const c = d.data(); return { id: d.id, code: c.code || d.id, minReward: c.minReward !== undefined ? c.minReward : c.amount, maxReward: c.maxReward !== undefined ? c.maxReward : c.amount, amount: c.amount, maxUses: c.maxUses || 0, used: c.used || 0, totalClaimed: c.claimedTotal !== undefined ? c.claimedTotal : (c.minReward === undefined ? (Number(c.amount) || 0) * (c.used || 0) : 0), active: c.active !== false, expiresAt: c.expiresAt || null, createdAt: c.createdAt || 0 }; });
    rows.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
    res.json({ status: 'success', codes: rows });
  });
  app.post('/admin/giftcodes/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const b = req.body || {}, code = String(b.code || '').trim();
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) return err(res, 400, 'The code must be 3 to 40 letters or numbers.');
    const amount = Number(b.amount), maxUses = Number(b.maxUses || 0);
    if (!Number.isInteger(amount) || amount < 1 || amount > (maxMoney || 1e9)) return err(res, 400, 'The amount must be a whole number above 0.');
    if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1e7) return err(res, 400, 'Uses must be a whole number (0 = no limit).');
    const doc = { code, amount, maxUses, active: b.active !== false, expiresAt: b.expiresAt ? Number(b.expiresAt) : null };
    await db.collection('giftCodes').doc(codeKey(code)).set(doc, { merge: true });
    logAdminAction(req, 'giftcode_saved', { code, amount, maxUses });
    res.json({ status: 'success' });
  });
  // Makes gift codes by itself: 12 characters, small letters and numbers (at least 3 of each), never one that already exists.
  const GIFT_CHARS = 'abcdefghijklmnopqrstuvwxyz', GIFT_DIGITS = '0123456789';
  const makeGiftCode = () => {
    for (;;) {
      let s = ''; for (let i = 0; i < 12; i++) s += (GIFT_CHARS + GIFT_DIGITS)[crypto.randomInt(36)];
      if ((s.match(/[0-9]/g) || []).length >= 3 && (s.match(/[a-z]/g) || []).length >= 3) return s;
    }
  };
  app.post('/admin/giftcodes/generate', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const b = req.body || {}, blank = v => v === undefined || v === null || v === '';
    const count = Number(blank(b.count) ? 1 : b.count), minReward = Number(b.minReward), maxReward = Number(b.maxReward);
    const maxUses = blank(b.maxUses) ? 0 : Number(b.maxUses), seconds = blank(b.durationSeconds) ? 0 : Number(b.durationSeconds);
    if (!Number.isInteger(count) || count < 1 || count > 200) return err(res, 400, 'How many codes: a whole number from 1 to 200.');
    if (!Number.isInteger(minReward) || minReward < 1 || minReward > (maxMoney || 1e9)) return err(res, 400, 'Enter a minimum reward (a whole number above 0).');
    if (!Number.isInteger(maxReward) || maxReward < minReward || maxReward > (maxMoney || 1e9)) return err(res, 400, 'The maximum reward must be a whole number, at least the minimum.');
    if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1e7) return err(res, 400, 'Max uses must be a whole number (empty or 0 = no limit).');
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3153600000) return err(res, 400, 'Expires after: a whole number of seconds (empty = never).');
    const made = [], expiresAt = seconds ? Date.now() + seconds * 1000 : null;
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const code = makeGiftCode();
        const ok = await withLock('gift:' + code, async () => { const ref = db.collection('giftCodes').doc(code); if ((await ref.get()).exists) return false; await ref.set({ code, minReward, maxReward, amount: minReward, maxUses, used: 0, claimedTotal: 0, active: true, expiresAt, createdAt: Date.now() }); return true; });
        if (ok) { made.push(code); break; }
      }
    }
    logAdminAction(req, 'giftcode_generated', { count: made.length, minReward, maxReward, maxUses, seconds });
    res.json({ status: 'success', codes: made, minReward, maxReward });
  });
  app.post('/admin/giftcodes/deactivate', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const key = codeKey(req.body && req.body.code); if (!key) return err(res, 400, 'Which code?');
    await db.collection('giftCodes').doc(key).set({ active: false }, { merge: true });
    logAdminAction(req, 'giftcode_deactivated', { code: key });
    res.json({ status: 'success' });
  });
  app.post('/admin/giftcodes/delete', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    await db.collection('giftCodes').doc(codeKey(req.body && req.body.code)).delete().catch(() => {});
    res.json({ status: 'success' });
  });

  // ---- Task Center ----
  async function progressOf(uid, sett, tasks) {
    const need = { invite: tasks.some(t => t.type === 'invite'), team: tasks.some(t => t.type === 'teaminvest'), owned: tasks.some(t => t.type === 'purchase') };
    const res = { investors: 0, teamInvest: 0, owned: new Set() };
    if (need.invite || need.team) {
      const l1 = (await db.collection('users').where('referredBy', '==', uid).get()).docs;
      res.investors = l1.filter(d => (Number(d.data().totalInvested) || 0) > 0).length;
      if (need.team) {
        let sum = l1.reduce((n, d) => n + (Number(d.data().totalInvested) || 0), 0), ids = l1.map(d => d.id);
        for (let lv = 2; lv <= 3 && ids.length; lv++) {
          const next = [];
          for (const part of chunk(ids, 100)) for (const d of (await db.collection('users').where('referredBy', 'in', part).get()).docs) { next.push(d.id); sum += Number(d.data().totalInvested) || 0; }
          ids = next;
        }
        res.teamInvest = sum;
      }
    }
    if (need.owned) for (const d of (await db.collection('investments').where('userId', '==', uid).get()).docs) if (d.data().granted !== true) res.owned.add(d.data().tierKey);
    return res;
  }
  const tasksOf = sett => normalizeTasks(sett && sett.phoneTasks, maxMoney) || TASK_DEFAULTS;
  const taskKey = (t, day) => t.type === 'teaminvest' ? `s:${t.id}:${day}` : `t:${t.id}`;
  app.get('/tasks', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const sett = await getSettings(), tasks = tasksOf(sett), day = dayOf();
      const [prog, uSnap, products] = await Promise.all([progressOf(uid, sett, tasks), db.collection('users').doc(uid).get(), getProducts()]);
      const u = uSnap.exists ? uSnap.data() : {}, keys = new Set(Array.isArray(u.taskKeys) ? u.taskKeys : []);
      const names = new Map((products || []).map(p => [p.key, p.name]));
      const rows = tasks.map(t => {
        const current = t.type === 'invite' ? prog.investors : t.type === 'teaminvest' ? prog.teamInvest : (prog.owned.has(t.productKey) ? 1 : 0);
        const target = t.type === 'purchase' ? 1 : t.target;
        const reached = current >= target, claimed = keys.has(taskKey(t, day));
        return { id: t.id, type: t.type, reward: t.reward, target: t.type === 'purchase' ? undefined : t.target, current: t.type === 'purchase' ? undefined : current, product: t.type === 'purchase' ? (names.get(t.productKey) || t.productKey) : undefined,
          percent: t.type === 'teaminvest' ? Math.min(100, Math.floor(100 * current / target)) : undefined, state: claimed ? 'claimed' : reached ? 'claim' : 'progress' };
      });
      res.set('Cache-Control', 'no-store');
      res.json({ status: 'success', tasks: rows, cumulative: round2(u.taskRewardTotal) });
    } catch (e) { console.error('tasks:', e.message); err(res, 500, 'Could not load the tasks'); }
  });
  app.post('/tasks/claim', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const sett = await getSettings(), tasks = tasksOf(sett), t = tasks.find(x => x.id === String((req.body || {}).id || ''));
      if (!t) return err(res, 404, 'This task does not exist.');
      const prog = await progressOf(uid, sett, [t]), day = dayOf();
      const current = t.type === 'invite' ? prog.investors : t.type === 'teaminvest' ? prog.teamInvest : (prog.owned.has(t.productKey) ? 1 : 0);
      if (current < (t.type === 'purchase' ? 1 : t.target)) return err(res, 400, 'This task is not finished yet.', { code: 'NOT_DONE' });
      const key = taskKey(t, day);
      // salary keys only need to live a few days (one key per task per day); one-time keys stay for ever
      const ymd = x => { const q = String(x || '').split('-'); return q.length === 3 ? q[2] + q[0] + q[1] : ''; };
      const minYmd = (() => { const d = new Date(Date.now() + 3 * 3600 * 1000 - 5 * 86400000); return String(d.getUTCFullYear()) + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0'); })();
      const keepRecent = k => !String(k).startsWith('s:') || ymd(String(k).split(':')[2]) >= minYmd;
      const done = await credit(uid, 'taskKeys', key, t.reward, { totalEarned: FieldValue.increment(t.reward), taskRewardTotal: FieldValue.increment(t.reward) },
        { id: 'task:' + key + ':' + uid, type: t.type === 'teaminvest' ? 'task_salary' : 'task_reward', description: t.type === 'teaminvest' ? 'Daily Salary' : 'Task Reward' }, keepRecent);
      if (done === 'dup') return err(res, 409, 'You already claimed this reward.', { code: 'CLAIMED' });
      if (done === 'banned') return err(res, 403, 'Account suspended. Contact customer service.');
      if (done !== 'ok') return err(res, 500, 'Could not claim the reward');
      res.json({ status: 'success', reward: t.reward, walletBalance: await balanceOf(uid), message: `${fmtMoney(t.reward)} added to your wallet` });
    } catch (e) { console.error('task claim:', e.message); err(res, 500, 'Could not claim the reward. Please try again.'); }
  });
  app.get('/admin/tasks', async (req, res) => {
    if (!verifyAdmin(req)) return err(res, 401, 'Unauthorized');
    const sett = await getSettings();
    res.json({ status: 'success', tasks: tasksOf(sett) });
  });
  app.post('/admin/tasks/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const tasks = normalizeTasks(req.body && req.body.tasks, maxMoney);
    if (!tasks) return err(res, 400, 'Every task needs a different short id, a type (invite, purchase or team invest), a whole-number reward, and a target (or a product for a purchase task).');
    await db.collection('settings').doc('main').set({ phoneTasks: tasks }, { merge: true });
    bustSettings();
    logAdminAction(req, 'tasks_saved', { count: tasks.length });
    res.json({ status: 'success', tasks });
  });

  // ---- the bank list the owner offers (Admin > Banks); paid by hand ----
  app.get('/admin/banks', async (req, res) => {
    if (!verifyAdmin(req)) return err(res, 401, 'Unauthorized');
    const sett = await getSettings();
    res.json({ status: 'success', banks: Array.isArray(sett.bankList) ? sett.bankList : [] });
  });
  app.post('/admin/banks/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const list = Array.isArray(req.body && req.body.banks) ? req.body.banks : null;
    if (!list || list.length > 60) return err(res, 400, 'Send a list of up to 60 bank names.');
    const banks = [];
    for (const b of list) {
      const name = textOf(b).replace(/\s+/g, ' ').trim();
      if (!name) continue;
      if (name.length > 40 || /[<>"]/.test(name)) return err(res, 400, 'A bank name is at most 40 characters, without < > or quotes.');
      if (!banks.includes(name)) banks.push(name);
    }
    await db.collection('settings').doc('main').set({ bankList: banks }, { merge: true });
    bustSettings();
    logAdminAction(req, 'banks_saved', { count: banks.length });
    res.json({ status: 'success', banks });
  });

  // ---- the member's own withdrawal records ----
  app.get('/withdraw/list', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const snap = await db.collection('withdrawals').where('userId', '==', uid).orderBy('createdAt', 'desc').limit(200).get();
      const rows = snap.docs.map(d => { const w = d.data(), s = String(w.status || '');
        return { id: d.id, ref: w.ref || d.id, amount: Number(w.amount) || 0, received: Number(w.net) || 0, date: w.date || '', time: w.time || '',
          status: s === 'processed' ? 'Successful' : (s === 'declined' || s === 'rejected' || s === 'failed') ? 'Failed' : 'Processing' }; });
      res.set('Cache-Control', 'no-store');
      res.json({ status: 'success', withdrawals: rows });
    } catch (e) { err(res, 500, 'Could not load your withdrawals'); }
  });

  // ---- delete a saved bank account ----
  app.post('/bank/delete', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const id = String((req.body || {}).id || '');
      const ref = db.collection('bankAccounts').doc(id), snap = await ref.get();
      if (!snap.exists || snap.data().userId !== uid) return err(res, 404, 'This bank account does not exist.');
      await ref.delete();
      res.json({ status: 'success' });
    } catch (e) { err(res, 500, 'Could not delete the bank account'); }
  });

  // ---- the pictures the owner uploads: versions, then each picture as its own cacheable file ----
  const hashes = new Map();
  async function versions() {
    const out = {};
    for (const slot of Object.keys(IMAGE_SLOTS)) {
      const img = await getPhoneStoreImage(slot);
      if (!img) { out[slot] = null; hashes.delete(slot); continue; }
      let h = hashes.get(slot);
      if (!h || h.len !== img.length || h.head !== img.slice(0, 64) || h.tail !== img.slice(-64)) { h = { len: img.length, head: img.slice(0, 64), tail: img.slice(-64), v: crypto.createHash('sha1').update(img).digest('hex').slice(0, 10) }; hashes.set(slot, h); }
      out[slot] = h.v;
    }
    return out;
  }
  app.get('/public/ps-images', async (req, res) => {
    try { res.set('Cache-Control', 'no-cache'); res.json({ status: 'success', v: await versions() }); } catch (e) { err(res, 500, 'Could not load the pictures'); }
  });
  app.get('/public/ps-img/:slot', async (req, res) => {
    try {
      const slot = String(req.params.slot || '');
      if (!IMAGE_SLOTS[slot]) return res.status(404).end();
      const img = await getPhoneStoreImage(slot), m = img && /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/.exec(img);
      if (!m) return res.status(404).end();
      const buf = Buffer.from(m[2], 'base64');
      const tag = '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"';
      if (req.headers['if-none-match'] === tag) return res.status(304).end();
      res.set({ 'Content-Type': m[1], 'ETag': tag, 'Cache-Control': req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache', 'Cross-Origin-Resource-Policy': 'cross-origin' });
      res.end(buf);
    } catch (e) { res.status(500).end(); }
  });
  app.get('/admin/ps-slots', async (req, res) => {
    if (!verifyAdmin(req)) return err(res, 401, 'Unauthorized');
    res.json({ status: 'success', slots: Object.entries(IMAGE_SLOTS).map(([key, v]) => ({ key, label: v[0], hint: v[1] })), v: await versions() });
  });

  // ---- the Home ticker: "******2024 Recharge 5,000" ----
  // Real recharges (the phone masked) first, then a generated feed so the bar is never empty: the same list for every member, a new one every 30 seconds, drawn from the
  // minimum recharge (amounts are small multiples of it) and Ugandan mobile prefixes. The owner can switch the generated part off (Admin > Settings).
  let ticker = { at: 0, items: [], sig: '' };
  // Masked like the rest of the app: stars and the last four figures ("******2024").
  const maskTick = p => { const d = String(p || '').replace(/\D/g, ''); return '******' + d.slice(-4).padStart(4, '0'); };
  // The generated part: amounts come from the real product prices (most of them), the usual recharge steps and a few in-between round figures, never the same figure twice in a row,
  // and four-figure endings that are never repeated inside one feed.
  function generated(minDep, n, prices) {
    let seed = Math.floor(Date.now() / 30000) >>> 0;
    const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const base = Math.max(1000, Math.round(Number(minDep) || 10000));
    const prods = Array.from(new Set((prices || []).map(Number).filter(v => v >= base))).sort((a, b) => a - b);
    const steps = [1, 2, 3, 5, 10, 20].map(m => base * m), top = Math.max(base * 2, ...(prods.length ? prods : [base * 10]));
    const between = () => { const unit = Math.max(1000, Math.round(base / 2 / 1000) * 1000); return Math.max(base, Math.round((base + rnd() * (top - base)) / unit) * unit); };
    const pick = () => { const r = rnd(); return r < 0.55 && prods.length ? prods[Math.floor(rnd() * prods.length)] : r < 0.8 ? steps[Math.floor(rnd() * steps.length)] : between(); };
    const out = [], ends = new Set(); let last = 0;
    for (let i = 0; i < n; i++) {
      let amount = pick(), guard = 0; while (amount === last && guard++ < 8) amount = pick(); last = amount;
      let e; do { e = String(Math.floor(rnd() * 10000)).padStart(4, '0'); } while ((ends.has(e) || /^(\d)\1{3}$/.test(e)) && ends.size < 9000); ends.add(e);
      out.push({ phone: '******' + e, amount, generated: true });
    }
    return out;
  }
  app.get('/public/ticker', async (req, res) => {
    try {
      const sett = await getSettings();
      if (Date.now() - ticker.at > 20000) {
        const items = [];
        try {
          const snap = await db.collection('transactions').where('type', '==', 'deposit').where('status', '==', 'success').orderBy('createdAt', 'desc').limit(30).get();
          for (const d of snap.docs) {
            const t = d.data(), amount = Number(t.amount) || 0; if (amount <= 0) continue;
            const u = await db.collection('users').doc(t.userId).get(); if (!u.exists) continue;
            items.push({ phone: maskTick(u.data().phone), amount });
            if (items.length >= 10) break;
          }
        } catch (_) {}
        ticker = { at: Date.now(), items };
      }
      let items = ticker.items.slice();
      if (sett.tickerGenerated !== false) { let prices = []; try { prices = (await getProducts()).filter(p => p.category !== 'wage' && Number(p.price) > 0).map(p => Number(p.price)); } catch (_) {} items = items.concat(generated(sett.minDeposit, Math.max(30, 40 - items.length), prices)); }
      res.set('Cache-Control', 'no-cache');
      res.json({ status: 'success', items });
    } catch (e) { res.json({ status: 'success', items: [] }); }
  });

  return { IMAGE_SLOTS, TASK_DEFAULTS, normalizeTasks };
};
module.exports.IMAGE_SLOTS = IMAGE_SLOTS;
module.exports.TASK_DEFAULTS = TASK_DEFAULTS;
module.exports.normalizeTasks = normalizeTasks;
