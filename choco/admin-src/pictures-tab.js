/* ═══════════════════════════════════════════════════════════════════════════
   PICTURES TAB. Every picture the member app shows can be replaced here, for ONE country at a time (the country switch at the top).
   Nothing to deploy: an uploaded picture shows in the app straight away, "Remove" brings the built-in one back.

   This file is inlined by build-admin.js at the PICTURES_TAB marker comment in index.html, so it runs inside the panel's own script and
   sees its helpers ($, esc, api, toast, SERVER, SESSION_TOKEN, ...). It adds the tab by itself (button + renderer) and touches nothing else.
   Server: GET /admin/art (the list), POST /admin/art/:slot (raw picture bytes), DELETE /admin/art/:slot. The list of places lives in art.js.
   ═══════════════════════════════════════════════════════════════════════════ */
(function picturesTab(){
  'use strict';
  if (typeof VALID_TABS === 'undefined' || typeof switchTab !== 'function') return;

  // ── words (English; French rows go to the panel's table below) ──
  const PICTURES_LANG = (en, fr) => [en, '', '', fr, '', ''];
  window.PICTURES_LANG_ROWS = [
    PICTURES_LANG('Pictures', 'Images'),
    PICTURES_LANG('One upload replaces the built-in C everywhere: the app (sign-in, home, loading screen, App Download), the installed-app icon, the browser tab icon, the iPhone home-screen icon, notifications and the link-preview picture. A square PNG with a transparent background, at least 512 × 512 px, is best.', 'Un seul envoi remplace le C par défaut partout : l\'application (connexion, accueil, écran de chargement, Télécharger l\'appli), l\'icône de l\'application installée, l\'icône de l\'onglet du navigateur, l\'icône d\'écran d\'accueil iPhone, les notifications et l\'image d\'aperçu de lien. Un PNG carré à fond transparent, d\'au moins 512 × 512 px, est idéal.'),
    PICTURES_LANG('Shared logo (every country without its own)', 'Logo partagé (tout pays sans logo propre)'),
    PICTURES_LANG('This country\'s own logo', 'Logo propre à ce pays'),
    PICTURES_LANG('Shared logo in use here', 'Logo partagé utilisé ici'),
    PICTURES_LANG('Icons made for the installed app, browser tab and previews', 'Icônes créées pour l\'application installée, l\'onglet et les aperçus'),
    PICTURES_LANG('Upload the logo again to make the icons', 'Envoyez de nouveau le logo pour créer les icônes'),
    PICTURES_LANG('Making the icons…', 'Création des icônes…'),
    PICTURES_LANG('Logo saved. The app, the installed-app icon and the browser icons now use it.', 'Logo enregistré. L\'application, l\'icône de l\'application installée et les icônes du navigateur l\'utilisent maintenant.'),
    PICTURES_LANG('All countries: only the shared logo can be changed here. Choose a country at the top for the other pictures.', 'Tous les pays : seul le logo partagé peut être modifié ici. Choisissez un pays en haut pour les autres images.'),
    PICTURES_LANG('Pictures for', 'Images pour'),
    PICTURES_LANG('Upload', 'Téléverser'),
    PICTURES_LANG('Replace', 'Remplacer'),
    PICTURES_LANG('Remove', 'Supprimer'),
    PICTURES_LANG('Built-in', 'Image par défaut'),
    PICTURES_LANG('Your picture', 'Votre image'),
    PICTURES_LANG('Best size', 'Taille idéale'),
    PICTURES_LANG('shows at', 'affichée à'),
    PICTURES_LANG('Transparent background (PNG or WebP)', 'Fond transparent (PNG ou WebP)'),
    PICTURES_LANG('Uploading…', 'Envoi en cours…'),
    PICTURES_LANG('Picture saved', 'Image enregistrée'),
    PICTURES_LANG('Picture removed, the built-in one shows again', 'Image supprimée, l\'image par défaut s\'affiche de nouveau'),
    PICTURES_LANG('Could not load the pictures', 'Impossible de charger les images'),
    PICTURES_LANG('Choose Uganda or Côte d\'Ivoire at the top first: pictures belong to one country.', 'Choisissez d\'abord l\'Ouganda ou la Côte d\'Ivoire en haut : les images sont propres à un pays.'),
    PICTURES_LANG('Only the owner can change pictures.', 'Seul le propriétaire peut modifier les images.'),
    PICTURES_LANG('Use a PNG, JPEG or WebP picture (not SVG or GIF).', 'Utilisez une image PNG, JPEG ou WebP (pas SVG ni GIF).'),
    PICTURES_LANG('That picture is too large. The limit is {0} MB.', 'Cette image est trop lourde. La limite est de {0} Mo.'),
    PICTURES_LANG('That file could not be read as a picture.', 'Ce fichier n\'a pas pu être lu comme une image.'),
    PICTURES_LANG('Picture too small: it will look blurry. Best size is {0}.', 'Image trop petite : elle sera floue. La taille idéale est {0}.'),
    PICTURES_LANG('This place looks best with a transparent PNG or WebP.', 'Cet emplacement rend mieux avec un PNG ou un WebP transparent.'),
    PICTURES_LANG('Sharp pictures need about three times the size shown on the phone. Pictures are never enlarged or re-compressed by the panel unless they are bigger than needed.', 'Des images nettes demandent environ trois fois la taille affichée sur le téléphone. Le panneau n\'agrandit ni ne recompresse jamais une image, sauf si elle est plus grande que nécessaire.'),
    PICTURES_LANG('Brand', 'Marque'),
    PICTURES_LANG('Home', 'Accueil'),
    PICTURES_LANG('Rewards', 'Récompenses'),
    PICTURES_LANG('Salary pages', 'Pages Salaire'),
    PICTURES_LANG('Profile', 'Profil'),
    PICTURES_LANG('Shop', 'Boutique'),
    PICTURES_LANG('Empty states', 'Écrans vides'),
    PICTURES_LANG('Link preview', 'Aperçu du lien'),
    PICTURES_LANG('Link preview picture', 'Image de l\'aperçu du lien'),
    PICTURES_LANG('The card shown when a link to the app is pasted into WhatsApp, Telegram, Facebook or X (the wide picture under the title and text)', 'La carte affichée quand un lien vers l\'application est collé dans WhatsApp, Telegram, Facebook ou X (la grande image sous le titre et le texte)'),
    PICTURES_LANG('Link preview words', 'Textes de l\'aperçu du lien'),
    PICTURES_LANG('What people see when they paste a link to the app into WhatsApp, Telegram, Facebook or X: the title, the line of text and the wide picture further down (Link preview picture). Empty = the app name and a standard sentence.', 'Ce que les gens voient quand ils collent un lien vers l\'application dans WhatsApp, Telegram, Facebook ou X : le titre, la ligne de texte et la grande image plus bas (Image de l\'aperçu du lien). Vide = le nom de l\'application et une phrase standard.'),
    PICTURES_LANG('Title', 'Titre'),
    PICTURES_LANG('Text', 'Texte'),
    PICTURES_LANG('Save link preview', 'Enregistrer l\'aperçu du lien'),
    PICTURES_LANG('Link preview saved', 'Aperçu du lien enregistré'),

    // the places (from art.js)
    PICTURES_LANG('Logo', 'Logo'),
    PICTURES_LANG('Top bar (next to the name), sign-in pages, loading ring, centre button of the bottom bar, wheel hub, About page, App Download', 'Barre du haut (à côté du nom), pages de connexion, anneau de chargement, bouton central de la barre du bas, centre de la roue, page À propos, Télécharger l\'appli'),
    PICTURES_LANG('Sign-in background', 'Fond de connexion'),
    PICTURES_LANG('Band at the top of Log In, Sign Up and Forgot Password', 'Bandeau en haut de Connexion, Inscription et Mot de passe oublié'),
    PICTURES_LANG('Home banner 1', 'Bannière d\'accueil 1'),
    PICTURES_LANG('First slide of the Home carousel', 'Première image du carrousel d\'accueil'),
    PICTURES_LANG('Home banner 2', 'Bannière d\'accueil 2'),
    PICTURES_LANG('Second slide of the Home carousel', 'Deuxième image du carrousel d\'accueil'),
    PICTURES_LANG('Home banner 3', 'Bannière d\'accueil 3'),
    PICTURES_LANG('Third slide of the Home carousel', 'Troisième image du carrousel d\'accueil'),
    PICTURES_LANG('Weekly Salary icon', 'Icône Salaire hebdomadaire'),
    PICTURES_LANG('Weekly Salary card on Home', 'Carte Salaire hebdomadaire sur l\'accueil'),
    PICTURES_LANG('Monthly Salary icon', 'Icône Salaire mensuel'),
    PICTURES_LANG('Monthly Salary card on Home', 'Carte Salaire mensuel sur l\'accueil'),
    PICTURES_LANG('Annual Salary icon', 'Icône Salaire annuel'),
    PICTURES_LANG('Annual Salary card on Home', 'Carte Salaire annuel sur l\'accueil'),
    PICTURES_LANG('Promo banner', 'Bannière promo'),
    PICTURES_LANG('Wide banner under the Salary cards on Home', 'Grande bannière sous les cartes Salaire de l\'accueil'),
    PICTURES_LANG('Daily Check-in banner', 'Bannière Pointage quotidien'),
    PICTURES_LANG('Top of the Daily Check-in page', 'Haut de la page Pointage quotidien'),
    PICTURES_LANG('Lucky Draw picture', 'Image du Tirage chance'),
    PICTURES_LANG('Top card of the Lucky Draw page', 'Carte du haut de la page Tirage chance'),
    PICTURES_LANG('Gift Code picture', 'Image du Code cadeau'),
    PICTURES_LANG('Top card of the Gift Code page', 'Carte du haut de la page Code cadeau'),
    PICTURES_LANG('Redeem Points: token item', 'Échange de points : article jeton'),
    PICTURES_LANG('Redeem Points items that give Lucky Draw tokens (when the item has no picture)', 'Articles d\'échange de points qui donnent des jetons (quand l\'article n\'a pas d\'image)'),
    PICTURES_LANG('Redeem Points: cash item', 'Échange de points : article argent'),
    PICTURES_LANG('Redeem Points items that give cash (when the item has no picture)', 'Articles d\'échange de points qui donnent de l\'argent (quand l\'article n\'a pas d\'image)'),
    PICTURES_LANG('Weekly Salary page picture', 'Image de la page Salaire hebdomadaire'),
    PICTURES_LANG('Top card of the Weekly Salary page', 'Carte du haut de la page Salaire hebdomadaire'),
    PICTURES_LANG('Monthly Salary page picture', 'Image de la page Salaire mensuel'),
    PICTURES_LANG('Top card of the Monthly Salary page', 'Carte du haut de la page Salaire mensuel'),
    PICTURES_LANG('Annual Salary page picture', 'Image de la page Salaire annuel'),
    PICTURES_LANG('Top card of the Annual Salary page', 'Carte du haut de la page Salaire annuel'),
    PICTURES_LANG('Profile banner', 'Bannière du profil'),
    PICTURES_LANG('Banner on the Profile page', 'Bannière de la page Profil'),
    PICTURES_LANG('Announcement picture', 'Image de l\'annonce'),
    PICTURES_LANG('Top of the announcement sheet', 'Haut de la fenêtre d\'annonce'),
    PICTURES_LANG('Help Center banner', 'Bannière du Centre d\'aide'),
    PICTURES_LANG('Top of the Help Center page', 'Haut de la page Centre d\'aide'),
    PICTURES_LANG('App Download picture', 'Image de Télécharger l\'appli'),
    PICTURES_LANG('Right side of the App Download card (replaces the phone drawing)', 'Côté droit de la carte Télécharger l\'appli (remplace le dessin du téléphone)'),
    PICTURES_LANG('Product picture 1 (default)', 'Image de produit 1 (par défaut)'),
    PICTURES_LANG('Product 1 when the product has no picture of its own', 'Produit 1 quand le produit n\'a pas sa propre image'),
    PICTURES_LANG('Product picture 2 (default)', 'Image de produit 2 (par défaut)'),
    PICTURES_LANG('Product 2 when the product has no picture of its own', 'Produit 2 quand le produit n\'a pas sa propre image'),
    PICTURES_LANG('Product picture 3 (default)', 'Image de produit 3 (par défaut)'),
    PICTURES_LANG('Product 3 when the product has no picture of its own', 'Produit 3 quand le produit n\'a pas sa propre image'),
    PICTURES_LANG('Product picture 4 (default)', 'Image de produit 4 (par défaut)'),
    PICTURES_LANG('Product 4 when the product has no picture of its own', 'Produit 4 quand le produit n\'a pas sa propre image'),
    PICTURES_LANG('Product picture 5 (default)', 'Image de produit 5 (par défaut)'),
    PICTURES_LANG('Product 5 when the product has no picture of its own', 'Produit 5 quand le produit n\'a pas sa propre image'),
    PICTURES_LANG('Product picture 6 (default)', 'Image de produit 6 (par défaut)'),
    PICTURES_LANG('Product 6 when the product has no picture of its own', 'Produit 6 quand le produit n\'a pas sa propre image'),
    PICTURES_LANG('Empty: box', 'Vide : boîte'),
    PICTURES_LANG('Nothing here yet (shop, orders, errors)', 'Rien ici pour l\'instant (boutique, commandes, erreurs)'),
    PICTURES_LANG('Empty: bell', 'Vide : cloche'),
    PICTURES_LANG('No notifications', 'Aucune notification'),
    PICTURES_LANG('Empty: receipt', 'Vide : reçu'),
    PICTURES_LANG('No transactions or claims yet', 'Aucune transaction ni réclamation pour l\'instant'),
    PICTURES_LANG('Empty: team', 'Vide : équipe'),
    PICTURES_LANG('No team members yet', 'Aucun membre d\'équipe pour l\'instant'),
    PICTURES_LANG('Empty: ticket', 'Vide : ticket'),
    PICTURES_LANG('Lucky Draw paused, no tokens', 'Tirage chance en pause, aucun jeton'),
  ];

  // ── helpers ──
  const isOwner = () => typeof SESSION_ROLE === 'undefined' || SESSION_ROLE === 'owner';
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const regionName = () => { try { const r = ADMIN_REGIONS.find(x => x.key === ADMIN_REGION); return r ? r.name : ADMIN_REGION; } catch (_) { return ADMIN_REGION; } };
  const tr = s => { try { return typeof t === 'function' ? t(s) : s; } catch (_) { return s; } };   // the panel's translator (the shared i18n engine); English when there is no row
  const fill = (s, ...a) => a.reduce((t, v, i) => t.replace('{' + i + '}', v), tr(s));
  const sizeTxt = (w, h) => w + ' × ' + h + ' px';
  let _data = null, _busy = {};

  // The panel's scoped styles (only classes starting with pic-)
  function style(){
    if (document.getElementById('picStyle')) return;
    const s = document.createElement('style'); s.id = 'picStyle';
    s.textContent = '.pic-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}' +
      '.pic-card{display:flex;gap:12px;align-items:flex-start;padding:12px;border:1px solid var(--line2);border-radius:14px;background:var(--card)}' +
      '.pic-thumb{flex:none;width:96px;height:96px;border-radius:10px;overflow:hidden;display:grid;place-items:center;background-color:#fff;background-image:repeating-conic-gradient(#e6e1d8 0% 25%,#fff 0% 50%);background-size:12px 12px;border:1px solid var(--line2)}' +
      '.pic-thumb img{max-width:100%;max-height:100%;object-fit:contain;display:block}' +
      '.pic-body{flex:1;min-width:0}.pic-body>b{display:block;font-size:14px}' +
      '.pic-where{font-size:12px;color:var(--sub);margin:2px 0 6px;line-height:1.35}' +
      '.pic-rec{font-size:12px;margin:4px 0}.pic-rec small{color:var(--sub)}' +
      '.pic-act{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center}' +
      '.pic-bar{height:6px;border-radius:6px;background:var(--line2);overflow:hidden;margin-top:8px;flex-basis:100%}.pic-bar i{display:block;height:100%;width:0;background:var(--gold);transition:width .15s}' +
      '.pic-warn{font-size:12px;color:var(--warn);margin-top:6px}' +
      '.pic-logo{grid-column:1/-1}.pic-logo .pic-thumb{width:140px;height:140px}.pic-note{font-size:12px;line-height:1.4;margin:4px 0 6px}.pic-warnline{color:var(--warn)}' +
      '.pic-head{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap}' +
      '@media(max-width:520px){.pic-grid{grid-template-columns:1fr}.pic-thumb{width:80px;height:80px}}';
    document.head.appendChild(s);
  }

  // ── picture checks and downsizing in the browser (never enlarges; a picture that already fits is sent byte for byte) ──
  function readImage(file){
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => resolve({ im, url, w: im.naturalWidth, h: im.naturalHeight });
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('read')); };
      im.src = url;
    });
  }
  // halve step by step (a single big jump with a small filter is what makes pictures look soft), then the last step to the exact size
  function downscale(im, w, h, tw, th){
    let src = im, cw = w, ch = h;
    while (cw / 2 >= tw && ch / 2 >= th) {
      const c = document.createElement('canvas'); c.width = Math.round(cw / 2); c.height = Math.round(ch / 2);
      const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
      src = c; cw = c.width; ch = c.height;
    }
    const c = document.createElement('canvas'); c.width = tw; c.height = th;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, tw, th);
    return c;
  }
  const toBlob = (c, type, q) => new Promise(res => c.toBlob(res, type, q));
  async function prepare(file, slot, limits){
    const okType = /^image\/(png|jpeg|webp)$/.test(file.type);
    if (!okType) throw new Error(tr('Use a PNG, JPEG or WebP picture (not SVG or GIF).'));
    const maxMb = Math.round((limits.maxBytes || 6291456) / 1048576);
    let info; try { info = await readImage(file); } catch (_) { throw new Error(tr('That file could not be read as a picture.')); }
    try {
      const long = Math.max(info.w, info.h), warnings = [];
      if (info.w < slot.recW * 0.66 && info.h < slot.recH * 0.66) warnings.push(fill('Picture too small: it will look blurry. Best size is {0}.', sizeTxt(slot.recW, slot.recH)));
      // fits already: the original bytes, untouched
      if (long <= slot.max && file.size <= limits.maxBytes) return { blob: file, type: file.type, warnings };
      // too many pixels (or too heavy): shrink only as far as needed, in the same kind of file
      const k = long > slot.max ? slot.max / long : 1, tw = Math.max(16, Math.round(info.w * k)), th = Math.max(16, Math.round(info.h * k));
      const c = downscale(info.im, info.w, info.h, tw, th);
      let blob;
      if (file.type === 'image/png' && slot.alpha) blob = await toBlob(c, 'image/png');
      else { blob = await toBlob(c, 'image/webp', 0.92); if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/jpeg', 0.92); }
      if (!blob) throw new Error(tr('That file could not be read as a picture.'));
      if (blob.size > limits.maxBytes) { blob = await toBlob(c, 'image/jpeg', 0.9); }
      if (!blob || blob.size > limits.maxBytes) throw new Error(fill('That picture is too large. The limit is {0} MB.', maxMb));
      return { blob, type: blob.type, warnings };
    } finally { URL.revokeObjectURL(info.url); }
  }
  // raw bytes with progress (fetch cannot report upload progress)
  function send(slotKey, blob, type, onProgress){
    return new Promise(resolve => {
      const x = new XMLHttpRequest();
      x.open('POST', SERVER + '/admin/art/' + encodeURIComponent(slotKey) + '?region=' + encodeURIComponent(ADMIN_REGION));
      if (SESSION_TOKEN) x.setRequestHeader('Authorization', 'Bearer ' + SESSION_TOKEN);
      x.setRequestHeader('Content-Type', type);
      x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => { let d; try { d = JSON.parse(x.responseText); } catch (_) { d = { status: 'error', message: 'Network error' }; } if (x.status === 401 && typeof expireAdminSession === 'function') { try { expireAdminSession(); } catch (_) {} } resolve(d); };
      x.onerror = () => resolve({ status: 'error', message: 'Network error' });
      x.ontimeout = () => resolve({ status: 'error', message: 'Server is waking up. Try again in a moment.' });
      x.timeout = 90000; x.send(blob);
    });
  }

  // ── the LOGO: one upload also makes the installed-app icons, the favicon, the iPhone icon and the link-preview picture ──
  // Drawn here in the browser (the server has no image library): contain-fit, halving steps for sharp edges, transparency kept for the plain icons;
  // the "maskable" (Android round/rounded), iPhone and link-preview pictures sit on a solid colour (the logo's own corner colour when it has no transparency, else white).
  const blobToDataUrl = b => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('read')); fr.readAsDataURL(b); });
  async function makeBrandFiles(blob, specs){
    const info = await readImage(blob);
    try {
      const pc = document.createElement('canvas'); pc.width = pc.height = 48; const px = pc.getContext('2d', { willReadFrequently: true }); px.drawImage(info.im, 0, 0, 48, 48);
      const d = px.getImageData(0, 0, 48, 48).data; let alpha = false; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; }
      const bg = alpha ? '#ffffff' : 'rgb(' + d[0] + ',' + d[1] + ',' + d[2] + ')';
      const FILL = { icon192: [1, false], icon512: [1, false], maskable512: [0.58, true], apple180: [0.86, true], favicon64: [1, false], og1200: [0.62, true] };
      const out = {};
      for (const sp of specs) {
        const [fill, solid] = FILL[sp.key] || [1, false], c = document.createElement('canvas'); c.width = sp.w; c.height = sp.h;
        const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
        if (solid) { x.fillStyle = bg; x.fillRect(0, 0, sp.w, sp.h); }
        const box = Math.min(sp.w, sp.h) * fill, k = Math.min(box / info.w, box / info.h), tw = Math.max(1, Math.round(info.w * k)), th = Math.max(1, Math.round(info.h * k));
        const src = k < 1 ? downscale(info.im, info.w, info.h, tw, th) : info.im;
        x.drawImage(src, Math.round((sp.w - tw) / 2), Math.round((sp.h - th) / 2), tw, th);
        out[sp.key] = await blobToDataUrl(await toBlob(c, 'image/png'));
      }
      return out;
    } finally { URL.revokeObjectURL(info.url); }
  }
  async function sendBrandFiles(blob, slotRow){
    const specs = (_data && _data.brandFiles) || [];
    if (!specs.length) return null;
    const files = await makeBrandFiles(blob, specs), v = (String(slotRow.url || '').match(/[?&]v=([0-9a-f]+)/) || [])[1] || '';
    return api('/admin/art/logo/brand', { files, for: v });
  }

  // ── screen ──
  function card(s, canEdit){
    const isLogo = s.key === 'logo', rec = sizeTxt(s.recW, s.recH), shown = sizeTxt(s.cssW, s.cssH);
    const scope = isLogo && s.uploaded ? (s.scope === 'shared' ? (ADMIN_REGION === 'all' ? tr('Shared logo (every country without its own)') : tr('Shared logo in use here')) : tr('This country\'s own logo')) : '';
    const canRemove = s.uploaded && (!isLogo || ADMIN_REGION === 'all' || s.scope !== 'shared');
    const img = s.uploaded ? s.url + '' : (s.builtinUrl || '');
    return '<div class="pic-card' + (isLogo ? ' pic-logo' : '') + '" data-slot="' + esc(s.key) + '">' +
      '<div class="pic-thumb">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : '<span class="muted">—</span>') + '</div>' +
      '<div class="pic-body"><b>' + esc(s.label) + '</b><div class="pic-where">' + esc(s.where) + '</div>' + (isLogo ? '<div class="pic-note">' + esc(tr('One upload replaces the built-in C everywhere: the app (sign-in, home, loading screen, App Download), the installed-app icon, the browser tab icon, the iPhone home-screen icon, notifications and the link-preview picture. A square PNG with a transparent background, at least 512 × 512 px, is best.')) + '</div>' : '') +
      '<span class="pill-tag ' + (s.uploaded ? 't-ok' : 't-mut') + '">' + (s.uploaded ? '<span>' + esc(tr('Your picture')) + '</span> · ' + s.w + ' × ' + s.h + ' · ' + kb(s.bytes) : esc(tr('Built-in'))) + '</span>' +
      (scope ? '<div class="pic-rec"><span>' + esc(scope) + '</span>' + (s.iconsReady ? '<br><small>' + esc(tr('Icons made for the installed app, browser tab and previews')) + '</small>' : (ADMIN_REGION !== 'all' ? '<br><small class="pic-warnline">' + esc(tr('Upload the logo again to make the icons')) + '</small>' : '')) + '</div>' : '') + '<div class="pic-rec"><span>' + esc(tr('Best size')) + '</span>: <b>' + rec + '</b> <small>(<span>' + esc(tr('shows at')) + '</span> ' + shown + ')</small>' + (s.alpha ? '<br><small>' + esc(tr('Transparent background (PNG or WebP)')) + '</small>' : '') + '</div>' +
      (canEdit ? '<div class="pic-act"><label class="btn sm file-btn' + (_busy[s.key] ? ' disabled' : '') + '">' + esc(tr(s.uploaded ? 'Replace' : 'Upload')) + '<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-pic-file="' + esc(s.key) + '"' + (_busy[s.key] ? ' disabled' : '') + '></label>' +
        (canRemove ? '<button class="btn danger sm" data-pic-clear="' + esc(s.key) + '"' + (_busy[s.key] ? ' disabled' : '') + '>' + esc(tr('Remove')) + '</button>' : '') + '<div class="pic-bar" hidden><i></i></div></div><div class="pic-warn" hidden></div>' : '') +
      '</div></div>';
  }
  let _lp = { title: '', text: '' };
  function lpCard(canEdit){
    return '<div class="panel-card" id="lpCard"><b>' + esc(tr('Link preview words')) + '</b>' +
      '<p class="muted" style="margin:6px 0 10px">' + esc(tr('What people see when they paste a link to the app into WhatsApp, Telegram, Facebook or X: the title, the line of text and the wide picture further down (Link preview picture). Empty = the app name and a standard sentence.')) + '</p>' +
      '<label>' + esc(tr('Title')) + '</label><input id="lpTitle" maxlength="70" value="' + esc(_lp.title) + '"' + (canEdit ? '' : ' disabled') + '>' +
      '<label>' + esc(tr('Text')) + '</label><textarea id="lpText" maxlength="260" rows="3"' + (canEdit ? '' : ' disabled') + '>' + esc(_lp.text) + '</textarea>' +
      (canEdit ? '<div style="margin-top:10px"><button class="btn" id="lpSave">' + esc(tr('Save link preview')) + '</button></div>' : '') + '</div>';
  }
  function paint(){
    const c = $('content'); if (!c || !_data) return;
    style();
    const all = ADMIN_REGION === 'all', canEdit = isOwner();
    const groups = []; _data.slots.forEach(s => { let g = groups.find(x => x.name === s.group); if (!g) groups.push(g = { name: s.group, list: [] }); g.list.push(s); });
    c.innerHTML = '<div class="pic-head"><h2 class="sec" style="margin:0"><span>' + esc(tr('Pictures for')) + '</span> <span data-no-i18n>' + esc(regionName()) + '</span></h2></div>' +
      '<p class="muted">' + esc(tr('Sharp pictures need about three times the size shown on the phone. Pictures are never enlarged or re-compressed by the panel unless they are bigger than needed.')) + '</p>' +
      (all ? '<div class="panel-card"><b>' + esc(tr('All countries: only the shared logo can be changed here. Choose a country at the top for the other pictures.')) + '</b></div>' : (!isOwner() ? '<div class="panel-card">' + esc(tr('Only the owner can change pictures.')) + '</div>' : '')) +
      (all ? '' : lpCard(canEdit)) +
      groups.map(g => '<h2 class="sec">' + esc(tr(g.name)) + '</h2><div class="pic-grid">' + g.list.map(s => card(s, canEdit)).join('') + '</div>').join('');
  }
  async function load(){
    const d = await api('/admin/art');
    if (d && d.status === 'success') { _data = d; try { const s = await api('/admin/settings'); _lp = { title: String((s && s.settings && s.settings.linkPreviewTitle) || ''), text: String((s && s.settings && s.settings.linkPreviewText) || '') }; } catch (_) { _lp = { title: '', text: '' }; } return true; }
    toast(tr('Could not load the pictures'), 'err'); return false;
  }
  function row(key){ return $('content').querySelector('.pic-card[data-slot="' + key + '"]'); }
  function note(key, msg, kind){ const r = row(key), w = r && r.querySelector('.pic-warn'); if (w) { w.hidden = !msg; w.textContent = msg || ''; w.style.color = kind === 'err' ? 'var(--danger)' : ''; } }

  async function onFile(inp){
    const key = inp.getAttribute('data-pic-file'), file = inp.files && inp.files[0], slot = _data.slots.find(s => s.key === key);
    inp.value = ''; if (!file || !slot || _busy[key]) return;
    _busy[key] = true; const r = row(key), bar = r && r.querySelector('.pic-bar'), fill_ = bar && bar.querySelector('i');
    r && r.querySelectorAll('input,button').forEach(e => { e.disabled = true; }); const lbl = r && r.querySelector('label.btn'); if (lbl) lbl.classList.add('disabled');
    note(key, tr('Uploading…'));
    try {
      const p = await prepare(file, slot, _data.limits || {});
      if (bar) bar.hidden = false;
      const d = await send(key, p.blob, p.type, f => { if (fill_) fill_.style.width = Math.round(f * 100) + '%'; });
      if (d && d.status === 'success') {
        if (key === 'logo') {
          note(key, tr('Making the icons…'));
          const bd = await sendBrandFiles(p.blob, d.slot).catch(e => ({ status: 'error', message: e.message }));
          if (!bd || bd.status !== 'success') { const l = await load(); _busy[key] = false; paint(); const m = (bd && bd.message) || ''; toast(m || tr('Upload the logo again to make the icons'), 'err'); note(key, m || tr('Upload the logo again to make the icons'), 'err'); return; }
          await load(); toast(tr('Logo saved. The app, the installed-app icon and the browser icons now use it.'), 'ok'); _busy[key] = false; paint(); return;
        }
        const i = _data.slots.findIndex(s => s.key === key); if (i >= 0) _data.slots[i] = d.slot;
        toast(tr('Picture saved'), 'ok'); _busy[key] = false; paint();
        // our own (translated) size warning first; the server's "small" note says the same thing, so only its other notes are added
        const msg = p.warnings.concat((d.warnings || []).filter(w => !(p.warnings.length && /^Small for this place/.test(w))).map(w => tr(w))).filter(Boolean).join(' '); if (msg) note(key, msg);
        return;
      }
      throw new Error((d && d.message) || 'Failed');
    } catch (e) { toast(e.message || 'Failed', 'err'); note(key, e.message, 'err'); }
    _busy[key] = false; r && r.querySelectorAll('input,button').forEach(e => { e.disabled = false; }); if (lbl) lbl.classList.remove('disabled'); if (bar) bar.hidden = true;
  }
  async function onClear(btn){
    const key = btn.getAttribute('data-pic-clear'); if (_busy[key]) return;
    _busy[key] = true; btn.disabled = true;
    const d = await api('/admin/art/' + encodeURIComponent(key), null, 'DELETE');
    _busy[key] = false;
    if (d && d.status === 'success') { if (key === 'logo') await load(); else { const i = _data.slots.findIndex(s => s.key === key); if (i >= 0) _data.slots[i] = d.slot; } toast(tr('Picture removed, the built-in one shows again'), 'ok'); paint(); }
    else { btn.disabled = false; toast((d && d.message) || 'Failed', 'err'); }
  }

  async function renderPictures(){
    if (!_data || _data.region !== ADMIN_REGION) { const ok = await load(); if (!ok) { $('content').innerHTML = '<div class="empty">' + esc(tr('Could not load the pictures')) + '</div>'; return; } }
    else { await load(); }
    if (_tab !== 'pictures') return;
    paint();
  }
  const host = () => $('content');
  document.addEventListener('change', e => { const t = e.target; if (t && t.matches && t.matches('input[data-pic-file]')) onFile(t); });
  document.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('button[data-pic-clear]'); if (b) onClear(b); });
  document.addEventListener('click', async e => {
    const b = e.target && e.target.closest && e.target.closest('#lpSave'); if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const t = $('lpTitle').value, x = $('lpText').value;
      const d = await api('/admin/settings/update', { settings: { linkPreviewTitle: t, linkPreviewText: x } });
      if (d && d.status === 'success') { _lp = { title: t.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim(), text: x.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim() }; toast(tr('Link preview saved'), 'ok'); }
      else toast((d && d.message) || 'Failed', 'err');
    } catch (err) { toast(err.message || 'Failed', 'err'); }
    b.disabled = false;
  });

  // ── the older uploads (Banners tab, About / Rules pictures, product picture) ──
  // They used fileToDataUrl(): every picture was redrawn on a canvas with the default (low quality) smoothing and saved as JPEG at quality 82.
  // That turned transparent icons (the salary icons, the logo) into flat boxes, put JPEG blocks on sharp edges, and capped banners at 1280 px:
  // a picture that looked fine here came out soft in the app. This replacement keeps the file as it is whenever it already fits (no re-encoding at all),
  // and only when it is bigger than needed halves it step by step at high quality (PNG stays PNG so transparency survives; WebP 92 otherwise).
  fileToDataUrl = function(file, maxDim, quality){
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No file'));
      if (!/^image\//.test(file.type)) return reject(new Error('Please choose an image file'));
      const LIMIT = 2000000, cap = Math.min(Math.max(Number(maxDim) || 900, 64) * 2, 2400), direct = /^image\/(png|jpeg|webp)$/.test(file.type);
      const url = URL.createObjectURL(file), im = new Image();
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image could not be loaded')); };
      im.onload = async () => {
        try {
          const w = im.naturalWidth || 300, h = im.naturalHeight || 150, long = Math.max(w, h);
          if (direct && long <= cap && file.size <= LIMIT) { const fr = new FileReader(); fr.onerror = () => reject(new Error('Could not read the file')); fr.onload = () => resolve(fr.result); fr.readAsDataURL(file); return; }
          const k = Math.min(1, cap / long); let tw = Math.max(16, Math.round(w * k)), th = Math.max(16, Math.round(h * k));
          const wantPng = file.type !== 'image/jpeg';
          for (let attempt = 0; attempt < 6; attempt++) {
            const c = downscale(im, w, h, tw, th);
            let blob = wantPng ? await toBlob(c, 'image/png') : null;
            if (!blob || blob.size > LIMIT) { blob = await toBlob(c, 'image/webp', 0.92); if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/jpeg', 0.92); }
            if (blob && blob.size <= LIMIT) { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => reject(new Error('Could not process the image')); fr.readAsDataURL(blob); return; }
            tw = Math.max(16, Math.round(tw * 0.85)); th = Math.max(16, Math.round(th * 0.85));
          }
          reject(new Error('Could not process the image'));
        } catch (e) { reject(new Error('Could not process the image')); }
        finally { URL.revokeObjectURL(url); }
      };
      im.src = url;
    });
  };

  // The Banners tab's own "Brand logo" card calls these two routes: send them down the same path, so there is ONE way to change the logo and the icons never go stale.
  const baseApi = api;
  api = function(path, body, method){
    if (body && body.slot === 'logo' && (path === '/admin/choco-image/set' || path === '/admin/choco-image/clear') && isOwner()) {
      return (async () => {
        try {
          if (path.endsWith('/clear')) return await baseApi('/admin/art/logo', null, 'DELETE');
          const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(String(body.image || '')); if (!m) return { status: 'error', message: 'Invalid image' };
          const bin = atob(m[2]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          const blob = new Blob([u8], { type: m[1] });
          const r = await send('logo', blob, m[1], () => {});
          if (!r || r.status !== 'success') return r || { status: 'error', message: 'Failed' };
          if (!_data) await load();
          await sendBrandFiles(blob, r.slot).catch(() => null);
          return { status: 'success', warnings: r.warnings };
        } catch (e) { return { status: 'error', message: e.message || 'Failed' }; }
      })();
    }
    return baseApi.apply(this, arguments);
  };

  // ── register: tab id, button, renderer (the panel's own switchTab keeps handling every other tab) ──
  VALID_TABS.add('pictures');
  if (!document.querySelector('.tab[data-tab="pictures"]')) {
    const after = document.querySelector('.tab[data-tab="banners"]') || document.querySelector('#tabs .tab:last-child');
    if (after) {
      const b = document.createElement('button'); b.className = 'tab'; b.setAttribute('data-tab', 'pictures'); b.id = 'picturesTab'; b.textContent = 'Pictures';
      after.insertAdjacentElement('afterend', b);
      b.addEventListener('click', () => { if (_tab !== 'pictures') switchTab('pictures'); });
    }
  }
  const baseSwitch = switchTab;
  switchTab = function(name){
    if (name !== 'pictures') return baseSwitch(name);
    _tab = name;
    try { sessionStorage.setItem('snow_admin_tab', name); } catch (_) {}
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    const c = host(), sequence = ++_tabSequence;
    c.inert = true; c.setAttribute('aria-busy', 'true');
    const spinnerTimer = setTimeout(() => { if (sequence === _tabSequence) c.innerHTML = spinnerHtml(); }, 120);
    Promise.resolve().then(renderPictures).catch(() => {}).finally(() => {
      clearTimeout(spinnerTimer);
      if (sequence === _tabSequence) { c.inert = false; c.removeAttribute('aria-busy'); }
    });
  };
})();
