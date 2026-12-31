// Routes for support chat and translation. Owned by the support+i18n agent. Every route, field and event is documented in API-SUPPORT.md.
'use strict';
const { createSupport } = require('./support');
const i18n = require('./i18n');
const { createI18nService, MAX_STRINGS } = require('./i18n-service');
const { enabledSymbols } = require('./symbols');

// Tests reach into these (same module instance as the server's): the services and a way to point the providers at a pretend server.
const handles = { support: null, i18n: null, i18nOptions: {} };

exports.mount = function mount(ctx) {
  const { app, ah, fail, toId, requireAuth, getDb, live, audit, settingsLib, billing, rateLimit, notifier } = ctx;
  const support = createSupport({ getDb, live, notifier, getSettings: settingsLib.getSettings, saveSettings: settingsLib.saveSettings, billing, toId });
  const translator = createI18nService(Object.assign(handles.i18nOptions, { getDb, getSettings: settingsLib.getSettings, symbolNames: async (s) => enabledSymbols(s).map((x) => x.name) }));
  handles.support = support; handles.i18n = translator;
  const record = (action, detail, req) => audit.record(action, detail, req.ip).catch(() => {});
  const send = (res, r, extra) => (r.ok ? res.json({ status: 'success', ...extra }) : fail(res, r.status || 400, r.message));
  const threadId = (req, res) => { const id = toId((req.body || {}).id); if (!id) { fail(res, 400, 'Invalid conversation id'); return null; } return id; };

  // ── SUPPORT CHAT: user side ───────────────────────────────────────────────
  app.get('/support/thread', requireAuth, ah(async (req, res) => {
    let before = null;
    if (req.query.before !== undefined) { before = toId(req.query.before); if (!before) return fail(res, 400, 'Invalid message id'); }
    const r = await support.userThread(req.userId, before);
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'success', ...r, ...(before ? {} : { help: await support.help() }) });
  }));
  app.post('/support/message', requireAuth, ah(async (req, res) => {
    const r = await support.userPost(req.userId, (req.body || {}).text, (req.body || {}).subject);
    if (!r.ok && r.retryAfter) res.set('Retry-After', String(r.retryAfter));
    send(res, r, { message: r.message, thread: r.thread, duplicate: !!r.duplicate, reopened: !!r.reopened });
  }));
  app.post('/support/read', requireAuth, ah(async (req, res) => { const r = await support.userRead(req.userId); res.json({ status: 'success', updated: r.updated, thread: r.thread || null }); }));
  app.post('/support/typing', requireAuth, ah(async (req, res) => { const r = await support.userTyping(req.userId); send(res, r, { sent: r.sent }); }));
  // The help page needs no sign-in (people who cannot log in need it most). Texts come from the settings; the admin edits them.
  app.get('/support/help', ah(async (req, res) => { res.set('Cache-Control', 'public, no-cache'); res.json({ status: 'success', ...(await support.help()) }); }));

  // ── SUPPORT CHAT: admin side (already behind the admin check) ─────────────
  app.post('/admin/support/threads', ah(async (req, res) => { const r = await support.adminList(req.body || {}); send(res, r, { threads: r.threads, nextCursor: r.nextCursor }); }));
  app.post('/admin/support/thread', ah(async (req, res) => {
    const id = threadId(req, res); if (!id) return;
    let before = null;
    if ((req.body || {}).before !== undefined && req.body.before !== null && req.body.before !== '') { before = toId(req.body.before); if (!before) return fail(res, 400, 'Invalid message id'); }
    const r = await support.adminThread(id, before);
    send(res, r, { thread: r.thread, user: r.user, messages: r.messages, hasMore: r.hasMore });
  }));
  app.post('/admin/support/reply', ah(async (req, res) => {
    const id = threadId(req, res); if (!id) return;
    const r = await support.adminReply(id, (req.body || {}).text);
    if (r.ok) await record('Replied in support chat', { threadId: String(id), userId: r.thread.userId, characters: r.message.text.length }, req); // the text itself is never written to the log
    send(res, r, { message: r.message, thread: r.thread, delivered: r.delivered, notified: r.notified });
  }));
  app.post('/admin/support/read', ah(async (req, res) => { const id = threadId(req, res); if (!id) return; const r = await support.adminRead(id); send(res, r, { updated: r.updated, thread: r.thread }); }));
  app.post('/admin/support/close', ah(async (req, res) => {
    const id = threadId(req, res); if (!id) return;
    const r = await support.close(id);
    if (r.ok && r.changed) await record('Closed a support chat', { threadId: String(id), userId: r.thread.userId }, req);
    send(res, r, { thread: r.thread });
  }));
  app.post('/admin/support/reopen', ah(async (req, res) => {
    const id = threadId(req, res); if (!id) return;
    const r = await support.reopen(id);
    if (r.ok && r.changed) await record('Reopened a support chat', { threadId: String(id), userId: r.thread.userId }, req);
    send(res, r, { thread: r.thread });
  }));
  app.post('/admin/support/typing', ah(async (req, res) => { const id = threadId(req, res); if (!id) return; const r = await support.adminTyping(id); send(res, r, { sent: r.sent }); }));
  app.post('/admin/support/canned/list', ah(async (req, res) => res.json({ status: 'success', canned: await support.cannedList() })));
  app.post('/admin/support/canned/save', ah(async (req, res) => {
    const r = await support.cannedSave(req.body || {});
    if (r.ok) await record('Saved a support reply template', { id: r.canned.id, title: r.canned.title }, req);
    send(res, r, { canned: r.canned });
  }));
  app.post('/admin/support/canned/delete', ah(async (req, res) => {
    const r = await support.cannedDelete((req.body || {}).id);
    if (r.ok) await record('Deleted a support reply template', { id: String(req.body.id).slice(0, 40) }, req);
    send(res, r, {});
  }));

  // ── TRANSLATION: public ───────────────────────────────────────────────────
  // Per address: 60 requests / 10 minutes (the landing page is translated too, so there is no sign-in to count by).
  const translateLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.I18N_RATE_MAX) || 60, standardHeaders: true, legacyHeaders: false, handler: (req, res) => fail(res, 429, 'Too many translation requests. Please try again in a few minutes.') });
  app.get('/i18n/languages', ah(async (req, res) => { res.set('Cache-Control', 'public, no-cache'); res.json({ status: 'success', ...i18n.publicI18n(await settingsLib.getSettings()) }); }));
  app.post('/i18n/translate', translateLimiter, ah(async (req, res) => {
    const body = req.body || {};
    const s = await settingsLib.getSettings();
    const lang = typeof body.lang === 'string' ? body.lang.trim().toLowerCase() : '';
    if (!i18n.isTranslatable(s, lang)) return fail(res, 400, 'That language is not available.');
    if (!Array.isArray(body.strings)) return fail(res, 400, 'Send the texts to translate as a list called strings.');
    if (body.strings.length > MAX_STRINGS) return fail(res, 400, `Send at most ${MAX_STRINGS} texts at a time.`);
    const r = await translator.translate(lang, body.strings);
    if (r.budgetExhausted) res.set('X-Translate-Budget', 'exhausted');
    res.json({ status: 'success', lang, translations: r.translations });
  }));

  // ── TRANSLATION: admin ────────────────────────────────────────────────────
  app.post('/admin/i18n/catalog', ah(async (req, res) => {
    const s = await settingsLib.getSettings();
    res.json({ status: 'success', languages: i18n.LANGUAGE_TABLE, enabledCodes: i18n.languageList(s.i18nLanguages).map((l) => l.code), providers: i18n.PROVIDERS, defaults: { languages: i18n.DEFAULT_LANGUAGES } });
  }));
  app.post('/admin/i18n/test', ah(async (req, res) => { const r = await translator.test(String((req.body || {}).lang || '').toLowerCase(), (req.body || {}).text); res.json({ status: 'success', result: r }); }));
  app.post('/admin/i18n/overrides/list', ah(async (req, res) => { const r = await translator.overrideList({ ...(req.body || {}), toId }); send(res, r, { total: r.total, overrides: r.overrides, nextCursor: r.nextCursor }); }));
  app.post('/admin/i18n/overrides/save', ah(async (req, res) => {
    const r = await translator.overrideSave(req.body || {});
    if (r.ok) await record('Saved a translation', { lang: r.override.lang, sourceCharacters: r.override.source.length, characters: r.override.text.length }, req);
    send(res, r, { override: r.override });
  }));
  app.post('/admin/i18n/overrides/delete', ah(async (req, res) => {
    const r = await translator.overrideDelete(req.body || {});
    if (r.ok) await record('Deleted a translation', { lang: String(req.body.lang || '').slice(0, 10) }, req);
    send(res, r, {});
  }));
  app.post('/admin/i18n/cache/stats', ah(async (req, res) => res.json({ status: 'success', ...(await translator.cacheStats()) })));
  app.post('/admin/i18n/cache/clear', ah(async (req, res) => {
    const r = await translator.cacheClear((req.body || {}).lang);
    await record('Cleared the translation cache', { lang: String((req.body || {}).lang || 'all').slice(0, 10), deleted: r.deleted }, req);
    res.json({ status: 'success', ...r });
  }));
  app.post('/admin/i18n/usage', ah(async (req, res) => res.json({ status: 'success', usage: await translator.usage() })));
};

exports._test = handles;
exports.counts = () => (handles.support ? handles.support.counts() : Promise.resolve({ supportOpen: 0, supportUnread: 0 }));
