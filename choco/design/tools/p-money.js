const { T, FR, M, ic, fic, doc, inner, seg, kv, tile, cc, phoneNo, num, pic, pname, PRODUCTS, pv } = require('./lib');

const balCard = (label, v) => `<div class="card-dark on-dark stat-row" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px"><div><div class="w-label">${label}</div><div class="w-amount" style="margin-top:2px"><span data-money>${v}</span><button data-eye aria-label="${T('Show or hide balance', 'Afficher ou masquer le solde')}">${ic('eye')}</button></div></div><span class="tile-ic soft-dark" style="width:44px;height:44px">${ic('wallet')}</span></div>`;
const quick = (arr, on = 1) => `<div class="quick-amts">${arr.map((a, i) => `<button class="${i === on ? 'on' : ''}" data-amt="${a}">${FR() ? num(a) + '\u00A0FCFA' : 'UGX\u00A0' + num(a)}</button>`).join('')}</div>`;
const cur = () => (FR() ? 'FCFA' : 'UGX');
const chan = (c, name, sub, on) => `<div class="radio-card ${on ? 'on' : ''}"><span class="logo" style="background:${c}">${ic('smartphone')}</span><div class="grow"><div class="t">${name}</div><div class="s">${sub}</div></div><span class="rd"></span></div>`;
const channels = () => FR()
  ? `<div class="stack" data-radio style="display:grid;gap:9px">${chan('#f77f00', 'Orange Money', T('Instant · no fee', 'Instantané · sans frais'), true)}${chan('#f2b705', 'MTN MoMo', T('Instant · no fee', 'Instantané · sans frais'), false)}${chan('#2d8cff', 'Wave', T('Instant · no fee', 'Instantané · sans frais'), false)}${chan('#1f3fa6', 'Moov Money', T('Instant · no fee', 'Instantané · sans frais'), false)}</div>`
  : `<div class="stack" data-radio style="display:grid;gap:9px">${chan('#e3a900', 'MTN Mobile Money', T('Instant · no fee', 'Instantané · sans frais'), true)}${chan('#d41920', 'Airtel Money', T('Instant · no fee', 'Instantané · sans frais'), false)}</div>`;

function depositPage() {
  const amts = FR() ? [5000, 10000, 25000, 50000, 100000, 250000] : [30000, 50000, 100000, 200000, 500000, 1000000];
  return inner({ name: 'deposit', title: T('Deposit', 'Dépôt'), right: `<a class="icon-btn cream" href="transactions.html" aria-label="${T('History', 'Historique')}">${ic('history')}</a>`,
    content: `${balCard(T('Wallet balance', 'Solde du portefeuille'), M(125000, 21000))}
<div class="sec-title"><h2>${T('Amount', 'Montant')}</h2></div>
<label class="amount-input"><span>${cur()}</span><input data-amt-input inputmode="numeric" value="${num(amts[1])}" aria-label="${T('Amount', 'Montant')}"></label>
${quick(amts)}
<p class="help-txt">${T('Minimum deposit', 'Dépôt minimum')} ${M(30000, 5000)}.</p>
<div class="sec-title"><h2>${T('Pay with', 'Payer avec')}</h2></div>${channels()}
<div class="field"><label>${T('Mobile money number', 'Numéro Mobile Money')}</label><div class="input">${ic('phone')}<input type="tel" value="${cc().dial} ${FR() ? '07 48 31 92 56' : '771 234 567'}"></div></div>
<div class="banner-note mt16">${ic('info')}<span>${T('You will get a prompt on your phone. Enter your mobile money PIN to approve. Never share your PIN.', 'Vous recevrez une demande sur votre téléphone. Saisissez votre code Mobile Money pour valider. Ne partagez jamais votre code.')}</span></div>`,
    cta: `<a class="btn btn-red btn-lg btn-block" href="deposit-pay.html">${T('Continue', 'Continuer')}</a>` });
}
function depositPayPage() {
  return inner({ name: 'deposit-pay', title: T('Confirm payment', 'Confirmer le paiement'), right: '',
    content: `<section class="card lg big-hero" style="margin-top:6px"><div style="position:relative;width:104px;height:104px;display:grid;place-items:center"><span style="position:absolute;inset:0;border-radius:50%;border:2px solid rgba(219,165,61,.45);animation:pulse 1.6s infinite"></span><span style="position:absolute;inset:12px;border-radius:50%;border:2px solid rgba(219,165,61,.7);animation:pulse 1.6s .3s infinite"></span><span class="tile-ic t-gold" style="width:52px;height:52px;border-radius:16px">${ic('smartphone', 'ic-24')}</span></div>
<h2>${T('Approve on your phone', 'Validez sur votre téléphone')}</h2><p>${T('We sent a payment request to', 'Nous avons envoyé une demande de paiement au')} <b>${cc().dial} ${FR() ? '07 48 31 92 56' : '771 234 567'}</b>.<br>${T('Enter your PIN to complete the deposit.', 'Saisissez votre code pour terminer le dépôt.')}</p>
<div class="receipt" style="padding:12px 0 0"><div class="big">${M(50000, 8000)}</div></div>
<div class="pill pill-gold mt12" style="height:24px;font-size:11px">${ic('clock', 'ic-14')}${T('Expires in', 'Expire dans')}&nbsp;<b class="num" data-countdown="23:59">01:45</b></div></section>
<section class="card pad mt16" style="margin-top:13px"><div class="stack" style="display:grid;gap:12px">
<div class="step"><span class="n">1</span><div><b>${T('Check your phone', 'Regardez votre téléphone')}</b><small>${T('A mobile money prompt should appear in a few seconds.', "Une demande Mobile Money doit apparaître dans quelques secondes.")}</small></div></div>
<div class="step"><span class="n">2</span><div><b>${T('Enter your PIN', 'Saisissez votre code')}</b><small>${T('Only enter it on the official prompt.', 'Saisissez-le uniquement sur la demande officielle.')}</small></div></div>
<div class="step"><span class="n">3</span><div><b>${T('Wait for confirmation', 'Attendez la confirmation')}</b><small>${T('Your balance updates automatically.', 'Votre solde est mis à jour automatiquement.')}</small></div></div></div></section>
<section class="card pad" style="margin-top:13px">${kv(T('Channel', 'Canal'), FR() ? 'Orange Money' : 'MTN Mobile Money')}${kv(T('Reference', 'Référence'), 'DP-20261223-8841')}${kv(T('Status', 'Statut'), `<span class="status wait">${T('Waiting for approval', "En attente d'approbation")}</span>`)}</section>
<div class="flex items-c gap8 mt16" style="justify-content:center;color:var(--muted);font-size:11px"><span class="spinner" style="width:16px;height:16px;border-width:2px"></span>${T('Checking payment status...', 'Vérification du paiement...')}</div>`,
    cta: `<div style="display:grid;grid-template-columns:1fr 1.4fr;gap:10px"><a class="btn btn-cream btn-lg" href="deposit.html">${T('Cancel', 'Annuler')}</a><a class="btn btn-red btn-lg" href="transactions.html">${T('I have paid', "J'ai payé")}</a></div>` });
}
function pinSheet(show) {
  return `<div class="backdrop ${show ? 'show' : ''}"></div><section class="sheet ${show ? 'show' : ''}" id="pin" role="dialog" aria-modal="true"><div class="grab"></div><h3>${T('Enter withdrawal PIN', 'Saisissez le code de retrait')}</h3><p class="sub">${T('Confirm', 'Confirmez')} ${M(50000, 8000)} ${T('to', 'vers')} ${FR() ? 'Orange Money' : 'MTN'} ${FR() ? '07 ** ** 92 56' : '0771 *** 567'}</p>
<div class="pin mt16" data-pin><i class="f"></i><i class="f"></i><i class="cur"></i><i></i></div>
<div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<button data-key="${k}">${k}</button>`).join('')}<button class="nb" data-toast="${T('Contact support to reset your PIN', 'Contactez le support pour réinitialiser votre code')}" data-kind="info" style="font-size:10px;font-weight:700;color:var(--red-500)">${T('Forgot PIN?', 'Code oublié ?')}</button><button data-key="0">0</button><button class="nb" data-key="del" aria-label="${T('Delete', 'Effacer')}">${ic('backspace')}</button></div></section>`;
}
function withdrawPage(pin = false) {
  const amts = FR() ? [5000, 10000, 20000, 50000, 100000, 200000] : [20000, 30000, 50000, 100000, 200000, 500000];
  const net = FR() ? 8500 : 42500;
  return inner({ name: pin ? 'withdraw-pin' : 'withdraw', title: T('Withdraw', 'Retrait'), right: `<a class="icon-btn cream" href="transactions.html" aria-label="${T('History', 'Historique')}">${ic('history')}</a>`, overlays: pinSheet(pin),
    content: `${balCard(T('Available to withdraw', 'Disponible pour retrait'), M(125000, 21000))}
<div class="sec-title"><h2>${T('Amount', 'Montant')}</h2></div>
<label class="amount-input"><span>${cur()}</span><input data-amt-input inputmode="numeric" value="${num(FR() ? 10000 : 50000)}" aria-label="${T('Amount', 'Montant')}"></label>${quick(amts, 2)}
<p class="help-txt">${T('Minimum', 'Minimum')} ${M(20000, 3500)} · ${T('multiples of', 'multiples de')} ${M(5000, 1000)}</p>
<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:4px">${ic('percent', 'ic-16')}${T('Fee preview', 'Aperçu des frais')}</div>${kv(T('Withdrawal amount', 'Montant du retrait'), M(50000, 8000))}${kv(T('Service fee (15%)', 'Frais de service (15 %)'), `-${M(7500, 1200)}`)}<div class="kv" style="font-weight:800;font-size:13px"><span style="color:var(--ink)">${T('You receive', 'Vous recevez')}</span><b class="green" style="font-size:15px">${M(42500, net)}</b></div></section>
<div class="sec-title"><h2>${T('Payout account', 'Compte de retrait')}</h2><a href="bank-account.html">${T('Change', 'Modifier')}${ic('chevron-right', 'ic-14')}</a></div>
<div class="radio-card on"><span class="logo" style="background:${FR() ? '#f77f00' : '#e3a900'}">${ic('smartphone')}</span><div class="grow"><div class="t">${FR() ? 'Orange Money' : 'MTN Mobile Money'}</div><div class="s">${FR() ? '07 ** ** 92 56' : '0771 *** 567'} · ${T('Amina Nakato', 'Kouassi Adjoua')}</div></div><span class="rd"></span></div>
<div class="banner-note mt16">${ic('clock')}<span>${T('Withdrawals are processed Monday to Saturday, 9:00 AM to 6:00 PM, usually within minutes.', 'Les retraits sont traités du lundi au samedi, de 9 h à 18 h, généralement en quelques minutes.')}</span></div>`,
    cta: `<button class="btn btn-red btn-lg btn-block" data-open="pin">${T('Withdraw', 'Retirer')} ${M(50000, 8000)}</button>` });
}

// ------------ transactions
const TX = () => [
  ['green', 'arrow-down', T('Wallet recharge', 'Recharge du portefeuille'), T('Today, 14:32', "Aujourd'hui, 14:32"), '+', 100000, 16500, 'ok', 'dep'],
  ['red', 'bag', `${T('Purchase', 'Achat')} · ${T('Cocoa Pod', 'Cabosse dorée')}`, T('Today, 14:35', "Aujourd'hui, 14:35"), '-', 30000, 5000, 'ok', ''],
  ['gold', 'trending-up', `${T('Daily earnings', 'Gains du jour')} · ${T('Milk Bar', 'Tablette au lait')}`, T('Today, 06:00', "Aujourd'hui, 06:00"), '+', 3500, 600, 'ok', 'earn'],
  ['orange', 'arrow-up', T('Withdrawal', 'Retrait'), T('Yesterday, 17:10', 'Hier, 17:10'), '-', 50000, 8000, 'wait', 'wd'],
  ['blue', 'users', T('Level 1 reward · Brian K.', 'Prime niveau 1 · Brian K.'), T('Yesterday, 11:02', 'Hier, 11:02'), '+', 6000, 1000, 'ok', 'rew'],
  ['flame', 'gift', T('Lucky draw prize', 'Gain du tirage'), T('21 Dec 2026, 19:00', '21 déc. 2026, 19:00'), '+', 3000, 500, 'ok', 'rew'],
  ['green', 'calendar-check', T('Check-in bonus', 'Bonus du jour'), T('21 Dec 2026, 08:14', '21 déc. 2026, 08:14'), '+', 500, 100, 'ok', 'rew'],
  ['orange', 'arrow-up', `${T('Withdrawal', 'Retrait')} · ${T('refunded', 'remboursé')}`, T('20 Dec 2026, 16:45', '20 déc. 2026, 16:45'), '+', 20000, 3500, 'bad', 'wd'],
];
function txRow(t) {
  const colors = { green: 't-green', red: 't-red', gold: 't-gold', orange: 't-orange', blue: 't-blue', flame: 't-flame' };
  const st = t[7] === 'ok' ? '' : t[7] === 'wait' ? `<span class="status wait" style="font-size:9.5px">${T('Pending', 'En attente')}</span>` : `<span class="status bad" style="font-size:9.5px">${T('Failed', 'Échoué')}</span>`;
  return `<a class="row" data-item="all ${t[8]}" href="transaction-detail.html">${tile(colors[t[0]], t[1], 'sm')}<div class="grow"><div class="t">${t[2]}</div><div class="s">${t[3]}</div></div><div style="text-align:right;flex:none"><div class="amt ${t[4] === '+' ? 'pos' : 'neg'}">${t[4]}${M(t[5], t[6])}</div>${st}</div></a>`;
}
function transactionsPage() {
  const tx = TX();
  return inner({ name: 'transactions', title: T('Transactions', 'Transactions'), right: `<button class="icon-btn cream" aria-label="${T('Filter', 'Filtrer')}">${ic('filter')}</button>`,
    content: `<div class="chips" data-filter-group style="margin-top:2px"><button class="chip on" data-filter="all">${T('All', 'Tout')}</button><button class="chip" data-filter="dep">${T('Deposits', 'Dépôts')}</button><button class="chip" data-filter="wd">${T('Withdrawals', 'Retraits')}</button><button class="chip" data-filter="earn">${T('Earnings', 'Gains')}</button><button class="chip" data-filter="rew">${T('Rewards', 'Récompenses')}</button></div>
<div class="sec-title" style="margin-top:6px"><h2>${T('Today', "Aujourd'hui")}</h2><span class="muted" style="font-size:10.5px">${T('In', 'Entrées')} ${M(103500, 17100)}</span></div><div class="list">${tx.slice(0, 3).map(txRow).join('')}</div>
<div class="sec-title"><h2>${T('Yesterday', 'Hier')}</h2></div><div class="list">${tx.slice(3, 5).map(txRow).join('')}</div>
<div class="sec-title"><h2>${T('Earlier', 'Plus tôt')}</h2></div><div class="list">${tx.slice(5).map(txRow).join('')}</div>
<p class="center help-txt" style="margin-top:14px">${T('You have reached the end', 'Vous êtes arrivé à la fin')}</p>` });
}
function transactionDetailPage() {
  return inner({ name: 'transaction-detail', title: T('Transaction details', 'Détails de la transaction'), right: `<button class="icon-btn cream" data-copy="DP-20261223-8841" aria-label="${T('Copy reference', 'Copier la référence')}" data-msg="${T('Reference copied', 'Référence copiée')}">${ic('copy')}</button>`,
    content: `<section class="card lg receipt" style="margin-top:6px"><span class="ico" style="background:var(--g-tile-green)">${ic('arrow-down')}</span><div class="center muted" style="font-size:11px">${T('Wallet recharge', 'Recharge du portefeuille')}</div><div class="big green" style="margin-top:4px">+${M(100000, 16500)}</div><div class="center" style="margin-top:8px"><span class="pill pill-green" style="height:22px;font-size:10.5px">${T('Successful', 'Réussi')}</span></div>
<div style="margin-top:16px;padding-bottom:6px">${kv(T('Type', 'Type'), T('Deposit', 'Dépôt'))}${kv(T('Date', 'Date'), T('23 Dec 2026, 14:32', '23 déc. 2026, 14:32'))}${kv(T('Channel', 'Canal'), FR() ? 'Orange Money' : 'MTN Mobile Money')}${kv(T('Phone', 'Téléphone'), `${cc().dial} ${FR() ? '07 ** ** 92 56' : '771 *** 567'}`)}${kv(T('Reference', 'Référence'), 'DP-20261223-8841')}${kv(T('Fee', 'Frais'), M(0, 0))}${kv(T('Balance after', 'Solde après'), M(125000, 21000))}</div></section>
<div class="timeline" style="margin:18px 6px 0"><div class="it done"><b>${T('Request sent', 'Demande envoyée')}</b><small>14:31</small></div><div class="it done"><b>${T('Approved on phone', 'Validé sur le téléphone')}</b><small>14:32</small></div><div class="it done"><b>${T('Wallet credited', 'Portefeuille crédité')}</b><small>14:32</small></div></div>
<a class="btn btn-cream btn-block mt16" href="help.html">${ic('headset')}${T('Need help with this transaction?', "Besoin d'aide pour cette transaction ?")}</a>` });
}
module.exports = { depositPage, depositPayPage, withdrawPage, transactionsPage, transactionDetailPage, TX, txRow, balCard };
