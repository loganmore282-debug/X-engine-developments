'use strict';
// Tap Duel: the member's own records (deposit records, withdrawal records) and removing a saved payout number.
// Everything else the Phone Store version of this file did (check-in, gift codes, Task Center, bank list, pictures, ticker) is gone with those features.
module.exports = function mountTapDuelRecords(ctx) {
  const { app, db, verifyAuth } = ctx;
  const err = (res, code, message, extra) => res.status(code).json(Object.assign({ status: 'error', message }, extra || {}));
  async function member(req, res) {
    const uid = await verifyAuth(req);
    if (!uid) { err(res, 401, 'Please sign in again'); return null; }
    return uid;
  }

  // ---- the member's deposit records ----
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
    } catch (e) { console.error('deposit records:', e.message); err(res, 500, 'Could not load the deposit records'); }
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

  // ---- remove a saved mobile money number ----
  app.post('/bank/delete', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const id = String((req.body || {}).id || '');
      const ref = db.collection('bankAccounts').doc(id), snap = await ref.get();
      if (!snap.exists || snap.data().userId !== uid) return err(res, 404, 'This number does not exist.');
      await ref.delete();
      res.json({ status: 'success' });
    } catch (e) { err(res, 500, 'Could not remove the number'); }
  });

  // ---- the member's profile photo (a small square JPEG the app makes on the phone; empty text removes it) ----
  app.post('/profile/photo', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      const photo = String((req.body || {}).photo == null ? '' : (req.body || {}).photo);
      if (photo !== '' && (photo.length > 40000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))) return err(res, 400, 'Please choose a smaller picture.');
      await db.collection('users').doc(uid).update({ photo });
      res.json({ status: 'success', photo });
    } catch (e) { err(res, 500, 'Could not save the picture'); }
  });

  // ---- the ranks: players by their points (then what they won), the top 50,000, in batches of 100 / 200 / 500 / 1,000 ----
  const crypto = require('crypto');
  const RANK_MAX = 50000, RANK_SIZES = [100, 200, 500, 1000], RANK_FRESH_MS = Number(process.env.TAPDUEL_RANKS_FRESH_MS) >= 0 && process.env.TAPDUEL_RANKS_FRESH_MS ? Number(process.env.TAPDUEL_RANKS_FRESH_MS) : 2000;
  const AV_SECRET = String(process.env.ADMIN_KEY || '') + crypto.randomBytes(16).toString('hex');
  const avId = uid => crypto.createHmac('sha256', AV_SECRET).update(String(uid)).digest('hex').slice(0, 20);
  let ranks = { at: 0, rows: [], byUid: new Map(), byAv: new Map() }, ranksBuilding = null;
  async function buildRanks() {
    const snap = await db.collection('users').where('duelPlayed', '>', 0).get();
    const all = [];
    snap.docs.forEach(d => { const u = d.data(); if (u.status === 'banned') return;
      const p = String(u.phone || ''), photo = typeof u.photo === 'string' ? u.photo : '';
      all.push({ uid: d.id, mask: p.indexOf('@') >= 0 ? ctx.maskLogin(p) : p.length > 7 ? p.slice(0, 4) + '******' + p.slice(-3) : '******', taps: Number(u.duelTaps) || 0, pts: Number(u.duelPts) || 0, wins: Number(u.duelWins) || 0, played: Number(u.duelPlayed) || 0, won: Math.round((Number(u.duelWon) || 0) * 100) / 100, av: photo ? avId(d.id) : '', pv: photo ? crypto.createHash('sha1').update(photo).digest('hex').slice(0, 8) : '' }); });
    all.sort((a, b) => b.pts - a.pts || b.won - a.won || b.taps - a.taps || (a.uid < b.uid ? -1 : 1));
    const byUid = new Map(), byAv = new Map();
    all.forEach((r, i) => { r.rank = i + 1; byUid.set(r.uid, r); if (r.av) byAv.set(r.av, r.uid); });
    ranks = { at: Date.now(), rows: all.slice(0, RANK_MAX), byUid, byAv };
  }
  async function freshRanks() {
    if (Date.now() - ranks.at < RANK_FRESH_MS) return;
    if (!ranksBuilding) ranksBuilding = buildRanks().catch(e => console.error('ranks:', e.message)).finally(() => { ranksBuilding = null; });
    await ranksBuilding;
  }
  app.get('/ranks', async (req, res) => {
    const uid = await member(req, res); if (!uid) return;
    try {
      await freshRanks();
      const q = req.query || {}, size = RANK_SIZES.includes(Number(q.size)) ? Number(q.size) : 100, total = ranks.rows.length, pages = Math.max(1, Math.ceil(total / size));
      const mine = ranks.byUid.get(uid) || null;
      let batch = q.batch === 'me' && mine ? Math.floor((mine.rank - 1) / size) : Math.floor(Number(q.batch) || 0);
      batch = Math.min(Math.max(0, batch), pages - 1);
      const rows = ranks.rows.slice(batch * size, (batch + 1) * size).map(r => ({ rank: r.rank, phone: r.mask, taps: r.taps, pts: r.pts, wins: r.wins, played: r.played, won: r.won, av: r.av, pv: r.pv, me: r.uid === uid }));
      res.set('Cache-Control', 'no-store');
      res.json({ status: 'success', max: RANK_MAX, total, size, pages, batch, sizes: RANK_SIZES, me: mine ? { rank: mine.rank, taps: mine.taps, pts: mine.pts, wins: mine.wins, played: mine.played, won: mine.won, over: mine.rank > RANK_MAX, batch: Math.min(pages - 1, Math.floor((Math.min(mine.rank, RANK_MAX) - 1) / size)) } : null, rows });
    } catch (e) { console.error('ranks:', e.message); err(res, 500, 'Could not load the ranks'); }
  });
  // A player's picture in the ranks. The address holds a code that cannot be guessed (it is only handed out inside the ranks list) and the picture's version, so phones keep it.
  app.get('/public/avatar/:id', async (req, res) => {
    try {
      const uid = ranks.byAv.get(String(req.params.id || ''));
      if (!uid) return res.status(404).end();
      const s = await db.collection('users').doc(uid).get(), photo = s.exists ? s.data().photo : '';
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof photo === 'string' ? photo : '');
      if (!m) return res.status(404).end();
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      res.end(Buffer.from(m[1], 'base64'));
    } catch (e) { res.status(404).end(); }
  });
};
