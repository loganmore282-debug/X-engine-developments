#!/usr/bin/env node
/** The link preview (title, text, picture) through the real routes, against an in-memory database. */
'use strict';
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PUBLIC_URL = 'https://api.example.test';
const { makeDb, stubDb } = require('./fake-mongo.testlib'); stubDb(makeDb());
const { app } = require('./server');
const { DEFAULTS, IMAGE_MAX } = require('./link-preview');
let bad = 0; const ck = (ok, label) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + label); };
const jpeg = (n) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 7)]).toString('base64');

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body, token) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
  const share = async () => (await fetch(base + '/share')).text();
  const A = (await post('/admin/login', { key: process.env.ADMIN_KEY })).json.token;

  let h = await share(); ck(h.includes(`content="${DEFAULTS.title.replace('|', '|')}"`) && h.includes('/og.jpg') && h.includes('pilot-share'), 'before anything is set: the standard title and picture');
  ck((await fetch(base + '/share/image')).status === 404, 'no chosen picture yet');
  ck((await post('/admin/preview/save', { title: 'x' })).status === 401, 'only the admin can change it');
  ck((await post('/admin/preview/save', { title: 'My <b>"bot"</b>\u202E\n & co', description: 'Words', image: jpeg(200000) }, A)).status === 200, 'a title, a text and a large picture are saved');
  h = await share(); ck(h.includes('My &lt;b&gt;&quot;bot&quot;&lt;/b&gt; &amp; co') && !h.includes('<b>') && !h.includes('\u202E'), 'what was typed is written as plain text only');
  const pic = /og:image" content="([^"]+)"/.exec(h)[1]; ck(pic.startsWith('https://api.example.test/share/image?v='), 'the chosen picture is named with its full address');
  const r = await fetch(base + '/share/image'); const bytes = Buffer.from(await r.arrayBuffer()); ck(r.status === 200 && r.headers.get('content-type').startsWith('image/jpeg') && r.headers.get('cross-origin-resource-policy') === 'cross-origin' && bytes.length === 200004, 'the picture is served, also to the admin page');
  const s = (await post('/admin/settings/get', {}, A)).json.settings.preview; ck(s.title.startsWith('My <b>') && s.description === 'Words' && s.version, 'the admin page gets it back with the settings');
  for (const [image, why] of [['data:image/jpeg;base64,' + Buffer.from('<svg onload=1>').toString('base64'), 'a file that only calls itself a picture'], ['data:image/svg+xml;base64,PHN2Zy8+', 'an SVG'], [jpeg(IMAGE_MAX), 'a picture that is too large'], ['http://elsewhere/x.jpg', 'an address instead of a picture']]) ck((await post('/admin/preview/save', { image }, A)).status === 400, `refused: ${why}`);
  ck((await post('/admin/preview/save', { removeImage: true, title: '', description: '' }, A)).status === 200 && (await share()).includes('/og.jpg'), 'back to the standard picture and words');
  ck((await post('/admin/settings/save', { brandName: 'x'.repeat(200000) }, A)).status === 413, 'the other routes keep their small size limit');
  srv.close(); console.log(bad ? `\n${bad} FAILED` : '\nall link preview checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
