
/* ---------- DEPOSIT (MTN / Airtel through the automatic gateway; the amount, number and provider go to the server sealed) ---------- */
/* the network follows the NUMBER (the gateway refuses a number on the wrong network). 73 is on both, so it keeps the member's choice. */
var MTN_PFX = ['77', '78', '76', '79', '86', '31', '39'], AIR_PFX = ['70', '75', '74', '20'];
function netOf(local) { var p = String(local || '').slice(0, 2); return MTN_PFX.indexOf(p) >= 0 ? 'MTN Mobile Money' : AIR_PFX.indexOf(p) >= 0 ? 'Airtel Money' : ''; }
function localPhone(raw) { var d = String(raw || '').replace(/\D/g, ''); if (d.indexOf('256') === 0) d = d.slice(3); return d.replace(/^0+/, ''); }
function amountOf(id) { return Number(String(($('#' + id) || {}).value || '').replace(/[^\d]/g, '')) || 0; }
function depChips() { var t = (window._td && _td.cfg && _td.cfg.tiers) || [], v = t.map(function (x) { return Number(x.stake) || 0; }).filter(Boolean); return (v.length ? v : [2500, 5000, 15000, 50000, 200000, 500000]).slice(0, 6); }
PAGES.deposit = {
  html: function () {
    var min = Number(setting('minDeposit', 2500)), me = localPhone((S.acct || {}).phone), net = S.sel.net || netOf(me) || 'MTN Mobile Money';
    var chips = depChips().map(function (v) { return '<button class="chip" data-a="chip" data-v="' + v + '">' + fmt(v) + '</button>'; }).join('');
    return '<div class="pg">' + hdr('Deposit', '<button class="rec" data-a="go" data-v="depositRec" aria-label="Records">' + ic('list') + '</button>') +
      '<div class="bal2"><span>Current balance</span><b>' + money(bal()) + '</b></div>' +
      '<div class="card2"><label>Amount</label><div class="in"><b>' + CUR + '</b><input id="dp_amt" type="tel" inputmode="numeric" maxlength="9" placeholder="Minimum ' + fmt(min) + '" autocomplete="off"></div><div class="chips">' + chips + '</div>' +
      '<label>Pay with</label><div class="nets"><button class="' + (net === 'MTN Mobile Money' ? 'on' : '') + '" data-a="net" data-v="MTN Mobile Money">MTN Mobile Money</button><button class="' + (net === 'Airtel Money' ? 'on' : '') + '" data-a="net" data-v="Airtel Money">Airtel Money</button></div>' +
      '<label>Mobile money number</label><div class="in"><b>+256</b><input id="dp_ph" type="tel" inputmode="numeric" maxlength="10" placeholder="7XXXXXXXX" autocomplete="off" value="' + esc(S.sel.dph != null ? S.sel.dph : me) + '"></div></div>' +
      '<button class="bigbtn" id="dp_go" data-a="dpGo">Pay</button>' +
      '<div class="note">A payment request is sent to your phone. Enter your mobile money PIN to approve it and your balance is credited at once.<br>Minimum deposit ' + money(min) + '.</div></div>';
  },
  after: function () { if (!(window._td && _td.cfg)) loadDuelConfig().then(function () { if (cur().name === 'deposit' && !busyInput()) draw(); }); var i = $('#dp_ph'); if (i) i.addEventListener('input', function () { var n = netOf(localPhone(i.value)); S.sel.dph = i.value; if (n && n !== S.sel.net) { S.sel.net = n; document.querySelectorAll('.nets button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === n); }); } }); }
};
var _clk = 0;
function pgB64u(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function pgUnB64u(t) { var s = atob(String(t).replace(/-/g, '+').replace(/_/g, '/')); var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
/* the payment details travel encrypted for this server only (a key made for each payment); the answer comes back encrypted too */
async function sealedPost(path, body, again) {
  var w = window, sub = w.crypto && w.crypto.subtle;
  if (!sub || w.isSecureContext === false) return post(path, body);
  var t0 = Date.now(), kr = await api('/pay/key'), t1 = Date.now(), k = kr.j;
  if (!kr.ok || !k.jwk) return { status: 'error', message: msgOf(kr, 'Could not start the payment. Please try again.') };
  if (typeof k.now === 'number') _clk = k.now - (t0 + t1) / 2;
  var enc = new TextEncoder();
  var server = await sub.importKey('jwk', k.jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  var mine = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  var aes = await sub.importKey('raw', await sub.digest('SHA-256', await sub.deriveBits({ name: 'ECDH', public: server }, mine.privateKey, 256)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  var epk = pgB64u(new Uint8Array(await sub.exportKey('raw', mine.publicKey)));
  var iv = w.crypto.getRandomValues(new Uint8Array(12)), nonce = pgB64u(w.crypto.getRandomValues(new Uint8Array(18)));
  var ct = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode(k.kid + '.' + epk) }, aes, enc.encode(JSON.stringify(Object.assign({ ts: Date.now() + _clk, nonce: nonce }, body)))));
  var r = await post(path, { sealed: { kid: k.kid, epk: epk, iv: pgB64u(iv), ct: pgB64u(ct) } });
  if (r && r.code === 'SEAL_KEY' && !again) return sealedPost(path, body, true);   // the server restarted and has a new key
  if (r && r.sealed) {
    try {
      var plain = await sub.decrypt({ name: 'AES-GCM', iv: pgUnB64u(r.sealed.iv), additionalData: enc.encode(k.kid + '.res') }, aes, pgUnB64u(r.sealed.ct));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (_) { return { status: 'error', message: 'Could not read the answer. Check Deposit Records before trying again.' }; }
  }
  return r;
}
var _dpBusy = false;
async function dpGo() {
  if (_dpBusy) return;
  var min = Number(setting('minDeposit', 2500)), amount = amountOf('dp_amt'), me = localPhone(($('#dp_ph') || {}).value), net = netOf(me) || S.sel.net || 'MTN Mobile Money';
  if (!amount) { toast('Please enter the deposit amount'); return; }
  if (amount < min) { toast('Minimum deposit is ' + money(min)); return; }
  if (me.length !== 9 || me.charAt(0) !== '7') { toast('Enter a valid mobile money number: 9 digits like 7XXXXXXXX, or 10 with the 0 in front'); return; }
  _dpBusy = true; busyBtn('#dp_go', true);
  var r; try { r = await sealedPost('/deposit/marzpay', { amount: amount, phone: '+256' + me, network: net }); } catch (_) { r = null; }
  _dpBusy = false; busyBtn('#dp_go', false);
  if (!r || r.status !== 'success' || !r.depositId) { toast((r && r.message) || 'Could not start the payment. Please try again.'); return; }
  S.pay = { id: r.depositId, ref: r.reference || '', amount: amount, phone: me, net: net, state: 'wait', token: ++_payTok };
  go('pay');
}
/* waiting for the answer: the page asks the server about the payment every second (a first look at 0.7 s) and turns into its result */
var _payTok = 0;
PAGES.pay = {
  html: function () {
    var p = S.pay || {}, st = p.state;
    var body = st === 'done' ? '<div class="pcirc ok">' + ic('check') + '</div><h3>Deposit received</h3><p>' + money(p.amount) + ' is in your wallet.</p><button class="bigbtn" data-a="payHome">Continue</button>'
      : st === 'failed' ? '<div class="pcirc no">' + ic('x') + '</div><h3>Payment not completed</h3><p>' + esc(p.msg || 'The payment was declined or timed out.') + '</p><button class="bigbtn" data-a="payBack">Try again</button><button class="ghostbtn" data-a="payHome">Close</button>'
      : '<div class="pcirc wait"><i></i></div><h3>Approve on your phone</h3><p>A payment request for <b>' + money(p.amount) + '</b> was sent to <b>+256 ' + esc(p.phone) + '</b> (' + esc(p.net) + '). Enter your PIN to approve.</p><div class="note">You can leave this page. Your balance is credited as soon as the payment is approved.</div><button class="ghostbtn" data-a="payHome">Close</button>';
    return '<div class="pg payp"><div class="payc">' + body + '</div></div>';
  },
  after: function (a, top) { if (top && S.pay && S.pay.state === 'wait') payPoll(S.pay.token); }
};
async function payPoll(tok) {
  var began = Date.now(), p = S.pay;
  await new Promise(function (r) { setTimeout(r, 700); });
  while (S.pay && S.pay.token === tok && Date.now() - began < 240000) {
    var t0 = Date.now(), r = await post('/deposit/marzpay/status', { depositId: p.id });
    if (!S.pay || S.pay.token !== tok) return;
    if (r && r.status === 'success' && r.state === 'matched') { S.pay.state = 'done'; loadAccount().then(function () { patchBal(); }); loadDr(); if (cur().name === 'pay') draw(); return; }
    if (r && r.status === 'success' && r.state === 'failed') { S.pay.state = 'failed'; S.pay.msg = r.message; if (cur().name === 'pay') draw(); return; }
    var spent = Date.now() - t0; if (spent < (Date.now() - began < 70000 ? 1000 : 4000)) await new Promise(function (r2) { setTimeout(r2, (Date.now() - began < 70000 ? 1000 : 4000) - spent); });
  }
}

/* ---------- WITHDRAW (to a saved mobile money number) ---------- */
function acctLabel(b) { return b.network + ' - ' + b.phone; }
var STD_FEES = [[1000, 2500, 400], [2501, 5000, 550], [5001, 15000, 800], [15001, 30000, 1050], [30001, 45000, 1400], [45001, 60000, 1800], [60001, 125000, 2600], [125001, 250000, 4500], [250001, 500000, 8500], [500001, 1000000, 15000], [1000001, 2000000, 19000], [2000001, 4000000, 23000], [4000001, 7000000, 28000]];
/* the withdrawal fee table (set by the owner; the server charges exactly these) */
function feeBands() { var b = setting('withdrawFeeBands', null); return Array.isArray(b) && b.length ? b.map(function (x) { return { min: +x.min, max: +x.max, fee: +x.fee }; }) : STD_FEES.map(function (x) { return { min: x[0], max: x[1], fee: x[2] }; }); }
function feeFor(v) { var b = feeBands(); for (var i = 0; i < b.length; i++) if (v >= b[i].min && v <= b[i].max) return b[i].fee; return null; }
function wdMin() { var b = feeBands(); return Math.max(Number(setting('minWithdraw', 1000)) || 0, b[0].min); }
var _bsT = 0;
PAGES.boosts = {
  html: function () {
    var c = (window._td && _td.cfg) || null, list = c ? (c.boosts || []) : null, a = S.acct || {}, b = a.boost, now = Date.now();
    var left = b && b.until ? b.until - (b.now + (now - (S.acctAt || now))) : 0, run = left > 0 ? b.level : 0, hrs = c ? c.boostHours : 24;
    if (list && !list.length && !run) return '<div class="pg">' + hdr('Boosts') + emptyArt('soon', 'Coming soon', 'Boosts are on their way.') + '</div>';   // boosts switched off: the big Coming soon sign
    var card = run ? '<div class="bs-run"><span>' + ic('bolt') + '</span><div><b>+' + run + ' boost is running</b><small id="bsLeft">' + tdLeft(left) + ' left</small></div></div>' : '<div class="bs-run off"><span>' + ic('bolt') + '</span><div><b>No boost running</b><small>Buy one below, then play.</small></div></div>';
    var rows = list === null ? '<div class="nomore">Loading...</div>' : list.length ? list.map(function (x) {
      var can = x.level > run;
      return '<div class="bs-row' + (x.level === run ? ' on' : '') + '"><div class="bs-n">+' + x.level + '</div><div class="bs-t"><b>+' + x.level + ' on every tap</b><small>' + hrs + ' hours</small></div><div class="bs-p"><b>' + money(x.price) + '</b><button data-a="boostBuy" data-v="' + x.level + '"' + (can ? '' : ' disabled') + '>' + (x.level === run ? 'Running' : can ? 'Buy' : 'Lower') + '</button></div></div>';
    }).join('') : '<div class="nomore">No boosts are on sale right now.</div>';
    return '<div class="pg">' + hdr('Boosts') + card + '<div class="note">A boost makes every tap in a duel count for more. Buy one, then play: for ' + hrs + ' hours from the moment you buy, each tap you make counts as the number on the boost (+2 means every tap counts 2). A higher boost can replace a running one.</div><div class="bs-list">' + rows + '</div><div class="pad"></div></div>';
  },
  after: function (a, top) {
    if (top || !(window._td && _td.cfg)) loadDuelConfig(true).then(function () { if (cur().name === 'boosts' && !busyInput()) draw(); });
    clearInterval(_bsT);
    _bsT = setInterval(function () {
      if (cur().name !== 'boosts') { clearInterval(_bsT); return; }
      var e = $('#bsLeft'), b = (S.acct || {}).boost; if (!e || !b) return;
      var l = b.until - (b.now + (Date.now() - (S.acctAt || Date.now()))); if (l <= 0) { draw(); return; } e.textContent = tdLeft(l) + ' left';
    }, 1000);
  }
};
PAGES.fees = {
  html: function () {
    var rows = feeBands().map(function (b) { return '<tr><td>' + fmt(b.min) + '</td><td>' + fmt(b.max) + '</td><td>' + fmt(b.fee) + '</td></tr>'; }).join('');
    return '<div class="pg">' + hdr('Withdrawal Fee Rates') + '<div class="ftab"><table><thead><tr><th>Min Amount<br><i>(UGX)</i></th><th>Max Amount<br><i>(UGX)</i></th><th>Transfer Fee<br><i>(UGX)</i></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="note">The fee is taken from the amount you withdraw: you receive the amount less the fee in the row your amount falls in.</div></div>';
  }
};
PAGES.withdraw = {
  html: function () {
    var min = wdMin(), banks = S.banks || [], b = banks.find(function (x) { return x.id === S.sel.bank; }) || banks[0] || null;
    if (b) S.sel.bank = b.id;
    var pick = banks.length ? '<div class="accts">' + banks.map(function (x) { return '<button class="' + (b && x.id === b.id ? 'on' : '') + '" data-a="useBank" data-v="' + esc(x.id) + '"><b>' + esc(x.network) + '</b><span>' + esc(x.phone) + '</span><i data-a="delBank" data-v="' + esc(x.id) + '">' + ic('x') + '</i></button>'; }).join('') + '</div>' : '';
    var add = '<div class="addacct"><label>' + (banks.length ? 'Add another number' : 'Where should we send your money?') + '</label><div class="nets"><button class="' + ((S.sel.wnet || 'MTN Mobile Money') === 'MTN Mobile Money' ? 'on' : '') + '" data-a="wnet" data-v="MTN Mobile Money">MTN Mobile Money</button><button class="' + (S.sel.wnet === 'Airtel Money' ? 'on' : '') + '" data-a="wnet" data-v="Airtel Money">Airtel Money</button></div>' +
      '<div class="in"><b>+256</b><input id="wd_ph" type="tel" inputmode="numeric" maxlength="10" placeholder="7XXXXXXXX" autocomplete="off"></div><div class="in"><input id="wd_nm" type="text" placeholder="Name on the mobile money account" autocomplete="off"></div><button class="ghostbtn" data-a="saveAcct">Save number</button>' + (banks.length ? '<button class="linkb" data-a="addClose">Cancel</button>' : '') + '</div>';
    return '<div class="pg">' + hdr('Withdraw', '<button class="rec" data-a="go" data-v="withdrawRec" aria-label="Records">' + ic('list') + '</button>') +
      '<div class="bal2"><span>Current balance</span><b>' + money(bal()) + '</b></div>' +
      '<div class="card2"><label>Withdraw to</label>' + pick + (banks.length && !S.sel.addOpen ? '<button class="linkb" data-a="addOpen">+ Add another number</button>' : add) +
      '<label>Amount</label><div class="in"><b>' + CUR + '</b><input id="wd_amt" type="tel" inputmode="numeric" maxlength="9" placeholder="Minimum ' + fmt(min) + '" autocomplete="off"></div>' +
      '<div class="rv"><span>You receive: <span id="wd_rv">' + money(0) + '</span></span><span>Fee: <span id="wd_fee">' + money(0) + '</span></span></div><button class="linkb" data-a="go" data-v="fees">Tap to see the fee rates</button></div>' +
      '<button class="bigbtn" id="wd_go" data-a="wdGo">Confirm</button>' +
      '<div class="note">1. The minimum withdrawal is ' + money(min) + '.<br>2. The fee depends on the amount (tap the fee rates link to see them).<br>3. ' + ((S.s || {}).withdrawEta ? 'Withdrawals are processed in ' + S.s.withdrawEta + '.' : 'Withdrawals are processed shortly.') + '<br>4. Withdrawals go only to a mobile money number you have saved here.</div></div>';
  },
  after: function (a, top) {
    var i = $('#wd_amt'); if (i) i.addEventListener('input', wdCalc); wdCalc();
    var wp = $('#wd_ph'); if (wp) wp.addEventListener('input', function () { var n = netOf(localPhone(wp.value)); if (n && n !== S.sel.wnet) { S.sel.wnet = n; document.querySelectorAll('.addacct .nets button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === n); }); } });
    if (top) loadBanks().then(function () { if (cur().name === 'withdraw' && !busyInput()) draw(); });
  }
};
function wdCalc() { var i = $('#wd_amt'), e = $('#wd_rv'), f = $('#wd_fee'); if (!i || !e) return; var v = Number(String(i.value).replace(/[^\d]/g, '')) || 0, fee = v ? feeFor(v) : 0; if (fee === null) { e.textContent = money(0); if (f) f.textContent = '-'; return; } e.textContent = money(Math.max(0, v - fee)); if (f) f.textContent = money(fee); }
var _wdBusy = false;
async function saveAcct() {
  var ph = localPhone(($('#wd_ph') || {}).value), nm = String(($('#wd_nm') || {}).value || '').trim(), net = netOf(ph) || S.sel.wnet || 'MTN Mobile Money';
  if (ph.length !== 9 || ph.charAt(0) !== '7') { toast('Enter a valid mobile money number: 9 digits like 7XXXXXXXX, or 10 with the 0 in front'); return; }
  if (!nm) { toast('Enter the name on the account'); return; }
  var r = await api('/bank/save', { holder: nm, network: net, phone: '+256' + ph });
  if (!r.ok) { toast(msgOf(r, 'Could not save the number.')); return; }
  S.sel.addOpen = false; await loadBanks(); if (S.banks.length) S.sel.bank = S.banks[S.banks.length - 1].id; toast('Number saved'); draw();
}
async function wdGo() {
  var b = (S.banks || []).find(function (x) { return x.id === S.sel.bank; }), v = amountOf('wd_amt');
  if (!b) { toast('Save a mobile money number first'); return; }
  if (!v) { toast('Please enter the amount'); return; }
  if (v > bal()) { toast('Insufficient balance'); return; }
  if (v < wdMin()) { toast('Minimum withdrawal is ' + money(wdMin())); return; }
  if (feeFor(v) === null) { toast('The most you can withdraw at once is ' + money(feeBands()[feeBands().length - 1].max)); return; }
  if (_wdBusy) return; _wdBusy = true; busyBtn('#wd_go', true);
  try {
    var r = await api('/withdraw/request', { amount: v, network: b.network, phone: b.phone });
    if (!r.ok) { toast(msgOf(r, 'Withdrawal failed. Please try again.')); return; }
    var i = $('#wd_amt'); if (i) i.value = ''; await Promise.all([loadAccount(), loadWl()]); S.sel.addOpen = false;
    // the answer arrives on its own page: "Withdrawal processing" with the loader, which turns into "Withdrawal successful" when the money is sent
    var fee = feeFor(v) || 0; S.wdp = { id: r.j.withdrawalId, ref: r.j.reference, state: 'wait', amount: v, got: Number(r.j.net) || Math.max(0, v - fee), fee: fee, net: b.network, phone: b.phone, tok: Date.now() };
    go('wdres');
  } finally { _wdBusy = false; busyBtn('#wd_go', false); }
}


/* ---------- WITHDRAWAL RESULT: processing (loader + OK) -> successful (tick + View records) ---------- */
function wdLine(n, p) { var d = String(p || '').replace(/\D/g, '').slice(-9); return (n ? esc(n) + ' ' : '') + '+256 ' + d; }
PAGES.wdres = {
  html: function () {
    var w = S.wdp || {}, st = w.state, eta = (S.s || {}).withdrawEta, body;
    if (st === 'done') body = '<div class="pcirc ok">' + ic('check') + '</div><h3>Withdrawal successful</h3><div class="wdamt">' + money(w.got) + '</div><p>' + money(w.amount) + ' withdrawn, fee ' + money(w.fee) + '.<br>Click View records to see order information.</p><button class="bigbtn" data-a="wdRec">View records</button>';
    else if (st === 'failed') body = '<div class="pcirc no">' + ic('x') + '</div><h3>Withdrawal not completed</h3><p>' + money(w.amount) + ' has been returned to your wallet.</p><button class="bigbtn" data-a="wdOk">OK</button>';
    else body = '<div class="pcirc wait"><i></i></div><h3>Withdrawal processing</h3><p>Your withdrawal of <b>' + money(w.amount) + '</b> is being processed. You will receive <b>' + money(w.got) + '</b> on <b>' + wdLine(w.net, w.phone) + '</b> ' + (eta ? 'in about <b>' + esc(eta) + '</b>' : 'shortly') + '. You can leave this page; the order stays in your withdrawal records.</p><button class="bigbtn" data-a="wdOk">OK</button>';
    return '<div class="pg payp"><div class="payc">' + body + '</div></div>';
  },
  after: function (a, top) { if (top && S.wdp && S.wdp.state === 'wait') wdPoll(S.wdp.tok); }
};
async function wdPoll(tok) {
  var began = Date.now();
  while (S.wdp && S.wdp.tok === tok && S.wdp.state === 'wait' && Date.now() - began < 20 * 60000) {
    await new Promise(function (r) { setTimeout(r, 3000); });
    if (!S.wdp || S.wdp.tok !== tok || cur().name !== 'wdres') return;
    await loadWl(); if (!S.wdp || S.wdp.tok !== tok) return;
    var x = (S.wl || []).find(function (q) { return q.id === S.wdp.id || q.ref === S.wdp.ref; });
    if (x && (x.status === 'Successful' || x.status === 'Failed')) {
      S.wdp.state = x.status === 'Successful' ? 'done' : 'failed'; if (x.received) S.wdp.got = x.received;
      await loadAccount(); if (cur().name === 'wdres' && !busyInput()) draw(); return;
    }
  }
}
