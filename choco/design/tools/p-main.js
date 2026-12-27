const { T, FR, M, num, ic, fic, doc, bell, topbar, innerHead, PRODUCTS, pv, pname, pic, seg, kv, tile, write, cc, phoneNo } = require('./lib');

// ---------------------------------------------------------------- HOME
function homeBody() {
  const qa = (cls, icon, l1, l2, href) => `<a href="${href}"><span class="circ ${cls}">${ic(icon)}</span><span>${l1}<br>${l2}</span></a>`;
  const tl = (c, icon, label, href) => `<a href="${href}"><span class="tile-ic">${ic(icon)}</span><span>${label}</span></a>`;
  return `${topbar(bell('cream'))}
<main class="screen" style="padding-top:21px">
<section class="hero" aria-label="Promotions">
 <div class="hero-track">
  <div class="hero-slide"><img src="../art/hero-1.webp" alt=""><div class="txt"><small>${T('New season', 'Nouvelle saison')}</small><h3>${T('Sweet daily earnings', 'Des gains doux chaque jour')}</h3><p>${T('Pick a product and watch your balance grow.', 'Choisissez un produit et regardez votre solde grandir.')}</p><a class="btn btn-red btn-sm" href="shop.html">${T('Shop Now', 'Acheter')}${ic('arrow-right')}</a></div></div>
  <div class="hero-slide dark"><img src="../art/hero-2.webp" alt=""><div class="txt"><small>${T('Invite and earn', 'Invitez et gagnez')}</small><h3>${T('Earn on every friend', 'Gagnez avec chaque ami')}</h3><p>${T('Up to 20% commission on level 1.', "Jusqu'à 20 % de commission au niveau 1.")}</p><a class="btn btn-gold btn-sm" href="team.html">${T('Invite Friends', 'Inviter des amis')}${ic('arrow-right')}</a></div></div>
  <div class="hero-slide dark"><img src="../art/hero-3.webp" alt=""><div class="txt"><small style="color:#ffe9a0">${T('Daily lucky draw', 'Tirage quotidien')}</small><h3>${T('10 winners every day', '10 gagnants chaque jour')}</h3><p style="opacity:.9">${T('Spin the wheel with a token.', 'Tournez la roue avec un jeton.')}</p><a class="btn btn-gold btn-sm" href="rewards.html">${T('Spin Now', 'Tourner')}${ic('arrow-right')}</a></div></div>
 </div>
 <div class="hero-dots"><i class="on"></i><i></i><i></i></div>
</section>

<section class="card-dark live-card on-dark" style="margin-top:13px" aria-label="${T('Platform live since', 'En ligne depuis')}" >
 <span class="ant">${ic('antenna', 'ic-18')}</span>
 <div class="mid">
  <div class="lbl">${T('Platform Live Since', 'Plateforme en ligne depuis')}</div>
  <div class="cd" data-since="2026-09-01T00:00:00">
   <div class="u"><b data-u>000</b><small>${T('Days', 'Jours')}</small></div><span class="c">:</span>
   <div class="u"><b data-u>00</b><small>${T('Hours', 'Heures')}</small></div><span class="c">:</span>
   <div class="u"><b data-u>00</b><small>${T('Minutes', 'Minutes')}</small></div><span class="c">:</span>
   <div class="u"><b data-u>00</b><small>${T('Seconds', 'Secondes')}</small></div>
  </div>
 </div>
 <div class="rt"><small>${T('Launched On', 'Lancé le')}</small><b>${T('01 Sep 2026', '01 sept. 2026')}</b><span class="pill pill-live">LIVE</span></div>
</section>

<nav class="card qa-home" style="margin-top:13px" aria-label="${T('Quick actions', 'Actions rapides')}"><div class="qa-grid">
 ${qa('c-green', 'calendar-check', T('Daily', 'Bonus'), T('Check-In', 'du jour'), 'checkin.html')}
 ${qa('c-orange', 'user-plus', T('Invite', 'Inviter'), T('Friends', 'des amis'), 'team.html')}
 ${qa('c-red', 'box', T('My', 'Mes'), T('Products', 'produits'), 'orders.html')}
 ${qa('c-gold', 'file-text', 'Transactions', '', 'transactions.html')}
 ${qa('c-slate', 'message', T('Help', "Centre"), T('Center', "d'aide"), 'help.html')}
</div></nav>

<section class="salary" style="margin-top:13px">
 <a class="wk" href="salary-weekly.html"><b>${T('Weekly Salary', 'Salaire hebdomadaire')}</b><small>${T('Claim every week', 'Chaque semaine')}</small><img src="../art/salary-weekly.webp" alt=""></a>
 <a class="mo" href="salary-monthly.html"><b>${T('Monthly Salary', 'Salaire mensuel')}</b><small>${T('Claim every month', 'Chaque mois')}</small><img src="../art/salary-monthly.webp" alt=""></a>
 <a class="an" href="salary-annual.html"><b>${T('Annual Salary', 'Salaire annuel')}</b><small>${T('Claim every year', 'Chaque année')}</small><img src="../art/salary-annual.webp" alt=""></a>
</section>

<section class="promo on-dark" style="margin-top:13px"><img src="../art/promo-banner.webp" alt="">
 <div class="txt"><div><small>${T('Premium collection', 'Collection premium')}</small><h3>${T('Rich cocoa. Richer returns.', 'Cacao intense. Gains plus riches.')}</h3></div><a class="btn btn-red btn-sm" href="shop.html">${T('Shop Now', 'Acheter')}${ic('arrow-right')}</a></div></section>

<section class="tiles" style="margin-top:13px">
 ${tl('', 'bag', T('Shopping', 'Boutique'), 'shop.html')}${tl('', 'shield-check', T('Redeem Points', 'Échanger points'), 'redeem-points.html')}${tl('', 'download', T('App Download', "Télécharger l'app"), 'app-download.html')}${tl('', 'users', T('Team', 'Équipe'), 'team.html')}
 ${tl('', 'ticket', T('Lucky Draw', 'Tirage'), 'rewards.html')}${tl('', 'crown', T('VIP Level', 'Niveau VIP'), 'vip.html')}${tl('', 'gift', T('Gift Code', 'Code cadeau'), 'giftcode.html')}${tl('', 'gear', T('Settings', 'Réglages'), 'settings.html')}
</section>
</main>
<div class="fab-wrap"><div class="fab-menu"><a href="help.html">${ic('headset')}${T('Support', 'Assistance')}</a><a href="settings.html">${ic('gear')}${T('Settings', 'Réglages')}</a><a href="giftcode.html">${ic('gift')}${T('Gift code', 'Code cadeau')}</a></div>
 <button class="fab" aria-label="${T('Quick settings', 'Réglages rapides')}">${ic('gear')}</button></div>`;
}
function announcementSheet(show) {
  return `<div class="backdrop ${show ? 'show' : ''}"></div>
<section class="sheet hq ${show ? 'show' : ''}" id="announce" role="dialog" aria-modal="true">
 <div class="sheet-hero"><span class="grab"></span><span class="tile-ic t-red">${ic('bell')}</span></div>
 <h3 style="margin-top:26px">${T('Announcement', 'Annonce')}</h3>
 <p class="sub" style="font-size:13px;line-height:1.5;margin:8px 4px 0;color:var(--ink-2)">${T('Our daily lucky draw is live at 07:00 PM. Check in every day to collect tokens and win cash or points.', 'Le tirage quotidien a lieu à 19 h 00. Pointez chaque jour pour gagner des jetons, puis de l\'argent ou des points.')}</p>
 <div class="dialog-btns" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px"><button class="btn btn-cream btn-lg btn-pill" data-close>${T('Cancel', 'Annuler')}</button><a class="btn btn-red btn-lg btn-pill" href="about.html">${T('Learn More', 'En savoir plus')}</a></div>
</section>`;
}
const homePage = () => doc({ name: 'home', title: T('Home', 'Accueil'), nav: 'home', body: homeBody() });
const announcementPage = () => doc({ name: 'announcement', title: T('Announcement', 'Annonce'), nav: 'home', body: homeBody(), overlays: announcementSheet(true) });

// ---------------------------------------------------------------- PROFILE
function profilePage() {
  const stat = (icn, lab, val) => `<div><span class="si">${ic(icn)}</span><small>${lab}</small><b data-money>${val}</b></div>`;
  const qa = (c, icn, lab, href) => `<a href="${href}"><span class="tile-ic ${c}">${ic(icn)}</span><span>${lab}</span></a>`;
  const body = `<header class="topbar"><a class="brand" href="home.html">${require('./lib').brandImg()}</a><div class="topbar-actions"><a class="icon-btn red" href="help.html" aria-label="${T('Support', 'Assistance')}">${ic('headset')}</a>${bell('red')}</div></header>
<main class="screen" style="padding:0 0 130px">
<section class="p-head" style="margin-top:28px">
 <div class="avatar" style="margin-top:9px">${ic('user')}<a class="cam" href="settings.html" aria-label="${T('Change photo', 'Changer la photo')}">${ic('camera')}</a></div>
 <div class="p-id"><div class="p-name"><span class="nm"><b>${T('Amina Nakato', 'Kouassi Adjoua')}</b>${fic('verified', 'vf')}</span><a class="pill pill-level" href="vip.html">${fic('crown-fill')}Level 1</a></div>
  <div class="p-rows"><div>${ic('phone')}<span>ID: 20481736</span></div><div>${ic('card-id')}<span>${T('Invite Code', "Code d'invitation")}: CHOC4K9</span></div><div>${ic('calendar')}<span>${T('Joined', 'Inscrit le')}: ${T('31 Aug 2026', '31 août 2026')}</span></div></div></div>
</section>

<section class="card-dark wallet on-dark" style="margin-top:12px">
 <div class="w-head"><b>${ic('wallet')}${T('My Wallet', 'Mon portefeuille')}</b><a href="transactions.html">${T('View All', 'Tout voir')}${ic('chevron-right')}</a></div>
 <div class="w-mid" style="margin-top:9px">
  <div class="w-amount-wrap"><div class="w-label">${T('Available Balance', 'Solde disponible')}</div>
   <div class="w-amount"><span data-money>${M(125000, 21000)}</span><button data-eye aria-label="${T('Show or hide balance', 'Afficher ou masquer le solde')}">${ic('eye')}</button></div>
   <div class="hr dotted" style="margin:10px 0 7px"></div>
   <div class="w-label">${T('Total Points', 'Total des points')}</div>
   <div class="w-points"><span class="coin">${ic('clock')}</span><b>340 P</b><a class="btn btn-ghost-gold exch" href="points-exchange.html">${T('Exchange', 'Échanger')}${ic('arrow-right')}</a></div></div>
  <div class="w-btns"><a class="btn btn-red" href="deposit.html">${ic('plus')}${T('Deposit', 'Dépôt')}</a><a class="btn btn-ghost-gold" href="withdraw.html">${ic('arrow-up')}${T('Withdraw', 'Retrait')}</a></div>
 </div>
 <div class="w-stats">${stat('chart', T('Total Earnings', 'Gains totaux'), M(48500, 8000))}${stat('credit-card', T('Total Deposit', 'Total des dépôts'), M(300000, 50000))}${stat('arrow-down', T('Total Withdrawal', 'Total des retraits'), M(120000, 20000))}${stat('users', T('Total Team', 'Total équipe'), `12 ${T('Members', 'Membres')}`)}</div>
</section>

<section class="card qa-card" style="margin:16px var(--pad-profile) 0">
 <div class="card-title">${fic('f-bolt', 'ic-18')}${T('Quick Access', 'Accès rapide')}</div>
 <div class="qa-grid">${qa('t-red', 'users', T('My Team', 'Mon équipe'), 'team.html')}${qa('t-green', 'check-square', T('My Orders', 'Mes commandes'), 'orders.html')}${qa('t-orange', 'shield-check', T('VIP Level', 'Niveau VIP'), 'vip.html')}${qa('t-blue', 'credit-card', 'Transactions', 'transactions.html')}${qa('t-flame', 'gift', T('Gift Code', 'Code cadeau'), 'giftcode.html')}</div>
</section>

<section class="promo on-dark" style="margin:16px var(--pad-profile) 0;height:155px"><img src="../art/profile-banner.webp" alt="">
 <div class="txt" style="width:58%"><div><small>${T('Choco rewards', 'Récompenses Choco')}</small><h3>${T('Unwrap daily surprises', 'Des surprises chaque jour')}</h3></div><a class="btn btn-gold btn-sm" href="rewards.html">${T('Explore Now', 'Découvrir')}${ic('arrow-right')}</a></div></section>

<section class="list" style="margin:16px var(--pad-profile) 0">
 <a class="row" href="bank-account.html">${tile('soft', 'bank', 'sm')}<div class="grow"><div class="t">${T('Payout account', 'Compte de retrait')}</div></div><span class="end">${ic('chevron-right')}</span></a>
 <a class="row" href="settings.html">${tile('soft', 'gear', 'sm')}<div class="grow"><div class="t">${T('Settings', 'Réglages')}</div></div><span class="end">${ic('chevron-right')}</span></a>
 <a class="row" href="help.html">${tile('soft', 'headset', 'sm')}<div class="grow"><div class="t">${T('Help Center', "Centre d'aide")}</div></div><span class="end">${ic('chevron-right')}</span></a>
 <a class="row" href="login.html">${tile('soft-red', 'logout', 'sm')}<div class="grow"><div class="t red">${T('Log out', 'Se déconnecter')}</div></div><span class="end">${ic('chevron-right')}</span></a>
</section>
</main>`;
  return doc({ name: 'profile', title: T('Profile', 'Profil'), nav: 'profile', body });
}

// ---------------------------------------------------------------- REWARDS
function wheelSvg(labels) {
  const cx = 138, cy = 138, R = 124, n = labels.length, step = 360 / n;
  const pt = (r, a) => { const t = a * Math.PI / 180; return [(cx + r * Math.sin(t)).toFixed(2), (cy - r * Math.cos(t)).toFixed(2)]; };
  let secs = '', txt = '', sep = '', pegs = '';
  labels.forEach((lab, i) => {
    const a0 = i * step, a1 = a0 + step, p0 = pt(R, a0), p1 = pt(R, a1);
    const dark = i % 2 === 1;
    secs += `<path d="M${cx} ${cy}L${p0[0]} ${p0[1]}A${R} ${R} 0 0 1 ${p1[0]} ${p1[1]}z" fill="url(#${dark ? 'wd' : 'wl'})"/>`;
    sep += `<path d="M${cx} ${cy}L${p0[0]} ${p0[1]}" stroke="url(#wsep)" stroke-width="1.1" stroke-linecap="round"/>`;
    const pg = pt(R - 3.4, a0);
    pegs += `<circle cx="${pg[0]}" cy="${pg[1]}" r="2.5" fill="url(#wpeg)" stroke="#8a5a12" stroke-width=".6"/>`;
    const mid = a0 + step / 2, c = pt(88, mid);
    const outward = Math.cos(mid * Math.PI / 180) > 0;
    const rot = outward ? mid - 90 : mid + 90;
    txt += `<text transform="translate(${c[0]} ${c[1]}) rotate(${rot.toFixed(1)})" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="Inter,sans-serif" font-weight="800" font-size="${lab.length > 9 ? 11 : 12.4}" letter-spacing=".2">${lab}</text>`;
  });
  // studded rim: 24 bulbs, alternating A / B so they chase
  let bulbs = '';
  for (let i = 0; i < 24; i++) { const q = pt(132.4, i * 15); bulbs += `<circle class="bulb ${i % 2 ? 'sb' : 'sa'}" cx="${q[0]}" cy="${q[1]}" r="2.7"/>`; }
  const defs = `<defs>
<linearGradient id="wrim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbe49a"/><stop offset=".28" stop-color="#e1ad4c"/><stop offset=".55" stop-color="#b98425"/><stop offset=".8" stop-color="#f0cb6c"/><stop offset="1" stop-color="#c8952f"/></linearGradient>
<radialGradient id="wl" cx="138" cy="138" r="124" gradientUnits="userSpaceOnUse"><stop offset=".2" stop-color="#bf111e"/><stop offset=".72" stop-color="#d4202e"/><stop offset="1" stop-color="#e5404a"/></radialGradient>
<radialGradient id="wd" cx="138" cy="138" r="124" gradientUnits="userSpaceOnUse"><stop offset=".2" stop-color="#6c0a13"/><stop offset=".72" stop-color="#8a0e19"/><stop offset="1" stop-color="#a51826"/></radialGradient>
<linearGradient id="wsep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1c96b" stop-opacity="0"/><stop offset=".45" stop-color="#f1c96b" stop-opacity=".55"/><stop offset="1" stop-color="#f6dc8e" stop-opacity=".9"/></linearGradient>
<radialGradient id="wpeg" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff3c2"/><stop offset="1" stop-color="#d49b32"/></radialGradient>
<radialGradient id="wgloss" cx="138" cy="60" r="150" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>`;
  return `<div class="wheel-box" aria-label="${T('Lucky wheel', 'Roue de la chance')}"><div class="rim"></div>
<svg viewBox="0 0 276 276" role="img">${defs}<circle cx="138" cy="138" r="138" fill="url(#wrim)"/><circle cx="138" cy="138" r="127.6" fill="#5a3410"/><circle cx="138" cy="138" r="126.4" fill="none" stroke="rgba(255,236,170,.6)" stroke-width=".8"/><circle cx="138" cy="138" r="137.2" fill="none" stroke="rgba(255,244,200,.7)" stroke-width=".8"/>${bulbs}
<circle cx="138" cy="138" r="126" fill="#3a0a0a"/>
<g class="wheel-rot" data-wheel data-labels='${JSON.stringify(labels.map(l => l.replace(/&nbsp;|\u00A0/g, ' ')))}'>${secs}${sep}${pegs}${txt}</g>
<circle cx="138" cy="138" r="124" fill="url(#wgloss)" pointer-events="none"/><circle cx="138" cy="138" r="124.6" fill="none" stroke="rgba(50,0,6,.55)" stroke-width="1.6"/></svg>
<svg class="ptr" viewBox="0 0 24 30"><defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e63a47"/><stop offset=".5" stop-color="#c0121f"/><stop offset="1" stop-color="#8f0b17"/></linearGradient><radialGradient id="pc" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff3c2"/><stop offset="1" stop-color="#cf982f"/></radialGradient></defs><path d="M12 29 4.6 12.4A8 8 0 1 1 19.4 12.4z" fill="url(#pg)" stroke="#7d0813" stroke-width="1" stroke-linejoin="round"/><circle cx="12" cy="9" r="3.6" fill="url(#pc)" stroke="#8a5a12" stroke-width=".8"/></svg>
<button class="hub" data-spin aria-label="${T('Spin the wheel', 'Tourner la roue')}"><img src="../art/logo-mark.svg" alt=""><b>${T('SPIN', 'TOURNER')}</b><small>1 ${T('Token', 'Jeton')}</small></button></div>`;
}
function rewardsPage(tab = 0, name = 'rewards') {
  const labels = FR()
    ? ['2\u00A0000 FCFA', '1\u00A0000 FCFA', '500 FCFA', '0 FCFA', '5 Points', '2 Points', '0 Point', '20 Points']
    : ['UGX\u00A012,000', 'UGX\u00A06,000', 'UGX\u00A03,000', 'UGX\u00A00', '5 Points', '2 Points', '0 Points', '20 Points'];
  const guide = [[M(12000, 2000), T('1 winner', '1 gagnant'), 1], [M(6000, 1000), T('2 winners', '2 gagnants'), 2], [M(3000, 500), T('3 winners', '3 gagnants'), 3], ['20 Points', T('2 winners', '2 gagnants'), 0], ['5 Points', T('2 winners', '2 gagnants'), 0]];
  const winners = [['A', 'Amina N.', M(12000, 2000), T('Today, 07:00 PM', "Aujourd'hui, 19:00")], ['B', 'Brian K.', M(6000, 1000), T('Today, 07:00 PM', "Aujourd'hui, 19:00")], ['S', 'Sarah M.', '20 Points', T('Yesterday', 'Hier')], ['J', 'Joseph O.', M(3000, 500), T('Yesterday', 'Hier')], ['G', 'Grace A.', '5 Points', T('2 days ago', 'Il y a 2 jours')]];
  const body = `<header class="head-dark on-dark"><div class="hd-row"><a class="icon-btn ghost sq" href="home.html" data-back aria-label="${T('Back', 'Retour')}">${ic('arrow-left')}</a><div class="title"><img src="../art/logo-lockup-light.svg" alt="Choco" style="height:28px;margin:0 auto"></div><div class="topbar-actions" style="gap:10px"><a class="icon-btn ghost" href="redeem-points.html" aria-label="${T('Redeem', 'Échanger')}">${ic('archive')}</a><a class="icon-btn ghost" href="notifications.html" aria-label="Notifications">${ic('bell')}<span class="badge-dot">1</span></a></div></div></header>
<div class="bg-top" style="top:82px"></div>
<main class="screen" style="padding-top:3px" data-scope>
<section class="card lg lucky-hero"><div><h1>${T('Daily', 'Tirage')}<em>${T('Lucky Draw', 'quotidien')}</em></h1><p>${T('Use token, spin the wheel and win amazing rewards!', 'Utilisez un jeton, tournez la roue et gagnez de superbes récompenses !')}</p></div><img src="../art/lucky-hero.svg" alt=""></section>
<section class="mini-stats" style="margin-top:13px">
 <div class="card mini"><span class="tile-ic soft">${ic('ticket')}<span class="plus-badge">${ic('plus')}</span></span><div style="min-width:0"><small>${T('Your Tokens', 'Vos jetons')}</small><b>0</b></div></div>
 <div class="card mini"><span class="tile-ic soft">${ic('clock')}</span><div style="min-width:0"><small>${T('Draw Time', 'Heure du tirage')}</small><b>${T('07:00 PM', '19:00')}</b></div></div>
</section>
<section class="card token-card lg" style="margin-top:13px"><h4>${ic('ticket')}${T('Enter token to activate wheel', 'Saisir un jeton pour activer la roue')}</h4>
 <div class="token-row"><label class="input"><input type="text" placeholder="${T('Enter your token number', 'Entrez le numéro du jeton')}" inputmode="numeric" aria-label="${T('Token number', 'Numéro du jeton')}"></label><button class="btn btn-red" data-toast="${T('Token activated. Spin the wheel!', 'Jeton activé. Tournez la roue !')}">${T('Activate', 'Activer')}</button></div>
 <p class="note">${T("Note: Each token can only be used once. Token will be valid for today's draw only.", "Remarque : chaque jeton ne peut être utilisé qu'une fois. Il est valable uniquement pour le tirage du jour.")}</p></section>
${wheelSvg(labels)}
<section class="card lucky-note" style="margin-top:22px"><span class="tile-ic">${ic('users')}</span><div style="min-width:0"><b>${T('10 lucky users will win daily!', '10 gagnants chanceux chaque jour !')}</b><small>${T('Rewards will be credited instantly to your account.', 'Les gains sont crédités instantanément sur votre compte.')}</small></div></section>
<div class="tab-flap" style="margin-top:14px" data-tabs><button class="${tab === 0 ? 'on' : ''}" data-tab="guide">${T('Prize Guide', 'Guide des gains')}</button><button class="${tab === 1 ? 'on' : ''}" data-tab="winners">${T('Winners', 'Gagnants')}</button></div>
<section class="list" style="border-radius:0 18px 18px 18px">
 <div data-panel="guide" class="${tab === 0 ? '' : 'hide'}">${guide.map(g => `<div class="prize-row"><span class="rk ${g[2] ? 'g' + g[2] : ''}">${g[2] || ic('gift', 'ic-16')}</span><div class="grow"><div style="font-weight:700;font-size:13.5px">${g[0]}</div><div class="s" style="font-size:11.5px;color:var(--muted)">${g[1]}</div></div>${ic('chevron-right', 'ic-16')}</div>`).join('<div class="hr" style="margin:0 14px"></div>')}</div>
 <div data-panel="winners" class="${tab === 1 ? '' : 'hide'}">${winners.map(w => `<div class="member"><span class="av">${w[0]}</span><div class="grow"><div style="font-weight:700;font-size:13.5px">${w[1]}</div><div style="font-size:11.5px;color:var(--muted)">${w[3]}</div></div><b class="green" style="font-size:13px;white-space:nowrap">${w[2]}</b></div>`).join('<div class="hr" style="margin:0 14px"></div>')}</div>
</section>
</main>`;
  return doc({ name, title: T('Rewards', 'Cadeaux'), nav: 'rewards', body, theme: '#1b0c04' });
}

// ---------------------------------------------------------------- SHOP
function productCard(p) {
  const status = p.st === 'on' ? `<span class="act">${T('Active', 'Actif')}</span>` : p.st === 'off' ? `<span class="act off">${T('Sold out', 'Épuisé')}</span>` : `<span class="act off">${T('Coming soon', 'Bientôt')}</span>`;
  const buyDisabled = p.st !== 'on';
  return `<article class="pcard" data-item="all ${p.st === 'on' ? 'active' : ''} ${p.feat ? 'featured' : ''}">
 <a class="top" href="product.html"><div class="pic">${pic(p)}</div><div class="info"><h3>${pname(p)}</h3>
  <div class="meta"><span class="pill pill-gold">${ic('calendar')}${p.days} ${T('Days', 'Jours')}</span>${status}</div>
  <div class="figs"><div><small>${T('Daily Profit', 'Gain par jour')}</small><b>${pv(p, 'daily')}</b></div><div><small>${T('Total Return', 'Retour total')}</small><b>${pv(p, 'total')}</b></div><div><small>${T('Invite Bonus', 'Bonus parrainage')}</small><b>${pv(p, 'invite')}</b></div><div><small>${T('Cashback', 'Remise')}</small><b>${pv(p, 'cash')}</b></div>${p.pts ? `<div><small>${T('Points', 'Points')}</small><b>${p.pts} P</b></div>` : ''}</div>
  <div class="earn">${ic('gift')}<span>${T('Earn daily profit and get attractive bonuses.', 'Gagnez chaque jour et profitez de bonus attractifs.')}</span></div></div></a>
 <div class="foot"><div><small>${T('Price', 'Prix')}</small><div class="price">${pv(p, 'price')}</div></div><div class="buy"><a class="btn btn-red ${buyDisabled ? 'is-disabled' : ''}" href="product-buy.html">${ic('cart')}${T('Buy Now', 'Acheter')}</a><span class="secure">${ic('shield-check')}${T('100% Secure', '100 % sécurisé')}</span></div></div></article>`;
}
function shopPage(filter = 'all', name = 'shop') {
  const list = filter === 'none' ? [] : PRODUCTS.filter(p => filter === 'all' || (filter === 'active' ? p.st === 'on' : p.feat));
  const body = `${topbar(bell('cream'))}
<main class="screen" data-filter-group>
<section class="shop-head"><div class="tt"><h1 class="page-title">${T('Products', 'Produits')}</h1><span class="bar"></span><p class="page-sub">${T('Choose a product and start earning', 'Choisissez un produit et commencez à gagner')}</p></div>
 <a class="card-dark my-orders on-dark" href="orders.html"><span class="tile-ic soft-dark">${ic('bag')}</span><span style="min-width:0"><b>${T('My Orders', 'Mes commandes')}</b><small>${T('View your orders', 'Voir vos commandes')}${ic('chevron-right')}</small></span></a></section>
<div class="chips" style="margin-top:14px"><button class="chip ${filter === 'all' ? 'on' : ''}" data-filter="all">${ic('grid')}${T('All Products', 'Tous les produits')}</button><button class="chip ${filter === 'active' ? 'on' : ''}" data-filter="active">${ic('bolt')}${T('Active', 'Actifs')}</button><button class="chip ${filter === 'featured' || filter === 'none' ? 'on' : ''}" data-filter="featured">${ic('star')}${T('Featured', 'Vedettes')}</button></div>
<div style="margin-top:6px" id="plist">${list.length ? list.map(productCard).join('') : ''}${PRODUCTS.filter(p => !list.includes(p)).map(p => productCard(p).replace('class="pcard"', 'class="pcard hide"')).join('')}</div>
<div data-empty class="card empty ${list.length ? 'hide' : ''}" style="margin-top:6px"><img src="../art/empty-box.webp" alt=""><h3>${T('No products here yet', 'Aucun produit pour le moment')}</h3><p>${T('New chocolate collections are coming soon. Check back later or browse all products.', 'De nouvelles collections arrivent bientôt. Revenez plus tard ou parcourez tous les produits.')}</p><button class="btn btn-red btn-sm" onclick="document.querySelector('[data-filter=all]').click()">${T('All Products', 'Tous les produits')}</button></div>
</main>`;
  return doc({ name, title: T('Shop', 'Boutique'), nav: 'shop', body });
}
module.exports = { homePage, announcementPage, profilePage, rewardsPage, shopPage, homeBody, productCard };
