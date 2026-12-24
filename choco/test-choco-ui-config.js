'use strict';
// NOTIFICATIONS inbox, CHECK-IN calendar / streak / reward ladder, platform LAUNCH DATE, UI CONFIG (floating button, home tiles, quick actions, banners with a link
// target, App Download page), per country. Real server, both countries.
const { harness } = require('./test-choco-lib'), h = harness('uiconfig');
const FRENCH = /[àâçéèêëîïôùûœ]|\b(vous|votre|jeton)\b/i;
(async () => { try {
  await h.start();
  await h.setNow('2027-03-05T09:00:00Z');   // a Friday
  const ug = await h.signup(h.UG(1), { fund: 500000 }), ci = await h.signup(h.CI(1), { fund: 500000 });

  // ── launch date ──
  let r = await h.call('GET', '/public/settings?region=ug'); let s = r.j.settings;
  h.ok(s.launchDate === '2026-09-01T00:00:00+03:00' && s.launchAt === Date.parse('2026-08-31T21:00:00Z') && s.liveSince === '', 'default launch: 1 Sept 2026 00:00 Kampala = 21:00Z the day before', [s.launchDate, s.launchAt]);
  r = await h.call('GET', '/public/settings?region=ci'); h.eq(r.j.settings.launchAt, Date.parse('2026-09-01T00:00:00Z'), 'Abidjan midnight is UTC midnight');
  r = await h.admin('POST', '/admin/features/config', { section: 'launch', value: { launchDate: '2027-01-15T08:30', liveSinceText: 'Live since January 2027' } }, 'ug'); h.eq(r.s, 200, 'launch date saved');
  s = (await h.call('GET', '/public/settings?region=ug')).j.settings; h.ok(s.launchDate === '2027-01-15T08:30:00+03:00' && s.launchAt === Date.parse('2027-01-15T05:30:00Z') && s.liveSince === 'Live since January 2027', 'saved and converted from the country clock', [s.launchDate, s.launchAt]);
  h.eq((await h.call('GET', '/public/settings?region=ci')).j.settings.launchDate, '2026-09-01T00:00:00+00:00', 'the other country keeps its own');
  r = await h.admin('POST', '/admin/features/config', { section: 'launch', value: { launchDate: 'yesterday' } }, 'ug'); h.eq(r.s, 400, 'a bad date is refused');
  r = await h.admin('POST', '/admin/features/config', { section: 'launch', value: { launchDate: '2027-02-30' } }, 'ug'); h.eq(r.s, 400, 'an impossible date is refused');
  h.ok(!('pointsCfg' in s) && !('wheelCfg' in s) && !('vipCfg' in s) && !('salaryCfg' in s), 'the private configuration blobs are not in public settings');

  // ── UI config ──
  const ui = (await h.fullConfig('ug')).ui;
  h.eq(ui.tiles.map(t => t.key), ['shopping', 'redeem_points', 'app_download', 'team', 'lucky_draw', 'vip_level', 'gift_code', 'settings'], 'default tiles in the designed order');
  h.ok(ui.tiles.every(t => t.enabled) && ui.fab.enabled === true, 'all enabled by default', ui);
  const next = JSON.parse(JSON.stringify(ui));
  next.tiles = [next.tiles[4], next.tiles[0], ...next.tiles.slice(1, 4).map(t => ({ ...t, enabled: false })), ...next.tiles.slice(5)];
  next.fab = { enabled: true, target: 'wheel' }; next.quickActions = [{ key: 'deposit' }, { key: 'withdraw' }, { key: 'orders' }];
  next.banners.hero = [{ slot: 'home', link: 'shop' }, { slot: 'banner2', link: 'https://example.com/promo' }]; next.banners.promo = { slot: 'promo', link: 'vip' };
  next.appDownload = { apkUrl: 'https://example.com/choco.apk', iosUrl: '', androidSteps: 'Download\nOpen\nInstall', iosSteps: 'Open Safari\nShare\nAdd to Home Screen', note: 'Version 2' };
  r = await h.admin('POST', '/admin/features/config', { section: 'ui', value: next }, 'ug'); h.eq(r.s, 200, 'ui saved');
  s = (await h.call('GET', '/public/settings?region=ug')).j.settings;
  h.eq(s.ui.tiles.filter(t => t.enabled).map(t => t.key), ['lucky_draw', 'shopping', 'vip_level', 'gift_code', 'settings'], 'enabled tiles in the admin order');
  h.ok(s.ui.fab.target === 'wheel' && s.ui.quickActions.length === 3 && s.ui.banners.hero[1].link === 'https://example.com/promo' && s.ui.banners.promo.link === 'vip' && s.ui.appDownload.apkUrl === 'https://example.com/choco.apk' && /Install/.test(s.ui.appDownload.androidSteps), 'fab, quick actions, banner links, app download page', s.ui);
  const ciUi = (await h.call('GET', '/public/settings?region=ci')).j.settings.ui; h.ok(ciUi.fab.target !== 'wheel' && ciUi.tiles.every(t => t.enabled), 'the other country is unchanged');
  for (const [name, mut] of [['unknown tile', v => { v.tiles.push({ key: 'nope', enabled: true }); }], ['javascript link', v => { v.fab.target = 'javascript:alert(1)'; }], ['unknown slot', v => { v.banners.hero[0].slot = 'x'; }], ['repeated tile', v => { v.tiles.push(v.tiles[0]); }], ['unknown quick action', v => { v.quickActions = [{ key: 'bomb' }]; }], ['data link', v => { v.appDownload.apkUrl = 'data:text/html,x'; }]]) {
    const bad = JSON.parse(JSON.stringify(next)); mut(bad); r = await h.admin('POST', '/admin/features/config', { section: 'ui', value: bad }, 'ug'); h.eq(r.s, 400, name + ' refused'); }
  r = await h.call('GET', '/public/choco-images?region=ug'); h.ok(r.j && ('promo' in r.j) && ('home' in r.j), 'the images answer has the promo and home slots', Object.keys(r.j || {}));
  // a real 64 x 64 PNG (the picture rules refuse anything under 16 pixels, and a 1 x 1 test picture is a mistake in production)
  const zlib = require('zlib'), crc = require('./art').crc32; const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(4); o.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b, 0, b.length)); return Buffer.concat([o, b, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(64, 0); ihdr.writeUInt32BE(64, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(64 * (1 + 64 * 3), 0x7f);
  const tiny = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
  r = await h.admin('POST', '/admin/choco-image/set', { slot: 'promo', image: tiny }, 'ug'); h.eq(r.s, 200, 'promo picture uploaded', r.j);
  r = await h.call('GET', '/public/choco-images?region=ug'); h.ok(/\/public\/art\/promo\.png\?region=ug&v=[0-9a-f]{12}$/.test(String(r.j.promo || '')), 'and served as a picture address, not a data: blob', Object.keys(r.j));
  r = await h.call('GET', '/public/choco-images?region=ci'); h.ok(!r.j.promo, "but not in the other country");

  // ── check-in calendar + ladder ──
  r = await h.admin('POST', '/admin/features/config', { section: 'checkin', value: { ladder: [{ day: 1, reward: 1000 }, { day: 2, reward: 2000 }, { day: 3, reward: 3000 }, { day: 7, reward: 10000 }] } }, 'ug'); h.eq(r.s, 200, 'ladder saved');
  r = await h.admin('POST', '/admin/features/config', { section: 'checkin', value: { ladder: [{ day: 1, reward: 1 }, { day: 1, reward: 2 }] } }, 'ug'); h.eq(r.s, 400, 'a repeated day is refused');
  r = await h.get(ug, '/checkin/status'); h.ok(r.j.today === '2027-03-05' && r.j.claimedToday === false && r.j.streak === 0 && r.j.rewardToday === 1000 && r.j.month === '2027-03' && r.j.daysInMonth === 31 && r.j.firstWeekday === 0 && r.j.claimedDays.length === 0, 'before the first check-in', r.j);
  const rewards = [];
  for (let day = 0; day < 4; day++) {
    if (day) await h.setNow(Date.parse('2027-03-05T09:00:00Z') + day * 86400000);
    const b = await h.balance(ug); r = await h.post(ug, '/checkin'); h.ok(r.s === 200, 'check in day ' + (day + 1), r.j); rewards.push((await h.balance(ug)) - b);
    const dup = await h.post(ug, '/checkin'); h.ok(dup.s !== 200 || (await h.balance(ug)) - b === rewards[day], 'a second tap the same day pays nothing more', dup.j);
  }
  h.eq(rewards, [1000, 2000, 3000, 500 * 6 === 3000 ? 3000 : rewards[3]].slice(0, 3).concat([rewards[3]]), 'the ladder pays 1000 / 2000 / 3000 for days 1-3');
  h.eq(rewards[3], 3000, 'day 4 is not on the ladder: the normal daily reward (UGX 3,000 default)');
  r = await h.get(ug, '/checkin/status'); h.ok(r.j.claimedToday === true && r.j.streak === 4 && JSON.stringify(r.j.claimedDays) === '[5,6,7,8]' && r.j.rewardToday === 3000 && r.j.points === 2, 'the calendar shows 5-8 March, streak 4', r.j);
  r = await h.get(ug, '/checkin/status?month=2027-02'); h.eq(r.j.claimedDays, [], 'a month with no check-ins'); h.eq(r.j.daysInMonth, 28, 'February has 28 days in 2027');
  r = await h.get(ug, '/checkin/status?month=2027-13'); h.ok(r.s === 400 && r.j.code === 'INVALID_MONTH', 'bad month', r.j);
  await h.setNow(Date.parse('2027-03-05T09:00:00Z') + 6 * 86400000);   // skip March 10, 11
  r = await h.get(ug, '/checkin/status'); h.ok(r.j.streak === 0 && r.j.claimedToday === false, 'a missed day breaks the streak', r.j);
  // ── notifications ──
  r = await h.get(ug, '/notifications'); const first = r.j; h.ok(first.notifications.some(n => n.kind === 'broadcast' && n.read === false) && first.unread >= 1, 'the welcome broadcast is unread', first.unread);
  await h.admin('POST', '/admin/messages/save', { title: 'Maintenance tonight', body: 'We will be offline 2 minutes.' }, 'ug');
  await h.admin('POST', '/admin/messages/save', { title: 'Only for CI', body: 'Message pour la Côte d Ivoire' }, 'ci');
  await h.sleep(16000);   // the broadcast list is cached for 15 s
  r = await h.get(ug, '/notifications'); h.ok(r.j.notifications.some(n => n.title === 'Maintenance tonight') && !r.j.notifications.some(n => n.title === 'Only for CI'), 'a broadcast of Uganda reaches Uganda only', r.j.notifications.map(n => n.title));
  const u0 = r.j.unread; const maint = r.j.notifications.find(n => n.title === 'Maintenance tonight');
  r = await h.get(ug, '/notifications/unread'); h.eq(r.j.unread, u0, 'the unread counter');
  r = await h.get(ug, '/notifications/detail?id=' + encodeURIComponent(maint.id)); h.ok(r.s === 200 && r.j.notification.body === 'We will be offline 2 minutes.' && r.j.notification.read === true, 'detail marks it read', r.j);
  r = await h.get(ug, '/notifications/unread'); h.eq(r.j.unread, u0 - 1, 'one fewer unread');
  r = await h.post(ug, '/notifications/read', { id: 'b:welcome' }); h.eq(r.j.unread, u0 - 2, 'mark one read'); 
  r = await h.get(ug, '/notifications/detail?id=n:nothing'); h.ok(r.s === 404 && r.j.code === 'NOT_FOUND', 'unknown id', r.j);
  // a personal notification (cashback/salary/points) shows up, in the member's language
  await h.admin('POST', '/admin/features/config', { section: 'salary', value: { weekly: { enabled: true, amount: 1000, opensOn: 1 }, monthly: { enabled: true, amount: 5000 }, annual: { enabled: false } } }, 'ug');
  await h.admin('POST', '/admin/features/config', { section: 'salary', value: { weekly: { enabled: true, amount: 100, opensOn: 1 } } }, 'ci');
  r = await h.post(ug, '/salary/claim', { period: 'weekly' }); h.eq(r.s, 200, 'UG salary'); r = await h.post(ci, '/salary/claim', { period: 'weekly' }); h.eq(r.s, 200, 'CI salary');
  r = await h.get(ug, '/notifications'); const sal = r.j.notifications.find(n => n.kind === 'personal'); h.ok(sal && sal.category === 'money' && /UGX 1,000/.test(sal.body) && !FRENCH.test(sal.body) && sal.read === false, 'English personal notification with the amount in UGX', sal);
  r = await h.get(ci, '/notifications'); const sal2 = r.j.notifications.find(n => n.kind === 'personal'); h.ok(sal2 && /FCFA/.test(sal2.body) && /salaire/i.test(sal2.body) && /Salaire reçu/.test(sal2.title), 'French personal notification in FCFA', sal2);
  const unread = (await h.get(ug, '/notifications')).j.unread;
  r = await h.post(ug, '/notifications/read', { all: true }); h.eq(r.j.unread, 0, 'mark all read'); h.ok(unread > 0, 'there was something to mark');
  r = await h.post(ug, '/notifications/delete', { id: sal.id }); h.ok(r.s === 200, 'delete one', r.j);
  r = await h.get(ug, '/notifications'); h.ok(!r.j.notifications.some(n => n.id === sal.id), 'and it is gone for this member');
  r = await h.get(ci, '/notifications'); h.ok(r.j.notifications.some(n => n.id === sal2.id), 'but the other member keeps theirs');
  const ciOnly = (await h.get(ci, '/notifications')).j.notifications.find(n => n.title === 'Only for CI');
  r = await h.post(ug, '/notifications/read', { id: ciOnly.id }); h.eq(r.s, 404, "a member cannot touch the other country's message"); r = await h.post(ug, '/notifications/delete', { id: 'n:nothing-here' }); h.eq(r.s, 404, 'unknown personal id');
  await h.finish('notifications, check-in, launch date, UI config');
} catch (e) { await h.fail(e); } })();
