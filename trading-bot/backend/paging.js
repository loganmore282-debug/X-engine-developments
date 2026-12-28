// Cursor paging for lists sorted newest first by (createdAt, _id): the cursor is opaque to clients (base64url of "<createdAt ms>.<id hex>").
'use strict';
const { ObjectId } = require('mongodb');

const encodeCursor = (row) => Buffer.from(`${new Date(row.createdAt).getTime()}.${String(row._id)}`).toString('base64url');
function decodeCursor(c) {
  try { const [ms, id] = Buffer.from(String(c), 'base64url').toString().split('.'); const t = Number(ms); if (!Number.isFinite(t) || !/^[0-9a-f]{24}$/.test(id)) return null; return { t: new Date(t), id: new ObjectId(id) }; } catch (_) { return null; }
}
// The filter that selects everything AFTER the cursor in newest-first order.
const afterCursor = (c) => ({ $or: [{ createdAt: { $lt: c.t } }, { createdAt: c.t, _id: { $lt: c.id } }] });
const clampLimit = (v, def = 30, max = 100) => Math.min(Math.max(parseInt(v, 10) || def, 1), max);

module.exports = { encodeCursor, decodeCursor, afterCursor, clampLimit };
