#!/usr/bin/env python3
"""Do test-ugpay.js (the server) and test-ugpay-ui.js (the phone page) notice when Uganda Pay can break again?
Each mutation breaks one file in one way, rebuilds if the member app changed, runs the test, and restores everything.  The control (no change) must PASS
(not be caught); every real mutation must be CAUGHT (the test exits non-zero).
  python3 verify-ugpay-discriminates.py            the server mutations only      (about 15 minutes)
  python3 verify-ugpay-discriminates.py --ui       the phone-page mutations as well (each rebuilds the app: about 2 minutes each)
  --only=TEXT          only mutations whose name holds TEXT;   --ui-only            only the phone-page mutations;   --range=A:B   only server mutations A..B-1 (0 is the control);   --no-control   skip the control
(Needs NODE_PATH to reach `npm root -g`.)
Dropped on purpose, not as gaps: removing the "BAD_PHONE" branch changes only the words of the refusal for a number that is already refused (it falls through to
the "not a valid ... number" branch).  Removing the check of the account's name on an order cannot be reached, because a channel without a name is never offered."""
import os, signal, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
S = os.path.join(HERE, 'server.js'); M = os.path.join(HERE, 'original_module.js'); IX = os.path.join(HERE, 'index.html')
def swap(old, new, cnt=1):
    def f(t):
        assert t.count(old) == cnt, 'anchor count %d (wanted %d): %s' % (t.count(old), cnt, old[:80])
        return t.replace(old, new)
    return f
def nth(old, new, n):          # change only the n-th copy (1-based) of a line that appears more than once
    def f(t):
        parts = t.split(old); assert len(parts) > n, 'anchor %s has %d copies' % (old[:60], len(parts) - 1)
        return old.join(parts[:n]) + new + old.join(parts[n:])
    return f
GW = "  return res.status(400).json({ status: 'error', code: 'UGPAY_ONLY'"
SERVER = [
 ('control (no change)', lambda t: t),
 ('prefixes: Airtel loses 075', swap("airtel: ['070', '073', '074', '075'] }", "airtel: ['070', '073', '074'] }")),
 ('prefixes: MTN loses 079', swap("mtn: ['076', '077', '078', '079']", "mtn: ['076', '077', '078']")),
 ('prefixes: Airtel gains 071', swap("airtel: ['070', '073', '074', '075'] }", "airtel: ['070', '071', '073', '074', '075'] }")),
 ('prefixes: MTN gains 070', swap("mtn: ['076', '077', '078', '079']", "mtn: ['070', '076', '077', '078', '079']")),
 ('order: the number may belong to the other network', swap("    if (own !== kind) return res.status(400).json({ status: 'error', code: 'WRONG_NETWORK'", "    if (false) return res.status(400).json({ status: 'error', code: 'WRONG_NETWORK'")),
 ('order: no "looks like" for the page to offer the switch', swap("code: 'WRONG_NETWORK', looksLike: own, message:", "code: 'WRONG_NETWORK', message:")),
 ('order: a list is read as a phone number', swap("typeof b.payer === 'string' ? ugLocalNumber(b.payer) : ''", "ugLocalNumber(b.payer)")),
 ('order: a list is read as an amount', swap("(typeof b.amount === 'string' || typeof b.amount === 'number') ? String(b.amount).trim() : ''", "String(b.amount == null ? '' : b.amount).trim()")),
 ('order: decimals allowed in the amount', swap("/^\\d{1,15}$/.test(rawAmt)", "/^\\d{1,15}(\\.\\d+)?$/.test(rawAmt)")),
 ('order: the minimum is not checked', swap("    if (amt < minDep) return refuse(400,", "    if (false) return refuse(400,")),
 ('order: the maximum is not checked', swap("    if (amt > maxDep) return refuse(400,", "    if (false) return refuse(400,")),
 ('order: a refused order still uses up the 3 seconds', swap("const refuse = (code, body) => { _ugpayOrderAt.delete(userId); return", "const refuse = (code, body) => { return")),
 ('order: no 3 second slow-down (six taps make six orders)', swap("if (Date.now() - last < 3000) return res.status(429).json({ status: 'error', message: 'Please wait a moment.' });", "")),
 ('order: a paused account may order', swap("if (user.status === 'banned') return refuse(403,", "if (false) return refuse(403,")),
 ('order: a network the owner switched off may still be ordered', swap("    if (!ch) return refuse(400, { status: 'error', message: 'This payment option is not available right now.' });", "    if (!ch) { /* none */ }")),
 ('order: the member\'s unpaid orders are not closed when a new one starts', swap("if (o.data().ugpay === true && o.data().status === 'awaiting_payment') await o.ref.update(", "if (o.data().ugpay === true && o.data().status === 'nothing') await o.ref.update(")),
 ('order: the clock is 5 minutes, not 30', swap("const UGPAY_TTL_MS = 30 * 60 * 1000;", "const UGPAY_TTL_MS = 5 * 60 * 1000;")),
 ('dial: MTN\'s code loses the amount', swap("mtn: '*165*3*{merchant}*{amount}*1#'", "mtn: '*165*3*{merchant}*1#'")),
 ('number: the +256 form is refused', swap("if (d.length === 12 && d.startsWith('256')) d = '0' + d.slice(3);\n  else if (d.length === 9)", "if (false) d = d;\n  else if (d.length === 9)")),
 ('number: the nine-digit form is refused', swap("  else if (d.length === 9) d = '0' + d;\n  return /^0\\d{9}$/.test(d)", "  return /^0\\d{9}$/.test(d)")),
 ('check: "I have paid" puts the money in the wallet', swap("await depRef.update({ status: 'claimed', claimedAt: FieldValue.serverTimestamp(), claimedAtMs: Date.now() });", "await depRef.update({ status: 'claimed', claimedAt: FieldValue.serverTimestamp(), claimedAtMs: Date.now() }); await creditMarzDeposit(await depRef.get(), d.amount, 'ugpay-claim');")),
 ('check: somebody else may look at and claim the order', swap("snap.data().userId !== userId || snap.data().ugpay !== true", "snap.data().ugpay !== true")),
 ('check: no slow-down on repeated "I have paid"', swap("if (Date.now() - lastAt < 4000) return res.json({ status: 'success', state: 'wait',", "if (false) return res.json({ status: 'success', state: 'wait',")),
 ('check: no limit on payments waiting for the admin', swap("filter(x => x.id !== depId && x.data().ugpay === true).length >= UGPAY_MAX_WAITING)", "filter(x => x.id !== depId && x.data().ugpay === true).length >= 99999)")),
 ('check: an order past its time stays open', swap("if (d.status === 'awaiting_payment' && Date.now() > (d.expiresAtMs || 0)) {", "if (false) {")),
 ('admin: a staff login may save a Merchant ID', swap("app.post('/admin/ugpay/save', async (req, res) => {\n  if (!verifyOwner(req))", "app.post('/admin/ugpay/save', async (req, res) => {\n  if (!verifyAdmin(req))")),
 ('admin: the list needs no sign-in', swap("app.post('/admin/ugpay/list', async (req, res) => {\n  if (!verifyAdmin(req))", "app.post('/admin/ugpay/list', async (req, res) => {\n  if (false)")),
 ('admin: any Merchant ID is saved', swap("if (!/^\\d{3,12}$/.test(merchantCode)) return res.status(400)", "if (false) return res.status(400)")),
 ('admin: no account name needed', swap("    if (!accountName) return res.status(400)", "    if (false) return res.status(400)")),
 ('admin: any dial code is saved', swap("if (ussd && !ugpayDialOk(ussd)) return", "if (false) return")),
 ('members: a switched-off network is still offered', swap(".filter(c => c.active !== false && /^\\d{3,12}$/", ".filter(c => /^\\d{3,12}$/")),
 ('members: Uganda Pay always shows as available', swap("ugandaPay: ugpayKinds.length > 0", "ugandaPay: true")),
 ('badge: the admin never gets the waiting-deposit count', swap("return res.json({ status: 'success', pendingWithdrawals: snap.size, pendingDeposits });", "return res.json({ status: 'success', pendingWithdrawals: snap.size });")),
 ('badge: it counts orders nobody has paid yet', swap("filter(d => d.data().status === 'claimed').length;", "filter(d => d.data().status !== 'nothing').length;")),
 ('alert: a new order sends the owner nothing', swap("sendAdminPush('New Uganda Pay order',", "(() => {})('New Uganda Pay order',")),
 ('old routes: MarzPay recharge is open again', nth(GW, "  if (false) return res.status(400).json({ status: 'error', code: 'UGPAY_ONLY'", 1)),
 ('old routes: ObPay recharge is open again', nth(GW, "  if (false) return res.status(400).json({ status: 'error', code: 'UGPAY_ONLY'", 2)),
 ('old routes: ZengaPay recharge is open again', nth(GW, "  if (false) return res.status(400).json({ status: 'error', code: 'UGPAY_ONLY'", 3)),
]
def rewrite(path, old, new, cnt=1):
    def f(t):
        assert t.count(old) == cnt, 'anchor count %d (wanted %d): %s' % (t.count(old), cnt, old[:80])
        return t.replace(old, new)
    return (path, f)
UI = [
 ('page: the Airtel list loses 075', M, swap("airtel: ['070', '073', '074', '075'] };", "airtel: ['070', '073', '074'] };")),
 ('page: the wrong-network words are changed', M, swap("wrongNet: 'This is not a valid {op} Uganda number.'", "wrongNet: 'Wrong number.'")),
 ('page: the number is judged before the 10th digit', M, swap("  if (d.length === 10) {\n    const own = ugpNetOf(d);", "  if (d.length >= 3) {\n    const own = ugpNetOf(d);")),
 ('page: an unknown number says wrong network instead of invalid', M, swap("    return { err: ugpT('invalidNum'), looks: '' };", "    return { err: ugpT('wrongNet', { op }), looks: '' };")),
 ('page: Confirm shows no Submitting state', M, swap("  _ugp.busy = true; _ugp.submitting = true; ugpRender(true);", "  _ugp.busy = true; ugpRender(true);")),
 ('page: Pay with no number shows no warning toast', M, swap("ugpRender(true); ugpToast(ugpT('needPhone')); return; }", "ugpRender(true); return; }")),
 ('page: Cancel can be tapped while submitting', M, swap("onclick=\"ugpConfirmNo()\"' + (_ugp.submitting ? ' disabled' : '') + '>'", "onclick=\"ugpConfirmNo()\">'")),
 ('page: the Processing payment card is gone (old loader instead)', M, swap("  if (_ugp.opening) { el.classList.add('pre'); el.innerHTML = ugpProcHtml(); return; }", "")),
 ('page: the Processing payment card has 8 spokes', M, swap("for (let i = 0; i < 12; i++) sp +=", "for (let i = 0; i < 8; i++) sp +=")),
 ('page: the Processing payment card is light', IX, swap("width:236px;height:148px;border-radius:14px;background:#1a1c1e;", "width:236px;height:148px;border-radius:14px;background:#f2f2f2;")),
 ('page: no "looks like" card', M, swap("if (f.err && f.looks && UGP_OPS[f.looks] && ugpKinds().indexOf(f.looks) >= 0) {", "if (false) {")),
 ('page: Switch does not change the operator', M, swap("window.ugpSwitch = function (k) { if (ugpKinds().indexOf(k) < 0) return; _ugp.kind = k;", "window.ugpSwitch = function (k) { if (ugpKinds().indexOf(k) < 0) return;")),
 ('page: +256 typed first is flagged as a mistake', M, swap("if (d && '256'.indexOf(d) === 0) return { err: '', looks: '' };", "")),
 ('page: it opens without the loader', M, swap("  _ugp.opening = true; _ugp.loading = true; ugpRender();", "  _ugp.opening = false; _ugp.loading = false; ugpRender();")),
 ('page: "I have paid" does not claim', M, swap("body: { depositId: _ugp.order.depositId, claim: true } });\n  _ugp.busy = false;", "body: { depositId: _ugp.order.depositId, claim: false } });\n  _ugp.busy = false;")),
 ('page: Back also closes the Recharge sheet', M, swap("window.ugpHandlePop = function () {\n  if (!_ugp.on) return false;", "window.ugpHandlePop = function () {\n  if (true) return false;")),
 ('page: no wait between "I have paid" taps', M, swap("clearInterval(_ugp.coolT); _ugp.cool = UGP_COOL;", "clearInterval(_ugp.coolT); _ugp.cool = 0;")),
 ('page: Airtel never shows the USSD steps', M, swap("function ugpMenuMode(o) { return String(o.dial || '').indexOf(String(o.merchantCode)) < 0; }", "function ugpMenuMode(o) { return false; }")),
 ('page: it never notices the approval by itself', M, swap("if (!_ugp.on || !_ugp.order || !_ugp.claimed) return;\n    const r = await api('/deposit/ugpay/check'", "if (true) return;\n    const r = await api('/deposit/ugpay/check'")),
 ('page: the Recharge sheet still has the old phone box', M, swap("<label class=\"fld-l\">Payment method</label>\n      <div class=\"pm-row\">\n        <span class=\"pm-ic\">${_svg('<rect x=\"6\" y=\"2\" width=\"12\" height=\"20\" rx=\"2.5\"/><path d=\"M11 18h2\"/>')}</span>\n        <span class=\"pm-label\">Uganda Pay</span>", "<div class=\"fld\"><input id=\"rcPhone\"></div><label class=\"fld-l\">Payment method</label>\n      <div class=\"pm-row\">\n        <span class=\"pm-ic\">${_svg('<rect x=\"6\" y=\"2\" width=\"12\" height=\"20\" rx=\"2.5\"/><path d=\"M11 18h2\"/>')}</span>\n        <span class=\"pm-label\">Uganda Pay</span>")),
 ('page: success card title is wrong', M, swap("arrived: 'Your payment has arrived.'", "arrived: 'Done.'")),
 ('page: success card shows no amount', M, swap("Number(_ugp.doneAmt || 0).toLocaleString('en-US')", "''")),
 ('page: the page still closes by itself when credited', M, swap("  Object.assign(_ugp, { stage: 'done', doneAmt: amt,", "  ugpExit(ugpDoneClose); return; Object.assign(_ugp, { stage: 'done', doneAmt: amt,")),
 ('page: it is a short card, not a full page', IX, swap(".ugp{position:fixed;inset:0;z-index:600;", ".ugp{position:fixed;inset:auto 0 0 0;height:60%;z-index:600;")),
]
def run(test, timeout=290):
    r = subprocess.run(['node', test], cwd=HERE, capture_output=True, text=True, timeout=timeout)
    out = (r.stdout + r.stderr).strip().splitlines()
    fl = [l for l in out if '❌' in l or 'SUITE CRASH' in l or 'CRASH' in l]
    return r.returncode, (fl[0].strip() if fl else (out[-1] if out else ''))
def build_vps():
    r = subprocess.run(['node', 'build-core.js', '--vps'], cwd=HERE, capture_output=True, text=True, timeout=240)
    if 'round-trip    : OK' not in r.stdout: raise SystemExit('BUILD FAILED:\n' + r.stdout[-400:] + r.stderr[-400:])
def main():
    signal.signal(signal.SIGTERM, lambda *a: sys.exit(1))   # a stopped run still restores the files (the finally block)
    ui_only = '--ui-only' in sys.argv; do_ui = '--ui' in sys.argv or ui_only
    only = [x[7:] for x in sys.argv if x.startswith('--only=')]   # run just the mutations whose name holds this text
    a, b = 0, len(SERVER)
    for x in sys.argv:
        if x.startswith('--range='): a, b = [int(v) for v in x[8:].split(':')]
    todo = [] if ui_only else [(i, m) for i, m in enumerate(SERVER) if a <= i < b and (not only or any(w in m[0] for w in only)) and not (i == 0 and '--no-control' in sys.argv)]
    origS = open(S, encoding='utf8').read(); origM = open(M, encoding='utf8').read(); origI = open(IX, encoding='utf8').read(); bad = 0
    try:
        for i, (name, fn) in todo:
            open(S, 'w', encoding='utf8').write(fn(origS))
            code, why = run('test-ugpay.js'); caught = code != 0; control = name.startswith('control')
            good = (not caught) if control else caught
            if not good: bad += 1
            print('%-4s %-9s %-78s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name, why[:70] if caught else ''), flush=True)
        open(S, 'w', encoding='utf8').write(origS)
        if do_ui:
            for name, path, fn in UI:
                if only and not any(w in name for w in only): continue
                open(M, 'w', encoding='utf8').write(origM); open(IX, 'w', encoding='utf8').write(origI)
                if path == M: open(M, 'w', encoding='utf8').write(fn(origM))
                else: open(IX, 'w', encoding='utf8').write(fn(origI))
                build_vps()
                code, why = run('test-ugpay-ui.js', 300); caught = code != 0
                if not caught: bad += 1
                print('%-4s %-9s %-78s %s' % ('ok' if caught else 'BAD', 'CAUGHT' if caught else 'PASSED', name, why[:70] if caught else ''), flush=True)
    finally:
        open(S, 'w', encoding='utf8').write(origS); open(M, 'w', encoding='utf8').write(origM); open(IX, 'w', encoding='utf8').write(origI)
        if do_ui:
            for flag in ([], ['--vps']):
                subprocess.run(['node', 'build-core.js'] + flag, cwd=HERE, capture_output=True, text=True, timeout=240)
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()
