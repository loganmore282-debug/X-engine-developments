'use strict';
// THE BOT'S MESSAGE FORMATS SENT BY THE OWNER, on the real server with a FAKE Telegram (no internet):
//   the owner types their Telegram ID in the admin panel, sends the bot a message (text / picture + caption, bold, links, animated emoji, "Button: Name | https://..." lines) and taps
//   "save as the welcome message" or "save as the treasure chest message". Only that account is listened to. Pictures are downloaded and checked.
//   node test-snack-telegram-format.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-fmt-')), API = 8000 + Math.floor(Math.random() * 250), TG = API + 300, KEY = 'tg-admin-key-1234567890', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
const bot = require('./telegram.js');

const png = (() => { const z = require('zlib'), W = 48, raw = Buffer.alloc((W * 3 + 1) * W, 200); for (let y = 0; y < W; y++) raw[y * (W * 3 + 1)] = 0; const crc = b => { let c, t = []; for (let i = 0; i < 256; i++) { c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } let r = -1; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ -1) >>> 0; }; const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(W, 4); ih[8] = 8; ih[9] = 2; return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', z.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]).toString('base64'); })();

// ---------- 2) the fake Telegram ----------
const sent = [], calls = []; let queue = [], mid = 100, failAll = false; const blocked = new Set(), inGroup = new Set(['900']);
const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
  if (req.url.startsWith('/file/bot')) { const id = req.url.split('/').pop().replace(/\..*$/, ''); res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(id === 'GOOD' ? Buffer.from(png.split(',')[1], 'base64') : Buffer.from('this is not a picture, just words that are long enough to pass the size check ........................................................................')); }
  const method = req.url.split('/').pop(); let p = {}; try { p = JSON.parse(b || '{}'); } catch (_) {}
  if (/multipart/.test(req.headers['content-type'] || '')) { p = { __multipart: true }; for (const m of b.matchAll(/name="([a-z_]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) p[m[1]] = m[2]; if (p.reply_markup) { try { p.reply_markup = JSON.parse(p.reply_markup); } catch (_) {} } }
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
  if (method === 'getChat') return reply({ id: p.chat_id, title: 'Snack Family' });
  if (method === 'getFile') return reply({ file_id: p.file_id, file_path: 'photos/' + p.file_id + '.png', file_size: 5000 });
  return reply(true);
}); }).listen(TG);
let upd = 3000, msgNo = 7000;
const push = o => queue.push(Object.assign({ update_id: ++upd }, o));
const say = (chat, text, o) => push({ message: { message_id: ++msgNo, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' }, from: { id: (o && o.fromId) || Math.abs(chat), first_name: 'Tester', username: 'tester', language_code: (o && o.lang) || 'en' }, text } });
const waitFor = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = sent.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 9000)) throw new Error('never saw: ' + what + '\n' + sent.slice(-6).map(s => JSON.stringify(s).slice(0, 200)).join('\n')); await sleep(40); } };
const tap = (chat, data, o) => push({ callback_query: { id: 'cb' + upd, data, from: { id: (o && o.fromId) || chat, first_name: 'Tester', language_code: 'en' }, message: { message_id: 1, chat: { id: chat, type: 'private' } } } });
const raw = (chat, o, from) => push({ message: Object.assign({ message_id: ++msgNo, chat: { id: chat, type: 'private' }, from: { id: from || chat, first_name: 'Tester', language_code: 'en' } }, o) });
const J = async (m, p, b, adm, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const boot = async env => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0' }, env || {}) }); child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; }); for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) return; } catch (_) {} await sleep(250); } throw new Error('server did not start\n' + out.slice(-400)); };
const wallet = async m => Number((await J('GET', '/account', null, false, m.tok)).j.account.walletBalance);
const CODE = /<code>([A-Z0-9]{10})<\/code>/;
const codeOf = s => { const m = CODE.exec(s.text || s.caption || ''); return m && m[1]; };

// ---------- 1) the pure helpers ----------
const E = (type, offset, length, x) => Object.assign({ type, offset, length }, x || {});
eq(bot.entitiesToMarkup('Hello World', [E('bold', 0, 5)]), '<b>Hello</b> World', 'bold becomes <b>');
eq(bot.entitiesToMarkup('abcdef', [E('bold', 0, 4), E('italic', 2, 4)]), '<b>ab<i>cd</i></b><i>ef</i>', 'overlapping styles are closed and re-opened so the tags stay balanced');
eq(bot.entitiesToMarkup('🔥 Hi', [E('custom_emoji', 0, 2, { custom_emoji_id: '5368324170671202286' })]), '[[5368324170671202286|🔥]] Hi', 'an animated emoji keeps its ID (UTF-16 offsets)');
eq(bot.entitiesToMarkup('🔥 bold', [E('bold', 3, 4)]), '🔥 <b>bold</b>', 'offsets after an emoji are right');
eq(bot.entitiesToMarkup('go there', [E('text_link', 3, 5, { url: 'https://x.example/a?b=1&c=2' })]), 'go <a href="https://x.example/a?b=1&c=2">there</a>', 'a link is kept');
eq(bot.entitiesToMarkup('go there', [E('text_link', 3, 5, { url: 'javascript:alert(1)' })]), 'go there', 'a link that is not http(s) is dropped');
eq(bot.entitiesToMarkup('plain', []), 'plain', 'no entities, same text');
eq(bot.fmtRich('<b>Hi</b> <script>x</script> 1 < 2'), '<b>Hi</b> &lt;script&gt;x&lt;/script&gt; 1 &lt; 2', 'only the safe tags are let through, everything else is escaped');
eq(bot.fmtRich('<b>Hi'), '&lt;b&gt;Hi', 'an unbalanced tag is shown as text, so Telegram never refuses the message'); eq(bot.fmtRich('<b>Hi<i></b></i>'), '&lt;b&gt;Hi&lt;i&gt;&lt;/b&gt;&lt;/i&gt;', 'crossed tags are shown as text');
eq(bot.fmtRich('<a href="javascript:alert(1)">x</a>'), '&lt;a href="javascript:alert(1)"&gt;x&lt;/a&gt;', 'a script link stays escaped'); eq(bot.fmtRich('<a href="https://ok.example/p?x=1&y=2">go</a>'), '<a href="https://ok.example/p?x=1&amp;y=2">go</a>', 'a good link is allowed');
eq(bot.fmtRich('hi [[5368324170671202286|🔥]]'), 'hi <tg-emoji emoji-id="5368324170671202286">🔥</tg-emoji>', 'the animated emoji code becomes <tg-emoji>');
eq(bot.splitButtons('Hello\n\nButton: Register now | https://a.example/x\nBouton : Aide | http://b.example'), { text: 'Hello', buttons: [{ text: 'Register now', url: 'https://a.example/x' }, { text: 'Aide', url: 'http://b.example' }] }, 'button lines at the end become buttons (English or French word) and leave the text');
eq(bot.splitButtons('No buttons here\nButton: x | nothttp'), { text: 'No buttons here\nButton: x | nothttp', buttons: [] }, 'a bad line is just text');

(async () => {
  await boot({ TELEGRAM_BOT_TOKEN: 'test-token', SNACK_TELEGRAM_API: 'http://127.0.0.1:' + TG, SNACK_TELEGRAM_POLL_SECS: '1' });
  const OWNER = 7777777, GROUP = -1001; let r;
  eq((await J('POST', '/admin/bot/save', { ownerTgId: '7777777' })).s, 401, 'saving the ID needs the owner key');
  for (const bad of ['abc', '123', '1234567890123456', '12 34 56']) eq((await J('POST', '/admin/bot/save', { ownerTgId: bad }, true)).s, 400, 'the ID "' + bad + '" is refused');
  eq((await J('POST', '/admin/bot/save', { enabled: true, requireGroup: false, botLang: 'fr', modEnabled: false, welcomeEnabled: true }, true)).s, 200, 'the bot is on, French');
  for (let k = 0; k < 40 && !(await J('GET', '/admin/bot/status', null, true)).j.running; k++) await sleep(200);
  r = await J('POST', '/admin/bot/pair', {}, true); say(GROUP, '/link ' + r.j.code, { group: true, fromId: 900 }); await waitFor(s => s.chat === String(GROUP) && /lié|link/i.test(s.text || ''), 'the group is linked');

  // ---------- 2) who is listened to ----------
  let i0 = sent.length; say(7001, '/myid'); const my = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '7001', '/myid answers anyone'); ok(/<code>7001<\/code>/.test(my.text), 'the bot tells a member their own Telegram ID', my.text);
  i0 = sent.length; raw(7001, { text: 'Hello <b>x</b>', entities: [E('bold', 6, 1)] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '7001', 'the member gets the normal menu'); ok(!sent.slice(i0).some(s => /enregistrer|Save as|reçu|received/i.test(s.text || '')), 'with no owner ID set, nobody can send a format');
  eq((await J('POST', '/admin/bot/save', { ownerTgId: '7777777' }, true)).s, 200, 'the owner ID is saved'); r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.ownerTgId, '7777777', 'the panel shows it');
  const before = r.j.config.mod.welcomeText;
  i0 = sent.length; raw(7001, { text: 'I am not the owner', entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '7001', 'a member still gets the menu'); ok(!sent.slice(i0).some(s => /Message reçu|Enregistrer/.test(s.text || '') || JSON.stringify(s.kb || '').includes('fmt:')), 'another account is not listened to');
  tap(7001, 'fmt:w'); await sleep(900); r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.mod.welcomeText, before, 'and cannot press the save buttons either');

  // ---------- 3) the welcome message: text with bold + animated emoji + 2 buttons ----------
  const w = 'Bonjour {name} 🔥 bienvenue dans {group}\nRegarde ici.\nButton: Inscription | https://snack.example/join\nBouton: Aide | https://snack.example/help';
  const wEnts = [E('bold', 0, 7), E('custom_emoji', 15, 2, { custom_emoji_id: '5368324170671202286' })];
  i0 = sent.length; raw(OWNER, { text: w, entities: wEnts }); const ask = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'the bot asks what the message is');
  const cbs = ((ask.kb || {}).inline_keyboard || []).map(x => x[0].callback_data); eq(cbs, ['fmt:w', 'fmt:t', 'fmt:x'], 'three choices: welcome, treasure chest, cancel'); ok(/2 bouton/.test(ask.text) && /image : non/.test(ask.text), 'it counts the 2 buttons and no picture', ask.text);
  r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.mod.welcomeText, before, 'nothing is saved until the owner taps a choice');
  i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'the welcome is saved');
  r = await J('GET', '/admin/bot/status', null, true); const m = r.j.config.mod;
  ok(/^<b>Bonjour<\/b> \[\[5368324170671202286\|🔥\]\] bienvenue dans \{group\}/.test(m.welcomeText.replace('{name}', '')) || m.welcomeText.startsWith('<b>Bonjour</b>'), 'the text keeps its bold and animated emoji', m.welcomeText); ok(!/Button|Bouton/.test(m.welcomeText), 'the button lines left the text', m.welcomeText);
  eq(m.welcomeButtons, [{ text: 'Inscription', url: 'https://snack.example/join' }, { text: 'Aide', url: 'https://snack.example/help' }], 'both buttons are saved'); ok(/\{name\}/.test(m.welcomeText) && /\{group\}/.test(m.welcomeText), '{name} and {group} stay');
  i0 = sent.length; eq((await J('POST', '/admin/bot/welcome-test', {}, true)).s, 200, 'the test welcome goes to the group'); const wt = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP), 'it arrives');
  ok(/<b>Bonjour<\/b>/.test(wt.text) && /<tg-emoji emoji-id="5368324170671202286">🔥<\/tg-emoji>/.test(wt.text) && /<b>Test member<\/b>/.test(wt.text), 'in the group the bold, the animated emoji and the name are all there', wt.text);
  eq(wt.kb.inline_keyboard.map(x => x[0].url), ['https://snack.example/join', 'https://snack.example/help'], 'with both buttons under it');

  // ---------- 4) the treasure chest message: a picture + caption + a forwarded button ----------
  i0 = sent.length; raw(OWNER, { text: 'Voici le code sans placeholder', entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'a message is received'); i0 = sent.length; tap(OWNER, 'fmt:t');
  const nc = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER), 'the treasure chest message without {code} is refused'); ok(/\{code\}/.test(nc.text) && /doit contenir/.test(nc.text), 'it says where {code} must be', nc.text); r = await J('GET', '/admin/bot/status', null, true); ok(!/sans placeholder/.test(r.j.config.drop.text), 'and nothing was saved');
  const cap = '🎁 Code du jour : {code}\nEntrez-le vite !'; i0 = sent.length;
  raw(OWNER, { photo: [{ file_id: 'SMALL', file_size: 10 }, { file_id: 'GOOD', file_size: 5000 }], caption: cap, caption_entities: [E('bold', 3, 12)], reply_markup: { inline_keyboard: [[{ text: 'Ouvrir Snack', url: 'https://snack.example/app' }, { text: 'Pas un lien', callback_data: 'x' }]] } });
  const ask2 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'the picture message is received'); ok(/image : oui/.test(ask2.text) && /1 bouton/.test(ask2.text), 'it sees the picture and the one real button (a callback button is not a link)', ask2.text);
  i0 = sent.length; tap(OWNER, 'fmt:t'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /coffre au trésor enregistré/.test(s.text || ''), 'the treasure chest message is saved');
  r = await J('GET', '/admin/bot/status', null, true); const d = r.j.config.drop; ok(/^🎁 <b>Code du jour<\/b>? ?: \{code\}|<b>Code du jour/.test(d.text) || d.text.includes('<b>'), 'the text keeps its bold and {code}', d.text); ok(d.text.includes('{code}'), '{code} is there');
  eq([d.buttonText, d.buttonUrl], ['Ouvrir Snack', 'https://snack.example/app'], 'the button is saved'); ok(d.image && d.image.kb >= 0, 'the picture was downloaded and saved', d); eq((await J('GET', '/admin/bot/drop-image', null, true)).j.dataUrl.slice(0, 22), 'data:image/png;base64,', 'it is a real PNG');
  i0 = sent.length; eq((await J('POST', '/admin/bot/drop-now', {}, true)).s, 200, 'a test drop goes out'); const dg = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && s.media === 'sendPhoto', 'the group gets the picture message');
  ok(/<b>/.test(dg.caption) && /<code>[A-Z0-9]{10}<\/code>/.test(dg.caption) && dg.kb.inline_keyboard[0][0].url === 'https://snack.example/app', 'with the bold text, a real code and the button', [dg.caption, dg.kb]);

  // ---------- 5) pictures that are not pictures, videos, cancel, removing the picture ----------
  i0 = sent.length; raw(OWNER, { photo: [{ file_id: 'BAD', file_size: 5000 }], caption: 'Texte avec {code}', caption_entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; tap(OWNER, 'fmt:t');
  const pf = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER), 'a fake picture is refused'); ok(/pas pu télécharger l’image/.test(pf.text), 'the owner is told', pf.text); r = await J('GET', '/admin/bot/status', null, true); ok(!/Texte avec/.test(r.j.config.drop.text), 'nothing was saved from the bad picture');
  i0 = sent.length; raw(OWNER, { animation: { file_id: 'ANIM', mime_type: 'video/mp4' }, caption: 'x' }); const un = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER), 'a video is refused'); ok(/Les vidéos/.test(un.text), 'with a clear reason', un.text);
  i0 = sent.length; raw(OWNER, { text: 'À annuler', entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; say(OWNER, '/cancel'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Annulé/.test(s.text || ''), '/cancel works'); i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Rien n’est en attente/.test(s.text || ''), 'after cancel nothing is waiting');
  i0 = sent.length; raw(OWNER, { text: 'Bienvenue {name} sans image', entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'saved');
  r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.mod.welcomeButtons, [], 'a message with no buttons clears the old ones'); eq(r.j.config.mod.welcomeText, 'Bienvenue {name} sans image', 'the text is replaced');
  eq((await J('GET', '/admin/bot/drop-image', null, true)).s, 200, 'the treasure picture is still there (the welcome did not touch it)'); ok(!r.j.welcomeImage, 'the welcome never had a picture');
  // a welcome with a picture, then a text-only one removes it
  i0 = sent.length; raw(OWNER, { photo: [{ file_id: 'GOOD', file_size: 5000 }], caption: 'Bienvenue {name} avec image', caption_entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'saved'); r = await J('GET', '/admin/bot/status', null, true); ok(r.j.welcomeImage, 'the welcome picture is saved');
  i0 = sent.length; raw(OWNER, { text: 'Bienvenue {name} encore sans image', entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'saved'); r = await J('GET', '/admin/bot/status', null, true); ok(!r.j.welcomeImage, 'a text-only message removes the old picture');
  // a long message (over the old 1000 limit) is accepted up to 3500, and refused beyond
  const long = 'Bienvenue {name}. ' + 'Texte long. '.repeat(250); ok(long.length > 2900 && long.length < 3500, 'the long text is between 1000 and 3500', long.length);
  i0 = sent.length; raw(OWNER, { text: long, entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'a 3000-character welcome is saved'); r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.mod.welcomeText.length, long.trim().length, 'in full');
  i0 = sent.length; eq((await J('POST', '/admin/bot/welcome-test', {}, true)).s, 200, 'the long welcome is sent'); const lw = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP), 'it arrives whole'); ok(lw.text.length > 2900, 'the long welcome reaches the group in one message', lw.text.length);
  const huge = 'x'.repeat(3600); i0 = sent.length; raw(OWNER, { text: huge, entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'received'); i0 = sent.length; tap(OWNER, 'fmt:w'); const tl = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER), 'too long is refused'); ok(/3500/.test(tl.text), 'beyond 3500 it says so', tl.text);
  eq((await J('POST', '/admin/bot/save', { welcomeText: huge }, true)).s, 200, 'the admin box trims instead of failing'); r = await J('GET', '/admin/bot/status', null, true); eq(r.j.config.mod.welcomeText.length, 3500, 'to 3500 characters');
  // a long text first, then the picture alone: the bot joins them (a caption is limited to ~1000 characters)
  i0 = sent.length; raw(OWNER, { text: 'Texte long avant image {name}\nBouton: Rejoindre | https://snack.example/join2', entities: [] }); const t1 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'text first'); ok(/envoyez-la maintenant/.test(t1.text), 'the bot says a picture can follow', t1.text);
  i0 = sent.length; raw(OWNER, { photo: [{ file_id: 'GOOD', file_size: 5000 }] }); const t2 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'then the picture alone'); ok(/image : oui/.test(t2.text) && /1 bouton/.test(t2.text) && !/envoyez-la maintenant/.test(t2.text), 'the picture joined the waiting text and its button', t2.text);
  i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'saved'); r = await J('GET', '/admin/bot/status', null, true); ok(r.j.welcomeImage && /^Texte long avant image/.test(r.j.config.mod.welcomeText) && r.j.config.mod.welcomeButtons.length === 1, 'welcome = the text + the button + the picture', r.j.config.mod);
  // and a picture first, then the text
  i0 = sent.length; raw(OWNER, { photo: [{ file_id: 'GOOD', file_size: 5000 }] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'picture first'); i0 = sent.length; raw(OWNER, { text: 'Texte après image {name}', entities: [] }); const t3 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'then the text'); ok(/image : oui/.test(t3.text), 'the text took the picture that was waiting', t3.text);
  i0 = sent.length; tap(OWNER, 'fmt:w'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message de bienvenue enregistré/.test(s.text || ''), 'saved'); r = await J('GET', '/admin/bot/status', null, true); ok(r.j.welcomeImage && r.j.config.mod.welcomeText === 'Texte après image {name}' && r.j.config.mod.welcomeButtons.length === 0, 'welcome = new text + the picture, old button gone');
  // the two instruction pictures, saved from the bot
  i0 = sent.length; raw(OWNER, { photo: [{ file_id: 'GOOD', file_size: 5000 }] }); const ip = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'a picture alone'); const ipCbs = ((ip.kb || {}).inline_keyboard || []).map(x => x[0].callback_data); ok(ipCbs.includes('fmt:p1') && ipCbs.includes('fmt:p2'), 'with a picture the bot also offers "instruction picture 1" and "2"', ipCbs);
  i0 = sent.length; tap(OWNER, 'fmt:p1'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Image d’instruction 1 enregistrée/.test(s.text || ''), 'picture 1 is saved'); r = await J('GET', '/admin/bot/status', null, true); ok(r.j.config.drop.pics[0] && !r.j.config.drop.pics[1], 'the panel shows picture 1 only', r.j.config.drop.pics);
  i0 = sent.length; raw(OWNER, { photo: [{ file_id: 'GOOD', file_size: 5000 }] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'the second picture'); i0 = sent.length; tap(OWNER, 'fmt:p2'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Image d’instruction 2 enregistrée/.test(s.text || ''), 'picture 2 is saved'); r = await J('GET', '/admin/bot/status', null, true); ok(r.j.config.drop.pics[0] && r.j.config.drop.pics[1], 'both instruction pictures are saved');
  i0 = sent.length; raw(OWNER, { text: 'juste du texte', entities: [] }); const tp = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Message reçu/.test(s.text || ''), 'text only'); ok(!((tp.kb || {}).inline_keyboard || []).some(x => /^fmt:p/.test(x[0].callback_data)), 'a text-only message has no picture buttons'); i0 = sent.length; tap(OWNER, 'fmt:x'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && /Annulé/.test(s.text || ''), 'cancelled');
  // the owner's other normal use of the bot is untouched
  i0 = sent.length; say(OWNER, '/start'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER) && JSON.stringify(s.kb || '').includes('m:ci'), '/start still shows the member menu to the owner');
  // switching the owner ID off (empty) stops the listening
  eq((await J('POST', '/admin/bot/save', { ownerTgId: '' }, true)).s, 200, 'the ID can be cleared'); i0 = sent.length; raw(OWNER, { text: 'plus personne', entities: [] }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(OWNER), 'the owner is now a normal member'); ok(!sent.slice(i0).some(s => /Message reçu/.test(s.text || '')), 'with no ID set the bot listens to nobody');
  console.log('snack telegram formats: all ' + n + ' checks pass');
})().catch(e => { console.log('FAILED:', e.message.slice(0, 1400), '\n--- server log tail:', out.slice(-600)); process.exitCode = 1; }).finally(() => { try { child && child.kill('SIGKILL'); } catch (_) {} try { fake.close(); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} });
