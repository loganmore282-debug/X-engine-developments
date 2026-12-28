// In-app notifications (the bell). STUB: the trading-data agent fills this in. Everything else calls `notifier.notify(userId, { type, title, body, data })` and must not care how it is stored.
'use strict';
exports.create = function create({ getDb, live }) { // eslint-disable-line no-unused-vars
  return { notify: async () => null, notifyAll: async () => 0 };
};
