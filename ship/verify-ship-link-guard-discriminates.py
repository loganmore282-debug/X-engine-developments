#!/usr/bin/env python3
"""Does test-ship-link-guard.js notice when the linked-accounts guard or the dashboard's BankPay balance breaks?
Each mutation breaks one thing in server.js / admin-src/index.html, the test must FAIL; the first changes nothing (control, must PASS). Sources and the built admin/ are restored after each."""
import os, subprocess, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=300): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t)
SV, AD = 'server.js', 'admin-src/index.html'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
MUT = [
 ('control (no change)', SV, lambda t: t),
 ('rewards are paid to linked accounts', SV, swap("if (sett.linkGuardOn !== false && buyerSnap.data().linkReviewOk !== true) {", "if (false) {")),
 ('the newer account is never banned', SV, swap("if (sett.linkGuardBanOn !== false && nd.status !== 'banned'", "if (false && nd.status !== 'banned'")),
 ('the OLDER account is banned', SV, swap("const [newer, older] = ma >= mb ? [snapA, snapB] : [snapB, snapA];", "const [newer, older] = ma >= mb ? [snapB, snapA] : [snapA, snapB];")),
 ('the IP switch is ignored', SV, swap("if (sett.linkGuardIpOn !== false && meet(a.ips, b.ips))", "if (meet(a.ips, b.ips))")),
 ('loopback addresses are compared', SV, swap("a === 0 || a === 10 || a === 127 ||", "a === 0 || a === 10 ||")),
 ('one common word counts as a name', SV, swap("return t.length >= 2 ? t.join(' ') : '';", "return t.length >= 1 ? t.join(' ') : '';")),
 ('name order matters', SV, swap(".filter(w => w.length >= 2))].sort();", ".filter(w => w.length >= 2))];")),
 ('a payout-number attempt is never checked', SV, swap("if (!(await inReferralLine(userId, hid))) continue;", "continue;")),
 ('strangers are banned for a payout-number attempt', SV, swap("          if (!(await inReferralLine(userId, hid))) continue;\n", "")),
 ('an unban does not clear the account', SV, swap("autoBanned: false, linkReviewOk: true", "autoBanned: false")),
 ('a cleared account is banned again', SV, swap("nd.status !== 'banned' && nd.linkReviewOk !== true) {", "nd.status !== 'banned') {")),
 ('the guard switch is ignored by the sweep', SV, swap("const sett = await getSettings(); if (sett.linkGuardOn === false) return;\n    const meSnap", "const sett = await getSettings();\n    const meSnap")),
 ('the IP is not recorded at registration', SV, swap("    if (result.code === 200) noteMemberIp(userId, req).catch(() => {});\n", "")),
 ('USDT sender wallets are not read', SV, swap("String(d.data().fromAddress || '')", "String(d.data().fromAddressX || '')")),
 ('USDT payment is checked after it is credited', SV, lambda t: swap("        if (result.from) await sweepLinks(dep.userId, 'deposit');   // before the credit: a first-deposit reward is checked against this wallet\n        const ok = await creditDeposit(snap, 'usdt');", "        const ok = await creditDeposit(snap, 'usdt');\n        if (result.from) await sweepLinks(dep.userId, 'deposit');")(t)),
 ('Admin lists nothing', SV, swap("res.json({ status: 'success', flags: rows.map(", "res.json({ status: 'success', flags: [].map(")),
 ('the dashboard never asks for the balance', AD, swap("  loadBp(false);\n", "")),
 ('the balance shows no decimals', AD, swap("minimumFractionDigits:2,maximumFractionDigits:2}); $('dashBpL')", "minimumFractionDigits:0,maximumFractionDigits:0}); $('dashBpL')")),
]
origs = {}; res = []
def build(): sh('node', 'build-admin.js')
try:
    for name, f, fn in MUT:
        full = os.path.join(ROOT, f)
        if f not in origs: origs[f] = open(full).read()
        try:
            open(full, 'w').write(fn(origs[f]))
            if f == AD: build()
            r = sh('node', 'test-ship-link-guard.js')
            res.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT'))
        finally:
            open(full, 'w').write(origs[f])
            if f == AD: build()
finally:
    for f, t in origs.items(): open(os.path.join(ROOT, f), 'w').write(t)
    build()
bad = 0
for name, st in res:
    good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT'); bad += 0 if good else 1
    print('%-4s %-8s %s' % ('ok' if good else 'BAD', st, name))
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
sys.exit(1 if bad else 0)
