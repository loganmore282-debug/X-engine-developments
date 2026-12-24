'use strict';
// Announcement sheet and Help Center contact cards (Choco member app, real built page in Chromium, API stubbed).
// The announcement shows the admin's title and text with Cancel + Learn More; the Help Center shows one card per contact link the admin set and hides the blank ones; no email anywhere.
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
(async () => {
  const env = await kit.start({ region: 'ug' });
  try {
    env.setSettings({ annEnabled: true, annTitle: 'Hello members', annBody: 'Read https://example.com/news now', whatsappGroup: 'https://chat.whatsapp.com/abc', telegramGroup: 'https://t.me/grp', supportTelegram: 'https://t.me/agent', supportEmail: 'help@x.com', supportHours: '8:00 AM - 8:00 PM' });
    let p = await env.open({ signed: true, wait: 3500 });
    ok(await p.locator('#annSheet').count() === 1, 'the announcement opens on Home');
    const sheet = await p.locator('#annSheet').innerText();
    ok(/Hello members/.test(sheet) && /Read .*now/.test(sheet), 'the announcement shows the admin title and text');
    eq(await p.locator('#annSheet button').allInnerTexts(), ['Cancel', 'Learn More'], 'Cancel and Learn More buttons');
    ok(await p.locator('#annSheet a[href="https://example.com/news"]').count() === 1, 'links inside the text are tappable');
    ok(!/mailto|help@x\.com/i.test(await p.locator('#annSheet').innerHTML()), 'no email in the announcement');
    await p.locator('#annSheet button', { hasText: 'Learn More' }).click(); await p.waitForTimeout(1200);
    eq(await p.evaluate(() => UI.cur), 'about', 'Learn More opens About');
    await p.evaluate(() => uiGo('help', null, { fast: true })); await p.waitForTimeout(900);
    const cards = await p.locator('a.card.pad[target=_blank]').evaluateAll(els => els.map(e => [e.querySelector('b').textContent, e.getAttribute('href')]));
    eq(cards, [['WhatsApp Channel', 'https://chat.whatsapp.com/abc'], ['Customer Service', 'https://t.me/agent'], ['Telegram Group', 'https://t.me/grp']], 'Help Center cards, in order, with the admin links');
    ok(/8:00 AM - 8:00 PM/.test(await p.locator('main, #pageHost').first().innerText()), 'working hours are shown');
    ok(!/mailto|help@x\.com/i.test(await p.locator('#pageHost').innerHTML()), 'no email on the Help Center');
    await p.context().close();
    env.setSettings({ annEnabled: false, telegramGroup: null, supportTelegram: null });
    p = await env.open({ signed: true, wait: 3000 });
    ok(await p.locator('#annSheet').count() === 0, 'announcement off: nothing opens');
    await p.evaluate(() => uiGo('help', null, { fast: true })); await p.waitForTimeout(900);
    eq(await p.locator('a.card.pad[target=_blank] b').allInnerTexts(), ['WhatsApp Channel'], 'blank links are hidden');
    eq(env.errors.concat(env.consoleErrors), [], 'no page errors');
    console.log('PASS: announcement and support contact links (' + n + ' checks)');
  } finally { await env.close(); }
})().catch(e => { console.error(e); process.exit(1); });
