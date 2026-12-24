'use strict';
// ADMIN PUSH (standard Web Push, no Firebase), end to end where it can be done offline:
//   1. push.js: only https addresses on a browser push service, and well-formed keys, are accepted
//   2. the REAL server: makes ONE VAPID key on its first start (owner-only file, the same key after a restart); an admin device subscribes;
//      a new-withdrawal alert is ENCRYPTED for each device (RFC 8291, decrypted here with the device's own key) and posted with a TTL, high
//      urgency and a VAPID signature; only an OWNER device's copy carries the Approve secret; a device the push service says is gone (410)
//      is removed; unregister removes one
//   3. admin/sw.js: shows every alert, offers Approve only when the copy carries the secret, and a tap on Approve calls the quick-approve route
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), crypto = require('crypto'), https = require('https'), { execFileSync } = require('child_process');
const { harness, sleep } = require('./test-choco-lib'), push = require('./push');
const h = harness('adminpush');
const b64u = b => Buffer.from(b).toString('base64url');

// a browser's subscription: a P-256 key pair (the 65-byte public point goes to the server) and a 16-byte auth secret
function device(endpoint) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } } };
}
// RFC 8291 / RFC 8188 (aes128gcm): what the browser does with the message
function decrypt(dev, body) {
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
  const uaPub = dev.ecdh.getPublicKey(), secret = dev.ecdh.computeSecret(asPub);
  const prkKey = hmac(dev.auth, secret);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(data.subarray(data.length - 16));
  let plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  let end = plain.length; while (end > 0 && plain[end - 1] === 0) end--;   // padding delimiter 0x02 then zeros
  return JSON.parse(plain.subarray(0, end - 1).toString('utf8'));
}

(async () => { try {
  // ───────────── 1. push.js ─────────────
  const dv = device('https://fcm.googleapis.com/fcm/send/abc');
  h.ok(push.cleanSub(dv.sub), 'a Chrome subscription is accepted');
  h.ok(push.cleanSub(device('https://updates.push.services.mozilla.com/wpush/v2/x').sub), 'a Firefox one is accepted');
  h.ok(push.cleanSub(device('https://web.push.apple.com/Qx').sub), 'a Safari one is accepted');
  for (const [why, ep] of [['plain http', 'http://fcm.googleapis.com/x'], ['some other host', 'https://evil.example.com/x'], ['an internal address', 'https://169.254.169.254/x'],
    ['an address with a password', 'https://u:p@fcm.googleapis.com/x'], ['a port', 'https://fcm.googleapis.com:8443/x'], ['not an address', 'abc']]) h.ok(push.cleanSub(device(ep).sub) === null, 'refused: ' + why);
  h.ok(push.cleanSub(Object.assign({}, dv.sub, { keys: { p256dh: 'AAAA', auth: dv.sub.keys.auth } })) === null, 'refused: a key that is not a 65-byte point');
  h.ok(push.cleanSub(Object.assign({}, dv.sub, { keys: { p256dh: dv.sub.keys.p256dh, auth: 'AAAA' } })) === null, 'refused: an auth secret that is not 16 bytes');
  h.ok(push.cleanSub(null) === null && push.cleanSub({ endpoint: dv.sub.endpoint }) === null, 'refused: nothing / no keys');
  h.eq(push.idOf('x'), push.idOf('x'), 'the id of a device is stable'); h.ok(/^[a-f0-9]{32}$/.test(push.idOf('x')), 'and 32 hex characters');

  // ───────────── 2. the real server ─────────────
  // a stand-in for the browser's push service: a local https listener that records what it is sent
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-pushsvc-')), key = path.join(tmp, 'k.pem'), crt = path.join(tmp, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '1', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
  const got = [];
  const svc = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(crt) }, (req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      got.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.statusCode = req.url.startsWith('/gone') ? 410 : 201; res.end();
    });
  });
  await new Promise(r => svc.listen(0, '127.0.0.1', r)); const origin = 'https://127.0.0.1:' + svc.address().port;
  const env = { CHOCO_PUSH_ALLOW_LOCAL: '1', CHOCO_PUSH_INSECURE_TEST: '1' };
  await h.start(env);

  let r = await h.call('GET', '/admin/push/key'); h.ok(r.s === 401, 'the public key is only for a signed-in admin');
  r = await h.admin('GET', '/admin/push/key'); h.ok(r.s === 200 && /^[A-Za-z0-9_-]{80,}$/.test(r.j.key), 'an admin gets the server public key', r.j);
  const vapidKey = r.j.key, vapidFile = path.join(h.dir, 'vapid.json');
  h.ok(fs.existsSync(vapidFile), 'the key pair was made on the first start, in the data folder');
  h.eq((fs.statSync(vapidFile).mode & 0o777).toString(8), '600', 'and only its owner can read it');
  h.ok(JSON.parse(fs.readFileSync(vapidFile, 'utf8')).publicKey === vapidKey, 'the file holds the key the server hands out');

  const owner = device(origin + '/ok-owner'), gone = device(origin + '/gone-1'), bad = device('https://evil.example.com/x');
  r = await h.admin('POST', '/admin/push/register', { subscription: bad.sub }); h.ok(r.s === 400, 'a device on a host that is not a browser push service is refused', r.j);
  r = await h.call('POST', '/admin/push/register', { subscription: owner.sub }); h.ok(r.s === 401, 'registering needs an admin');
  r = await h.admin('POST', '/admin/push/register', { subscription: owner.sub }); h.ok(r.s === 200 && r.j.quickApprove === true && /^[a-f0-9]{32}$/.test(r.j.id), 'an owner device registers (with the Approve button)', r.j);
  const ownerId = r.j.id;
  r = await h.admin('POST', '/admin/push/register', { subscription: owner.sub }); h.eq(r.j.id, ownerId, 'registering the same device again is the same record');
  r = await h.admin('POST', '/admin/push/register', { subscription: gone.sub }); h.eq(r.s, 200, 'a second device registers');
  r = await h.admin('GET', '/admin/push/list'); h.eq(r.j.count, 2, 'two devices are listed');
  h.ok(!JSON.stringify(r.j).includes(owner.sub.endpoint) && !JSON.stringify(r.j).includes('quickApproveSecret'), 'the list shows neither a device address nor a secret');

  // a member asks to withdraw: every device gets an alert
  const m = await h.signup(h.UG(1), { fund: 500000 });
  await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0, maxWithdraw: 1000000 } }, 'ug');
  await h.post(m, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: m.phone });
  r = await h.post(m, '/withdraw/request', { amount: 10000, network: 'MTN Mobile Money', phone: m.phone }); h.ok(r.s === 200, 'a member withdrawal is accepted', r.j);
  for (let i = 0; i < 80 && got.length < 2; i++) await sleep(100);
  h.eq(got.length, 2, 'both devices were sent the alert');
  const toOwner = got.find(g => g.url === '/ok-owner'), toGone = got.find(g => g.url === '/gone-1');
  h.ok(toOwner && toGone, 'each at its own address');
  h.eq(toOwner.headers['content-encoding'], 'aes128gcm', 'encrypted for the device (RFC 8291)');
  h.eq(toOwner.headers.ttl, '7200', 'an alert nobody saw within 2 hours is dropped'); h.eq(toOwner.headers.urgency, 'high', 'delivered at once');
  h.ok(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/.test(toOwner.headers.authorization), 'signed with the server VAPID key', toOwner.headers.authorization);
  h.ok(toOwner.headers.authorization.endsWith('k=' + vapidKey), 'with the key the page subscribed to');
  h.ok(!toOwner.body.toString('latin1').includes('withdrawal') && !toOwner.body.toString('latin1').includes('New'), 'what travels is not readable');
  const msg = decrypt(owner, toOwner.body);
  h.eq(msg.title, 'New withdrawal request', 'the device decrypts the title'); h.ok(/10,000/.test(msg.body), 'and the amount', msg.body);
  h.eq(msg.type, 'withdrawal', 'type'); h.ok(msg.withdrawalId, 'withdrawal id');
  h.eq(msg.quickApprove, '1', 'an OWNER device is offered the Approve button'); h.eq(msg.pushToken, ownerId, 'for its own record'); h.ok(/^[0-9a-f-]{36}$/.test(msg.secret), 'with its own one-off secret');
  let thrown = null; try { decrypt(gone, toOwner.body); } catch (e) { thrown = e; } h.ok(thrown, 'another device cannot read it');
  const msg2 = decrypt(gone, toGone.body); h.ok(msg2.quickApprove === '1' && msg2.secret && msg2.secret !== msg.secret, 'each owner device gets a different secret');
  // the push service says the second device is gone (410): it is removed, the first stays
  for (let i = 0; i < 50; i++) { r = await h.admin('GET', '/admin/push/list'); if (r.j.count === 1) break; await sleep(100); }
  h.eq(r.j.count, 1, 'a device the push service reports gone is removed');
  r = await h.admin('POST', '/admin/push/unregister', { id: ownerId }); h.eq(r.s, 200, 'unregister'); r = await h.admin('GET', '/admin/push/list'); h.eq(r.j.count, 0, 'and nothing is left');
  // the same key after a restart
  await h.stop(); await h.start(env, true);
  r = await h.admin('GET', '/admin/push/key'); h.eq(r.j.key, vapidKey, 'the same server key after a restart (devices stay subscribed)');
  svc.close();

  // ───────────── 3. the service worker ─────────────
  const shown = [], posted = [], fetched = [], handlers = {};
  const self = { addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { matchAll: async () => [{ postMessage: m => posted.push(m), focus: async () => 'focused' }], claim: async () => {}, openWindow: async u => 'opened ' + u },
    registration: { showNotification: async (t, o) => { shown.push({ t, o }); } }, location: new URL('https://admin.choco.example.com/sw.js') };
  const ctx = vm.createContext({ self, URL, caches: { open: async () => ({ addAll: async () => {} }), keys: async () => [], match: async () => null }, fetch: async (u, o) => { fetched.push([u, o]); return { ok: true, json: async () => ({ status: 'success', message: 'Sent.' }) }; }, Promise, JSON, Date, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'admin/sw.js'), 'utf8'), ctx);
  const fire = async (name, ev) => { const waits = []; ev.waitUntil = p => waits.push(p); handlers[name](ev); await Promise.all(waits); };
  await fire('push', { data: { json: () => ({ title: 'Deposit completed', body: 'UGX 5,000 credited', type: 'deposit', depositId: 'd9' }) } });
  h.eq(shown.length, 1, 'every alert is shown'); h.eq(shown[0].t, 'Deposit completed', 'with its title'); h.eq(shown[0].o.tag, 'dep-d9', 'one notification per event (a repeat replaces it)');
  h.ok(!shown[0].o.actions, 'a deposit alert has no Approve button'); h.ok(posted.some(x => x.type === 'choco-admin-refresh'), 'an open panel is told to refresh');
  await fire('push', { data: { json: () => ({ title: 'New withdrawal request', body: 'x', type: 'withdrawal', withdrawalId: 'w7', quickApprove: '1', pushToken: ownerId, secret: 'S-1' }) } });
  h.eq(shown[1].o.actions[0].action, 'approve', 'the owner copy of a withdrawal alert has Approve'); h.eq(shown[1].o.requireInteraction, true, 'and stays until it is dealt with');
  await fire('push', { data: { json: () => ({ title: 'New withdrawal request', body: 'x', type: 'withdrawal', withdrawalId: 'w8' }) } });
  h.ok(!shown[2].o.actions, 'a copy without the secret (staff) has no Approve button');
  await fire('push', { data: { json: () => { throw new Error('not json'); }, text: () => 'plain words' } });
  h.eq(shown[3].t, 'Choco Admin', 'a message that is not JSON still shows something'); h.eq(shown[3].o.body, 'plain words', 'its text');
  await fire('push', {}); h.eq(shown.length, 5, 'an empty push still shows a notification (a browser that gets a push and shows nothing loses the permission)');
  let closed = 0;
  await fire('notificationclick', { action: 'approve', notification: { data: { type: 'withdrawal', withdrawalId: 'w7', pushToken: ownerId, secret: 'S-1' }, close: () => closed++ } });
  h.eq(closed, 1, 'the tap closes the alert'); h.eq(fetched.length, 1, 'Approve calls the server once');
  h.ok(/\/admin\/withdraw\/quick-approve$/.test(fetched[0][0]), 'the quick-approve route'); const sent = JSON.parse(fetched[0][1].body);
  h.ok(sent.withdrawalId === 'w7' && sent.pushToken === ownerId && sent.secret === 'S-1', 'with this device\'s own id and secret, never the admin key'); h.ok(!/authorization/i.test(JSON.stringify(fetched[0][1].headers)), 'no admin key or session is sent');
  h.eq(shown[shown.length - 1].t, 'Withdrawal approved', 'and the result replaces the alert');
  await fire('notificationclick', { action: '', notification: { data: { type: 'withdrawal', withdrawalId: 'w7' }, close() {} } });
  h.eq(fetched.length, 1, 'a plain tap does NOT approve'); h.ok(posted.some(x => x.type === 'choco-admin-open' && x.tab === 'withdrawals'), 'it opens the Withdrawals tab');
  await h.finish('admin push (Web Push)');
} catch (e) { await h.fail(e); } })();
