'use strict';
// LINK PREVIEWS: the page nginx hands to WhatsApp / Telegram / Facebook / X crawlers. Real server, both countries.
// Covers: words and picture set from the admin per country, the sharer's country picked by invite code, blank words falling back to the app name
// and a standard sentence (French for Côte d'Ivoire), HTML never getting through, length limits, picture order (uploaded -> logo card -> shipped card).
const { harness } = require('./test-choco-lib'), h = harness('link-preview');
const { png } = require('./test-image-fixtures');
const page = async q => { const r = await fetch(h.base + '/public/link-preview-page' + q); return { s: r.status, t: await r.text(), h: r.headers }; };
const meta = (t, k) => { const m = t.match(new RegExp('<meta (?:property|name)="' + k + '" content="([^"]*)"')); return m ? m[1] : null; };
(async () => {
  await h.start();
  // 1. nothing set: app name + standard sentence, per country language
  let p = await page('?region=ug');
  h.eq(p.s, 200, 'page answers');
  h.ok(/text\/html/.test(p.h.get('content-type')), 'is html');
  h.eq(meta(p.t, 'og:title'), 'Choco', 'title falls back to the app name');
  h.ok(/Join the Choco app/.test(meta(p.t, 'og:description')), 'standard English sentence for Uganda', meta(p.t, 'og:description'));
  h.ok(/<html lang="en">/.test(p.t), 'English page');
  h.eq(meta(p.t, 'twitter:card'), 'summary_large_image', 'big card');
  h.ok(/\/public\/link-preview-image\?region=ug&amp;v=/.test(meta(p.t, 'og:image') || '') || /\/public\/link-preview-image\?region=ug&v=/.test(meta(p.t, 'og:image') || ''), 'picture address carries the country and a version', meta(p.t, 'og:image'));
  let c = await page('?region=ci');
  h.ok(/<html lang="fr">/.test(c.t) && /Rejoignez l&#39;application Choco/.test(c.t), 'French sentence for Côte d\'Ivoire', c.t.slice(0, 300));

  // 2. admin sets words per country; HTML is stripped; too long is refused
  let r = await h.admin('POST', '/admin/settings/update', { settings: { linkPreviewTitle: 'Choco <b>Rewards</b>', linkPreviewText: 'Invest & earn "daily" with Choco.' } }, 'ug');
  h.eq(r.s, 200, 'words saved', r.j);
  p = await page('?region=ug');
  h.eq(meta(p.t, 'og:title'), 'Choco bRewards/b', 'angle brackets removed from the title');
  h.ok(!/<b>/.test(p.t), 'no markup in the page');
  h.eq(meta(p.t, 'og:description'), 'Invest &amp; earn &quot;daily&quot; with Choco.', 'quotes and & are escaped');
  c = await page('?region=ci');
  h.eq(meta(c.t, 'og:title'), 'Choco', 'the other country is untouched');
  r = await h.admin('POST', '/admin/settings/update', { settings: { linkPreviewTitle: 'x'.repeat(71) } }, 'ug');
  h.ok(r.s === 400, 'a title over 70 letters is refused', r.s);
  r = await h.admin('POST', '/admin/settings/update', { settings: { linkPreviewText: 'x'.repeat(261) } }, 'ug');
  h.ok(r.s === 400, 'a text over 260 letters is refused', r.s);

  // 3. the invite code decides the country; an unknown code falls back to the default country (Côte d'Ivoire)
  const ciMember = await h.signup(h.CI(1)), ugMember = await h.signup(h.UG(1));
  const code = ciMember.refCode, ugCode = ugMember.refCode;
  h.ok(!!code, 'found the member\'s invite code', code);
  h.ok(!!ugCode, 'found a Uganda invite code', ugCode);
  {
    await h.admin('POST', '/admin/settings/update', { settings: { linkPreviewTitle: 'Choco Côte d\'Ivoire' } }, 'ci');
    const viaCode = await page('?code=' + encodeURIComponent(code));
    h.eq(meta(viaCode.t, 'og:title'), 'Choco Côte d\'Ivoire'.replace(/'/g, '&#39;'), 'an invite code from Côte d\'Ivoire shows that country\'s card', meta(viaCode.t, 'og:title'));
  }
  const viaUg = await page('?code=' + encodeURIComponent(ugCode));
  h.eq(meta(viaUg.t, 'og:title'), 'Choco bRewards/b', 'an invite code from Uganda shows Uganda\'s card');
  const bad = await page('?code=' + encodeURIComponent('<script>alert(1)</script>'));
  h.eq(bad.s, 200, 'a strange code still gives a card'); h.ok(!/<script/i.test(bad.t), 'and nothing from it is echoed');
  const none = await page('');
  h.ok(/<html lang="fr">/.test(none.t), 'no code and no country: the default country (Côte d\'Ivoire, French)');

  // 4. picture order: shipped card -> logo card -> uploaded picture
  let im = await fetch(h.base + '/public/link-preview-image?region=ug'); const shipped = Buffer.from(await im.arrayBuffer());
  h.eq(im.status, 200, 'picture served'); h.ok(/image\/jpeg/.test(im.headers.get('content-type')), 'the shipped card is a JPEG', im.headers.get('content-type'));
  h.ok(im.headers.get('cross-origin-resource-policy') === 'cross-origin', 'other sites may load it');
  const et = im.headers.get('etag'); h.ok(!!et, 'has an ETag');
  const again = await fetch(h.base + '/public/link-preview-image?region=ug', { headers: { 'If-None-Match': et } }); h.eq(again.status, 304, 'unchanged picture answers 304');
  const wide = png(1200, 630, [250, 140, 40]);
  r = await fetch(h.base + '/admin/art/linkpreview?region=ug', { method: 'POST', headers: { 'content-type': 'image/png', 'x-admin-key': h.KEY, authorization: 'Bearer ' + h.KEY }, body: wide });
  h.ok(r.status === 200, 'the link-preview picture can be uploaded', r.status);
  im = await fetch(h.base + '/public/link-preview-image?region=ug'); const up = Buffer.from(await im.arrayBuffer());
  h.ok(/image\/png|image\/jpeg|image\/webp/.test(im.headers.get('content-type')) && !up.equals(shipped), 'the uploaded picture is what is served now', im.headers.get('content-type'));
  const ci = Buffer.from(await (await fetch(h.base + '/public/link-preview-image?region=ci')).arrayBuffer());
  h.ok(ci.equals(shipped), 'the other country still shows the shipped card');
  p = await page('?region=ug'); h.ok(/&amp;v=|&v=/.test(meta(p.t, 'og:image') || p.t), 'the page links the new version of the picture');
  r = await fetch(h.base + '/admin/art/linkpreview?region=ug', { method: 'DELETE', headers: { 'x-admin-key': h.KEY, authorization: 'Bearer ' + h.KEY } });
  im = await fetch(h.base + '/public/link-preview-image?region=ug'); const back = Buffer.from(await im.arrayBuffer());
  h.ok(back.equals(shipped), 'removing it brings the shipped card back', r.status);
  const nopage = await fetch(h.base + '/public/link-preview-page?region=zz'); h.ok(nopage.status === 200, 'an unknown country does not break the card');
  await h.finish('link previews (words, pictures, per-country, invite code, escaping)');
})().catch(e => { console.error(e); process.exit(1); });
