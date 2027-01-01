// ═══════════════════════════════════════════
// UGANDA PAY: the manual MTN / Airtel payment to the owner's MTN / Airtel phone number, built from the owner's screenshots (2026-12-28).
// Form -> confirm -> loading -> transfer page (payment number, account name, dial code, "I have paid"). The page never adds money: "I have paid" files the
// payment to the admin Recharges tab and the owner's approval there is what credits the wallet (see /deposit/ugpay/* in server.js).
// English and Kiswahili (the EN pill). Resumes after the app is closed: the order is remembered in localStorage until it is credited or closed.
// ═══════════════════════════════════════════
const UGP_LS = 'choco_ugp_order', UGP_LANG = 'choco_ugp_lang', UGP_COOL = 10;
const UGP_I18N = {
  en: {
    amount: 'AMOUNT', selectOp: 'Select operator', enterPhone: 'Enter payment phone number', phPh: 'Enter phone number', pay: 'Pay {amt} UGX', protect: 'Your payment is protected',
    cTitle: 'Confirm payment', cSub: 'Check operator and phone number.', cOp: 'Operator', cNum: 'Your Number', cAmt: 'Amount', cancel: 'Cancel', confirm: 'Confirm', loading: 'Loading', loadingDots: 'Loading...',
    transferTo: 'Transfer to', merchant: 'Phone number', copy: 'Copy', copied: 'Copied', acct: 'Account name', yourNum: 'Your number', dialThis: '1. Dial this code', dialCopy: 'Dial & Copy',
    s2: '2. Enter your PIN and confirm', s3: '3. Wait for the success message', dialNote: 'If the dialer does not open, the code is already copied. Paste it into the phone dialer.',
    how: 'How to transfer?', tap: 'Tap to view', h1: 'Dial the code above on your {op} phone.', hNum: 'Enter the recipient\'s {opn} number shown above.', hAmt: 'Enter the amount you want to send (the amount shown above).', hReason: 'Select the reason for sending, if requested.', hName: 'Confirm the recipient\'s name and the transaction details.', hPin: 'Enter your {op} PIN.', hOk: 'Confirm to complete the transaction.', hSms: 'You will receive an SMS confirming the transfer.',
    h2: '', h3: '', h4: 'Come back here and tap \u201CI have paid\u201D to check the result.',
    paid: 'I have paid', notRecv: 'Payment not received yet. Please try again later.', backAlready: 'Back already? If you have paid, tap \u201CI have paid\u201D.',
    badPhone: 'Enter a valid phone number, for example 0771234567.', noOp: 'This payment option is not available right now.', expired: 'This payment order has closed. Please start again.',
    closed: 'Your payment could not be confirmed. Please contact customer service.', failed: 'Could not start the payment. Please try again.', credited: 'Recharge successful', english: 'English', swahili: 'Kiswahili',
  },
  // UGP-SW-START (Kiswahili, the French-word sweep does not apply: "la" means "of" in Swahili)
  sw: {
    amount: 'KIASI', selectOp: 'Chagua mtandao', enterPhone: 'Weka namba ya simu ya malipo', phPh: 'Weka namba ya simu', pay: 'Lipa {amt} UGX', protect: 'Malipo yako yako salama',
    cTitle: 'Thibitisha malipo', cSub: 'Angalia mtandao na namba ya simu.', cOp: 'Mtandao', cNum: 'Namba yako', cAmt: 'Kiasi', cancel: 'Ghairi', confirm: 'Thibitisha', loading: 'Inapakia', loadingDots: 'Inapakia...',
    transferTo: 'Tuma kwa', merchant: 'Namba ya simu', copy: 'Nakili', copied: 'Imenakiliwa', acct: 'Jina la akaunti', yourNum: 'Namba yako', dialThis: '1. Piga msimbo huu', dialCopy: 'Piga na Nakili',
    s2: '2. Weka PIN yako na uthibitishe', s3: '3. Subiri ujumbe wa mafanikio', dialNote: 'Simu isipofungua kipiga simu, msimbo tayari umenakiliwa. Ubandike kwenye kipiga simu.',
    how: 'Jinsi ya kutuma?', tap: 'Gusa kuona', h1: 'Piga msimbo ulio hapo juu kwenye simu yako ya {op}.', hNum: 'Weka namba ya {opn} ya mpokeaji iliyoonyeshwa hapo juu.', hAmt: 'Weka kiasi unachotaka kutuma (kiasi kilichoonyeshwa hapo juu).', hReason: 'Chagua sababu ya kutuma, ukiulizwa.', hName: 'Thibitisha jina la mpokeaji na maelezo ya muamala.', hPin: 'Weka PIN yako ya {op}.', hOk: 'Thibitisha ili kukamilisha muamala.', hSms: 'Utapokea SMS ya kuthibitisha uhamisho.',
    h2: '', h3: '', h4: 'Rudi hapa na ugonge \u201CNimelipa\u201D kuangalia matokeo.',
    paid: 'Nimelipa', notRecv: 'Malipo hayajapokelewa bado. Tafadhali jaribu tena baadaye.', backAlready: 'Umerudi tayari? Kama umelipa, gusa \u201CNimelipa\u201D.',
    badPhone: 'Weka namba sahihi ya simu, kwa mfano 0771234567.', noOp: 'Chaguo hili la malipo halipatikani sasa hivi.', expired: 'Agizo hili la malipo limefungwa. Tafadhali anza tena.',
    closed: 'Malipo yako hayakuweza kuthibitishwa. Tafadhali wasiliana na huduma kwa wateja.', failed: 'Haikuweza kuanza malipo. Tafadhali jaribu tena.', credited: 'Malipo yamefanikiwa', english: 'English', swahili: 'Kiswahili',
  },
  // UGP-SW-END
};
const UGP_OPS = { mtn: { name: 'MTN', img: '/art/ugp-mtn.png', ck: '/art/ugp-ck-y.png' }, airtel: { name: 'Airtel', img: '/art/ugp-airtel.png', ck: '/art/ugp-ck-r.png' } };
var UGP_OPEN_MS = 700;
var _ugp = { on: false, stage: '', lang: 'en', amount: 0, kind: '', payer: '', order: null, claimed: false, busy: false, langOpen: false, howOpen: false, banner: false, confirm: false, loading: false,
  msg: '', cool: 0, dialAt: 0, pushed: false, copied: false, toastT: 0, tickT: 0, pollT: 0, coolT: 0 };
function ugpT(k, v){
  const L = UGP_I18N[_ugp.lang] || UGP_I18N.en; let s = L[k] != null ? L[k] : (UGP_I18N.en[k] != null ? UGP_I18N.en[k] : k);
  if (v) s = s.replace(/\{(\w+)\}/g, (m, n) => (v[n] != null ? v[n] : m));
  return s;
}
function ugpNum(n){ return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function ugpKinds(){ if (REGION.key !== 'ug') return [];
   const k = (STATE.settings || {}).ugandaPayKinds; return Array.isArray(k) ? k.filter(x => UGP_OPS[x]) : []; }
function ugpRoot(){ let el = document.getElementById('ugp'); if (!el) { el = document.createElement('div'); el.id = 'ugp'; el.className = 'ugp'; document.body.appendChild(el); } return el; }
function ugpClock(){ const left = Math.max(0, Math.floor(((_ugp.order && _ugp.order.expiresAt) - Date.now()) / 1000)); return String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0'); }
function ugpPhoneNorm(raw){
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.indexOf('256') === 0) d = '0' + d.slice(3);
  else if (d.length === 9) d = '0' + d;
  return /^07\d{8}$/.test(d) ? d : '';
}
function ugpSaveOrder(){ try { if (_ugp.order) localStorage.setItem(UGP_LS, JSON.stringify({ u: (STATE.user && STATE.user.uid) || '', id: _ugp.order.depositId, amount: _ugp.order.amount, at: Date.now() })); } catch (_) {} }
function ugpForget(){ try { localStorage.removeItem(UGP_LS); } catch (_) {} }
function ugpSavedOrder(){
  try { const o = JSON.parse(localStorage.getItem(UGP_LS) || 'null'); if (!o || !o.id || o.u !== ((STATE.user && STATE.user.uid) || '') || Date.now() - Number(o.at || 0) > 65 * 60000) return null; return o; } catch (_) { return null; }
}
const UGP_CHEV = '<svg class="ugp-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.4 4.4 6 8l3.6-3.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function ugpHeaderHtml(){
  const timer = _ugp.stage === 'transfer' && _ugp.order ? '<span class="ugp-timer" id="ugpTimer">' + ugpClock() + '</span>' : '';
  return '<header class="ugp-hd' + (_ugp.opening ? ' op' : '') + '"><img class="ugp-flag" src="/art/ugp-flag.png" alt=""><b class="ugp-ttl">UGANDA PAY</b><span class="ugp-hr">'
    + '<button type="button" class="ugp-lang' + (_ugp.langOpen ? ' open' : '') + '" onclick="ugpLangToggle(event)"><img src="/art/ugp-globe.png" alt=""><b>' + (_ugp.lang === 'sw' ? 'SW' : 'EN') + '</b>' + UGP_CHEV + '</button>' + timer + '</span></header>'
    + (_ugp.langOpen ? '<div class="ugp-menu"><button type="button" class="' + (_ugp.lang === 'en' ? 'on' : '') + '" onclick="ugpSetLang(\'en\')"><b>EN</b><span>' + ugpT('english') + '</span>' + (_ugp.lang === 'en' ? '<i>\u2713</i>' : '') + '</button>'
    + '<button type="button" class="' + (_ugp.lang === 'sw' ? 'on' : '') + '" onclick="ugpSetLang(\'sw\')"><b>SW</b><span>' + ugpT('swahili') + '</span>' + (_ugp.lang === 'sw' ? '<i>\u2713</i>' : '') + '</button></div>' : '');
}
function ugpOpTile(kind, sel){
  const o = UGP_OPS[kind], on = ugpKinds().indexOf(kind) >= 0;
  return '<button type="button" class="ugp-op ' + kind + (sel ? ' sel' : '') + (on ? '' : ' off') + '" onclick="ugpPick(\'' + kind + '\')"' + (on ? '' : ' disabled') + '><img class="ugp-opimg" src="' + o.img + '" alt=""><b>' + o.name + '</b>' + (sel ? '<img class="ugp-ck" src="' + o.ck + '" alt="">' : '') + '</button>';
}
function ugpFormHtml(){
  return (_ugp.opening ? '' : '<section class="ugp-amt"><small>' + ugpT('amount') + '</small><div><i>UGX</i><b>' + esc(ugpNum(_ugp.amount)) + '</b></div></section>')
    + '<section class="ugp-card" id="ugpMain">' + (_ugp.loading ? '<div class="ugp-spin' + (_ugp.opening ? ' op' : '') + '"><span></span><em>' + ugpT('loadingDots') + '</em></div>' : (
      '<div class="ugp-step"><u>1</u><b>' + ugpT('selectOp') + '</b></div><div class="ugp-seg">' + ugpOpTile('mtn', _ugp.kind === 'mtn') + ugpOpTile('airtel', _ugp.kind === 'airtel') + '</div>'
      + '<div class="ugp-step two"><u>2</u><b>' + ugpT('enterPhone') + '</b></div>'
      + '<label class="ugp-phone"><img class="ugp-fs" src="/art/ugp-flag-s.png" alt=""><b>+256</b><s></s><input id="ugpPhone" type="tel" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="' + esc(ugpT('phPh')) + '" value="' + esc(_ugp.payer) + '" oninput="ugpPhoneIn(this)"></label>'
      + '<button type="button" class="ugp-pay" onclick="ugpStartTap()">' + esc(ugpT('pay', { amt: ugpNum(_ugp.amount) })) + ' <span>\u2192</span></button>'
      + '<div class="ugp-prot"><img src="/art/ugp-shield.png" alt=""><span>' + ugpT('protect') + '</span></div>')) + '</section>';
}
// The send-money steps, as the owner gave them: MTN has 6, Airtel 7 (it also asks for the reason for sending).
function ugpSteps(kind, opName, opn){
  const keys = kind === 'airtel' ? ['h1', 'hNum', 'hAmt', 'hReason', 'hName', 'hPin', 'hOk'] : ['h1', 'hNum', 'hAmt', 'hName', 'hPin', 'hOk'];
  return keys.map(k => '<li>' + esc(ugpT(k, { op: opName, opn: opn })) + '</li>').join('');
}
function ugpTransferHtml(){
  const o = _ugp.order, op = UGP_OPS[o.kind] || UGP_OPS.mtn, opn = o.kind === 'airtel' ? 'Airtel' : 'MTN';
  const cool = _ugp.cool > 0;
  return '<section class="ugp-card ugp-c1"><span class="ugp-chip"><img src="' + op.img + '" alt=""><b>' + op.name + '</b></span>'
    + '<div class="ugp-tt"><b>' + ugpT('transferTo') + '</b><em>' + ugpT('merchant') + '</em></div>'
    + '<div class="ugp-code"><b id="ugpMerchant">' + esc(o.merchantCode) + '</b><button type="button" id="ugpCopyBtn" onclick="ugpCopyMerchant()">' + (_ugp.copied ? ugpT('copied') : ugpT('copy')) + '</button></div>'
    + '<div class="ugp-amtbar"><b>' + ugpT('cAmt') + '</b><span><i>UGX</i><em>' + esc(ugpNum(o.amount)) + '</em></span></div>'
    + '<div class="ugp-row"><span>' + ugpT('acct') + '</span><b>' + esc(o.accountName) + '</b></div>'
    + '<div class="ugp-you">' + ugpT('yourNum') + ' \u00B7 ' + esc(o.payer) + '</div></section>'
    + '<section class="ugp-card ugp-c2"><h4>' + ugpT('dialThis') + '</h4><div class="ugp-dial">' + esc(o.dial) + '</div>'
    + '<button type="button" class="ugp-dbtn" onclick="ugpDialTap()">' + ugpT('dialCopy') + '</button>'
    + '<h4 class="s">' + ugpT('s2') + '</h4><h4 class="s">' + ugpT('s3') + '</h4><p class="ugp-note">' + ugpT('dialNote') + '</p><hr>'
    + '<button type="button" class="ugp-how' + (_ugp.howOpen ? ' open' : '') + '" onclick="ugpHowToggle()"><b>' + ugpT('how') + '</b><span>' + (_ugp.howOpen ? '' : ugpT('tap')) + '</span>' + UGP_CHEV + '</button>'
    + (_ugp.howOpen ? '<ol class="ugp-steps">' + ugpSteps(o.kind, op.name, opn) + '</ol><p class="ugp-note">' + ugpT('hSms') + ' ' + ugpT('h4') + '</p>' : '') + '</section>'
    + '<section class="ugp-card ugp-c3"><button type="button" id="ugpPaidBtn" class="ugp-paid' + (cool ? ' cool' : '') + '"' + (cool || _ugp.busy ? ' disabled' : '') + ' onclick="ugpPaidTap()">' + ugpT('paid') + ' <span>\u2192</span>' + (cool ? ' (' + _ugp.cool + 's)' : '') + '</button>'
    + '<p class="ugp-msg" id="ugpMsg">' + esc(_ugp.msg) + '</p></section>';
}
function ugpConfirmHtml(){
  const o = UGP_OPS[_ugp.kind] || UGP_OPS.mtn;
  return '<div class="ugp-cbg"><div class="ugp-cbox"><div class="ugp-cin"><div class="ugp-ch"><b>' + ugpT('cTitle') + '</b></div><p>' + ugpT('cSub') + '</p>'
    + '<div class="ugp-cr"><span>' + ugpT('cOp') + '</span><b class="op ' + _ugp.kind + '"><img src="' + o.img + '" alt="">' + o.name + '</b></div>'
    + '<div class="ugp-cr"><span>' + ugpT('cNum') + '</span><b class="num">' + esc(ugpPhoneNorm(_ugp.payer)) + '</b></div>'
    + '<div class="ugp-cr"><span>' + ugpT('cAmt') + '</span><b>UGX ' + esc(ugpNum(_ugp.amount)) + '</b></div></div>'
    + '<div class="ugp-cb"><button type="button" class="c" onclick="ugpConfirmNo()">' + ugpT('cancel') + '</button><button type="button" class="ok" onclick="ugpConfirmYes()">' + ugpT('confirm') + '</button></div></div></div>';
}
function ugpSplashHtml(){
  return '<div class="ugp-splash"><div class="ugp-lg"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="25" fill="none" stroke="rgba(60,150,200,.35)" stroke-width="1.5"/><path d="M26 1a25 25 0 0 1 25 25" fill="none" stroke="#2f9bd3" stroke-width="1.8" stroke-linecap="round"/></svg><img src="/art/ugp-loadlogo.png" alt=""></div>'
    + '<b>UGANDA PAY</b><em>' + ugpT('loading') + '</em><i class="bar"></i><i class="bars"><s></s><s></s><s></s></i></div>';
}
function ugpRender(keepScroll){
  const el = ugpRoot(), top = keepScroll ? el.scrollTop : 0;
  el.innerHTML = '<div class="ugp-wrap' + (_ugp.opening ? ' op' : '') + '">' + ugpHeaderHtml() + (_ugp.banner && _ugp.stage === 'transfer' ? '<div class="ugp-back"><span>' + ugpT('backAlready') + '</span><button type="button" onclick="ugpBannerX()" aria-label="Close">\u00D7</button></div>' : '')
    + (_ugp.stage === 'transfer' && _ugp.order ? ugpTransferHtml() : ugpFormHtml()) + '</div>'
    + (_ugp.confirm ? ugpConfirmHtml() : '') + (_ugp.loading ? ugpSplashHtml() : '') + '<button type="button" class="ugp-x" onclick="ugpCloseTap()" aria-label="Close"><span></span></button><div class="ugp-toast" id="ugpToast"></div>';
  if (keepScroll) el.scrollTop = top;
}
function ugpToast(msg){
  const t = $('ugpToast'); if (!t) return;
  t.innerHTML = '<img src="/art/ugp-warn.png" alt=""><span>' + esc(msg) + '</span>'; t.classList.add('show');
  clearTimeout(_ugp.toastT); _ugp.toastT = setTimeout(() => { const x = $('ugpToast'); if (x) x.classList.remove('show'); }, 3600);
}
// ── opening, closing, Back ──
window.openUgPay = function(){
  const s = STATE.settings || {};
  if (!ugpKinds().length) return notify(ugpT('noOp'), null, 'err');
  const min = Number(s.minDeposit) || 0, max = Number(s.maxDeposit) || 0;
  const amount = parseMoneyInput((document.getElementById('depAmount') || {}).value);
  if (!amount || amount <= 0) return notify(min ? 'Minimum amount is ' + uiMoney(min) : 'Enter a valid amount', null, 'err');
  if (min && amount < min) return notify('Minimum amount is ' + uiMoney(min), null, 'err');
  if (max && amount > max) return notify('Maximum amount is ' + uiMoney(max), null, 'err');
  ugpStart(amount);
};
async function ugpStart(amount){
  try { _ugp.lang = localStorage.getItem(UGP_LANG) === 'sw' ? 'sw' : 'en'; } catch (_) { _ugp.lang = 'en'; }
  const kinds = ugpKinds();
  Object.assign(_ugp, { on: true, stage: 'form', amount, kind: kinds[0] || 'mtn', payer: '', order: null, claimed: false, busy: false, langOpen: false, howOpen: false, banner: false, confirm: false, loading: false, msg: '', cool: 0, dialAt: 0, copied: false });
  history.pushState({ ugp: 1 }, '', ''); _ugp.pushed = true;
  document.body.classList.add('ugp-open');
  // The owner's screenshot: tapping Continue shows the Uganda Pay loader (blurred page, spinning ring, logo, "Loading") and only then the form. It stays at least UGP_OPEN_MS so it never flashes.
  _ugp.opening = true; _ugp.loading = true; ugpRender();
  const t0 = Date.now();
  // The same payment again: an order this member already made for this amount (still open, or filed and waiting for the owner) carries on where it was.
  const sv = ugpSavedOrder();
  let r = null;
  if (sv && Number(sv.amount) === Number(amount)) r = await post('/deposit/ugpay/check', { depositId: sv.id });
  const wait = UGP_OPEN_MS - (Date.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait));
  _ugp.loading = false; _ugp.opening = false;
  if (!_ugp.on) return;
  if (sv && Number(sv.amount) === Number(amount)) {
    if (r && r.status === 'success' && r.state === 'credited') return ugpCredited();
    if (r && r.status === 'success' && (r.state === 'open' || r.state === 'waiting') && r.order) { _ugp.order = r.order; _ugp.claimed = r.state === 'waiting'; _ugp.stage = 'transfer'; ugpArm(); ugpRender(); return; }
    ugpForget();
  }
  ugpRender();
}
function ugpTeardown(){
  clearInterval(_ugp.tickT); clearInterval(_ugp.pollT); clearInterval(_ugp.coolT); clearTimeout(_ugp.toastT);
  _ugp.on = false; _ugp.pushed = false; _ugp.stage = ''; _ugp.order = null; _ugp.confirm = false; _ugp.loading = false; _ugp.opening = false; _ugp.langOpen = false;
  document.body.classList.remove('ugp-open');
  const el = document.getElementById('ugp'); if (el) { el.remove(); }
}
// Back (the phone's, or the X) is handled before the app's own sheet code so the Deposit page underneath stays open.
window.ugpHandlePop = function(){ if (!_ugp.on) return false; ugpTeardown(); return true; };
window.ugpCloseTap = function(){ if (_ugp.pushed) { try { history.back(); return; } catch (_) {} } ugpTeardown(); };
// ── the form ──
window.ugpPick = function(k){ if (ugpKinds().indexOf(k) < 0) return; _ugp.kind = k; ugpRender(true); };
window.ugpPhoneIn = function(el){ const v = el.value.replace(/[^0-9+]/g, ''); if (v !== el.value) el.value = v; _ugp.payer = v; };
window.ugpLangToggle = function(e){ if (e) e.stopPropagation(); _ugp.langOpen = !_ugp.langOpen; ugpRender(true); };
window.ugpSetLang = function(l){ _ugp.lang = l === 'sw' ? 'sw' : 'en'; _ugp.langOpen = false; try { localStorage.setItem(UGP_LANG, _ugp.lang); } catch (_) {} ugpRender(true); };
window.ugpHowToggle = function(){ _ugp.howOpen = !_ugp.howOpen; ugpRender(true); };
window.ugpBannerX = function(){ _ugp.banner = false; ugpRender(true); };
window.ugpStartTap = function(){
  const inp = $('ugpPhone'); if (inp) _ugp.payer = inp.value;
  if (!ugpPhoneNorm(_ugp.payer)) return ugpToast(ugpT('badPhone'));
  _ugp.confirm = true; ugpRender(true);
};
window.ugpConfirmNo = function(){ _ugp.confirm = false; ugpRender(true); };
window.ugpConfirmYes = async function(){
  if (_ugp.busy) return;
  _ugp.busy = true; _ugp.confirm = false; _ugp.loading = true; ugpRender(true);
  const t0 = Date.now();
  const r = await post('/deposit/ugpay/order', { amount: _ugp.amount, kind: _ugp.kind, payer: ugpPhoneNorm(_ugp.payer) });
  const wait = 700 - (Date.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait));
  _ugp.busy = false; _ugp.loading = false;
  if (!_ugp.on) return;
  if (!r || r.status !== 'success' || !r.order) { ugpRender(true); return ugpToast((r && r.message) || ugpT('failed')); }
  _ugp.order = r.order; _ugp.stage = 'transfer'; _ugp.claimed = false; _ugp.msg = ''; _ugp.cool = 0; _ugp.howOpen = false; _ugp.banner = false;
  ugpSaveOrder(); ugpArm(); ugpRender(); document.getElementById('ugp').scrollTop = 0;
};
// ── the transfer page ──
function ugpArm(){
  clearInterval(_ugp.tickT); clearInterval(_ugp.pollT);
  _ugp.tickT = setInterval(() => {
    if (!_ugp.on || !_ugp.order) return;
    const t = $('ugpTimer'); if (t) t.textContent = ugpClock();
    if (_ugp.order.expiresAt - Date.now() <= 0 && !_ugp.claimed) { ugpForget(); _ugp.order = null; _ugp.stage = 'form'; ugpRender(); ugpToast(ugpT('expired')); clearInterval(_ugp.tickT); clearInterval(_ugp.pollT); }
  }, 1000);
  // Once the payment is filed, look quietly every 12 seconds: the page turns to "successful" by itself when the owner approves it.
  _ugp.pollT = setInterval(async () => {
    if (!_ugp.on || !_ugp.order || !_ugp.claimed) return;
    const r = await post('/deposit/ugpay/check', { depositId: _ugp.order.depositId });
    if (!_ugp.on || !r || r.status !== 'success') return;
    if (r.state === 'credited') ugpCredited();
    else if (r.state === 'closed' || r.state === 'expired') ugpClosedOrder(r);
  }, 12000);
}
function ugpCopy(text){
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).catch(() => ugpCopyOld(text)); return; } } catch (_) {}
  ugpCopyOld(text);
}
function ugpCopyOld(text){ try { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } catch (_) {} }
window.ugpCopyMerchant = function(){
  if (!_ugp.order) return; ugpCopy(String(_ugp.order.merchantCode)); _ugp.copied = true;
  const b = $('ugpCopyBtn'); if (b) b.textContent = ugpT('copied');
  setTimeout(() => { _ugp.copied = false; const x = $('ugpCopyBtn'); if (x) x.textContent = ugpT('copy'); }, 1500);
};
window.ugpDialTap = function(){
  if (!_ugp.order || !_ugp.order.dial) return;
  ugpCopy(_ugp.order.dial); _ugp.dialAt = Date.now();
  try { window.location.href = 'tel:' + _ugp.order.dial.replace(/#/g, '%23'); } catch (_) {}
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !_ugp.on || _ugp.stage !== 'transfer' || !_ugp.dialAt) return;
  if (Date.now() - _ugp.dialAt < 10 * 60000 && !_ugp.banner) { _ugp.banner = true; _ugp.dialAt = 0; ugpRender(true); }
});
function ugpCoolStart(){
  clearInterval(_ugp.coolT); _ugp.cool = UGP_COOL;
  _ugp.coolT = setInterval(() => {
    _ugp.cool = Math.max(0, _ugp.cool - 1);
    const b = $('ugpPaidBtn'); if (b) { b.innerHTML = ugpT('paid') + ' <span>\u2192</span>' + (_ugp.cool ? ' (' + _ugp.cool + 's)' : ''); b.disabled = _ugp.cool > 0 || _ugp.busy; b.classList.toggle('cool', _ugp.cool > 0); }
    if (!_ugp.cool) clearInterval(_ugp.coolT);
  }, 1000);
  const b = $('ugpPaidBtn'); if (b) { b.innerHTML = ugpT('paid') + ' <span>\u2192</span> (' + _ugp.cool + 's)'; b.disabled = true; b.classList.add('cool'); }
}
window.ugpPaidTap = async function(){
  if (_ugp.busy || _ugp.cool > 0 || !_ugp.order) return;
  _ugp.busy = true; const b = $('ugpPaidBtn'); if (b) b.disabled = true;
  const r = await post('/deposit/ugpay/check', { depositId: _ugp.order.depositId, claim: true });
  _ugp.busy = false;
  if (!_ugp.on) return;
  if (!r || r.status !== 'success') { if (b) b.disabled = false; return ugpToast((r && r.message) || ugpT('failed')); }
  if (r.state === 'credited') return ugpCredited();
  if (r.state === 'closed' || r.state === 'expired') return ugpClosedOrder(r);
  _ugp.claimed = true; _ugp.msg = ugpT('notRecv');
  const m = $('ugpMsg'); if (m) m.textContent = _ugp.msg;
  ugpCoolStart(); ugpToast(ugpT('notRecv'));
};
function ugpClosedOrder(r){
  ugpForget(); const expired = r.state === 'expired'; _ugp.order = null; _ugp.stage = 'form'; _ugp.claimed = false; _ugp.msg = ''; ugpRender();
  ugpToast(expired ? ugpT('expired') : ugpT('closed'));
}
async function ugpCredited(){
  ugpForget();
  ugpTeardown();
  // The overlay's own history entry becomes Home (the same move the recharge receipt makes), so Back never lands on a closed overlay.
  try { uiGo('home', null, { replace: true }); } catch (_) {}
  setTimeout(() => { try { notify(ugpT('credited'), null, 'ok'); } catch (_) {} }, 250);
  try { await loadAccount(0); uiPatchBalances(); } catch (_) {}
}
