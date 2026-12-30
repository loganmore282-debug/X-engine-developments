// The preview shown when a link to the website is shared (WhatsApp, Telegram, ...): title, text and picture, editable in the admin panel.
// Those apps do not run the website's code, so nginx hands their requests for "/" to GET /share (deploy/nginx-web.conf), which writes the page for them.
'use strict';

const DEFAULTS = {
  title: 'Pip Pilot | Automated forex bot for MT5',
  description: 'A rules-based trading bot with a stop-loss on every trade. Trading carries a high risk of loss.',
};
const TITLE_MAX = 90; const DESC_MAX = 200; const IMAGE_MAX = 400 * 1024;   // WhatsApp leaves large pictures out

const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 'data:image/jpeg;base64,...' -> { mime, data } or null. The first bytes must really be that kind of picture. */
function readImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof dataUrl === 'string' ? dataUrl : '');
  if (!m) return null;
  const data = Buffer.from(m[2], 'base64');
  const real = m[1] === 'image/jpeg' ? data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
    : data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return real ? { mime: m[1], data } : null;
}

function createPreview({ getDb, now = () => Date.now() }) {
  const col = () => getDb().collection('linkPreview');
  const row = async () => (await col().findOne({ _id: 'main' })) || {};

  async function view() {
    const r = await row();
    return { title: r.title || DEFAULTS.title, description: r.description || DEFAULTS.description, version: r.image ? r.version : null };
  }

  /** input: { title, description, image (data URL) | removeImage }. Empty text goes back to the standard wording. */
  async function save(input = {}) {
    const set = { updatedAt: new Date(now()) };
    if (input.title !== undefined) set.title = oneLine(input.title, TITLE_MAX);
    if (input.description !== undefined) set.description = oneLine(input.description, DESC_MAX);
    if (input.removeImage === true) Object.assign(set, { image: null, mime: null, version: null });
    else if (input.image !== undefined && input.image !== null) {
      const img = readImage(input.image);
      if (!img) return { ok: false, message: 'Choose a JPG or PNG picture.' };
      if (img.data.length > IMAGE_MAX) return { ok: false, message: 'That picture is too large. Choose a smaller one.' };
      Object.assign(set, { image: img.data.toString('base64'), mime: img.mime, version: now() });
    }
    await col().updateOne({ _id: 'main' }, { $set: set }, { upsert: true });
    return { ok: true };
  }

  async function image() {
    const r = await row();
    return r.image ? { mime: r.mime, data: Buffer.from(r.image, 'base64') } : null;
  }

  /** The page a preview reader gets. site: https://example.com ; api: where the chosen picture is served from. */
  async function page({ site, api }) {
    const p = await view();
    const picture = p.version ? `${api}/share/image?v=${p.version}` : `${site}/og.jpg`;
    const tag = (attr, name, content) => `<meta ${attr}="${name}" content="${esc(content)}">`;
    return ['<!doctype html>', '<html lang="en"><head><meta charset="utf-8">', `<title>${esc(p.title)}</title>`,
      tag('name', 'description', p.description), tag('property', 'og:type', 'website'), tag('property', 'og:site_name', 'Pip Pilot'),
      tag('property', 'og:url', `${site}/`), tag('property', 'og:title', p.title), tag('property', 'og:description', p.description),
      tag('property', 'og:image', picture), tag('name', 'twitter:card', 'summary_large_image'), tag('name', 'twitter:title', p.title),
      tag('name', 'twitter:description', p.description), tag('name', 'twitter:image', picture), tag('name', 'pilot-share', '1'),
      `</head><body><p><a href="${esc(site)}/">${esc(p.title)}</a></p></body></html>`].join('\n');
  }

  return { view, save, image, page };
}

module.exports = { createPreview, readImage, DEFAULTS, IMAGE_MAX };
