#!/usr/bin/env python3
"""Do test-choco-ugpay-only.js (server) and test-choco-ugpay-ui.js (phone pages) notice when a BankPay / PesaJet / MarzPay recharge is accepted again in Uganda, the switch leaks to Cote d'Ivoire,
the public settings or the Deposit page stop following it, the Deposit page names a gateway or loses its single Uganda Pay way to pay, or a payment notice starts to depend on the switch?
Each mutation breaks one thing in the SOURCE, the app and panel are rebuilt, and the test must FAIL. The first mutation changes nothing (control, must PASS).
Everything is restored afterwards (sources and the built user/ and admin/ folders)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=290): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=dict(os.environ))
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
S, K = 'server.js', 'user-src/ui/40-money.js'
MUT = [
 ('control (no change)', S, lambda t: t, 'S'),
 ('a gateway order is accepted in Uganda again', S, swap("    if (currentRegionKey() === 'ug' && sett.gatewayRecharge !== true)\n      return res.status(400)", "    if (false)\n      return res.status(400)"), 'S'),
 ('the Uganda Pay only rule also blocks Cote d\'Ivoire', S, swap("    if (currentRegionKey() === 'ug' && sett.gatewayRecharge !== true)", "    if (sett.gatewayRecharge !== true)"), 'S'),
 ('the public settings say gateway recharges are on', S, swap("      gatewayRecharge: s.gatewayRecharge === true,\n", "      gatewayRecharge: true,\n"), 'S'),
 ('recharge stays open for a gateway alone', S, swap("(s.gatewayRecharge === true && payAAvailable(s)) || s.usdtEnabled === true", "payAAvailable(s) || s.usdtEnabled === true"), 'S'),
 ('autoRecharge ignores the switch', S, swap("autoRecharge: s.gatewayRecharge === true && payAAvailable(s),", "autoRecharge: payAAvailable(s),"), 'S'),
 ('the BankPay payment notice depends on the switch', S, swap("app.post('/bankpay/notify', async (req, res) => {", "app.post('/bankpay/notify', async (req, res) => {\n  const _sw = (await getSettings()).gatewayRecharge;"), 'S'),
 ('payouts read the switch', S, swap("function withdrawProvider(sett, region) {", "function withdrawProvider(sett, region) {\n  if (sett && sett.gatewayRecharge) {}"), 'S'),
 ('the switch is on by default', S, swap("  gatewayRecharge: false,\n", "  gatewayRecharge: true,\n"), 'S'),
 ('the switch is not saved as a true/false value', S, swap("const SETTINGS_BOOLEAN_FIELDS = ['gatewayRecharge', 'maintenanceMode',", "const SETTINGS_BOOLEAN_FIELDS = ['maintenanceMode',"), 'S'),
 ('the Deposit page shows the gateway page in Uganda', K, swap("function depUgOnly(){ const s = uiSet(); return REGION.key === 'ug' && s.gatewayRecharge !== true && s.manualPay !== true; }", "function depUgOnly(){ return false; }"), 'U'),
 ('Continue does not open Uganda Pay', K, swap("  if (DEP.method === 'mm' && depUgOnly()) return openUgPay();\n", ""), 'U'),
 ('the Pay with row names a gateway', K, swap("uiPayChan('Uganda Pay', 'MTN or Airtel · pay to the merchant code', true, '#e3a900')", "uiPayChan('BankPay', 'MTN or Airtel · pay to the merchant code', true, '#e3a900')"), 'U'),
 ('the page keeps the mobile-money number box', K, swap("(ugOnly ? '<div class=\"stack\" style=\"display:grid;gap:9px\">' + uiPayChan('Uganda Pay',", "(false ? '<div class=\"stack\" style=\"display:grid;gap:9px\">' + uiPayChan('Uganda Pay',"), 'U'),
]
TESTS = {'S': 'test-choco-ugpay-only.js', 'U': 'test-choco-ugpay-ui.js'}
def main():
    only = sys.argv[1:]   # optional: names (or parts of names) of the mutations to run; the control always runs
    muts = [m for i, m in enumerate(MUT) if i == 0 or not only or any(o in m[0] for o in only)]
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn, which in muts:
            full = os.path.join(ROOT, path); orig = open(full, encoding='utf8').read()
            try:
                open(full, 'w', encoding='utf8').write(fn(orig))
                if which != 'S':
                    b = sh('node', 'build-core.js'); b2 = sh('node', 'build-admin.js')
                    if b.returncode or b2.returncode: results.append((name, 'BUILD-FAIL', (b.stderr + b2.stderr)[-80:])); continue
                r = sh('node', TESTS[which])
                last = ((r.stdout + r.stderr).strip().splitlines() or [''])
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', ([l for l in last if 'FAIL' in l or 'Error' in l][:1] or [''])[0][:90] if r.returncode else ''))
            finally:
                open(full, 'w', encoding='utf8').write(orig)
    finally:
        for d in ('user', 'admin'):
            shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
        shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-68s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()
