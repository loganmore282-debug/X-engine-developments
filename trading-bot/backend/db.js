// Mongo connection + the indexes the platform relies on. Same speed settings as the Shule Notes backend (see its db.js):
// writes are confirmed from memory (MongoDB journals every 100 ms), a warm pool, no compression (same machine).
'use strict';
const { MongoClient } = require('mongodb');

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('MONGODB_URI is not set. Refusing to start with no database.');
  process.exit(1);
}
const client = new MongoClient(MONGODB_URI, {
  maxPoolSize: 40, minPoolSize: 5, maxIdleTimeMS: 120000,
  writeConcern: { w: 1, j: false }, readConcernLevel: 'local', compressors: 'none',
  serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000, socketTimeoutMS: 45000, appName: 'trading-bot',
});
let db = null;

async function connect() {
  await client.connect();
  db = client.db(); // the database name comes from the connection string; never defaulted, so a typo cannot write into "test"
  await ensureIndexes();
  console.log('MongoDB connected (' + db.databaseName + ')');
  return db;
}

async function ensureIndexes() {
  await db.collection('users').createIndex({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
  await db.collection('users').createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
  await db.collection('users').createIndex({ createdAt: -1 });
  await db.collection('users').createIndex({ subscriptionUntil: 1 });
  await db.collection('brokerAccounts').createIndex({ userId: 1 }, { unique: true });
  // The runner's records. One row per signal per user: the unique index is the backstop that makes an order impossible to send twice.
  await db.collection('botTrades').createIndex({ userId: 1, signalId: 1 }, { unique: true });
  await db.collection('botTrades').createIndex({ userId: 1, status: 1 });
  await db.collection('botTrades').createIndex({ userId: 1, createdAt: -1 });
  await db.collection('botTrades').createIndex({ userId: 1, status: 1, closedAt: -1 });
  await db.collection('botState').createIndex({ userId: 1 }, { unique: true });
  await db.collection('botActivity').createIndex({ userId: 1, at: -1 });
  await db.collection('botActivity').createIndex({ at: 1 }, { expireAfterSeconds: 14 * 24 * 3600 });
  await db.collection('brokerAccounts').createIndex({ botRunning: 1 });
  await db.collection('brokerAccounts').createIndex({ status: 1, nextRetryAt: 1 });
  await db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true });
  await db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('sessions').createIndex({ userId: 1, _id: 1 });
  await db.collection('payments').createIndex({ reference: 1 }, { unique: true });
  await db.collection('payments').createIndex({ userId: 1, createdAt: -1 });
  await db.collection('payments').createIndex({ status: 1, createdAt: -1 });
  await db.collection('payments').createIndex({ method: 1, status: 1, expiresAt: 1 }); // waiting crypto amounts, the minute sweep
  // One blockchain transaction can pay ONE payment, ever.
  await db.collection('payments').createIndex({ txKey: 1 }, { unique: true, partialFilterExpression: { txKey: { $type: 'string' } } });
  await db.collection('adminSessions').createIndex({ tokenHash: 1 }, { unique: true });
  await db.collection('adminSessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('auditLog').createIndex({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });
  // Trading data, notifications and account security (routes-trading.js, notifications.js, security.js, broker-link.js)
  await db.collection('botTrades').createIndex({ status: 1, closedAt: 1 });
  await db.collection('equitySnapshots').createIndex({ userId: 1, t: 1 });
  await db.collection('equitySnapshots').createIndex({ t: 1 }, { expireAfterSeconds: 400 * 24 * 3600 });
  await db.collection('notifications').createIndex({ userId: 1, createdAt: -1 });
  await db.collection('notifications').createIndex({ userId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
  await db.collection('notifications').createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });
  await db.collection('pushSubs').createIndex({ endpoint: 1 }, { unique: true });
  await db.collection('pushSubs').createIndex({ userId: 1, seenAt: -1 });
  await db.collection('notificationPrefs').createIndex({ userId: 1 }, { unique: true });
  await db.collection('loginEvents').createIndex({ userId: 1, at: -1 });
  await db.collection('loginEvents').createIndex({ at: 1 }, { expireAfterSeconds: 180 * 24 * 3600 });
  await db.collection('announcements').createIndex({ createdAt: -1 });
  await require('./support').ensureIndexes(db);        // support chat (support.js)
  await require('./i18n-service').ensureIndexes(db);  // translation cache, overrides, daily usage (i18n-service.js)
}

function getDb() {
  if (!db) throw new Error('getDb() called before connect()');
  return db;
}
module.exports = { connect, getDb, client };
