'use strict';
// MongoDB ↔ Firestore compatibility layer
// Wraps the MongoDB native driver in a Firestore-like API so server.js needs
// minimal changes. Collections use `_id` as the document ID (string, not ObjectId).
//
// NOTE on transactions, corrected 2026-09-05 (the owner upgraded from Atlas
// M0 to a paid Flex cluster + Render's paid Pro plan, and asked whether that
// changes anything here -- it doesn't, for a reason worth being precise
// about): the earlier comment here blamed "M0 free tier" for the lack of
// real multi-document ACID transactions. That was never actually the cause.
// Transaction/WriteBatch below are hand-written to mimic Firestore's API and
// just run each queued operation sequentially with a plain loop (see their
// own class comments) -- they never call MongoDB's real session-based
// transaction API (client.startSession()/session.withTransaction()) at all.
// That's a property of THIS FILE's own implementation, not of the Atlas
// tier -- it would behave identically on M0, Flex, or a dedicated M40.
// Upgrading the cluster tier does not unlock atomic multi-document writes
// for this app; only rewriting this compat layer to use real sessions
// would. The financial dedup flags in server.js's own business logic
// already guard against double-credits regardless (claim-before-credit
// ordering, updateIf()'s atomic single-document conditionals, and the
// in-process withLock() single-writer locks around every money-crediting
// path) -- all of that stays correct and necessary no matter what tier the
// database runs on, since it's really guarding against concurrent requests
// within this one Node process, not against a missing DB feature. Not
// something to rip out or "upgrade away" just because a bigger cluster is
// now available.
// Two databases are supported and ONE is chosen at start-up (dbengine.js): MongoDB, which is what this server used until now, and the VPS's own
// local database (localstore.js, in memory + a journal on the VPS disk). The choice is a small file (ENGINE.json) that only
// deploy/migrate-to-vps-db.sh writes, after the copy has been checked, so shipping this code changes nothing until you run that script.
const dbEngine = require('./dbengine');
const APP_KEY = 'choco';
let MongoClient = null;   // loaded only while this server is still on MongoDB
let _store = null;        // the local database, when that is the one in use

let _client = null;
let _mdb    = null;

async function connectMongo(uri) {
  const eng = dbEngine.resolve(APP_KEY);
  if (eng.engine !== 'local') { console.log('Database: MongoDB (' + eng.reason + ')'); return connectMongoLegacy(uri); }
  const { openStore } = require('./localstore');
  _store = openStore({ dir: eng.dir, backupDir: eng.backupDir, keepBackups: Number(process.env.CHOCO_KEEP_BACKUPS) || 14, sync: process.env.CHOCO_SYNC, log: console });
  _mdb = _store;
  const st = _store.stats();
  console.log(`Database: the VPS (${eng.dir}): ${st.docs} document(s) in ${Object.keys(st.collections).length} collection(s) -- ${eng.reason}`);
  // The same indexes MongoDB gets: lookups by field are then direct instead of a scan of the whole collection, and the UNIQUE ones (referral
  // codes, public ids, gateway references ...) are enforced by the database itself. They are rebuilt in memory at every start (a few ms).
  await ensureIndexes();
}
function usesLocalDb() { return dbEngine.resolve(APP_KEY).engine === 'local'; }
// Closes the database cleanly (used on shutdown) so the last writes are on disk.
async function closeDb() {
  if (_store) { const x = _store; _store = null; await x.close(); }
  else if (_client) { try { await _client.close(); } catch (_) {} }
}
// A string that changes whenever any of the named collections changes (local database only; null on MongoDB, where nothing may be kept).
function versionOf(...names) { return _store ? names.map(n => _store.colVersion(n)).join('.') : null; }
function dbStats() { return _store ? _store.stats() : null; }
function backupNow(destDir) { if (!_store) throw new Error('the local database is not in use'); return _store.backup(destDir); }

async function connectMongoLegacy(uri) {
  MongoClient = MongoClient || require('mongodb').MongoClient;
  _client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000, // give up finding a server after 10s
    connectTimeoutMS:         15000,
    socketTimeoutMS:          45000, // don't let a slow query hang a socket forever
    maxPoolSize:              50,    // generous for a single Node process regardless of cluster tier
    // Owner upgraded Render to its paid Pro plan (2026-09-05) -- this
    // process no longer spins down between requests the way a free-tier
    // service did, so it's worth keeping a couple of connections warm
    // instead of opening a fresh one from cold on every request after an
    // idle stretch. Was 0 (open nothing until actually needed) -- a
    // sensible default on a free tier that could spin down anyway, less so
    // now that the process legitimately stays up continuously.
    minPoolSize:              3,
    retryReads:               true,  // auto-retry reads through a transient blip
    retryWrites:              true,  // auto-retry writes through a transient blip
    waitQueueTimeoutMS:       10000
  });
  await _client.connect();
  // The database NAME comes from the URI path (mongodb+srv://.../choco?...).
  // Refuse to start without one rather than falling back to a default: this
  // file was forked from Snow, where the fallback was 'snow', and an Atlas
  // ACCOUNT commonly hosts several of this owner's apps on one cluster. A
  // silent default is therefore not a harmless convenience -- it is how
  // Choco would end up writing members, deposits and withdrawals straight
  // into a sibling project's live database, with no error and no signal
  // until the damage is done. Failing loudly at boot costs one clear message
  // in the deploy log; getting it wrong costs someone else's real money.
  const dbName = new URL(uri).pathname.slice(1);
  if (!dbName) {
    throw new Error(
      'MONGODB_URI is missing the database name. It must look like ' +
      'mongodb+srv://user:pass@cluster.xxxxx.mongodb.net/choco?retryWrites=true&w=majority ' +
      '-- note the "/choco" before the "?". Without it this app would silently ' +
      'share a database with whatever else is on this cluster.'
    );
  }
  _mdb = _client.db(dbName);
  _client.on('serverHeartbeatFailed', e => console.warn('Mongo heartbeat failed:', e && e.failure && e.failure.message));
  _client.on('close', () => console.warn('Mongo connection closed'));
  console.log(`MongoDB connected (${dbName})`);
  ensureIndexes().catch(e => console.warn('Index build warning:', e.message));
  return _mdb;
}

// Every field server.js filters on via .where() needs an index here -- without
// one, MongoDB does a full collection scan on every request for it. Fired in
// the background (not awaited by connectMongo) so a slow first-time build on
// an already-large collection never delays startup.
async function ensureIndexes() {
  const specs = [
    // Every OTP send/verify for register, reset, and the phone-existence
    // check inside each (server.js's /auth/otp/send, /auth/reset/confirm)
    // filters users by phone with no other field ahead of it -- without this,
    // each one of those was a full collection scan, on some of the hottest,
    // most latency-sensitive requests in the whole app (owner: "database
    // access... should be very fast").
    ['users',           { phone: 1 }],
    ['users',           { referredBy: 1 }],
    ['users',           { referralCode: 1 }],
    ['users',           { referralCodeLower: 1 }],
    ['users',           { usernameLower: 1 }],
    ['users',           { registrationDone: 1 }],
    ['users',           { phone: 1, registrationDone: 1 }],
    ['investments',     { userId: 1 }],
    ['investments',     { status: 1 }],
    ['investments',     { status: 1, createdAt: 1 }],
    ['investments',     { commissionPending: 1 }],
    ['investments',     { commissionPending: 1, createdAt: 1 }],
    // Round 104 -- reconcileCommissions()'s real query filters on
    // commissionBanBlocked too (Round 80's ban-starvation fix), not covered
    // by the plain commissionPending+createdAt index above.
    ['investments',     { commissionPending: 1, commissionBanBlocked: 1, createdAt: 1 }],
    ['pendingDeposits', { commissionPending: 1, walletCredited: 1, commissionBanBlocked: 1, createdAt: 1 }],
    ['investments',     { userId: 1, createdAt: -1 }],
    ['investments',     { userId: 1, isFirstInvestment: 1 }],
    // Follow-up 43 (choco/CLAUDE.md) -- settleAllForUser()'s own query
    // (userId + status:'active') runs at the top of BOTH /account and
    // GET /statement/pdf, so it's one of the hottest reads in the app; the
    // plain {userId:1} index above still worked (Mongo just filters status
    // in memory after it), but as a member accumulates matured/legacy
    // investments over time this compound index keeps that filter at the
    // index level instead of growing linearly with their full history.
    ['investments',     { userId: 1, status: 1 }],
    ['transactions',    { userId: 1 }],
    ['transactions',    { withdrawalId: 1 }],
    // Round 106 -- markDepositFailed()/creditDeposit() both look up the
    // up-front "Processing" ledger row by depositId on EVERY deposit
    // resolution (success or failure) -- transactions is the busiest,
    // fastest-growing, unbounded collection in the schema, so this was a
    // full COLLSCAN on the hot money-crediting path.
    ['transactions',    { depositId: 1 }],
    ['transactions',    { investmentId: 1 }],
    ['transactions',    { investmentId: 1, commissionLevel: 1 }],
    ['transactions',    { referralDepositId: 1, commissionLevel: 1 }],
    ['transactions',    { userId: 1, type: 1, giftCode: 1 }],
    ['transactions',    { userId: 1, type: 1, milestone: 1 }],
    ['transactions',    { marzReference: 1 }],
    ['transactions',    { ref: 1 }],
    ['transactions',    { userId: 1, createdAt: -1 }],
    ['withdrawals',     { userId: 1 }],
    ['withdrawals',     { status: 1 }],
    ['withdrawals',     { marzReference: 1 }],
    ['withdrawals',     { marzTxUuid: 1 }],
    ['withdrawals',     { ref: 1 }],
    ['withdrawals',     { userId: 1, createdAt: -1 }],
    ['withdrawals',     { userId: 1, date: 1 }],
    ['withdrawals',     { userId: 1, network: 1, phone: 1 }],
    ['withdrawals',     { pesajetRef: 1 }],
    ['withdrawals',     { status: 1, createdAt: 1 }],
    // Round 106 -- reconcilePendingWithdrawals()'s real query shape (status
    // + marzTxUuid + createdAt), mirroring the exact compound indexes
    // pendingDeposits already got in Round 104 for the identical
    // starvation-avoidance fix on the deposit side.
    ['withdrawals',     { status: 1, marzTxUuid: 1, createdAt: 1 }],
    // Bank transfer payout rail -- reconcilePendingWithdrawals()'s bank-
    // transfer sweep query shape (status + isBankTransfer + marzReference
    // + createdAt), same starvation-avoiding compound-index pattern as the
    // send-money one immediately above.
    ['withdrawals',     { status: 1, isBankTransfer: 1, marzReference: 1, createdAt: 1 }],
    ['pendingDeposits', { userId: 1 }],
    ['usdtIntents', { userId: 1, status: 1 }], // /deposit/usdt/intent: a member's open payment requests
    ['pendingDeposits', { marzReference: 1 }],
    ['pendingDeposits', { status: 1 }],
    ['pendingDeposits', { provider: 1, status: 1, createdAt: 1 }], // reconcilePendingDeposits()'s PesaJet sweep
    ['pendingDeposits', { ref: 1 }],
    ['pendingDeposits', { txid: 1 }],
    ['pendingDeposits', { userId: 1, createdAt: -1 }],
    ['pendingDeposits', { status: 1, createdAt: 1 }],
    ['pendingDeposits', { needsManualCredit: 1 }],
    // Round 104 -- reconcilePendingDeposits()'s actual MarzPay query shape
    // (status in [...], marzTxUuid>'', orderBy createdAt), not fully covered
    // by the specs above.
    ['pendingDeposits', { status: 1, marzTxUuid: 1, createdAt: 1 }],
    ['withdrawals',     { refundPending: 1 }],
    ['products',        { key: 1 }],
    ['bankAccounts',    { userId: 1 }],
    ['adminSessions',   { username: 1 }],
    // The server's own sign-in: a member's login is found by its member id (the document id is "<country>-<digits>"), and its sessions by
    // member id too (ending them all on a password change). Expired session records are removed by the database itself a day after expiry.
    ['authAccounts',    { uid: 1 }],
    ['authAccounts',    { usernameLower: 1 }],
    ['memberSessions',  { uid: 1 }],
    ['memberSessions',  { expiresAt: 1 }, { expireAfterSeconds: 86400, name: 'expiresAt_ttl' }],
    ['adminSessions',   { expiresAt: 1 }, { expireAfterSeconds: 86400, name: 'expiresAt_ttl' }],
    ['adminPushTokens', { username: 1 }],
    ['adminAuditLog',   { createdAt: -1 }],
    ['adminUsers',      { role: 1 }],
    ['adminPushTokens', { role: 1 }],
    ['promoCodes',      { code: 1 }],
    ['promoCodes',      { codeLower: 1 }],
    ['promoCodes',      { createdAt: -1 }],
    ['promoRedemptions',{ userId: 1 }],
    ['securityEvents',  { userId: 1 }],
    ['securityEvents',  { createdAt: -1 }],
    ['turntableSpins',  { investmentId: 1 }],
    ['turntableSpins',  { userId: 1, used: 1, createdAt: 1 }],
    ['promoRedemptions',{ userId: 1, code: 1 }],
    ['messageReads',    { userId: 1 }],
    ['statementDownloads', { createdAt: -1 }],
    // OTP verification (registration / password reset / bank-account
    // linking) -- consumeOtpTicket()'s lookup, and otpSendLog's daily
    // rate-limit counter is already keyed by its own deterministic doc id
    // (`${phone}:${purpose}:${day}`) so it needs no separate index.
    ['otpCodes',        { ticket: 1 }],
    ['otpCodes',        { phone: 1, purpose: 1 }],
    ['users',           { publicId: 1 }],
    ['transactions',    { type: 1 }],

    // ── UNIQUENESS ENFORCED BY THE DATABASE, NOT ONLY BY APPLICATION CODE ──
    // Every value below is already generated by a "make a candidate, query to
    // see if it's taken, write it" loop in server.js
    // (generateUniqueReferralCode, generateUniqueGiftCode, uniqueRef,
    // nextSequentialPublicId). That check-then-write is not atomic: two
    // registrations landing in the same instant can both read "free" and both
    // write the same code. It has never needed a real transaction to fix,
    // because a unique index does the job -- Mongo refuses the second write
    // outright, on M0, Flex or dedicated alike, and unlike the in-process
    // Sets this codebase uses as write locks it keeps working if this server
    // is ever run as more than one instance.
    //
    // Why these matter, in order of what a collision would actually cost:
    //   referralCodeLower -- findUserByReferralCode() takes the FIRST match,
    //     so two users sharing a code sends one person's L1/L2/L3 commission
    //     to the other. Real money, silently misrouted, very hard to notice.
    //   marzReference (deposits + withdrawals) -- /deposit/callback and
    //     /withdraw/callback locate the row by reference with .limit(1). A
    //     duplicate reference means a webhook can resolve to the WRONG money
    //     row. The live provider re-check limits the blast radius; it does not
    //     make picking the wrong row safe.
    //   publicId -- the account number members read out to support.
    //   codeLower (promoCodes) -- one gift code redeemable as two.
    //
    // All are declared PARTIAL, on purpose. The plain (non-unique) index of
    // the same shape stays defined above and these carry their own explicit
    // names, so Mongo treats them as separate index specifications and there
    // is no IndexOptionsConflict against indexes already built on live data.
    // The partial filter is also what makes them correct rather than merely
    // strict: a unique index over a field that is ABSENT on many documents
    // would treat every one of those as the same null and reject the second
    // one. Manual deposits legitimately have no marzReference; accounts
    // predating the field have no publicId. Restricting each index to
    // documents where the field is actually a string means it constrains only
    // the rows it is meant to constrain.
    ['users', { referralCodeLower: 1 }, { unique: true, name: 'referralCodeLower_unique',
      partialFilterExpression: { referralCodeLower: { $type: 'string' } } }],
    ['users', { publicId: 1 }, { unique: true, name: 'publicId_unique',
      partialFilterExpression: { publicId: { $type: 'string' } } }],
    ['promoCodes', { codeLower: 1 }, { unique: true, name: 'codeLower_unique',
      partialFilterExpression: { codeLower: { $type: 'string' } } }],
    ['pendingDeposits', { marzReference: 1 }, { unique: true, name: 'marzReference_unique',
      partialFilterExpression: { marzReference: { $type: 'string' } } }],
    ['withdrawals', { marzReference: 1 }, { unique: true, name: 'marzReference_unique',
      partialFilterExpression: { marzReference: { $type: 'string' } } }],
    // PesaJet's own transaction id, on both sides. The partial filter is not
    // optional: without it a unique index treats every document MISSING the
    // field as sharing one null and rejects the second, which would block
    // manual deposits and MarzPay payouts outright.
    ['pendingDeposits', { pesajetTxId: 1 }, { unique: true, name: 'pesajetTxId_unique',
      partialFilterExpression: { pesajetTxId: { $type: 'string' } } }],
    ['withdrawals', { pesajetTxId: 1 }, { unique: true, name: 'pesajetTxId_unique',
      partialFilterExpression: { pesajetTxId: { $type: 'string' } } }],
  ];
  // Built in small parallel batches, not strictly one at a time -- was
  // sequential because a shared M0 cluster had very little real
  // concurrency headroom; a paid Flex/dedicated cluster tolerates several
  // index builds at once comfortably, so this converges faster after a
  // fresh deploy or when new indexes are added. Kept batched (not one big
  // Promise.all) rather than fully unbounded, since this is still
  // background work with no user waiting on it -- no need to hit the
  // cluster with 30+ simultaneous index builds just to save a few seconds.
  const BATCH = 5;
  let failed = 0;
  // A performance index that fails to build costs speed. A UNIQUE index that
  // fails to build costs a guarantee -- and it fails for exactly one
  // interesting reason: the collection already contains the duplicates the
  // index was added to prevent. That is a finding, not a warning to scroll
  // past, so it is reported separately and repeated at the end where it can
  // still be seen after 30 other lines of startup output.
  const uniqueFailures = [];
  for (let i = 0; i < specs.length; i += BATCH) {
    const batch = specs.slice(i, i + BATCH);
    const results = await Promise.allSettled(
      batch.map(([col, keys, opts]) => _mdb.collection(col).createIndex(keys, opts || {})));
    results.forEach((r, j) => {
      if (r.status === 'rejected') {
        failed++;
        const [col, keys, opts] = batch[j];
        const msg = r.reason && r.reason.message;
        if (opts && opts.unique) {
          uniqueFailures.push(`${col} ${JSON.stringify(keys)}: ${msg}`);
          console.error(`UNIQUE index NOT built (${col} ${JSON.stringify(keys)}):`, msg);
        } else {
          console.warn(`Index build failed (${col} ${JSON.stringify(keys)}):`, msg);
        }
      }
    });
  }
  console.log(`Database indexes ensured (${specs.length - failed}/${specs.length})`);
  if (uniqueFailures.length) {
    console.error(
      '*** UNIQUENESS NOT ENFORCED on ' + uniqueFailures.length + ' index(es). The most ' +
      'likely cause is duplicate values ALREADY in the collection -- Mongo will not ' +
      'build a unique index over data that already violates it. Find and merge the ' +
      'duplicates, then redeploy to build the index:\n  ' + uniqueFailures.join('\n  '));
  }
}

// Lightweight liveness check for the /health endpoint.
async function pingDb() {
  try {
    await _mdb.command({ ping: 1 }, { maxTimeMS: 4000 });
    return true;
  } catch (_) { return false; }
}

// ── FieldValue replacements ──────────────────────────────────────────────────
const FieldValue = {
  increment:        (n)         => ({ __fv: 'inc',       n }),
  serverTimestamp:  ()          => ({ __fv: 'ts' }),
  arrayUnion:       (...items)  => ({ __fv: 'union',     items }),
  arrayRemove:      (...items)  => ({ __fv: 'remove',    items }),
  delete:           ()          => ({ __fv: 'del' }),
};

// ── Timestamp compat (just a Date wrapper) ───────────────────────────────────
const Timestamp = {
  fromDate: (d) => d,
  now:      ()  => new Date(),
};

// ── Convert FieldValue-decorated update object → MongoDB $operators ──────────
function buildMongoUpdate(updates) {
  const $set = {}, $inc = {}, $unset = {}, $addToSet = {}, $pull = {};
  for (const [k, v] of Object.entries(updates)) {
    if (v && typeof v === 'object' && v.__fv) {
      if      (v.__fv === 'inc')    $inc[k]     = v.n;
      else if (v.__fv === 'ts')     $set[k]     = new Date();
      else if (v.__fv === 'union')  $addToSet[k] = v.items.length === 1 ? v.items[0] : { $each: v.items };
      else if (v.__fv === 'remove') $pull[k]    = v.items.length === 1 ? v.items[0] : { $in: v.items };
      else if (v.__fv === 'del')    $unset[k]   = '';
    } else {
      $set[k] = v;
    }
  }
  const op = {};
  if (Object.keys($set).length)      op.$set      = $set;
  if (Object.keys($inc).length)      op.$inc      = $inc;
  if (Object.keys($unset).length)    op.$unset    = $unset;
  if (Object.keys($addToSet).length) op.$addToSet = $addToSet;
  if (Object.keys($pull).length)     op.$pull     = $pull;
  return op;
}

function buildMergeUpdate(data) {
  return buildMongoUpdate(data);
}

// ── Attach .toDate() / .toMillis() / .seconds to Date objects returned from Mongo ──
// Defined ONCE on Date.prototype (not enumerable, so JSON and Object.keys never see them) instead of three own properties and two closures on every Date
// of every document that is read: with tens of thousands of rows in a list that was most of the time spent reading them.
for (const [name, def] of [
  ['toDate',   { value() { return this; }, configurable: true, writable: true }],
  ['toMillis', { value() { return this.getTime(); }, configurable: true, writable: true }],
  ['seconds',  { get() { return Math.floor(this.getTime() / 1000); }, set(v) { Object.defineProperty(this, 'seconds', { value: v, writable: true, configurable: true, enumerable: true }); }, configurable: true }],
]) if (!Object.prototype.hasOwnProperty.call(Date.prototype, name)) Object.defineProperty(Date.prototype, name, def);
function stampDate(d) { return d; }
function deepStamp(obj) { return obj; }

// ── DocumentSnapshot ─────────────────────────────────────────────────────────
class DocumentSnapshot {
  constructor(mongoDoc, colName) {
    this._col    = colName;
    this.exists  = !!mongoDoc;
    this.id      = mongoDoc ? String(mongoDoc._id) : null;
    this._raw    = mongoDoc ? mongoDoc : null;   // the store hands out its own copy of every document, so it is not copied again here
    this.ref     = new DocumentReference(colName, this.id);
  }
  data() {
    if (!this._raw) return null;
    const { _id, ...d } = this._raw;   // (`delete d._id` turns the object into a slow dictionary; a rest copy does not)
    return d;
  }
}

// ── QuerySnapshot ────────────────────────────────────────────────────────────
class QuerySnapshot {
  constructor(mongoDocs, colName) {
    this.docs  = mongoDocs.map(d => new DocumentSnapshot(d, colName));
    this.empty = this.docs.length === 0;
    this.size  = this.docs.length;
  }
  forEach(fn) { this.docs.forEach(fn); }
}

// ── DocumentReference ────────────────────────────────────────────────────────
// REGION STAMP. server.js installs a function that answers "which country is the code running for right now". Every NEW document
// written to one of the collections below (add(), or a whole-document set()) that does not already carry a regionKey gets it,
// so a row always knows its country without every call site having to say so. A merge-set never stamps: it may be touching an
// existing document, whose country must not change.
const STAMPED_COLLECTIONS = new Set(['transactions', 'pendingDeposits', 'withdrawals', 'investments', 'turntableSpins', 'usdtIntents',
  'statementDownloads', 'promoRedemptions', 'bankAccounts', 'messages', 'promoCodes', 'securityEvents',
  'pointsLedger', 'pointsOps', 'wheelCodes', 'wheelTokenBank', 'wheelSpins', 'salaryClaims', 'redeemItems', 'redeemClaims', 'redeemSlots', 'notifications']);
let _regionStamp = null;
function setRegionStamp(fn) { _regionStamp = typeof fn === 'function' ? fn : null; }
function stamped(col, data) {
  if (!_regionStamp || !STAMPED_COLLECTIONS.has(col) || !data || typeof data !== 'object' || data.regionKey !== undefined) return data;
  const k = _regionStamp();
  return k ? Object.assign({}, data, { regionKey: k }) : data;
}
class DocumentReference {
  constructor(colName, id) {
    this._col = colName;
    this.id   = id || require('crypto').randomUUID();
  }
  async get() {
    const doc = await _mdb.collection(this._col).findOne({ _id: this.id });
    return new DocumentSnapshot(doc, this._col);
  }
  async set(data, opts = {}) {
    if (!opts.merge) data = stamped(this._col, data);
    const docData = flattenFieldValues(data);
    if (opts.merge) {
      const op = buildMergeUpdate(docData);
      if (!Object.keys(op).length) return;
      await _mdb.collection(this._col).updateOne({ _id: this.id }, op, { upsert: true });
    } else {
      const plain = resolveFieldValues(data);
      await _mdb.collection(this._col).replaceOne({ _id: this.id }, { ...plain, _id: this.id }, { upsert: true });
    }
  }
  async update(updates) {
    const op = buildMongoUpdate(updates);
    if (!Object.keys(op).length) return;
    const result = await _mdb.collection(this._col).updateOne({ _id: this.id }, op);
    // Real Firestore's .update() throws NOT_FOUND when the target document
    // doesn't exist -- this codebase's business logic (deposit/withdrawal
    // crediting, registration, etc.) is written assuming that failure is
    // loud, not silent. Mongo's updateOne() matching zero documents
    // otherwise resolves "successfully" with nothing written, which would
    // let a caller believe a credit/debit landed when it didn't.
    if (result.matchedCount === 0) {
      const err = new Error(`update() on ${this._col}/${this.id} matched no document`);
      err.code = 'NOT_FOUND';
      throw err;
    }
  }
  async delete() {
    await _mdb.collection(this._col).deleteOne({ _id: this.id });
  }
  // Conditional atomic update: applies `updates` only if this document ALSO
  // matches `extraFilter` (in addition to its own _id). Returns whether the
  // update actually applied (false means either the doc doesn't exist, or
  // extraFilter's condition already failed -- e.g. an idempotency token is
  // already present). Unlike two separate writes (increment a value, then
  // separately mark "done" on the SAME or a different document), this is
  // ONE atomic Mongo operation -- there is no window where the increment
  // has landed but the "done" marker hasn't (or vice versa), which is what
  // makes it safe to retry after a crash with no risk of double-applying.
  // See server.js's creditedDepositIds/refundedWithdrawalIds for the
  // pattern this exists for.
  async updateIf(extraFilter, updates) {
    const op = buildMongoUpdate(updates);
    if (!Object.keys(op).length) return false;
    const result = await _mdb.collection(this._col).updateOne({ _id: this.id, ...extraFilter }, op);
    return result.matchedCount > 0;
  }
  // Atomic create-if-missing for deterministic idempotency records. Unlike
  // set(..., { merge:true }), this never changes an existing document, so a
  // retry from another process cannot reset a spin that was already used.
  async createIfAbsent(data) {
    const plain = resolveFieldValues(stamped(this._col, data));
    const result = await _mdb.collection(this._col).updateOne(
      { _id: this.id },
      { $setOnInsert: { ...plain, _id: this.id } },
      { upsert: true }
    );
    return result.upsertedCount > 0;
  }
}

function resolveFieldValues(data) {
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && v.__fv) {
      if      (v.__fv === 'ts')    out[k] = new Date();
      else if (v.__fv === 'inc')   out[k] = v.n;   // fresh doc — treat as initial value
      else if (v.__fv === 'del')   {}               // omit the field
      else                         out[k] = undefined;
    } else {
      out[k] = v;
    }
  }
  return out;
}
function flattenFieldValues(data) { return data; }

// ── CollectionReference / Query ──────────────────────────────────────────────
class Query {
  constructor(colName) {
    this._col    = colName;
    this._filter = {};
    this._sort   = null;
    this._lim    = 0;
    this._proj   = null;
  }
  _clone() {
    const q      = new Query(this._col);
    q._filter    = { ...this._filter };
    q._sort      = this._sort ? { ...this._sort } : null;
    q._lim       = this._lim;
    q._proj      = this._proj;
    return q;
  }
  where(field, op, value) {
    const q = this._clone();
    if      (op === '==')              q._filter[field] = value;
    else if (op === '!=')              q._filter[field] = { $ne: value };
    else if (op === '>=')              q._filter[field] = { ...(q._filter[field] || {}), $gte: value };
    else if (op === '>')               q._filter[field] = { ...(q._filter[field] || {}), $gt:  value };
    else if (op === '<=')              q._filter[field] = { ...(q._filter[field] || {}), $lte: value };
    else if (op === '<')               q._filter[field] = { ...(q._filter[field] || {}), $lt:  value };
    else if (op === 'in')              q._filter[field] = { $in: value };
    else if (op === 'not-in')          q._filter[field] = { $nin: value };
    else if (op === 'array-contains')  q._filter[field] = value;
    return q;
  }
  orderBy(field, direction = 'asc') {
    const q = this._clone();
    q._sort = { ...(q._sort || {}), [field]: direction === 'desc' ? -1 : 1 };
    return q;
  }
  limit(n) {
    const q = this._clone();
    q._lim = n;
    return q;
  }
  select(...fields) {
    const q = this._clone();
    q._proj = fields.reduce((a, f) => ({ ...a, [f]: 1 }), { _id: 1 });
    return q;
  }
  async get() {
    let cursor = _mdb.collection(this._col).find(this._filter);
    if (this._sort)  cursor = cursor.sort(this._sort);
    if (this._lim)   cursor = cursor.limit(this._lim);
    if (this._proj)  cursor = cursor.project(this._proj);
    const docs = await cursor.toArray();
    return new QuerySnapshot(docs, this._col);
  }
  // How many documents match -- without pulling any of them back.
  //
  // Added because counting by fetching is what produced a real bug: the
  // turntable reported `earnedSpins: snap.size` from a query capped at
  // .limit(200), so a member holding more than 200 unused spins was shown 200.
  // The spins existed and were spendable; only the number was wrong.
  //
  // Deliberately NOT named the same as Firestore's own count() aggregate
  // (which returns a snapshot you then read .data().count from) -- this
  // returns a plain number, which is what every call site here wants, and
  // pretending to be an API this layer does not really implement is how a
  // future reader gets caught out. Honours limit() as an upper bound, so
  // `.limit(n).count()` still means "at most n".
  async count() {
    const opts = this._lim ? { limit: this._lim } : {};
    return _mdb.collection(this._col).countDocuments(this._filter, opts);
  }
}

class CollectionReference extends Query {
  constructor(colName) { super(colName); }
  doc(id) {
    return new DocumentReference(this._col, id || require('crypto').randomUUID());
  }
  async add(data) {
    const id   = require('crypto').randomUUID();
    const plain = resolveFieldValues(stamped(this._col, data));
    await _mdb.collection(this._col).insertOne({ ...plain, _id: id });
    return new DocumentReference(this._col, id);
  }
}

// ── Transaction proxy (sequential — never wired to Mongo's real session API,
// see this file's own header note; not a tier limitation) ───────────────────
class Transaction {
  constructor() { this._ops = []; }
  get(ref) { return ref.get(); }
  set(ref, data, opts = {}) { this._ops.push({ type: 'set', ref, data, opts }); }
  update(ref, updates) { this._ops.push({ type: 'update', ref, updates }); }
  create(ref, data) { this._ops.push({ type: 'create', ref, data }); }
  delete(ref) { this._ops.push({ type: 'delete', ref }); }
  async _commit() {
    for (const op of this._ops) {
      if      (op.type === 'set')    await op.ref.set(op.data, op.opts);
      else if (op.type === 'update') await op.ref.update(op.updates);
      else if (op.type === 'create') await op.ref.set(op.data);
      else if (op.type === 'delete') await op.ref.delete();
    }
  }
}

// ── WriteBatch proxy ─────────────────────────────────────────────────────────
class WriteBatch {
  constructor() { this._ops = []; }
  set(ref, data, opts = {})  { this._ops.push({ type: 'set',    ref, data, opts }); return this; }
  update(ref, updates)       { this._ops.push({ type: 'update', ref, updates });    return this; }
  delete(ref)                { this._ops.push({ type: 'delete', ref });             return this; }
  async commit() {
    for (const op of this._ops) {
      if      (op.type === 'set')    await op.ref.set(op.data, op.opts);
      else if (op.type === 'update') await op.ref.update(op.updates);
      else if (op.type === 'delete') await op.ref.delete();
    }
  }
}

// ── Main db object (Firestore-compatible API) ────────────────────────────────
const db = {
  collection: (name) => new CollectionReference(name),
  batch:      ()     => new WriteBatch(),
  runTransaction: async (fn) => {
    const t = new Transaction();
    const result = await fn(t);
    await t._commit();
    return result;
  },
};

module.exports = { setRegionStamp, connectMongo, db, FieldValue, Timestamp, pingDb, closeDb, dbStats, backupNow, usesLocalDb, versionOf };
