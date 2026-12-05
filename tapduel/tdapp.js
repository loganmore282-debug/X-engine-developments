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
};
