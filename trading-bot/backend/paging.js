// Cursor paging for lists sorted newest first by (createdAt, _id), or by another time field passed as `field`:
// the cursor is opaque to clients (base64url of "<time ms>.<id hex>"). `num` = the field is stored as milliseconds, not as a Date.
'use strict';
const { ObjectId } = require('mongodb');

const encodeCursor = (row, field = 'createdAt') => Buffer.from(`${new Date(row[field]).getTime()}.${String(row._id)}`).toString('base64url');
function decodeCursor(c) {
  try { const [ms, id] = Buffer.from(String(c), 'base64url').toString().split('.'); const t = Number(ms); if (!Number.isFinite(t) || !/^[0-9a-f]{24}$/.test(id)) return null; return { t: new Date(t), id: new ObjectId(id) }; } catch (_) { return null; }
}
// The filter that selects everything AFTER the cursor in newest-first order.
const afterCursor = (c, field = 'createdAt', num = false) => { const t = num ? c.t.getTime() : c.t; return { $or: [{ [field]: { $lt: t } }, { [field]: t, _id: { $lt: c.id } }] }; };
const clampLimit = (v, def = 30, max = 100) => Math.min(Math.max(parseInt(v, 10) || def, 1), max);

module.exports = { encodeCursor, decodeCursor, afterCursor, clampLimit };
