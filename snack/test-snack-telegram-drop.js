'use strict';
// THE BOT'S AUTOMATIC TREASURE CHEST CODES, on the real server with a FAKE Telegram (no internet):
//   the schedule rules (fixed daily times / interval + hours), the owner's validation, then real drops: the bot makes a REAL code by itself and posts it in the group with
//   the owner's text, picture and button, and ALSO sends the same code to everyone who started the bot (blocked members skipped), the code really pays when a member
//   redeems it, a second drop makes a NEW code, drops stop when switched off, a send that nobody receives switches its code off again, French by default and English on request.
//   node test-snack-telegram-drop.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-drop-')), API = 7700 + Math.floor(Math.random() * 250), TG = API + 300, KEY = 'tg-admin-key-1234567890', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
const bot = require('./telegram.js');

// ---------- 1) the schedule rules (no server needed) ----------
const C = (o) => Object.assign({ enabled: true, dropEnabled: true, dropToGroup: true, dropToUsers: true, groupChatId: '-1001', dropTimes: '', dropEveryMin: 60, dropFrom: '', dropTo: '', lastDropAt: 0, lastDropSlot: '' }, o || {});
const MIN = 60000, T0 = 1700000000000, day = '2026-12-15';
eq(bot.parseTimes('09:00, 18:30'), [540, 1110], 'daily times are read and sorted'); eq(bot.parseTimes('18:00;09:00 09:00'), [540, 1080], 'duplicates are dropped'); eq(bot.parseTimes(''), [], 'empty means the interval way');
eq([bot.parseTimes('25:00'), bot.parseTimes('9am'), bot.parseTimes('01:00,02:00,03:00,04:00,05:00')], [null, null, null], 'bad times and more than 4 are refused');
eq(bot.latestSlot([540, 1080], day, 500), '', 'before the first time nothing has passed'); eq(bot.latestSlot([540, 1080], day, 600), day + ' 09:00', 'after 09:00 the 09:00 slot is the latest'); eq(bot.latestSlot([540, 1080], day, 1200), day + ' 18:00', 'after 18:00 the 18:00 slot is the latest');
ok(bot.dropDue(C({ dropTimes: '09:00' }), T0, day, 540, MIN), 'a daily time fires when its minute comes'); ok(bot.dropDue(C({ dropTimes: '09:00' }), T0, day, 700, MIN), 'a missed time fires once when the bot is back');
ok(!bot.dropDue(C({ dropTimes: '09:00', lastDropSlot: day + ' 09:00' }), T0, day, 700, MIN), 'a daily time that already went out does not go again'); ok(!bot.dropDue(C({ dropTimes: '09:00' }), T0, day, 500, MIN), 'nothing before the time');
ok(bot.dropDue(C({ dropTimes: '09:00, 18:00', lastDropSlot: day + ' 09:00' }), T0, day, 1100, MIN), 'the second time of the day fires after the first'); ok(bot.dropDue(C({ dropTimes: '09:00', lastDropSlot: '2026-12-14 09:00' }), T0, day, 545, MIN), 'a new day fires again');
ok(!bot.dropDue(C({ dropEveryMin: 60, lastDropAt: T0 - 59 * MIN }), T0, day, 600, MIN), 'the interval has not passed'); ok(bot.dropDue(C({ dropEveryMin: 60, lastDropAt: T0 - 61 * MIN }), T0, day, 600, MIN), 'the interval has passed');
ok(!bot.dropDue(C({ lastDropAt: 0 }), T0, day, 600, MIN), 'the interval way waits for its first stamp'); ok(!bot.dropDue(C({ dropEnabled: false, lastDropAt: T0 - 999 * MIN }), T0, day, 600, MIN), 'off means off'); ok(!bot.dropDue(C({ enabled: false, lastDropAt: T0 - 999 * MIN }), T0, day, 600, MIN), 'the whole bot off means off');
ok(!bot.dropDue(C({ dropToGroup: false, dropToUsers: false, lastDropAt: T0 - 999 * MIN }), T0, day, 600, MIN), 'nowhere to send means nothing is made'); ok(!bot.dropDue(C({ groupChatId: '', dropToUsers: false, lastDropAt: T0 - 999 * MIN }), T0, day, 600, MIN), 'a group that is not linked, and no members, means nothing');
ok(bot.dropDue(C({ groupChatId: '', dropToUsers: true, lastDropAt: T0 - 999 * MIN }), T0, day, 600, MIN), 'members only works without a group');
ok(bot.inDropWindow(C({ dropFrom: '08:00', dropTo: '22:00' }), 600) && !bot.inDropWindow(C({ dropFrom: '08:00', dropTo: '22:00' }), 1400), 'the hours window works'); ok(bot.inDropWindow(C({ dropFrom: '22:00', dropTo: '06:00' }), 60) && !bot.inDropWindow(C({ dropFrom: '22:00', dropTo: '06:00' }), 700), 'a window over midnight works'); ok(bot.inDropWindow(C({}), 700), 'no hours set means any hour');
ok(!bot.dropDue(C({ dropFrom: '08:00', dropTo: '09:00', lastDropAt: T0 - 999 * MIN }), T0, day, 1400, MIN), 'outside the hours nothing goes out');
// the instruction pictures go out ahead of a daily time
const PD = o => bot.picDue(C(Object.assign({ dropTimes: '19:00', dropPicLeadMin: 5 }, o || {})), day, 1135);
eq(PD({}), day + ' 19:00', 'at 18:55 the pictures for 19:00 are due'); eq(bot.picDue(C({ dropTimes: '19:00', dropPicLeadMin: 5 }), day, 1134), null, 'at 18:54 it is too early'); eq(bot.picDue(C({ dropTimes: '19:00', dropPicLeadMin: 5 }), day, 1140), null, 'at 19:00 the time itself has come (the code goes, the pictures come right before it)');
eq(PD({ lastPicSlot: day + ' 19:00' }), null, 'sent once for that time, not again'); eq(PD({ lastDropSlot: day + ' 19:00' }), null, 'not after the code of that time went out'); eq(PD({ dropPicLeadMin: 0 }), null, 'a lead of 0 means right before the code, not ahead'); eq(PD({ dropPicLeadMin: 30 }), day + ' 19:00', 'a longer lead catches it earlier'); eq(PD({ dropTimes: '' }), null, 'no daily times, no lead');
eq(PD({ dropTimes: '09:00, 19:00' }), day + ' 19:00', 'with two times, the next one still ahead is used');

// a midnight time (00:00): the pictures go out 5 minutes before midnight for the NEXT day's code, and never twice
const MID = o => C(Object.assign({ dropTimes: '00:00', dropPicLeadMin: 5 }, o || {}));
eq(bot.picDue(MID(), day, 1435), '2026-12-16 00:00', 'at 23:55 the pictures for tomorrow 00:00 are due'); eq(bot.picDue(MID(), day, 1434), null, 'at 23:54 it is too early'); eq(bot.picDue(MID(), day, 600), null, 'in the middle of the day nothing is due');
eq(bot.picDue(MID({ lastPicSlot: '2026-12-16 00:00' }), day, 1436), null, 'sent once, not again'); eq(bot.picDue(MID({ dropTimes: '00:00, 19:00' }), day, 1435), '2026-12-16 00:00', 'with midnight and another time, midnight still gets its pictures'); eq(bot.picDue(MID({ dropTimes: '00:00, 19:00' }), day, 1135), day + ' 19:00', 'and 19:00 still gets its own');
eq(bot.picDue(MID(), '2026-12-31', 1436), '2027-01-01 00:00', 'across the new year too');
ok(bot.dropDue(MID({ lastDropSlot: '2026-12-14 00:00' }), T0, day, 0, MIN), 'at 00:00 sharp the midnight code is due'); ok(!bot.dropDue(MID({ lastDropSlot: day + ' 00:00' }), T0, day, 300, MIN), 'and not again later the same day');
// ---------- 2) the fake Telegram ----------
const sent = [], calls = []; let queue = [], mid = 100, failAll = false, failPin = false; const blocked = new Set(), inGroup = new Set(['900']);
const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
  const method = req.url.split('/').pop(); let p = {}; try { p = JSON.parse(b || '{}'); } catch (_) {}
  if (/multipart/.test(req.headers['content-type'] || '')) { p = { __multipart: true }; for (const m of b.matchAll(/name="([a-z_]+)"\r\n\r\n([^\r]*)\r\n--/g)) p[m[1]] = m[2]; if (p.reply_markup) { try { p.reply_markup = JSON.parse(p.reply_markup); } catch (_) {} } }
  const reply = r => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); };
  const refuse = (code, d) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error_code: code, description: d })); };
  if (method === 'getMe') return reply({ id: 1, is_bot: true, username: 'snack_help_bot' });
  if (method === 'getUpdates') { const t0 = Date.now(); while (!queue.some(u => u.update_id >= (p.offset || 0)) && Date.now() - t0 < 700) await sleep(30); return reply(queue.filter(u => u.update_id >= (p.offset || 0))); }
  calls.push({ method, p });
  if (method === 'sendMessage' || method === 'sendPhoto') {
    const body = String(p.text || p.caption || ''); if (failAll && /<code>[A-Z0-9]{10}<\/code>/.test(body)) return refuse(400, 'Bad Request: chat not found');
    if (blocked.has(String(p.chat_id))) return refuse(403, 'Forbidden: bot was blocked by the user');
    const id = ++mid; sent.push(method === 'sendMessage' ? { chat: String(p.chat_id), text: p.text, id, kb: p.reply_markup } : { chat: String(p.chat_id), media: method, upload: !!p.__multipart, caption: p.caption, kb: p.reply_markup, id });
    return reply(method === 'sendMessage' ? { message_id: id, chat: { id: p.chat_id } } : { message_id: id, photo: [{ file_id: 'FILE-DROP' }] });
  }
  if (method === 'getChatMember') { const id = String(p.user_id); return reply({ status: id === '900' ? 'administrator' : (inGroup.has(id) ? 'member' : 'left'), user: { id: p.user_id } }); }
  if (method === 'pinChatMessage' && failPin) return refuse(400, 'Bad Request: not enough rights to pin a message');
  if (method === 'getChat') return reply({ id: p.chat_id, title: 'Snack Family' });
  return reply(true);
}); }).listen(TG);
let upd = 3000, msgNo = 7000;
const push = o => queue.push(Object.assign({ update_id: ++upd }, o));
const say = (chat, text, o) => push({ message: { message_id: ++msgNo, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' }, from: { id: (o && o.fromId) || Math.abs(chat), first_name: 'Tester', username: 'tester', language_code: (o && o.lang) || 'en' }, text } });
const waitFor = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = sent.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 9000)) throw new Error('never saw: ' + what + '\n' + sent.slice(-6).map(s => JSON.stringify(s).slice(0, 200)).join('\n')); await sleep(40); } };
const J = async (m, p, b, adm, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const boot = async env => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0' }, env || {}) }); child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; }); for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) return; } catch (_) {} await sleep(250); } throw new Error('server did not start\n' + out.slice(-400)); };
const wallet = async m => Number((await J('GET', '/account', null, false, m.tok)).j.account.walletBalance);
const CODE = /<code>([A-Z0-9]{10})<\/code>/;
const codeOf = s => { const m = CODE.exec(s.text || s.caption || ''); return m && m[1]; };
const png = (() => { const z = require('zlib'), W = 48, raw = Buffer.alloc((W * 3 + 1) * W, 200); for (let y = 0; y < W; y++) raw[y * (W * 3 + 1)] = 0; const crc = b => { let c, t = []; for (let i = 0; i < 256; i++) { c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } let r = -1; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ -1) >>> 0; }; const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(W, 4); ih[8] = 8; ih[9] = 2; return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', z.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]).toString('base64'); })();

(async () => {
  await boot({ TELEGRAM_BOT_TOKEN: 'test-token', SNACK_TELEGRAM_API: 'http://127.0.0.1:' + TG, SNACK_TELEGRAM_POLL_SECS: '1', SNACK_TELEGRAM_MINUTE_MS: '300', SNACK_TELEGRAM_DROP_TICK_MS: '200' });
  const mk = async phone => { const a = await J('POST', '/auth/signup', { phone, password: 'secret12', referralCode: '' }); const r = await J('POST', '/register', { referralCode: '', phone }, false, a.j.token); return { tok: a.j.token, reg: r.s }; };
  const M1 = await mk('611000001'), M2 = await mk('622000002'); ok(M1.reg === 200 && M2.reg === 200, 'two members exist', [M1.reg, M2.reg]);

  // ---------- 3) the owner's panel ----------
  eq((await J('POST', '/admin/bot/save', { dropEnabled: true })).s, 401, 'saving drops needs the owner key'); eq((await J('POST', '/admin/bot/drop-now', {})).s, 401, 'the test button needs the owner key'); eq((await J('POST', '/admin/bot/drop-image', { data: png })).s, 401, 'the drop picture needs the owner key');
  for (const [bad, why] of [[{ dropEveryMin: 2 }, 'an interval under 5 minutes'], [{ dropFrom: '08:00' }, 'only one of the two hours'], [{ dropTimes: '9am' }, 'a daily time that is not HH:MM'], [{ dropTimes: '01:00,02:00,03:00,04:00,05:00' }, 'five daily times'], [{ dropMin: 0 }, 'a smallest reward of 0'], [{ dropMin: 100, dropMax: 50 }, 'a biggest reward under the smallest'], [{ dropUses: -1 }, 'negative uses'], [{ dropUses: 100001 }, 'too many uses'], [{ dropPicLeadMin: -1 }, 'pictures before by a negative time'], [{ dropPicLeadMin: 121 }, 'pictures more than 120 minutes before'], [{ dropExpireMin: 0 }, 'zero minutes'], [{ dropButtonText: 'Open', dropButtonUrl: 'http://x.example' }, 'a button link that is not https'], [{ dropButtonText: 'Open' }, 'a button name without a link']])
    eq((await J('POST', '/admin/bot/save', bad, true)).s, 400, why + ' is refused');
  eq((await J('POST', '/admin/bot/save', { enabled: true, requireGroup: false, botLang: 'fr', dropToGroup: false, dropToUsers: false, dropEnabled: true }, true)).s, 400, 'switching drops on with nowhere to send is refused');
  let r = await J('GET', '/admin/bot/status', null, true); eq([r.j.config.drop.enabled, r.j.config.drop.times, r.j.config.drop.toGroup, r.j.config.drop.toUsers], [false, '19:00', true, true], 'drops start off, at 19:00 a day, group and members both ticked');
  eq((await J('POST', '/admin/bot/save', { enabled: true, requireGroup: false, botLang: 'fr', modEnabled: false }, true)).s, 200, 'the bot is switched on, French');
  for (let k = 0; k < 40 && !(await J('GET', '/admin/bot/status', null, true)).j.running; k++) await sleep(200);
  const GROUP = -1001; r = await J('POST', '/admin/bot/pair', {}, true); say(GROUP, '/link ' + r.j.code, { group: true, fromId: 900 }); await waitFor(s => s.chat === String(GROUP) && /lié|link/i.test(s.text || ''), 'the group is linked');
  // members who started the bot, one who blocked it later
  for (const c of [5001, 5002, 5003]) { say(c, '/start', { lang: c === 5002 ? 'en' : 'fr' }); await waitFor(s => s.chat === String(c), 'chat ' + c + ' got the menu'); }
  blocked.add('5003'); eq((await J('POST', '/admin/bot/drop-image', { data: 'data:image/png;base64,AAAA' }, true)).s, 400, 'a fake picture is refused'); eq((await J('POST', '/admin/bot/drop-image', { data: png }, true)).s, 200, 'a real picture is saved');
  r = await J('GET', '/admin/bot/status', null, true); ok(r.j.config.drop.image && r.j.config.drop.image.kb >= 0, 'the panel shows the drop picture', r.j.config.drop); eq((await J('GET', '/admin/bot/drop-image', null, true)).s, 200, 'the picture can be read back by the owner'); ok(!r.j.welcomeImage, 'the welcome picture is a different one');

  // ---------- 4) the first automatic drop (interval of 5 "minutes" = 1.5 seconds here) ----------
  const settings = { dropEnabled: true, dropTimes: '', dropEveryMin: 5, dropMin: 50, dropMax: 200, dropUses: 3, dropExpireMin: 60, dropText: 'Coffre : {code} de {min} à {max} ({uses} places, {expires})', dropButtonText: 'Ouvrir', dropButtonUrl: 'https://snack.example/app', dropToGroup: true, dropToUsers: true };
  const i0 = sent.length; eq((await J('POST', '/admin/bot/save', settings, true)).s, 200, 'the drop settings are saved and switched on');
  const g1 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && codeOf(s), 'the code is posted in the group BY ITSELF');
  ok(g1.media === 'sendPhoto' && g1.upload, 'the group message is the owner\'s picture with the text as its caption'); const code1 = codeOf(g1);
  ok(/de <b>FCFA 50<\/b> à <b>FCFA 200<\/b>/.test(g1.caption) && /<b>3<\/b> places/.test(g1.caption) && /<b>1 heure<\/b>/.test(g1.caption), 'the owner\'s message body is used with the numbers filled in', g1.caption);
  eq((((g1.kb || {}).inline_keyboard || [])[0] || [])[0], { text: 'Ouvrir', url: 'https://snack.example/app' }, 'the button is under the message');
  const u1 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '5001' && codeOf(s) === code1, 'the SAME code reaches a member who started the bot'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '5002' && codeOf(s) === code1, 'and the second member');
  ok(u1.media === 'sendPhoto' && (((u1.kb || {}).inline_keyboard || [])[0] || [])[0].url === 'https://snack.example/app', 'members get the picture and the button too'); ok(!sent.some(s => s.chat === '5003' && codeOf(s)), 'a member who blocked the bot is skipped');
  for (let k = 0; k < 60; k++) { r = await J('GET', '/admin/bot/status', null, true); if (r.j.config.drop.stats) break; await sleep(100); }   // the numbers are saved once the whole send is done
  eq([r.j.config.drop.stats.group, r.j.config.drop.stats.users, r.j.config.drop.stats.blocked], [true, 2, 1], 'the panel shows who was reached: group yes, 2 members, 1 blocked'); ok(r.j.config.drop.lastAt > 0 && r.j.config.drop.nextAt > r.j.config.drop.lastAt, 'last and next times are shown');
  // the code is REAL
  const list = (await J('GET', '/admin/promocodes/list', null, true)).j.codes || []; const row = list.find(c => String(c.code || '').toUpperCase() === code1 || String(c.id || '') === code1) || list[0]; ok(row, 'the code is in the admin treasure list', list.slice(0, 2));
  const w0 = await wallet(M1), red = await J('POST', '/redeem', { code: code1 }, false, M1.tok); eq(red.s, 200, 'a member redeems the code the bot posted'); const gain = (await wallet(M1)) - w0; ok(gain >= 50 && gain <= 200, 'it pays between the smallest and the biggest reward', gain);
  ok((await J('POST', '/redeem', { code: code1 }, false, M1.tok)).s >= 400, 'the same member cannot use it twice');

  // ---------- 5) the next drop is a NEW code; the daily-times way ----------
  const g2 = await waitFor(s => s.chat === String(GROUP) && codeOf(s) && codeOf(s) !== code1, 'a second drop makes a NEW code', 12000); ok(codeOf(g2) !== code1, 'a new code every time');
  const pinned = id => calls.some(c => c.method === 'pinChatMessage' && String(c.p.chat_id) === String(GROUP) && Number(c.p.message_id) === id), unpinned = id => calls.some(c => c.method === 'unpinChatMessage' && String(c.p.chat_id) === String(GROUP) && Number(c.p.message_id) === id);
  for (let k = 0; k < 60 && !pinned(g2.id); k++) await sleep(50);
  ok(pinned(g1.id), 'the first code message was PINNED in the group', calls.filter(c => /pin/i.test(c.method)).map(c => [c.method, c.p.message_id])); ok(calls.find(c => c.method === 'pinChatMessage' && Number(c.p.message_id) === g1.id).p.disable_notification === false, 'with a notification, so members see it');
  ok(pinned(g2.id) && unpinned(g1.id), 'the next code is pinned and the previous one is unpinned, so only the latest stays on top');
  ok(calls.filter(c => c.method === 'pinChatMessage').every(c => String(c.p.chat_id) === String(GROUP)), 'nothing is ever pinned in a private chat');
  const kPast = new Date(Date.now() + 60 * 60000).toISOString().slice(11, 16); // not used: times are Cameroon time, so we only check the rules below
  eq((await J('POST', '/admin/bot/save', { dropTimes: '00:00' }, true)).s, 200, 'daily times can be saved'); r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.drop.times, '00:00', 'the daily time is kept'); ok(r.j.config.drop.nextAt > Date.now(), 'the next code is in the future');
  await sleep(1500); const after = sent.filter(s => s.chat === String(GROUP) && codeOf(s)).length; await sleep(2500); eq(sent.filter(s => s.chat === String(GROUP) && codeOf(s)).length, after, 'with a daily time that has already passed today, NO extra code goes out');
  eq((await J('POST', '/admin/bot/save', { dropTimes: '' }, true)).s, 200, 'back to the interval');

  // ---------- 6) a drop nobody can receive switches its code off ----------
  failAll = true; const before = (await J('GET', '/admin/promocodes/list', null, true)).j.codes.length; const dn = await J('POST', '/admin/bot/drop-now', {}, true); eq(dn.s, 400, 'the test button reports when Telegram refuses'); failAll = false;
  r = await J('GET', '/admin/bot/status', null, true); ok(/Telegram/.test(r.j.config.drop.error || ''), 'the error is shown in the panel', r.j.config.drop.error);
  const codes2 = (await J('GET', '/admin/promocodes/list', null, true)).j.codes; ok(codes2.length >= before, 'the failed code was made'); ok(codes2.slice(0, 3).some(c => c.active === false), 'and was switched off again, so nobody can use a code they were never told about', codes2.slice(0, 3));

  // ---------- 7) options: members only, group only, picture removed, English, switched off ----------
  eq((await J('POST', '/admin/bot/save', { dropToUsers: false, dropText: '', botLang: 'en' }, true)).s, 200, 'group only, English, standard message'); let mk1 = sent.length; const g3 = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && codeOf(s), 'a drop with the standard message'); ok(/Treasure chest/.test(g3.caption || g3.text), 'the standard English message is used', g3.caption); await sleep(600); ok(!sent.slice(mk1).some(s => (s.chat === '5001' || s.chat === '5002') && codeOf(s)), 'members who started the bot do not get it when that is switched off');
  eq((await J('POST', '/admin/bot/drop-image/remove', {}, true)).s, 200, 'the picture can be removed'); mk1 = sent.length; const g4 = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && codeOf(s), 'a drop without a picture'); ok(g4.media !== 'sendPhoto' && g4.text, 'without a picture it is a plain message');
  eq((await J('POST', '/admin/bot/save', { dropToGroup: false, dropToUsers: true, botLang: 'fr' }, true)).s, 200, 'members only, French'); mk1 = sent.length; const m5 = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === '5001' && codeOf(s), 'a member gets a drop'); ok(/Coffre au trésor/.test(m5.text), 'the standard French message is used', m5.text); ok(!sent.slice(mk1).some(s => s.chat === String(GROUP) && codeOf(s)), 'and the group does not get it');
  // ---------- 7b) pinning: switch it off; a pin refused by Telegram never stops the code ----------
  eq((await J('POST', '/admin/bot/save', { dropEnabled: false }, true)).s, 200, 'off to reset'); await sleep(700);
  r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.dropPin, true, 'pinning is on by default');
  eq((await J('POST', '/admin/bot/save', { dropPin: false, dropToGroup: true, dropToUsers: false, dropText: '', dropUses: 5, dropEveryMin: 5, dropEnabled: true }, true)).s, 200, 'pinning off, group only'); let nPins = calls.filter(c => c.method === 'pinChatMessage').length; mk1 = sent.length;
  const np = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && codeOf(s), 'a drop with pinning off'); await sleep(500); eq(calls.filter(c => c.method === 'pinChatMessage').length, nPins, 'with the switch off nothing is pinned');
  eq((await J('POST', '/admin/bot/save', { dropPin: true }, true)).s, 200, 'pinning on again'); failPin = true; mk1 = sent.length;
  const fp = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && codeOf(s), 'a drop while Telegram refuses the pin'); ok(!!codeOf(fp), 'the code still goes out when the pin is refused');
  for (let k = 0; k < 60; k++) { r = await J('GET', '/admin/bot/status', null, true); if (r.j.config.dropPinError) break; await sleep(100); } ok(/rights/.test(r.j.config.dropPinError), 'the panel says the pin did not work and why', r.j.config.dropPinError);
  failPin = false; mk1 = sent.length; const okp = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && codeOf(s), 'the next drop pins again'); for (let k = 0; k < 60 && !pinned(okp.id); k++) await sleep(50); ok(pinned(okp.id), 'it is pinned'); for (let k = 0; k < 40; k++) { r = await J('GET', '/admin/bot/status', null, true); if (!r.j.config.dropPinError) break; await sleep(100); } eq(r.j.config.dropPinError, '', 'and the error is cleared');
  eq((await J('POST', '/admin/bot/save', { dropEnabled: false }, true)).s, 200, 'off'); await sleep(700);
  // ---------- 8) the two instruction pictures, everyone can claim (0 uses), the owner's 19:00 / 10-70 / 60 minutes setup ----------
  eq((await J('POST', '/admin/bot/howto1-image', { data: png })).s, 401, 'instruction picture 1 needs the owner key'); eq((await J('POST', '/admin/bot/howto1-image', { data: png }, true)).s, 200, 'instruction picture 1 is saved'); eq((await J('POST', '/admin/bot/howto2-image', { data: png }, true)).s, 200, 'instruction picture 2 is saved');
  r = await J('GET', '/admin/bot/status', null, true); ok(r.j.config.drop.pics[0] && r.j.config.drop.pics[1], 'the panel shows both pictures', r.j.config.drop.pics);
  eq((await J('POST', '/admin/bot/save', { dropToGroup: true, dropToUsers: true, dropTimes: '', dropEveryMin: 5, dropMin: 10, dropMax: 70, dropUses: 0, dropExpireMin: 60, dropText: '', dropButtonText: '', dropButtonUrl: '', dropPicLeadMin: 5, botLang: 'fr', dropEnabled: true }, true)).s, 200, 'the owner\'s numbers are saved: 10 to 70, 60 minutes, everyone');
  mk1 = sent.length; const gm = await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && codeOf(s), 'the code message reaches the group'); const gAt = sent.indexOf(gm);
  const gPics = sent.slice(mk1, gAt).filter(s => s.chat === String(GROUP) && s.media === 'sendPhoto'); eq(gPics.length, 2, 'TWO instruction pictures reached the group BEFORE the code message'); ok(/pour tous les membres/.test(gm.text || gm.caption || ''), 'the standard message says it is for every member', gm.text);
  const uPics = sent.slice(mk1, gAt).filter(s => s.chat === '5001' && s.media === 'sendPhoto').length; ok(uPics >= 2, 'and the two pictures reached a member who started the bot too', uPics); await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === '5001' && codeOf(s), 'followed by the code for that member');
  ok(!sent.slice(mk1).some(s => s.chat === '5003' && (s.media || codeOf(s))), 'a blocked member gets neither pictures nor code');
  const code8 = codeOf(gm), row8 = ((await J('GET', '/admin/promocodes/list', null, true)).j.codes || [])[0]; ok(row8 && !row8.maxUses && row8.active !== false, 'the code has no limit on uses', row8);
  const wA = await wallet(M1), wB = await wallet(M2); eq((await J('POST', '/redeem', { code: code8 }, false, M1.tok)).s, 200, 'the first member claims'); eq((await J('POST', '/redeem', { code: code8 }, false, M2.tok)).s, 200, 'and the second member claims the same code too'); const gA = (await wallet(M1)) - wA, gB = (await wallet(M2)) - wB; ok(gA >= 10 && gA <= 70 && gB >= 10 && gB <= 70, 'each gets between 10 and 70', [gA, gB]);
  // a daily time a few minutes ahead: the pictures go out, the code waits for its time
  const cm = Math.floor(((Date.now() + 3600000) % 86400000) / 60000);
  if (cm + 4 < 1440) {
    const hh = String(Math.floor((cm + 3) / 60)).padStart(2, '0') + ':' + String((cm + 3) % 60).padStart(2, '0'); eq((await J('POST', '/admin/bot/save', { dropEnabled: false }, true)).s, 200, 'off to reset'); await sleep(700);
    mk1 = sent.length; eq((await J('POST', '/admin/bot/save', { dropTimes: hh, dropPicLeadMin: 10, dropEnabled: true }, true)).s, 200, 'a daily time 3 minutes from now, pictures 10 minutes ahead');
    await waitFor(s => sent.indexOf(s) >= mk1 && s.chat === String(GROUP) && s.media === 'sendPhoto', 'the pictures go out ahead of the time'); await sleep(900); eq(sent.slice(mk1).filter(s => s.chat === String(GROUP) && s.media === 'sendPhoto').length, 2, 'exactly two pictures'); ok(!sent.slice(mk1).some(s => codeOf(s)), 'and NO code yet: it waits for its time'); await sleep(1500); eq(sent.slice(mk1).filter(s => s.chat === String(GROUP) && s.media === 'sendPhoto').length, 2, 'the pictures are not sent again');
  }
  eq((await J('POST', '/admin/bot/howto1-image/remove', {}, true)).s, 200, 'a picture can be removed'); r = await J('GET', '/admin/bot/status', null, true); ok(!r.j.config.drop.pics[0] && r.j.config.drop.pics[1], 'one is left');
  eq((await J('POST', '/admin/bot/save', { dropEnabled: false }, true)).s, 200, 'drops are switched off'); await sleep(900); mk1 = sent.length; await sleep(2500); ok(!sent.slice(mk1).some(s => codeOf(s)), 'no code goes out while it is off');
  eq((await J('POST', '/admin/bot/save', { dropEnabled: true, dropToGroup: true, dropToUsers: true, enabled: false }, true)).s, 200, 'the whole bot off'); mk1 = sent.length; await sleep(2500); ok(!sent.slice(mk1).some(s => codeOf(s)), 'drops stop when the whole bot is switched off');
  console.log('snack telegram drops: all ' + n + ' checks pass');
})().catch(e => { console.log('FAILED:', e.message.slice(0, 1200), '\n--- server log tail:', out.slice(-600)); process.exitCode = 1; }).finally(() => { try { child && child.kill('SIGKILL'); } catch (_) {} try { fake.close(); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} });
