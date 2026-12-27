#!/usr/bin/env python3
"""Does test-ship-money-pages.js notice when the money pages go wrong again?
Each mutation breaks ONE thing in the SOURCE (decimals, the 0/3 limit, the grey Locked button, Processing..., the receipt icons, the Withdraw box limits and the
live fee, the Max withdraw / Locked switches in the admin, the server's default limit of 3), the app / panel is rebuilt, and the test must FAIL.
The first mutation changes nothing (control, must PASS). Everything is restored afterwards (sources and the built user/ and admin/ folders).
ONLY=<word> runs just the mutations whose name contains the word."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=290): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=dict(os.environ))
def swap(old, new, *more):
    pairs = [(old, new)] + [(more[i], more[i + 1]) for i in range(0, len(more), 2)]
    def f(t):
        for o, n in pairs:
            assert t.count(o) == 1, 'anchor not unique/missing: ' + o[:80] + ' x%d' % t.count(o)
            t = t.replace(o, n)
        return t
    return f
M, U, A, S = 'user-src/original_module.js', 'user-src/index.html', 'admin-src/index.html', 'server.js'
MUT = [
 ('control (no change)', M, lambda t: t),
 ('card figures get decimals again', M, swap('<dt>Daily income</dt><dd>${esc(fmtUGX(daily))}</dd>', '<dt>Daily income</dt><dd>${esc(vMoney2(daily))}</dd>')),
 ('Home total balance loses its decimals', M, swap('<b id="homeWalletBalance">${esc(vMoney2(acc.walletBalance))}</b></div>', '<b id="homeWalletBalance">${esc(fmtUGX(acc.walletBalance))}</b></div>', "el.textContent = id === 'homeWalletBalance' ? vMoney2(account[key]) : fmtUGX(account[key]);", "el.textContent = fmtUGX(account[key]);")),
 ('Mine gets decimals', M, swap('el.textContent = fmtUGX(account[key]);   // Mine shows whole figures', 'el.textContent = vMoney2(account[key]);   // Mine shows whole figures')),
 ('Invest balance loses its decimals', M, swap('<b id="homeWalletBalance">${esc(shMoney(a.walletBalance))}</b><button', '<b id="homeWalletBalance">${esc(fmtUGX(a.walletBalance))}</b><button')),
 ('Team figures lose their decimals', M, swap('<b>${esc(vMoney2(t.teamDeposits))}</b>', '<b>${esc(fmtUGX(t.teamDeposits))}</b>')),
 ('Product details price gets decimals again', M, swap('<div class="pd-price"><span>Price</span><b>${esc(fmtUGX(p.price))}</b>', '<div class="pd-price"><span>Price</span><b>${esc(vMoney2(p.price))}</b>')),
 ('the owned card gets decimals again', M, swap('<dt>Price</dt><dd class="sh-price">${esc(fmtUGX(st.amount))}</dd>', '<dt>Price</dt><dd class="sh-price">${esc(vMoney2(st.amount))}</dd>')),
 ('the records lose their decimals', M, swap('${esc(vMoney2(Math.abs(amt)))}</b></div></div>`;', '${esc(fmtUGX(Math.abs(amt)))}</b></div></div>`;')),
 ('the card shows Unlimited / 0 instead of 0/3', M, swap('return n > 0 ? n : 3; }', 'return n > 0 ? n : 0; }')),
 ('a Locked product says "Coming soon" again', M, swap("onclick=\"notify(\\'This product is locked.\\')\">Locked</button>';", "onclick=\"notify(\\'Coming soon, please wait\\')\">Coming soon</button>';")),
 ('the Locked button is pale blue again', U, swap('.sh-buy.soon{background:#888;}', '.sh-buy.soon{background:#8fcde3;}')),
 ('Buy does not turn into Processing...', M, swap("btn.dataset.busy = '1'; btn.textContent = 'Processing...';", "btn.dataset.busy = '1';")),
 ('the Deposit page icon opens the wrong records', M, swap("${shBalCard('Current balance', 'deposit')}\n    <label class=\"sp-lab\" for=\"depAmount\">", "${shBalCard('Current balance', 'withdraw')}\n    <label class=\"sp-lab\" for=\"depAmount\">")),
 ('the Withdraw page icon opens the wrong records', M, swap("${shBalCard('Available balance', 'withdraw')}", "${shBalCard('Available balance', 'deposit')}")),
 ('the Withdraw box is a text box again (no browser bubble)', M, swap('<input id="witAmount" type="number" inputmode="numeric"', '<input id="witAmount" type="text" inputmode="numeric"')),
 ('the Withdraw box has no maximum', M, swap('min="${lim.min}"${lim.max ? ` max="${lim.max}"` : \'\'}', 'min="${lim.min}"')),
 ('a wrong amount is not stopped by the browser check', M, swap('if (box && box.checkValidity && !box.checkValidity())', 'if (false)')),
 ('the live fee is wrong (nothing deducted)', M, swap('net = amt > 0 ? amt - fee : 0;', 'net = amt > 0 ? amt : 0;')),
 ('Confirm now does not say Processing...', M, swap("btn.disabled = true; btn.textContent = 'Processing...';", "btn.disabled = true;")),
 ('the withdrawal rules list the recharge limits again', M, swap("Number(wd ? s.minWithdraw : s.minDeposit) || 0, hi = Number(wd ? s.maxWithdraw : s.maxDeposit) || 0", "Number(s.minDeposit) || 0, hi = Number(s.maxDeposit) || 0")),
 # a product stored with no limit (saved before this) can only be built in the unit test, which runs the server's own limit code
 ('the server gives a product with no limit the limit 0', S, swap('Math.floor(Number(p.buyLimit)) : BUY_LIMIT_DEFAULT);', 'Math.floor(Number(p.buyLimit)) : 0);'), 'test-screens-v2.js'),
 ('the server stops enforcing the default limit', S, swap('const limit = effBuyLimit(liveTier);', 'const limit = Number(liveTier.buyLimit) || 0;'), 'test-screens-v2.js'),
 ('the admin loses the Max withdraw box', A, swap('<input id="sMaxWit" type="number"', '<input id="sMaxWitX" type="number"')),
 ('the admin tags a locked product "Upcoming" again', A, swap('<span class="pill-tag t-warn">Locked</span>', '<span class="pill-tag t-warn">Upcoming</span>')),
]
def main():
    only = [w.strip() for w in os.environ.get('ONLY', '').lower().split(',') if w.strip()]
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn, *tst in MUT:
            test = tst[0] if tst else 'test-ship-money-pages.js'
            if only and not any(w in name.lower() for w in only) and not name.startswith('control'): continue
            full = os.path.join(ROOT, path); orig = open(full).read()
            try:
                open(full, 'w').write(fn(orig))
                if path.startswith('user-src'): b = sh('node', 'build-core.js'); bad = b.returncode
                elif path.startswith('admin-src'): b = sh('node', 'build-admin.js'); bad = b.returncode
                else: bad = 0
                if bad: results.append((name, 'BUILD-FAIL', '')); continue
                r = sh('node', test)
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[0][:90] if r.returncode else ''))
            finally:
                open(full, 'w').write(orig)
                for d in ('user', 'admin'):   # the built app / panel go back to the real build too, so the next mutation starts clean
                    shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
    finally:
        for d in ('user', 'admin'):
            shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
        shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-62s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()
