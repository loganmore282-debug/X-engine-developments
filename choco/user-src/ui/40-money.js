// ═══════════════════════════════════════════════════════════════════════════
// DEPOSIT, PAY PAGE, WITHDRAW (+ PIN), TRANSACTIONS, PAYOUT ACCOUNT
// The money logic (post(), the status polling, USDT / card / Wave flows, the withdraw rules) is the app's original logic, unchanged; only the pages are new.
// ═══════════════════════════════════════════════════════════════════════════
function uiBalCard(label){
  const a = STATE.account || {};
  return '<div class="card-dark on-dark stat-row" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px"><div><div class="w-label">' + label + '</div><div class="w-amount" style="margin-top:2px"><span data-money data-bind="balance">' + uiMoney(a.walletBalance) + '</span><button data-eye aria-label="Show or hide balance">' + uiIc('eye') + '</button></div></div><span class="q3 s44" style="--g:60,30,5">' + ic3Img('d-wallet') + '</span></div>';
}
function uiFmtInput(el){ const d = String(el.value).replace(/\D/g, ''); const n = d ? Number(d) : 0; el.value = d ? n.toLocaleString('en-US') : '';
  // the quick amounts follow what is typed: only the one that matches stays lit
  const f = el.closest('.amount-input'), q = f && f.nextElementSibling; if (q && q.classList.contains('quick-amts')) q.querySelectorAll('[data-amt]').forEach(b => b.classList.toggle('on', Number(b.dataset.amt) === n)); }
window.uiFmtInput = uiFmtInput;
function uiQuick(arr, inputId, on){
  return '<div class="quick-amts">' + arr.map(a => '<button type="button" data-amt="' + a + '" class="' + (a === on ? 'on' : '') + '" onclick="uiPickAmt(' + a + ',\'' + inputId + '\',this)">' + uiMoney(a) + '</button>').join('') + '</div>';
}
window.uiPickAmt = function(a, inputId, btn){
  const i = document.getElementById(inputId); if (i) { i.value = Number(a).toLocaleString('en-US'); i.dispatchEvent(new Event('input', { bubbles: true })); }
  if (btn && btn.parentElement) btn.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === btn));
};
function uiAmountField(id, value, onInput, label){
  return '<label class="amount-input"><span>' + esc(cur()) + '</span><input id="' + id + '" inputmode="numeric" autocomplete="off" value="' + (value ? Number(value).toLocaleString('en-US') : '') + '" placeholder="' + uiNum(Number(uiSet().minDeposit) || 0) + '" aria-label="' + (label || 'Amount') + '" oninput="uiFmtInput(this);' + (onInput || '') + '"></label>';
}
function uiPayChan(name, sub, on, logoBg, ic){
  return '<div class="radio-card ' + (on ? 'on' : '') + '"><span class="logo" style="background:' + logoBg + '">' + uiIc(ic || 'smartphone') + '</span><div class="grow"><div class="t" data-no-i18n>' + name + '</div><div class="s">' + sub + '</div></div><span class="rd"></span></div>';
}
function uiNetColor(n){ return !isMobileMoneyNetwork(n) && !/orange|moov/i.test(n) ? '#24457a' : /orange/i.test(n) ? '#f77f00' : /wave/i.test(n) ? '#2d8cff' : /moov/i.test(n) ? '#1f3fa6' : /airtel/i.test(n) ? '#d41920' : '#e3a900'; }
// 1-2-5 steps from the minimum up to the biggest allowed amount: 5,000 10,000 20,000 50,000 100,000 ... 2,000,000
function uiAmountLadder(min, max, mult, n){
  const step = Math.max(1, Math.floor(Number(mult) || 1)), first = Math.ceil(Math.max(1, min) / step) * step, out = [first];
  for (let p = 1; p <= 1e9 && out.length < n; p *= 10) for (const k of [1, 2, 5]) { const v = k * p; if (v > first && v % step === 0 && (!(max > 0) || v <= max) && out.length < n) out.push(v); }
  return out.filter(v => !(max > 0) || v <= max);
}
// Recharge: the product prices, spread from the cheapest to the dearest
function uiAmountPresets(min, mult){
  const prices = Array.from(new Set((STATE.products || []).map(p => Number(p.price) || 0).filter(p => p >= min))).sort((a, b) => a - b), n = 9;
  if (prices.length > n) return Array.from(new Set(Array.from({ length: n }, (_, i) => prices[Math.round(i * (prices.length - 1) / (n - 1))])));
  return prices.length >= 3 ? prices : uiAmountLadder(min, 0, mult, 6);
}

// ── DEPOSIT ──
var DEP = { method: 'mm' };
// Uganda recharges go through Uganda Pay only (the owner's rule); the old gateway page returns only when the server's switch gatewayRecharge is on.
function depUgOnly(){ const s = uiSet(); return REGION.key === 'ug' && s.gatewayRecharge !== true && s.manualPay !== true; }
function depMethods(){
  const s = uiSet(), out = [];
  if (s.manualPay === true) out.push(['mm', REGION.key === 'ci' ? 'Wave' : 'Bank / Wallet']); else if (depUgOnly()) { if (s.ugandaPay === true) out.push(['mm', 'Uganda Pay']); } else out.push(['mm', 'Mobile Money']);
  if (s.usdtEnabled === true) out.push(['usdt', 'USDT']);
  if (s.cardDepositEnabled === true) out.push(['card', 'Card']);
  return out;
}
uiDefine('deposit', {
  title: 'Deposit',
  async load(){ await Promise.all([loadSettings(10000), loadAccount(5000), loadProducts(30000)]); },
  reset(){ DEP.method = 'mm'; _usdtIntent = null; },
  render(){
    const s = uiSet(), min = Number(s.minDeposit) || 0, methods = depMethods(), right = '<a class="icon-btn cream" href="#" onclick="uiGo(\'transactions\');return false;" aria-label="History">' + ic3Glyph('h-history', 'h3 hh') + '</a>';
    if (s.depositAvailable === false) return { head: uiInnerHead('Deposit', right), body: uiEmpty('empty-box', 'Deposits are paused', 'Recharges are not available right now. Please try again later.', '') };
    if (methods.length && !methods.some(m => m[0] === DEP.method)) DEP.method = methods[0][0];
    const manual = s.manualPay === true, ugOnly = depUgOnly(), presets = uiAmountPresets(min, 1);
    const phone = localDigits((STATE.account || {}).phone) || '';
    const mm = '<div data-panel="mm" class="' + (DEP.method === 'mm' ? '' : 'hide') + '"><div class="sec-title"><h2>Amount</h2></div>' + uiAmountField('depAmount', presets[1] || presets[0] || '', '') + uiQuick(presets, 'depAmount', presets[1]) +
      '<p class="help-txt">Minimum deposit ' + uiMoney(min) + '.</p><div class="sec-title"><h2>Pay with</h2></div>' +
      (ugOnly ? '<div class="stack" style="display:grid;gap:9px">' + uiPayChan('Uganda Pay', 'MTN or Airtel · pay to the merchant code', true, '#e3a900') + '</div>' : manual ? '<div class="stack" style="display:grid;gap:9px">' + uiPayChan(REGION.key === 'ci' ? 'Wave' : 'Bank / Wallet', 'Pay from your own app · follow the steps', true, REGION.key === 'ci' ? '#2d8cff' : '#e3a900', REGION.key === 'ci' ? 'smartphone' : 'bank') + '</div>' :
        '<div class="stack" style="display:grid;gap:9px">' + uiPayChan('Mobile Money', s.depositMethod === 'bankpay' ? 'Instant · pay on the secure BankPay page' : 'Instant · approve on your phone', true, '#e3a900') + '</div>' +
        '<div class="field"><label>Mobile money number</label><div class="input">' + uiIc('phone') + '<span class="muted" style="font-weight:700;font-size:13px" data-no-i18n>' + esc(dialPlus()) + '</span><input id="depPhone" type="tel" inputmode="numeric" autocomplete="tel" value="' + esc(phone) + '" placeholder="' + esc(phoneHintBody()) + '" oninput="sanitizePhoneInput(this)"></div></div>') +
      (!ugOnly && REGION.key === 'ug' && s.ugandaPay === true ? '<button class="btn btn-block ugp-btn" type="button" onclick="openUgPay()" style="margin-top:12px"><img src="/art/ugp-flag-s.png" alt="" width="20" height="14" style="margin-right:8px;vertical-align:-2px;border-radius:2px">Pay with Uganda Pay</button>' : '') +
      '<div class="banner-note mt16">' + uiIc('info') + '<span>' + (manual || ugOnly ? 'Choose the amount, then follow the payment steps. Your balance updates once the payment is confirmed.' : (s.depositMethod === 'bankpay' ? 'You will open the secure BankPay page to pay with MTN or Airtel Mobile Money, then come back here. Never share your PIN.' : 'You will get a prompt on your phone. Enter your mobile money PIN to approve. Never share your PIN.')) + '</span></div></div>';
    const usdtOn = methods.some(m => m[0] === 'usdt'), cardOn = methods.some(m => m[0] === 'card');
    const rate = Number(s.usdtRate) || 0;
    const usdt = !usdtOn ? '' : '<div data-panel="usdt" class="hide"><div class="sec-title"><h2>Amount (USDT)</h2></div><label class="amount-input"><span>USDT</span><input id="usdtAmt" type="number" step="0.01" inputmode="decimal" placeholder="0" oninput="updateUsdtConversion()"></label>' +
      '<p class="help-txt">1 USDT = ' + uiMoney(rate) + ' · you will receive <b id="usdtUgxPreview">' + uiMoney(0) + '</b></p>' +
      '<button class="btn btn-red btn-lg btn-block" id="usdtIntentBtn" style="margin-top:14px" onclick="doUsdtIntent()">Get payment amount</button>' +
      '<div id="usdtPayBox" style="display:none"><div class="sec-title"><h2>Send exactly this amount</h2></div><div class="copy-row"><span id="usdtExactDisplay" style="font-weight:800;font-size:16px"></span><button class="btn btn-xs btn-red" onclick="copyUsdtExact()">' + uiIc('copy') + 'Copy</button></div><p class="help-txt">Send every digit, exactly. A different amount cannot be credited automatically. <span id="usdtExpiryHint"></span></p>' +
      '<div class="sec-title"><h2>To this address (TRC20 only)</h2></div><div class="copy-row"><span id="usdtAddrDisplay" style="word-break:break-all;font-size:11.5px">' + esc(s.usdtWalletAddress || '') + '</span><button class="btn btn-xs btn-gold" onclick="copyUsdtAddress()">' + uiIc('copy') + 'Copy</button></div><p class="help-txt">TRC20 (Tron) network only. Any other network permanently loses the funds.</p>' +
      '<div class="field"><label>Transaction Hash (TXID)</label><div class="input">' + uiIc('link') + '<input id="usdtTxid" type="text" placeholder="Paste your transaction hash"></div></div><button class="btn btn-red btn-lg btn-block" id="usdtGoBtn" onclick="doUsdtDeposit()">Submit USDT Payment</button></div></div>';
    const card = !cardOn ? '' : '<div data-panel="card" class="hide"><div class="sec-title"><h2>Amount</h2></div>' + uiAmountField('cardAmount', '', '') + uiQuick(presets, 'cardAmount', 0) + '<p class="help-txt">Minimum deposit ' + uiMoney(min) + '.</p>' +
      '<div class="banner-note mt16">' + uiIc('shield-check') + '<span>You pay on the secure card page and come back here. Your balance updates automatically.</span></div></div>';
    const tabs = methods.length > 1 ? '<div class="seg" data-tabs data-tabcb="depTab" style="margin:4px 0 4px">' + methods.map(m => '<button type="button" class="' + (m[0] === DEP.method ? 'on' : '') + '" data-tab="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>' : '';
    const cta = DEP.method === 'usdt' ? '' : '<button class="btn btn-red btn-lg btn-block" id="depSubmitBtn" onclick="depContinue()">' + (DEP.method === 'card' ? 'Pay with Card' : 'Continue') + '</button>';
    return { head: uiInnerHead('Deposit', right), scope: 1, style: 'padding-bottom:110px', body: uiBalCard('Wallet balance') + '<div data-scope>' + tabs + mm + usdt + card + '</div>', cta: '<div id="depCta">' + cta + '</div>' };
  },
});
window.depTab = function(id){
  DEP.method = id; const c = document.getElementById('depCta'); if (!c) return;
  c.innerHTML = id === 'usdt' ? '' : '<button class="btn btn-red btn-lg btn-block" id="depSubmitBtn" onclick="depContinue()">' + (id === 'card' ? 'Pay with Card' : 'Continue') + '</button>';
  if (applyLanguage) applyLanguage();
};
window.depContinue = async function(){
  if (DEP.method === 'card') return doCardDeposit();
  if (DEP.method === 'mm' && depUgOnly()) return openUgPay();
  const btn = document.getElementById('depSubmitBtn'); if (!btn || btn.disabled) return;
  const s = uiSet(), amount = parseMoneyInput(document.getElementById('depAmount').value);
  if (!amount || amount <= 0) return notify('Enter a valid amount', null, 'err');
  if (amount < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + uiMoney(s.minDeposit), null, 'err');
  if (s.manualPay === true) return openManualPayFlow(amount);
  const phone = cleanPhone((document.getElementById('depPhone') || {}).value);
  if (!phone) return notify('Enter the mobile money number to charge.', null, 'err');
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Sending request…';
  let r; try { r = await post('/deposit/marzpay', { amount, phone }); } finally { btn.disabled = false; btn.textContent = label; }
  if (r && r.stale) return;
  if (!r || r.status !== 'success') return notify((r && r.message) || 'Could not start recharge', null, 'err');
  // BankPay: the member pays on BankPay's own page. The order is remembered, and the app picks it up again (resumePendingCardDeposit) when they come back.
  if (r.redirectUrl && /^https?:\/\//i.test(String(r.redirectUrl))) {
    try { localStorage.setItem(CARD_DEPOSIT_STORAGE_KEY, r.depositId); } catch (e) {}
    location.href = r.redirectUrl; return;
  }
  openDepositStatusModal(amount, phone);
  pollDepositStatus(r.depositId);
};
// the Card button used to live inside the sheet; its field ids are the same
window.doCardDeposit = (function(orig){ return async function(){
  const amountEl = document.getElementById('cardAmount'), amount = parseMoneyInput(amountEl && amountEl.value), s = uiSet();
  const btn = document.getElementById('depSubmitBtn'); if (!btn || btn.disabled) return;
  if (!amount || amount <= 0) return notify('Enter the amount you want to add', null, 'err');
  if (amount < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + uiMoney(s.minDeposit), null, 'err');
  const label = btn.textContent; btn.disabled = true; btn.textContent = 'Starting…';
  const r = await post('/deposit/card/submit', { amount });
  if (r.status !== 'success' || !r.redirectUrl) { btn.disabled = false; btn.textContent = label; return notify(r.message || 'Could not start the card payment', null, 'err'); }
  try { localStorage.setItem(CARD_DEPOSIT_STORAGE_KEY, r.depositId); } catch (e) {}
  location.href = r.redirectUrl;
}; })(window.doCardDeposit);
window.openDepositSheet = function(){ uiGo('deposit'); };

// ── PAY PAGE (approve on your phone) ──
var PAYST = { state: 'pending', amount: 0, phone: '', network: '', msg: '' };
window.openDepositStatusModal = function(amount, phone, network){ PAYST = { state: 'pending', amount: Number(amount) || 0, phone: phone || '', network: network || '', msg: '' }; _depPendingAmount = PAYST.amount; uiGo('depositpay', null, { fast: true }); };
window.closeDepositStatusModal = function(){ if (UI.cur === 'depositpay') uiGo('profile', null, { replace: true }); };
function setDepositStatusPending(){ PAYST.state = 'pending'; payPaint(); }
var DEP_HOME_AFTER_MS = 3000;
// Paid: the receipt shows for 3 seconds, then the member is taken Home by itself (unless they already left the page).
function setDepositStatusSuccess(){
  PAYST.state = 'success'; const me = PAYST; fireConfetti(); payPaint(); loadAccount(0).then(() => uiPatchBalances());
  setTimeout(() => { if (UI.cur === 'depositpay' && PAYST === me && me.state === 'success') uiGo('home', null, { replace: true }); }, DEP_HOME_AFTER_MS);
}
function setDepositStatusFailed(msg){ PAYST.state = 'failed'; PAYST.msg = msg || ''; payPaint(); }
function setDepositStatusUnknown(){ PAYST.state = 'unknown'; payPaint(); }
function setDepButtons(){}
window.verifyDepositNow = async function(){
  const btn = document.getElementById('depVerifyBtn');
  if (!_depActiveDepositId || _depPollDone || !btn || btn.disabled) return;
  btn.disabled = true; const l = btn.textContent; btn.textContent = 'Checking…';
  const settled = await applyDepositStatusResult(await depositStatusCheck(_depActiveDepositId));
  if (settled) return;
  notify('Not confirmed yet. Approve the payment prompt on your phone, then tap Verify again.', null, 'info');
  setTimeout(() => { const b = document.getElementById('depVerifyBtn'); if (b && !_depPollDone) { b.disabled = false; b.textContent = l; } }, DEP_VERIFY_COOLDOWN_MS);
};
function payViewHtml(){
  const ph = PAYST.phone ? (cleanPhone(PAYST.phone) || (dialPlus() + String(PAYST.phone).replace(/\D/g, ''))) : '';
  if (PAYST.state === 'success') return '<section class="card lg big-hero" style="margin-top:6px"><span class="tile-ic t-green" style="width:64px;height:64px;border-radius:20px">' + uiIc('check', 'ic-28') + '</span><h2>Deposit received</h2><p>' + uiMoney(PAYST.amount) + ' has been added to your wallet.</p><div class="receipt" style="padding:12px 0 0"><div class="big green">+' + uiMoney(PAYST.amount) + '</div></div></section>';
  if (PAYST.state === 'failed') return '<section class="card lg big-hero" style="margin-top:6px"><span class="tile-ic t-red" style="width:64px;height:64px;border-radius:20px">' + uiIc('x', 'ic-28') + '</span><h2>Payment not completed</h2><p>' + esc(PAYST.msg || 'This recharge did not go through. It may have been cancelled, timed out or had insufficient funds. Your balance has not changed.') + '</p></section>';
  if (PAYST.state === 'unknown') return '<section class="card lg big-hero" style="margin-top:6px"><span class="tile-ic t-gold" style="width:64px;height:64px;border-radius:20px">' + uiIc('clock', 'ic-28') + '</span><h2>Still waiting for the provider</h2><p>The payment has not been confirmed yet, and nothing is lost. If it goes through, your balance updates on its own, or check Transactions later.</p></section>';
  return '<section class="card lg big-hero" style="margin-top:6px"><div style="position:relative;width:104px;height:104px;display:grid;place-items:center"><span style="position:absolute;inset:0;border-radius:50%;border:2px solid rgba(219,165,61,.45);animation:pulse 1.6s infinite"></span><span style="position:absolute;inset:12px;border-radius:50%;border:2px solid rgba(219,165,61,.7);animation:pulse 1.6s .3s infinite"></span><span class="tile-ic t-gold" style="width:52px;height:52px;border-radius:16px">' + uiIc('smartphone', 'ic-24') + '</span></div>' +
    '<h2>Approve on your phone</h2><p>We sent a payment request to <b data-no-i18n>' + esc(ph) + '</b>.<br>Enter your PIN to complete the deposit.</p><div class="receipt" style="padding:12px 0 0"><div class="big">' + uiMoney(PAYST.amount) + '</div></div></section>' +
    '<section class="card pad" style="margin-top:13px"><div class="stack" style="display:grid;gap:12px"><div class="step"><span class="n">1</span><div><b>Check your phone</b><small>A mobile money prompt should appear in a few seconds.</small></div></div><div class="step"><span class="n">2</span><div><b>Enter your PIN</b><small>Only enter it on the official prompt.</small></div></div><div class="step"><span class="n">3</span><div><b>Wait for confirmation</b><small>Your balance updates automatically.</small></div></div></div></section>' +
    '<div class="flex items-c gap8 mt16" style="justify-content:center;color:var(--muted);font-size:11px"><span class="spinner" style="width:16px;height:16px;border-width:2px"></span>Checking payment status...</div>';
}
function payCtaHtml(){
  if (PAYST.state === 'pending') return '<div style="display:grid;grid-template-columns:1fr 1.4fr;gap:10px"><button class="btn btn-cream btn-lg" onclick="payLeave()">Cancel</button><button class="btn btn-red btn-lg" id="depVerifyBtn" onclick="verifyDepositNow()">I have paid</button></div>';
  if (PAYST.state === 'unknown') return '<div style="display:grid;grid-template-columns:1fr 1.4fr;gap:10px"><button class="btn btn-cream btn-lg" onclick="payLeave()">Close</button><button class="btn btn-red btn-lg" id="depVerifyBtn" onclick="verifyDepositNow()">Verify</button></div>';
  if (PAYST.state === 'success') return '<button class="btn btn-red btn-lg btn-block" onclick="uiGo(\'home\',null,{replace:true})">Back to Home</button>';
  return '<div style="display:grid;grid-template-columns:1fr 1.4fr;gap:10px"><button class="btn btn-cream btn-lg" onclick="payLeave()">Close</button><button class="btn btn-red btn-lg" onclick="uiGo(\'deposit\',null,{replace:true})">Try again</button></div>';
}
function payPaint(){
  if (UI.cur !== 'depositpay') return;
  const v = document.getElementById('payView'), c = document.getElementById('payCta'); if (!v) return;
  v.innerHTML = payViewHtml(); if (c) c.innerHTML = payCtaHtml(); applyLanguage && applyLanguage();
}
window.payLeave = function(){ _depPollDone = true; _depActiveDepositId = null; uiBack(); };
uiDefine('depositpay', {
  title: 'Confirm payment', static: true,
  render(){ return { head: uiInnerHead('Confirm payment', ''), style: 'padding-bottom:110px', body: '<div id="payView">' + payViewHtml() + '</div>', cta: '<div id="payCta">' + payCtaHtml() + '</div>' }; },
});

// ── WITHDRAW ──
var WD = { sel: null, amount: 0 };
// the account withdrawals go to: the one the member tapped (remembered on this phone), else the first saved
function wdWallet(){ const l = STATE.bankAccounts || []; if (!WD.sel) { try { WD.sel = localStorage.getItem('choco_payout_acct') || null; } catch (_) {} } if (WD.sel) { const h = l.find(a => a.id === WD.sel); if (h) return h; } return l[0] || null; }
function wdSelect(id){ WD.sel = id || null; try { id ? localStorage.setItem('choco_payout_acct', id) : localStorage.removeItem('choco_payout_acct'); } catch (_) {} }
function payoutBankList(){ const b = uiSet().payoutBanks; return Array.isArray(b) ? b : []; }
function uiNetIcon(n){ return isMobileMoneyNetwork(n) ? 'smartphone' : 'bank'; }
function wdLimits(s){
  const t = feeTable(s), min = Number(s.minWithdraw) || 0, vip = STATE.account && STATE.account.vip, max = Number(s.maxWithdraw) > 0 ? Number(s.maxWithdraw) + (Number(vip && vip.extraWithdrawLimit) || 0) : 0, top = t ? t[t.length - 1].max : 0;
  return { lo: t ? Math.max(min, t[0].min) : min, hi: max > 0 && top > 0 ? Math.min(max, top) : max || top };
}
function wdPresets(){ const s = uiSet(), l = wdLimits(s); return uiAmountLadder(l.lo, l.hi, s.withdrawMultiple, 9); }
// A country with a fee table charges the row an amount falls in; one without charges its percentage.
function wdFeeInfo(s, amount){
  const t = feeTable(s);
  if (t) { const r = amount > 0 ? t.find(x => amount >= x.min && amount <= x.max) : null; return { table: t, ok: amount <= 0 || !!r, fee: r ? r.fee : 0 }; }
  const pct = withdrawalFeePct(s); return { table: null, pct, ok: true, fee: Math.round(amount * pct / 100) };
}
function wdReceiveHtml(amount){
  const s = uiSet(), f = wdFeeInfo(s, amount), net = Math.max(0, amount - f.fee);
  const kv = (l, v) => uiKv(l, v), fee = (f.fee > 0 ? '-' : '') + uiMoney(f.fee);
  if (!f.ok) return kv('Withdrawal amount', uiMoney(amount)) + kv('Service fee', '—') + '<div class="kv" style="font-weight:800;font-size:13px"><span style="color:var(--ink)">You receive</span><b class="green" style="font-size:15px">—</b></div>';
  return kv('Withdrawal amount', uiMoney(amount)) + (f.table ? kv('Service fee', fee) : kv('Service fee (' + f.pct + '%)', fee)) + '<div class="kv" style="font-weight:800;font-size:13px"><span style="color:var(--ink)">You receive</span><b class="green" style="font-size:15px">' + uiMoney(net) + '</b></div>';
}
// the fee rates, in a sheet (only a country with a fee table has them)
window.wdRates = function(){
  const s = uiSet(), t = feeTable(s); if (!t) return;
  const amt = WD.amount || 0, f = wdFeeInfo(s, amt), hit = amt > 0 && f.ok ? t.findIndex(x => amt >= x.min && amt <= x.max) : -1;
  const sum = hit < 0 ? '' : '<div class="fr-sum on-dark"><div><small>You withdraw</small><b data-no-i18n>' + uiNum(amt) + '</b></div><div><small>Fee</small><b class="f" data-no-i18n>' + uiNum(f.fee) + '</b></div><div><small>You receive</small><b class="g" data-no-i18n>' + uiNum(amt - f.fee) + '</b></div></div>';
  const el = uiSheet('<h3>Fee rates</h3><p class="sub">The fee depends on the amount you withdraw.</p>' + sum + '<div class="fee-rates"><div class="fr-h"><span>Withdrawal amount</span><span>Fee <i data-no-i18n>(' + esc(cur()) + ')</i></span></div><div class="fr-b">' +
    t.map((x, i) => '<div class="fr-r' + (i === hit ? ' on' : '') + '"><span data-no-i18n>' + uiNum(x.min) + '<em>–</em>' + uiNum(x.max) + '</span><b data-no-i18n>' + uiNum(x.fee) + '</b></div>').join('') + '</div></div><button class="btn btn-red btn-lg btn-block" type="button" onclick="uiCloseSheets()">OK</button>', { id: 'feeRates', cls: 'fee-sheet' });
  const on = el && el.querySelector('.fr-r.on'), b = el && el.querySelector('.fr-b'); if (on && b) b.scrollTop = Math.max(0, on.offsetTop - b.clientHeight / 2);
};
function wdWalletCard(w){
  if (!w) return '<div class="card empty" style="padding:18px"><h3 style="font-size:13px">No payout account yet</h3><p style="font-size:11.5px">Add the account where we send your money.</p><button class="btn btn-red btn-sm" onclick="uiGo(\'bank\')">Add account</button></div>';
  const net = String(w.network || 'Mobile Money');
  return '<div class="radio-card on"><span class="logo" style="background:' + uiNetColor(net) + '">' + uiIc(uiNetIcon(net)) + '</span><div class="grow"><div class="t" data-no-i18n>' + esc(net) + '</div><div class="s" data-no-i18n>' + esc(maskedWalletLine(w)) + '</div></div><span class="rd"></span></div>';
}
function maskedWalletLine(w){ const d = walletDestDisplay(w); const tail = d.length > 6 ? d.slice(0, 2) + ' ' + '*'.repeat(Math.max(2, d.length - 6)) + ' ' + d.slice(-4) : d; return tail + (w.holder ? ' · ' + w.holder : ''); }
uiDefine('withdraw', {
  title: 'Withdraw',
  async load(){ await Promise.all([loadSettings(10000), loadAccount(0), loadBanks(0), loadPinInfo(0)]); },
  render(){
    const s = uiSet(), min = Number(s.minWithdraw) || 0, mult = Math.max(0, Math.floor(Number(s.withdrawMultiple) || 0)), presets = wdPresets(), w = wdWallet();
    const win = withdrawWindow(s), right = '<a class="icon-btn cream" href="#" onclick="uiGo(\'transactions\');return false;" aria-label="History">' + ic3Glyph('h-history', 'h3 hh') + '</a>';
    const { lo, hi } = wdLimits(s);
    const hint = 'Minimum ' + uiMoney(lo) + (mult ? ' · multiples of ' + uiMoney(mult) : '') + (hi > 0 ? ' · maximum ' + uiMoney(hi) : '');
    return { head: uiInnerHead('Withdraw', right), style: 'padding-bottom:110px',
      body: uiBalCard('Available to withdraw') + '<div class="sec-title"><h2>Amount</h2></div><label class="amount-input"><span>' + esc(cur()) + '</span><input id="witAmount" inputmode="numeric" autocomplete="off" value="' + (WD.amount ? Number(WD.amount).toLocaleString('en-US') : '') + '" placeholder="' + uiNum(lo) + '" aria-label="Amount" oninput="uiFmtInput(this);wdSync()"></label>' + uiQuick(presets, 'witAmount', WD.amount) +
        '<p class="help-txt">' + hint + '</p>' +
        '<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:4px">' + uiIc('percent', 'ic-16') + 'Fee preview' + (feeTable(s) ? '<a href="#" class="fee-link" onclick="wdRates();return false;">' + uiIc('list', 'ic-14') + 'Fee rates</a>' : '') + '</div><div id="wdFee">' + wdReceiveHtml(WD.amount) + '</div></section>' +
        '<div class="sec-title"><h2>Payout account</h2><a href="#" onclick="uiGo(\'bank\');return false;">' + (w ? 'Change' : 'Add') + uiIc('chevron-right', 'ic-14') + '</a></div>' + wdWalletCard(w) +
        '<div class="banner-note mt16">' + uiIc('clock') + '<span>' + (win.enabled ? 'Withdraw time: ' + esc(win.from) + ' to ' + esc(win.to) + '.' : 'Withdrawals can be requested at any time of day.') + '</span></div><div class="banner-note mt12">' + uiIc('info') + '<span>One cash-out at a time — once it is paid you can request the next.' + (Number(s.maxWithdrawalsPerDay) > 0 ? ' Up to ' + Number(s.maxWithdrawalsPerDay) + ' per day.' : '') + '</span></div>',
      cta: '<button class="btn btn-red btn-lg btn-block" id="witSubmitBtn" onclick="wdStart()">Withdraw <span id="wdCtaAmt">' + (WD.amount ? uiMoney(WD.amount) : '') + '</span></button>' };
  },
  mount(){ const i = document.getElementById('witAmount'); if (i) i.addEventListener('input', () => wdSync()); },
});
window.wdSync = function(){
  const i = document.getElementById('witAmount'); WD.amount = parseMoneyInput(i && i.value) || 0;
  const f = document.getElementById('wdFee'); if (f) f.innerHTML = wdReceiveHtml(WD.amount);
  const c = document.getElementById('wdCtaAmt'); if (c) c.textContent = WD.amount ? uiMoney(WD.amount) : '';
};
function wdValidate(){
  const s = uiSet(), amount = parseMoneyInput((document.getElementById('witAmount') || {}).value), w = wdWallet();
  if (!amount || amount <= 0) { notify('Enter a valid amount.', null, 'err'); return null; }
  const mult = Math.max(0, Math.floor(Number(s.withdrawMultiple) || 0));
  if (mult > 0 && amount % mult !== 0) { const low = Math.floor(amount / mult) * mult, high = low + mult; notify('Withdraw must be a multiple of ' + uiMoney(mult) + '. Try ' + uiMoney(low || high) + ' or ' + uiMoney(high) + '.', null, 'err'); return null; }
  if (amount < (Number(s.minWithdraw) || 0)) { notify('Minimum withdrawal is ' + uiMoney(s.minWithdraw), null, 'err'); return null; }
  const fi = wdFeeInfo(s, amount); if (!fi.ok) { const t = fi.table; if (amount < t[0].min) notify('Minimum withdrawal is ' + uiMoney(t[0].min), null, 'err'); else notify('The most you can withdraw at once is ' + uiMoney(t[t.length - 1].max), null, 'err'); return null; }
  if (STATE.account && amount > (Number(STATE.account.walletBalance) || 0)) { notify('Your balance is not enough for this withdrawal.', null, 'err'); return null; }   // said before the PIN is asked, not after
  if (!w) { notify('Please add a payout account before withdrawing.', null, 'err'); return null; }
  const win = withdrawWindow(s); if (win.enabled && !win.open) { notify('Withdraw is open from ' + win.from + ' to ' + win.to + '. Please come back then.', null, 'err'); return null; }
  return { amount, w };
}
window.wdStart = function(){
  if (_withdrawSubmitting) return;
  const v = wdValidate(); if (!v) return;
  if (uiSet().withdrawalPinRequired || (STATE.pinInfo && STATE.pinInfo.set)) {   // a PIN the member has set is always asked for
    if (STATE.pinInfo && !STATE.pinInfo.set) { notify('Set your withdrawal PIN first.', null, 'info'); uiGo('pinset'); return; }
    return wdPinSheet(v);
  }
  wdSubmit(v, '');
};
var PINST = { val: '', v: null };
function pinCellsHtml(n){ const len = 4; let h = ''; for (let i = 0; i < len; i++) h += '<i class="' + (i < n ? 'f' : (i === n ? 'cur' : '')) + '"></i>'; return h; }
function pinKeypad(){ return '<div class="keypad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => '<button type="button" data-key="' + k + '" onclick="pinKey(\'' + k + '\')">' + k + '</button>').join('') + '<button type="button" class="nb" onclick="pinForgot()" style="font-size:10px;font-weight:700;color:var(--red-500)">Forgot PIN?</button><button type="button" data-key="0" onclick="pinKey(\'0\')">0</button><button type="button" class="nb" aria-label="Delete" onclick="pinKey(\'del\')">' + uiIc('backspace') + '</button></div>'; }
function wdPinSheet(v){
  PINST = { val: '', v };
  uiSheet('<h3>Enter withdrawal PIN</h3><p class="sub">Confirm ' + uiMoney(v.amount) + ' to <span data-no-i18n>' + esc(v.w.network) + ' ' + esc(maskedWalletLine(v.w).split(' · ')[0]) + '</span></p><div class="pin mt16" id="pinCells" data-pin>' + pinCellsHtml(0) + '</div>' + pinKeypad(), { id: 'pinSheet' });
}
window.pinKey = function(k){
  if (PINST.busy) return;
  if (k === 'del') PINST.val = PINST.val.slice(0, -1); else if (PINST.val.length < 4) PINST.val += k;
  const c = document.getElementById('pinCells'); if (c) c.innerHTML = pinCellsHtml(PINST.val.length);
  if (PINST.val.length === 4) pinGo();
};
window.pinForgot = function(){
  uiCloseSheets(true);
  setTimeout(function(){
    uiSheet('<h3>Forgot your PIN?</h3><p class="sub">Our team can reset it once they have checked it is really you. Open Help, contact customer service, and your PIN will be cleared so you can set a new one.</p><div class="mt16"><button class="btn btn-red btn-lg btn-block" type="button" onclick="uiCloseSheets(true);uiGo(\'help\')">Contact customer service</button><button class="btn btn-lg btn-block mt12" type="button" onclick="uiCloseSheets()">Cancel</button></div>');
  }, 260);
};
window.pinGo = async function(){
  if (PINST.busy || PINST.val.length < 4) return; PINST.busy = true;
  const ok = await wdSubmit(PINST.v, PINST.val);
  PINST.busy = false;
  if (!ok) { PINST.val = ''; const c = document.getElementById('pinCells'); if (c) { c.innerHTML = pinCellsHtml(0); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); } }
};
async function wdSubmit(v, pin){
  if (_withdrawSubmitting) return false;
  const btn = document.getElementById('witSubmitBtn'); _withdrawSubmitting = true; let label = ''; if (btn) { btn.disabled = true; label = btn.innerHTML; btn.textContent = 'Submitting…'; }
  let r; const body = { amount: v.amount, network: v.w.network, phone: v.w.phone }; if (pin) body.pin = pin;
  try { r = await post('/withdraw/request', body); } finally { _withdrawSubmitting = false; if (btn) { btn.disabled = false; btn.innerHTML = label; } }
  if (r.stale) return false;
  if (r.status !== 'success') {
    if (r.code === 'PIN_NOT_SET') { uiCloseSheets(true); notify(r.message || 'Set your withdrawal PIN first.', null, 'info'); uiGo('pinset'); return true; }
    if (r.code === 'PIN_REQUIRED' && !pin) { STATE.pinInfo = Object.assign(STATE.pinInfo || {}, { set: true }); wdPinSheet(v); return false; }
    notify(r.message || 'Could not request withdrawal.', null, 'err');
    return !pin ? false : (r.code === 'WRONG_PIN' || r.code === 'PIN_REQUIRED' || r.code === 'LOCKED' ? false : (uiCloseSheets(), false));
  }
  if (STATE.account) STATE.account.walletBalance = Math.max(0, (Number(STATE.account.walletBalance) || 0) - v.amount);
  const fi = wdFeeInfo(uiSet(), v.amount), net = Number.isFinite(Number(r.net)) && r.net !== null ? Number(r.net) : v.amount - fi.fee;
  const here = UI.cur === 'withdraw'; WD.amount = 0; DATA.at = {};
  notify(fi.table ? 'Withdraw of ' + uiMoney(v.amount) + ' is processing. You will receive ' + uiMoney(net) + ' after the ' + uiMoney(v.amount - net) + ' fee.' : 'Withdraw of ' + uiMoney(v.amount) + ' is processing. You will receive ' + uiMoney(net) + ' after the ' + fi.pct + '% charge.', null, 'ok');
  // a late answer must not pull the member away from whatever page they moved on to meanwhile
  if (here) { uiCloseSheets(); uiGo('transactions', null, { fast: true }); }
  return true;
}
var _withdrawSubmitting = false;

// ── TRANSACTIONS ──
var TXF = { filter: 'all' };
// three colours with a meaning: green = money put in, red = money paid out, gold = earned
var TX_KIND = {
  deposit: ['t-green', 'arrow-down', 'dep'], withdraw: ['t-red', 'arrow-up', 'wd'], investment: ['t-red', 'bag', ''], cashback: ['t-gold', 'trending-up', 'earn'], commission: ['t-gold', 'users', 'rew'], team_reward: ['t-gold', 'users', 'rew'],
  checkin: ['t-green', 'calendar-check', 'rew'], welcome_bonus: ['t-gold', 'gift', 'rew'], promocode: ['t-gold', 'gift', 'rew'], turntable: ['t-gold', 'gift', 'rew'], wheel: ['t-gold', 'ticket', 'rew'], salary: ['t-gold', 'coin', 'rew'],
  points_exchange: ['t-gold', 'swap', 'rew'], points_redeem: ['t-gold', 'gift', 'rew'], purchase_cashback: ['t-gold', 'coin', 'earn'], invite_bonus: ['t-gold', 'user-plus', 'rew'], admin_credit: ['t-green', 'plus', ''], admin_debit: ['t-red', 'minus', ''],
  mission_salary: ['t-gold', 'coin', 'rew'], mission_deposit_reward: ['t-gold', 'coin', 'rew'],
};
function txKind(t){ return TX_KIND[t.type] || ['t-gold', 'coin', '']; }
function txAmount(t){ let a = recordsRowAmount(t); if ((t.type === 'withdraw' || t.type === 'investment' || t.type === 'admin_debit') && a > 0) a = -a; return a; }
// the amount is already shown at the end of the row, so it is not repeated in brackets
function txTitle(t){ return cleanDesc(t.description).replace(/\s*\((?:UGX|FCFA|XOF)\s?[\d.,\s]+\)\s*$/, '') || String(t.type || '').replace(/_/g, ' '); }
function txStatus(t){ return t.status === 'pending' ? '<span class="status wait" style="font-size:9.5px">Pending</span>' : t.status === 'failed' ? '<span class="status bad" style="font-size:9.5px">Failed</span>' : ''; }
function txRow(t){
  const k = txKind(t), a = txAmount(t);
  return '<a class="row" data-item="all ' + k[2] + '" href="#" onclick="uiGo(\'transaction\',{id:' + uiEscAttr(JSON.stringify(String(t.id))) + '});return false;"><span class="tile-ic ' + k[0] + ' sm">' + uiIc(k[1]) + '</span><div class="grow"><div class="t">' + esc(txTitle(t)) + '</div><div class="s">' + (t.createdAt ? uiTimeShort(t.createdAt) : esc(String(t.time || '').slice(0, 5))) + '</div></div><div style="text-align:right;flex:none"><div class="amt ' + (a >= 0 ? 'pos' : 'neg') + '">' + (a >= 0 ? '+' : '-') + uiMoney(Math.abs(a)) + '</div>' + txStatus(t) + '</div></a>';
}
function txDay(t){ return uiDateShort(t.createdAt) || String(t.date || ''); }   // the date is the heading, the time is on the row
function txListHtml(){
  const all = (STATE.transactions || []).filter(t => TXF.filter === 'all' || txKind(t)[2] === TXF.filter);
  if (!all.length) return uiEmpty('empty-box', 'No transactions yet', 'Your deposits, orders and rewards will show up here.', '');
  const today = uiDateShort(uiNow()), days = []; all.forEach(t => { const d = txDay(t), g = days.find(x => x.d === d); if (g) g.rows.push(t); else days.push({ d, rows: [t] }); });
  return days.map((g, i) => { const inn = g.d === today ? g.rows.reduce((s, t) => s + (t.status === 'failed' ? 0 : Math.max(0, txAmount(t))), 0) : 0;
    return '<div class="sec-title"' + (i === 0 ? ' style="margin-top:6px"' : '') + '><h2 data-no-i18n>' + esc(g.d) + '</h2>' + (inn ? '<span class="muted" style="font-size:10.5px">In ' + uiMoney(inn) + '</span>' : '') + '</div><div class="list">' + g.rows.map(txRow).join('') + '</div>'; }).join('') +
    (STATE.transactionsTruncated ? '' : '<p class="center help-txt" style="margin-top:14px">You have reached the end</p>');
}
window.txFilter = function(f){ TXF.filter = f; document.querySelectorAll('#txChips .chip').forEach(c => c.classList.toggle('on', c.getAttribute('data-filter') === f)); const b = document.getElementById('txList'); if (b) { b.innerHTML = txListHtml(); applyLanguage && applyLanguage(); } };
uiDefine('transactions', {
  title: 'Transactions',
  async load(){ await loadTransactions(0); },
  render(){
    const chip = (k, t) => '<button class="chip' + (TXF.filter === k ? ' on' : '') + '" data-filter="' + k + '" onclick="txFilter(\'' + k + '\')">' + t + '</button>';
    if (!STATE.transactions) return { head: uiInnerHead('Transactions', ''), body: uiLoadError() };
    return { head: uiInnerHead('Transactions', ''), body: '<div class="chips" id="txChips" style="margin-top:2px">' + chip('all', 'All') + chip('dep', 'Deposits') + chip('wd', 'Withdrawals') + chip('earn', 'Earnings') + chip('rew', 'Rewards') + '</div><div id="txList">' + txListHtml() + '</div>' };
  },
  async live(){ const b = JSON.stringify(STATE.transactions); await loadTransactions(0); return b !== JSON.stringify(STATE.transactions) || undefined; },
});
uiDefine('transaction', {
  title: 'Transaction details',
  async load(){ if (!STATE.transactions) await loadTransactions(0); },
  render(p){
    const t = (STATE.transactions || []).find(x => String(x.id) === String(p.id));
    if (!t) return { head: uiInnerHead('Transaction details', ''), body: uiLoadError('uiBack()') };
    const k = txKind(t), a = txAmount(t), ref = t.statementId || t.id;
    const st = t.status === 'pending' ? '<span class="pill pill-gold" style="height:22px;font-size:10.5px">Pending</span>' : t.status === 'failed' ? '<span class="pill pill-red" style="height:22px;font-size:10.5px">Failed</span>' : '<span class="pill pill-green" style="height:22px;font-size:10.5px">Successful</span>';
    return { head: uiInnerHead('Transaction details', '<button class="icon-btn cream" data-copy="' + uiEscAttr(ref) + '" data-msg="Reference copied" aria-label="Copy reference">' + uiIc('copy') + '</button>'),
      body: '<section class="card lg receipt" style="margin-top:6px"><span class="ico" style="background:var(--g-tile-' + k[0].replace('t-', '') + ')">' + uiIc(k[1]) + '</span><div class="center muted" style="font-size:11px">' + esc(txTitle(t)) + '</div><div class="big ' + (a >= 0 ? 'green' : '') + '" style="margin-top:4px">' + (a >= 0 ? '+' : '-') + uiMoney(Math.abs(a)) + '</div><div class="center" style="margin-top:8px">' + st + '</div>' +
        '<div style="margin-top:16px;padding-bottom:6px">' + uiKv('Type', esc(String(t.type || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()))) + uiKv('Date', uiDateTime(t.createdAt || (t.date + ' ' + t.time))) + (t.description ? uiKv('Details', esc(txTitle(t))) : '') + uiKv('Reference', '<span data-no-i18n>' + esc(ref) + '</span>') + (t.balanceAfter != null ? uiKv('Balance after', uiMoney(t.balanceAfter)) : '') + '</div></section>' +
        '<a class="btn btn-cream btn-block mt16" href="#" onclick="uiGo(\'help\');return false;">' + uiIc('headset') + 'Need help with this transaction?</a>' };
  },
});

// ── PAYOUT ACCOUNT ──
var BANK = { net: null, bank: '' };   // net: a wallet name, or 'bank' once Bank account is chosen; bank: the bank picked from the list
uiDefine('bank', {
  title: 'Payout account',
  async load(){ await Promise.all([loadSettings(10000), loadBanks(0), loadAccount(5000)]); },
  reset(){ BANK.net = null; BANK.bank = ''; },
  render(){
    const list = STATE.bankAccounts || [], provs = payoutProviders(), banks = payoutBankList(), a = STATE.account || {}, sel = wdWallet();
    if (BANK.net === 'bank' && !banks.length) BANK.net = null;
    const net = BANK.net || provs[0], isBank = net === 'bank', wave = net === 'Wave';
    const saved = list.map(w => '<div class="radio-card ' + (w === sel ? 'on' : '') + '" data-acct="' + uiEscAttr(w.id) + '" style="margin-bottom:9px" onclick="bankUse(this)"><span class="logo" style="background:' + uiNetColor(w.network) + '">' + uiIc(uiNetIcon(w.network)) + '</span><div class="grow"><div class="t" data-no-i18n>' + esc(w.network) + (w === sel ? ' <span class="pill pill-green" style="margin-left:4px">' + (LANG === 'fr' ? 'Par défaut' : 'Default') + '</span>' : '') + '</div><div class="s" data-no-i18n>' + esc(maskedWalletLine(w)) + '</div></div><button class="icon-btn" aria-label="Delete" style="width:30px;height:30px;color:var(--muted)" onclick="event.stopPropagation();deleteWallet(' + uiEscAttr(JSON.stringify(w.id)) + ')">' + uiIc('trash') + '</button></div>').join('');
    const opts = provs.concat(banks.length ? ['bank'] : []);
    const nets = opts.length > 1 ? '<div class="label">' + (banks.length ? 'Send my money to' : 'Network') + '</div><div data-radio style="display:grid;gap:8px">' + opts.map(n => '<div class="radio-card ' + (n === net ? 'on' : '') + '" style="padding:9px 12px" onclick="bankNet(' + uiEscAttr(JSON.stringify(n)) + ')"><span class="logo" style="background:' + uiNetColor(n) + ';width:32px;height:32px;border-radius:9px">' + uiIc(uiNetIcon(n), 'ic-16') + '</span><div class="grow">' + (n === 'bank' ? '<div class="t">Bank account</div><div class="s">' + banks.length + ' banks in Uganda</div>' : '<div class="t" data-no-i18n>' + esc(n) + '</div>') + '</div><span class="rd"></span></div>').join('') + '</div>' : '';
    return { head: uiInnerHead('Payout account', ''), style: 'padding-bottom:110px',
      body: (list.length ? '<div class="sec-title" style="margin-top:6px"><h2>Saved account</h2></div>' + saved : '') + '<div class="sec-title"><h2>' + (list.length ? 'Add another account' : 'Add your account') + '</h2></div>' +
        '<section class="card lg pad">' + nets + (isBank ? '<div class="field"><label>Bank</label><button class="input bank-pick" id="bankPick" type="button" onclick="bankSheet()">' + uiIc('bank') + '<span class="bp-t' + (BANK.bank ? '' : ' ph') + '"' + (BANK.bank ? ' data-no-i18n' : '') + '>' + (BANK.bank ? esc(BANK.bank) : 'Choose your bank') + '</span>' + uiIc('chevron-right', 'ic-16') + '</button></div><div class="field"><label>Account number</label><div class="input">' + uiIc('card-id') + '<input id="walAcct" type="text" inputmode="numeric" autocomplete="off" maxlength="40" placeholder="Bank account number" oninput="handleWalDestInput(this)"></div></div>' : '<div class="field"><label>' + (wave ? 'Phone number' : 'Mobile money number') + '</label><div class="input"><span class="cc-btn" style="border:0;padding:0">' + flagSvg(REGION.key) + '<span data-no-i18n>' + esc(dialPlus()) + '</span></span><input id="walPhone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="' + esc(phoneHintBody()) + '" oninput="handleWalDestInput(this)"></div></div>' + (wave && opts.length === 1 ? '<div class="field"><label>Wave mobile network</label><div class="input"><span class="logo" style="background:' + uiNetColor('Wave') + ';width:30px;height:30px;border-radius:9px;color:#fff;display:grid;place-items:center;flex:none">' + uiIc(uiNetIcon('Wave'), 'ic-16') + '</span><span class="grow" style="font-weight:700" data-no-i18n>Wave</span>' + uiIc('check', 'ic-16') + '</div></div>' : '')) +
        '<div class="field"><label>' + (wave ? "Wave account owner's name" : 'Account name') + '</label><div class="input">' + uiIc('user') + '<input id="walHolder" type="text" autocomplete="name" value="' + esc(a.name || '') + '"></div><p class="help-txt">' + (isBank ? 'Must match the name on your bank account.' : wave ? 'Must match the name registered on your Wave account.' : 'Must match the name registered with your mobile money.') + '</p></div></section>',
      cta: '<button class="btn btn-red btn-lg btn-block" id="walSaveBtn" onclick="submitWalletPage()">Save account</button>' };
  },
});
window.submitWalletPage = async function(){
  const btn = document.getElementById('walSaveBtn'); if (!btn || btn.disabled) return;
  const provs = payoutProviders(), isBank = BANK.net === 'bank', network = isBank ? BANK.bank : BANK.net || provs[0], phone = (document.getElementById(isBank ? 'walAcct' : 'walPhone') || {}).value || '', holder = ((document.getElementById('walHolder') || {}).value || '').trim();
  if (isBank && !network) { notify('Choose your bank.', null, 'err'); return bankSheet(); }
  if (isBank ? !/^[A-Za-z0-9]{6,34}$/.test(phone) : String(phone).replace(/\D/g, '').length < 9) return notify(isBank ? 'Enter a valid bank account number.' : 'Enter a valid wallet account number.', null, 'err');
  if (!holder) return notify('Enter the account holder name.', null, 'err');
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Saving…';
  const r = await post('/bank/save', { holder, network, phone });
  btn.disabled = false; btn.textContent = label;
  if (r.status !== 'success') return notify(r.message || 'Could not save your account.', null, 'err');
  if (r.id) wdSelect(r.id);   // the account just added is the one to withdraw to
  DATA.at.banks = 0; await loadBanks(0); notify('Payout account saved', null, 'ok'); uiBack();
};
window.bankNet = function(n){ if (BANK.net === n) return; BANK.net = n; uiRepaint(true); };
window.bankUse = function(el){ wdSelect(el.getAttribute('data-acct')); uiRepaint(true); };
// the banks BankPay can pay, with a search box
function bankRows(q){
  const k = String(q || '').trim().toLowerCase(), l = payoutBankList().slice().sort((a, b) => a.localeCompare(b)).filter(n => !k || n.toLowerCase().includes(k));
  return l.length ? l.map(n => '<button type="button" class="bk-r' + (n === BANK.bank ? ' on' : '') + '" data-bank="' + uiEscAttr(n) + '" onclick="bankChoose(this)"><span class="bk-i">' + uiIc('bank', 'ic-16') + '</span><span class="bk-n" data-no-i18n>' + esc(n) + '</span>' + (n === BANK.bank ? uiIc('check', 'ic-16') : '') + '</button>').join('') : '<p class="help-txt center" style="padding:26px 0">No bank matches your search.</p>';
}
window.bankSheet = function(){
  uiSheet('<h3>Choose your bank</h3><div class="input mt12">' + uiIc('search') + '<input id="bankQ" type="text" autocomplete="off" placeholder="Search bank" aria-label="Search bank" oninput="bankFilter(this.value)"></div><div class="bk-list" id="bankList">' + bankRows('') + '</div>', { id: 'bankSheet', cls: 'bank-sheet' });
};
window.bankFilter = function(q){ const e = document.getElementById('bankList'); if (e) { e.innerHTML = bankRows(q); e.scrollTop = 0; applyLanguage && applyLanguage(); } };
window.bankChoose = function(el){ BANK.bank = el.getAttribute('data-bank') || ''; uiCloseSheets(); uiRepaint(true); };
window.deleteWallet = async function(id){
  if (!id) return;
  const ok = await uiDialog({ title: 'Delete account', text: 'Remove this payout account?', icon: 'trash', tone: 'red', ok: 'Delete', cancel: 'Cancel' }); if (!ok) return;
  const r = await post('/bank/delete', { id });
  if (r.status !== 'success') return notify(r.message || 'Could not remove the account.', null, 'err');
  STATE.bankAccounts = (STATE.bankAccounts || []).filter(x => x.id !== id); if (WD.sel === id) wdSelect(null); uiRepaint(true);
};
